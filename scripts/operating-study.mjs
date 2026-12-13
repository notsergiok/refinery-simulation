// Reconcile the year in the UI with sales lots and physical boundary meters.
// Reconstruct paths only from positive receipts. The terminal's sale is
// accounted separately so transfers into storage never add a second sale.
import {MATERIALS} from '../scenario-data.mjs';
import {plantBoundary} from '../game-boundary-view.mjs';
import {receivedMaterial} from '../feed-services.mjs';

const byId=rows=>new Map(rows.map(r=>[r.id,r]));
const sum=(rows,fn)=>rows.reduce((t,r)=>t+fn(r),0);
const count=(rows,test)=>rows.filter(test).length;

export function yearBoundary(run){
  if(run.day!==360||!run.meters||!(run.meters.mismatchT<.01)||
    !(Math.abs(run.residualT)<.01&&Math.abs(run.residualLedgerT)<.01&&run.maxMaterialResidualT<.01))
    throw Error('Годовая сверка не завершена');
  const rows=(items,field)=>items.map(({material,value})=>({material,[field]:value}));
  const {received,sold,offsite}=plantBoundary({materials:[
    ...rows(run.inputs,'received'),...rows(run.outputs,'sold'),...rows(run.discharges,'offsite')
  ]});
  for(const [field,total] of [[received,run.input],[sold,run.sold],[offsite,run.offsite]]){
    if(!(Math.abs(sum(Object.values(field),x=>x)-total)<.00001))throw Error('Разбивка не совпала с общим счётчиком');
  }
  return {crude:run.crude,input:run.input,sold:run.sold,offsite:run.offsite,stocks:run.stocks,
    residualT:run.residualT,intermediate:sold.intermediate,motor:sold.motor,hydrogen:sold.hydrogen,loss:offsite.loss,
    approx:run.approx,measured:run.measured};
}

// Keep only totals in the multi-site index. The private detail retains the
// metered fuel dispatch in fuel.actual and one recipe per annual product.
export function gateStudy(run,policy){
  const {gate,fuel,money}=run;
  const actual=fuel.actual,t=actual?.totals;
  const fail=reason=>{throw Error('Годовой расчёт '+run.id+' · '+reason);};
  if(!t||gate?.days!==360||actual.mode!==policy.mode||gate.poolsEnabled!==policy.pools)
    fail('неполный период или другая политика отгрузки');
  if(!(Math.abs(t.residualKWh)<1&&Math.abs(t.heatResidualKWh)<1&&
    Math.abs(gate.soldBeforeT-t.divertedT-run.sold*1000)<.01&&
    Math.abs(t.ownFuelT-t.offsiteUsedT-t.divertedT)<.01))
    fail('расходится баланс топлива или отгрузки');
  const poolT={gasoline:0,diesel:0,kerosene:0,fuelOil:0};
  const pools=gate.pools.map(({pool,material,standard,tonnes,deltaRubles,inputs})=>{
    if(!Object.hasOwn(poolT,pool)||!(tonnes>0&&Math.abs(tonnes-sum(inputs,r=>r.tonnes))<.01))
      fail('расходится баланс смешения');
    poolT[pool]+=tonnes;
    const byMaterial=new Map();
    for(const x of inputs)byMaterial.set(x.material,(byMaterial.get(x.material)??0)+x.tonnes);
    return {pool,material,standard,tonnes,deltaRubles,inputs:[...byMaterial].map(([material,tonnes])=>({material,tonnes}))};
  });
  const poolGainRubles=sum(pools,p=>p.deltaRubles);
  if(!(Math.abs(money?.residual)<1&&Math.abs(gate.revenueDeltaRubles+t.lostRevenueRubles-poolGainRubles)<1))
    fail('расходится денежный баланс');
  const dispatch={mode:actual.mode,ownPct:t.ownFuelLossPct,grossPct:t.grossFuelLossPct,
    ownFuelT:t.ownFuelLossT-fuel.lossT,externalFuelT:t.grossFuelLossT-t.ownFuelLossT,
    lossT:fuel.lossT,divertedT:t.divertedT,poolT,poolGainRubles};
  const {utilities,...details}=gate;
  return {dispatch,gate:{...details,pools}};
}

export function operatingStudy(world,simulation,baseline){
  const {run,repair,groups}=simulation;
  const original=yearBoundary(baseline),actual=yearBoundary(run);
  const nodes=byId(world.nodes),lines=byId(world.edges),units=byId(world.groups);
  const old=byId(baseline.meters.groups),now=byId(run.meters.groups),plan=byId(groups);
  const prior=byId(repair.before),sources=byId(repair.loads);
  const feeds=new Map(),arrivals=new Map(),destinations=new Map(),diversions=new Map();
  const channel=(id,m)=>id+'|'+m;
  for(const e of world.edges){
    if(e.schematic||e.groupId)continue;
    const from=nodes.get(e.from),to=nodes.get(e.to);
    if(from.groupId===to.groupId)continue;
    for(const m of e.materials){
      const accepted=receivedMaterial(e,m);
      if(!feeds.has(to.groupId))feeds.set(to.groupId,new Map());
      const list=feeds.get(to.groupId);
      if(!list.has(accepted))list.set(accepted,{material:accepted,tonnes:0,sources:new Set()});
      list.get(accepted).sources.add(from.groupId);
    }
  }
  for(const {id,m,t} of run.meters.transfers){
    const e=lines.get(id),to=nodes.get(e.to),from=nodes.get(e.from);
    const row=feeds.get(to.groupId)?.get(receivedMaterial(e,m));
    if(row)row.tonnes+=t;
    const terminal=to.type.startsWith('dispatch:');
    if(!terminal&&!now.has(to.groupId))continue;
    const key=channel(from.groupId,m);
    if(!diversions.has(key))diversions.set(key,new Map());
    const shared=diversions.get(key),target=terminal?'отгрузка':to.groupId;
    shared.set(target,(shared.get(target)??0)+t);
    const routes=terminal?arrivals:destinations;
    const material=terminal?receivedMaterial(e,m):m;
    if(!routes.has(material))routes.set(material,new Map());
    const group=terminal?from.groupId:to.groupId;
    const path=routes.get(material);
    path.set(group,(path.get(group)??0)+t);
  }
  const additions=new Set(repair.newGroups??[]);
  const diagnostics=repair.after.map(g=>{
    const {id,type,label}=g;
    if(!now.has(id)||!plan.has(id)||old.has(id)===additions.has(id)||prior.has(id)===additions.has(id))throw Error('Не сопоставлена установка '+id);
    const {tonnes,capacityT}=now.get(id),expected=plan.get(id).throughputT;
    const load=tonnes/capacityT;
    const data=[...feeds.get(id)?.values()??[]];
    const dry=data.filter(x=>x.tonnes<1);
    const shortage=data.filter(x=>x.tonnes<1&&[...x.sources].every(k=>now.has(k)&&now.get(k).tonnes<1));
    const was=old.get(id)?.tonnes??null;
    const status=tonnes<1?'idle':load<.01?'trace':expected>0&&tonnes<expected*.9?'low':'running';
    const messages=[];
    if(g.reason)messages.push(g.reason);
    if(status==='idle'||status==='trace'){
      if(expected<1){
        if(sources.get(id)?.kt===0)messages.push('Нулевая загрузка в исходной схеме');
        else if(!g.reason)messages.push('Обвязка доступна. План не назначил подачу');
      }
      if(dry.length)messages.push('Подача менее 1 т за год — '+dry.map(x=>MATERIALS[x.material]).join(', '));
      // Report competing uses only for the very same product of the same
      // supplier. Do not infer that a substitute feed could be diverted.
      if(!g.reason&&dry.length){
        for(const {sources:senders,material} of dry){
          const others=new Set();
          for(const sender of senders)for(const [dest,t] of diversions.get(channel(sender,material))??[])
            if(t>=1&&dest!==id)others.add(dest);
          if(others.size)messages.push(MATERIALS[material]+' с тех же источников → '+[...others].join(', '));
        }
      }
      if(shortage.length){
        const suppliers=new Set(shortage.flatMap(x=>[...x.sources]));
        messages.push('Нет работы у поставщиков — '+[...suppliers].join(', '));
      }
      if(expected>=1&&!g.reason&&!dry.length)messages.push('Проверить пуск и соотношение расходов по входам');
    }else if(status==='low')messages.push('За год переработано меньше 90 % плана');
    if(sources.get(id)?.kt*1000>tonnes/.9)messages.push('Ниже задания исходной схемы');
    if(was===null)messages.push('Добавлена в этой версии');
    else if(was<1&&tonnes>=1)messages.push('После пересчёта началась переработка');
    if(was>=1&&tonnes<1)messages.push('Ранее установка работала');
    return {id,type,label,tonnes,capacityT,load,was,expected,status,
      reason:messages.join('. '),priorReason:prior.get(id)?.reason,source:sources.get(id),
      feeds:data.map(({material,tonnes,sources})=>({material,tonnes,sources:[...sources]}))};
  });
  if(old.size+additions.size!==diagnostics.length||[now,plan].some(map=>map.size!==diagnostics.length))
    throw Error('Неполный обход установок');
  const changed=repair.expanded.map(r=>{
    const e=lines.get(r.id);
    return {...r,material:e.materials[0],from:nodes.get(e.from).groupId,to:nodes.get(e.to).groupId};
  });
  const trace=map=>[...map??[]].sort((a,b)=>b[1]-a[1])
    .map(([id,tonnes])=>({id,label:units.get(id)?.label??id,tonnes}));
  const sold=run.outputs.map(x=>({...x,outlets:trace(arrivals.get(x.material)),
    downstream:trace(destinations.get(x.material))}));
  const metrics={original,actual,units:diagnostics.length,newUnits:additions.size,
    disconnectedBefore:count(repair.before,g=>g.missing.length||g.blocked.length),
    disconnected:count(repair.after,g=>g.missing.length||g.blocked.length),
    stranded:count(repair.after,g=>g.stranded.length),priorIdle:count(diagnostics,g=>g.was!=null&&g.was<1),
    idle:count(diagnostics,g=>g.status==='idle'),trace:count(diagnostics,g=>g.status==='trace'),
    started:count(diagnostics,g=>g.was!=null&&g.was<1&&g.tonnes>=1),stopped:count(diagnostics,g=>g.was>=1&&g.tonnes<1),
    added:repair.added.length,expanded:changed.length};
  return {metrics,diagnostics,changed,sold};
}

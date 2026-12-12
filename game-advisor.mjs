import {availableFunds} from './game-money.mjs';
import {receivedMaterial} from './feed-services.mjs';
import {GROUP_TYPES, connectionOptions, effectiveGroupOnline, getOperatingCase, inventoryQuality, isNodeOnline, portMaterials} from './engine.mjs';
import {M, MATERIALS} from './scenario-data.mjs';
import {calculateGameProcess,gameProcessSpec} from './game-process.mjs';
import {recommendNext,recommendAfter} from './model/planning.mjs';
import {makeStream,mixStreams} from './model/quality.mjs';
import {quoteSale} from './game-market.mjs';
import {inspectProductPark} from './game-product-park.mjs';
import {planProcessRoutes,planBackupFeeds,DISPATCH_RESERVE_SHARE} from './process-routing.mjs';

const EPS=1e-6;
const hour=3600;
const keys=Object.keys(M).sort((a,b)=>M[a]-M[b]);
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const money=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0});
const tph=n=>`${fmt.format(n)} т/ч`;
const nonnegative=x=>Number.isFinite(x)?Math.max(0,x):0;
const add=(pool,key,x)=>{pool[key]=(pool[key]??0)+x;};
const rows=Object.entries;
const keyed=pairs=>Object.fromEntries(pairs.map(([i,v])=>[keys[i],v]));
function remember(map,key,value){if(!map.has(key))map.set(key,[]);map.get(key).push(value);}

// A v4 save may lack a component meter until its first model tick. In this
// case only a single-grade line provides an unambiguous measured total.
function materialFlow(edge,index,delivery){
  const rates=delivery?edge.deliveryRates:edge.injectionRates;
  if(rates && Number.isFinite(rates[index]))return nonnegative(rates[index])*hour;
  if(edge.materials.length===1)return nonnegative(delivery?edge.flow?.[edge.cells.length-1]:edge.rate)*hour;
  return 0;
}
function addLot(lots,group,material,rate,quality){
  if(rate>EPS)lots.push({id:group,stream:makeStream(material,rate,quality??{})});
}
function accumulateLots(lots){
  const stocks=new Map();
  for(const {stream} of lots)remember(stocks,stream.material,stream);
  return Object.fromEntries([...stocks].map(([m,list])=>[m,list.length===1?list[0]:mixStreams(list)]));
}
function measuredUse(node,material,side){
  if(node.process==='source')return side==='outputs' && node.outputs[0]===material?node.rate*hour:0;
  if(node.process==='sale'||node.process==='sink')return side==='inputs'&&node.inputs.length===1&&node.inputs[0]===material?node.rate*hour:0;
  return (node.recipe?.[side]?.find(([i])=>i===material)?.[1]??0)*node.rate*hour;
}
function capImports(state){
  const caps={};
  for(const key of keys){
    const spec=GROUP_TYPES['import:'+key];
    if(spec)caps[key]=(state.supply[key]??0)+spec.nominalRate*hour;
  }
  return caps;
}
function groupsOf(world){
  const byNode=new Map(),members=new Map();
  for(const n of world.nodes){byNode.set(n.id,n);remember(members,n.groupId,n);}
  return {byNode,members};
}
function readStages(world,group,nodes,installed,byGroup){
  if(group.qualitative)return [];
  const card=!!group.cardId,stages=new Map();
  for(const node of nodes){
    if(!node.recipe || node.recipe.coupled&&node.recipe.primaryBasis!==1)continue;
    const template=gameProcessSpec(node.type,node.key);
    if(!template)continue;
    const stageKey=card?group.id:group.id+'/'+(node.drumSlot!=null?'cokeDrums':node.key);
    const processId=card?group.type:stageKey;
    const op=getOperatingCase(world,node);
    const input=op?.inputs?.length?keyed(op.inputs):template.inputs;
    const output=op?.outputs?.length?keyed(op.outputs):template.outputs;
    const on=effectiveGroupOnline(world,group) && isNodeOnline(world,node) && node.setting>0;
    const actual=on?nonnegative(node.rate)*hour:0;
    let unit=stages.get(stageKey);
    if(!unit){
      // A compound starter block can have a different feed slate from the
      // similarly named standalone card. Use its own equipment passport.
      if(!card)installed[processId]=template;
      unit={id:stageKey,process:processId,groupId:group.id,stageLabel:card?group.label:node.label,
        type:node.type,key:node.key,mode:group.operatingMode??'normal',capacityTph:0,actualTph:0,online:false,
        feedQuality:{},outputQuality:{},actualOutputs:{},outputSurplus:{},exportable:new Set()};
      stages.set(stageKey,unit);
    }
    unit.online=unit.online || on;unit.actualTph+=actual;
    // Alternating drums share one feed pump. A stopped parallel chamber is
    // never counted as a second nameplate of simultaneous cracking duty.
    unit.capacityTph=Math.max(unit.capacityTph,node.nominalRate*node.setting*hour,unit.actualTph);
    for(const m of Object.keys(input))unit.feedQuality[m]=op?.inputQuality?.[M[m]] ?? inventoryQuality(node,M[m]);
    for(const [m,c] of rows(output)){
      add(unit.actualOutputs,m,c*actual);
      unit.outputQuality[m]=op?.outputQuality?.[M[m]] ?? inventoryQuality(node,M[m]);
    }
  }
  for(const unit of stages.values())remember(byGroup,group.id,unit);
  return [...stages.values()];
}

export function gamePlanningSnapshot(world){
  const {byNode,members}=groupsOf(world),groups=new Map(world.groups.map(g=>[g.id,g]));
  const installed={},byGroup=new Map(),units=[],inbound=new Map(),outbound=new Map(),transfers=[],sales=[],lots=[];
  const supply={},storage={},dispatch={};
  for(const g of world.groups)units.push(...readStages(world,g,members.get(g.id)??[],installed,byGroup));
  for(const e of world.edges){
    if(e.schematic)continue;
    const a=byNode.get(e.from),b=byNode.get(e.to);
    if(!a||!b)continue;
    for(const [j,i] of e.materials.entries()){
      const received=materialFlow(e,j,true),injected=materialFlow(e,j,false);
      const aKey=a.id+'/'+i,bKey=b.id+'/'+receivedMaterial(e,i);
      inbound.set(bKey,(inbound.get(bKey)??0)+received);
      // Avoid claiming a speculative spare rate on a connected line whose
      // per-grade meter is not available in a newly opened legacy save.
      const reserve=(!e.injectionRates && e.materials.length>1)?Math.max(injected,e.rate*hour):injected;
      outbound.set(aKey,(outbound.get(aKey)??0)+reserve);
      if(!e.groupId && received>EPS)transfers.push({from:a.groupId,to:b.groupId,material:keys[i],inputMaterial:keys[receivedMaterial(e,i)],acceptedTph:received,tph:injected,sample:inventoryQuality(e,i)});
    }
  }
  const owners=new Map();
  for(const n of world.nodes){
    const g=groups.get(n.groupId);
    if(!g || g.qualitative || !isNodeOnline(world,n))continue;
    if(n.process==='source')add(supply,keys[n.outputs[0]],n.rate*hour);
    if(n.process==='sale'&&n.inputs.length===1){
      const m=keys[n.inputs[0]];
      add(dispatch,m,Math.max(0,n.nominalRate*n.setting-n.rate)*hour);
      addLot(sales,g.id,m,n.rate*hour,inventoryQuality(n,n.inputs[0]));
    }
    if(n.process==='transfer' && (/(tank|sphere|silo)/i.test(n.equipmentType)) && n.inputs.length===1){
      const m=keys[n.inputs[0]];
      const fill=Array.from(n.stock).reduce((sum,v)=>sum+v,0);
      const target=storage[m]??={freeTonnes:0,intakeTph:0};
      target.freeTonnes+=Math.max(0,n.capacity-fill);target.intakeTph+=Math.max(0,n.nominalRate*n.setting*hour-(inbound.get(n.id+'/'+n.inputs[0])??0));
    }
    const stages=byGroup.get(g.id)??[];
    for(const i of portMaterials(n,'outputs')??[]){
      const m=keys[i],key=n.id+'/'+i;
      const emitting=stages.filter(s=>Object.hasOwn(s.actualOutputs,m));
      for(const s of emitting)s.exportable.add(m);
      const free=Math.max(0,(inbound.get(key)??0)+measuredUse(n,i,'outputs')-measuredUse(n,i,'inputs')-(outbound.get(key)??0));
      if(free<=EPS)continue;
      // A measured increase of on-site stock is a surplus at this instant.
      // Tonnes sitting in a tank are never presented as sustainable t/h.
      const quality=inventoryQuality(n,i);
      const total=emitting.reduce((s,u)=>s+u.actualOutputs[m],0);
      if(!total)addLot(lots,g.id,m,free,quality);
      for(const u of emitting)if(total>EPS){
        const attributed=free*u.actualOutputs[m]/total;
        add(u.outputSurplus,m,attributed);addLot(lots,u.id,m,attributed,quality);u.outputQuality[m]=quality;
      }
    }

  }
  const quality=accumulateLots(lots),surplus=Object.fromEntries(rows(quality).map(([m,s])=>[m,s.tph]));
  // Technical receipts into a tank or an interchange belong to the receiving
  // group, even when it has no chemical process object in the planner.
  const routed=[];
  for(const u of units)owners.set(u.id,u.groupId);
  for(const flow of transfers){
    const from=(byGroup.get(flow.from)??[]).filter(u=>u.exportable.has(flow.material));
    const to=(byGroup.get(flow.to)??[]).filter(u=>Object.hasOwn(u.feedQuality,flow.inputMaterial));
    if(from.length===1 && to.length===1)routed.push({...flow,from:from[0].id,to:to[0].id});
  }
  const state={units,supply,surplus,quality,lots,storage,dispatch,transfers:routed};
  return {state,owners,groups,members,byNode,byGroup,installed,sales,transfers,lots};
}

function installedBasis(raw,mode,qualities){
  if(!raw.key || !raw.type || raw.type.startsWith('card:'))return null;
  try{
    const c=calculateGameProcess(raw.type,raw.key,qualities,mode);
    if(!c)return null;
    return {inputs:Object.fromEntries(c.inputs.map(([i,x])=>[keys[i],makeStream(keys[i],x,qualities[keys[i]])])),
      outputs:Object.fromEntries(c.outputs.map(([i,x])=>[keys[i],makeStream(keys[i],x,c.outputQuality[i])])),
      duty:c.energy};
  }catch(error){
    if(!(error instanceof RangeError)||!error.message.includes('баланс физически несовместим'))throw error;
    return {inputs:{},outputs:{},duty:{},issues:[{side:'input',reason:error.message}]};
  }
}
function buildChoice(world,type,title,reason,origin,material=null){
  const template=GROUP_TYPES[type];
  if(!template||template.cost>availableFunds(world))return null;
  return {title,reason,origin,material,action:{kind:'build',type},cost:template.cost};
}
function marketDetail(snapshot,material,owner){
  const lots=snapshot.lots.filter(l=>l.stream.material===material && (!owner||l.id===owner));
  const channels=new Map();
  for(const {stream} of lots){
    const quote=quoteSale(material,stream),key=quote.channel;
    channels.set(key,(channels.get(key)??0)+stream.tph);
  }
  return [...channels].map(([label,rate])=>label+' — '+tph(rate)).join('. ');
}
function observedSource(snapshot,group,material){
  const local=(snapshot.members.get(group)??[]).some(n=>portMaterials(n,'inputs').includes(M[material]));
  return local && snapshot.transfers.some(f=>f.to===group && f.inputMaterial===material);
}
function pendingSupply(world,snapshot,material,target){
  const i=M[material];
  for(const g of world.groups){
    const members=snapshot.members.get(g.id)??[];
    if(!members.some(n=>n.process==='source' && n.outputs.includes(i) && isNodeOnline(world,n) && n.setting>0))continue;
    for(const n of members){
      if(!portMaterials(n,'outputs')?.includes(i) || !isNodeOnline(world,n) || !n.setting)continue;
      const assigned=world.edges.filter(e=>!e.groupId && e.from===n.id && e.materials?.includes(i));
      if(!assigned.length || target && assigned.some(e=>snapshot.byNode.get(e.to)?.groupId===target))return true;
    }
  }
  return false;
}
function existingOfftake(world,snapshot,focus,material){
  const origins=snapshot.lots.filter(l=>l.stream.material===material && (!focus||l.id===focus)).map(l=>snapshot.owners.get(l.id)??l.id);
  const reachable=new Set(origins),queue=[...reachable];
  for(let j=0;j<queue.length;j++){
    for(const f of snapshot.transfers){
      if(f.from!==queue[j]||f.material!==material||reachable.has(f.to))continue;
      queue.push(f.to);reachable.add(f.to);
    }
  }
  for(const id of reachable){
    const sinks=(snapshot.members.get(id)??[]).filter(n=>(n.process==='sink'||n.process==='sale')&&n.inputs.includes(M[material])&&isNodeOnline(world,n));
    const headroom=sinks.reduce((sum,n)=>sum+Math.max(0,n.nominalRate*n.setting-n.rate)*hour,0);
    if(headroom>.01)return {id,label:snapshot.groups.get(id).label,headroom};
  }
  return null;
}
function rowForPlan(world,snapshot,rec){
  const {kind,material,processId}=rec;
  const target=snapshot.owners.get(rec.targetUnitId),supplier=snapshot.owners.get(rec.supplierUnitId);
  const title=(prefix,key=material)=>prefix+' · '+(MATERIALS[M[key]]??key);
  if(kind==='mode' && target){
    // Changing a compound group's operating regime affects other live stages
    // as well. A single-stage proposal cannot predict their joint result.
    if(snapshot.byGroup.get(target)?.length!==1)return null;
    return {title:'Изменить технологический режим',reason:rec.reason,origin:'Модель режима',action:{kind:'mode',groupId:target,mode:rec.mode}};
  }
  if(kind==='commission'||kind==='quality')return target?{title:snapshot.groups.get(target).label,reason:rec.reason,
    origin:'Состояние установки',action:{kind:'inspect',groupId:target}}:null;
  if(kind==='import'||kind==='supply'){
    if(target && !(snapshot.members.get(target)??[]).some(n=>portMaterials(n,'inputs').includes(M[material])))return null;
    // A nameplate deficit in a regulated, fed installation is not itself a
    // reason to purchase more feed. Show the real operating rate instead.
    if(target && observedSource(snapshot,target,material))return null;
  }
  if(kind==='import'&&rec.rateTph>EPS){
    if(pendingSupply(world,snapshot,material,target))return null;
    const label=target?snapshot.groups.get(target).label:null;
    return buildChoice(world,'import:'+material,title('Подвести сырьё'),(label?label+'. ':'')+
      'Для целевой загрузки требуется дополнительно '+tph(rec.required)+'. Один узел поставки сможет дать до '+tph(rec.rateTph)+'.','Внешняя поставка',material);
  }
  if(kind==='process'||kind==='supply'){
    if(supplier||!GROUP_TYPES[processId])return null;
    return buildChoice(world,processId,GROUP_TYPES[processId].label,rec.reason,'Расчёт переработки',material);
  }
  if(kind==='dispatch'||kind==='offsite'){
    if(!(rec.freeMaterialTph>.01))return null;
    const type='dispatch:'+material, isSale=GROUP_TYPES[type]?.units.some(n=>n.process==='sale');
    const quotes=isSale?marketDetail(snapshot,material,rec.targetUnitId):'Внешняя передача без выручки.';
    const outlet=existingOfftake(world,snapshot,rec.targetUnitId,material);
    if(outlet && outlet.headroom>=rec.freeMaterialTph)return {
      title:title('Проверить отвод'),reason:'В выводном оборудовании накапливается '+tph(rec.freeMaterialTph)+'. Действующий маршрут ведёт в «'+outlet.label+'». Резерв отгрузочных аппаратов — '+tph(outlet.headroom)+'. '+quotes,
      origin:'Измеренный поток',material,action:{kind:'inspect',groupId:outlet.id}
    };
    return buildChoice(world,type,title(isSale?'Отвод продукции':'Передать на обработку'),
      'На доступных выводах накапливается '+tph(rec.freeMaterialTph)+'. '+quotes,'Измеренный поток',material);
  }
  if(kind==='storage' && rec.freeMaterialTph>.01){
    // Only propose physical storage which accepts the grade at an external port.
    const type=['primaryStorage','intermediate','tank','finishedDieselPark'].find(t=>{
      const spec=GROUP_TYPES[t];
      return spec?.units.some(n=>spec.ports.inputs.includes(n.key) && n.inputs?.includes(M[material]));
    });
    if(!type || world.groups.some(g=>g.type===type))return null;
    return buildChoice(world,type,title('Буфер для продукта'),'Прирост '+tph(rec.freeMaterialTph)+'. За '+rec.hours+
      ' ч потребуется '+fmt.format(rec.capacityTonnes)+' т свободного места.','Измеренный поток',material);
  }
  return null;
}
function routeChoice(world,snapshot,plan,r,groupId){
  if(r.cost>availableFunds(world) || !connectionOptions(world,r.from.id,r.to.id,r.kind).includes(r.material))return null;
  const from=snapshot.groups.get(r.from.groupId),to=snapshot.groups.get(r.to.groupId);
  const paths=from.label+' / '+r.from.label+' → '+to.label+' / '+r.to.label+'.'+(r.inputMaterial!==r.material?' Приём в составе потока «'+MATERIALS[r.inputMaterial]+'».':'');
  const shared=world.edges.some(e=>plan.diversions.includes(e.id)&&e.from===r.from.id&&e.materials.includes(r.material));
  return {title:'Подключить · '+MATERIALS[r.material],
    reason:paths+' Оценка подачи '+tph(r.rate*hour)+'.'+(shared?' Потребуется отвести часть потока от действующей отгрузки.':''),
    origin:'Проект линии',cost:r.cost,material:keys[r.material],
    action:{kind:'connect',groupId:groupId??to.id,from:r.from.id,to:r.to.id,material:r.material,routeKind:r.kind}};
}
// This alternative deliberately uses throughput already sold. Offer it under
// a separate heading, preserving the existing allocations in the base state.
function salesAlternative(world,snapshot,options){
  if(!snapshot.sales.length)return null;
  const offered=snapshot.sales.map(({id,stream})=>({id,stream:makeStream(stream.material,stream.tph*(1-DISPATCH_RESERVE_SHARE),stream)}));
  const lots=[...snapshot.lots,...offered],quality=accumulateLots(lots);
  const alt={...snapshot.state,lots,quality,surplus:Object.fromEntries(rows(quality).map(([m,s])=>[m,s.tph]))};
  const offers=accumulateLots(offered);
  const alternatives=[];
  for(const rec of recommendNext(alt,options)){
    if(rec.kind!=='process' || GROUP_TYPES[rec.processId]?.cost>availableFunds(world))continue;
    const spec=gameProcessSpec(rec.processId);
    if(!spec || !offers[spec.primary] || rec.qualityIssues.length)continue;
    // Keep unavailable reagent make-up explicit. The output rate below is
    // conditional on constructing those metered terminals and piping them.
    const feed=spec.inputs,makeup={},sources={};
    let rate=spec.nominalTph;
    for(const [m,c] of rows(feed)){
      if(!(c>0))continue;
      const smallReagent=m!==spec.primary && c<.15 && GROUP_TYPES['import:'+m];
      if(!smallReagent)rate=Math.min(rate,(alt.surplus[m]??0)/c);
    }
    if(rate<spec.nominalTph*spec.modes.normal.minLoad || rate<.01)continue;
    for(const [m,c] of rows(feed)){
      const delta=Math.max(0,c*rate-(snapshot.state.surplus[m]??0));
      const diverted=Math.min(delta,offers[m]?.tph??0);
      if(diverted>.001)sources[m]=diverted;
      if(delta>diverted+.001)makeup[m]=delta-diverted;
    }
    if(!Object.keys(sources).length || Object.keys(makeup).length>2)continue;
    if(rows(makeup).some(([m,v])=>v>(GROUP_TYPES['import:'+m]?.nominalRate??0)*hour))continue;
    const missingCost=Object.keys(makeup).reduce((sum,m)=>sum+GROUP_TYPES['import:'+m].cost,0);
    if(GROUP_TYPES[rec.processId].cost+missingCost>availableFunds(world))continue;
    const diverted=Object.values(sources).reduce((a,b)=>a+b,0);
    alternatives.push({rec,sources,makeup,rate,diverted});
  }
  alternatives.sort((a,b)=>Object.keys(a.makeup).length-Object.keys(b.makeup).length ||
    b.diverted-a.diverted || a.rec.processId.localeCompare(b.rec.processId));
  const best=alternatives[0];
  if(!best)return null;
  const list=q=>rows(q).map(([m,v])=>MATERIALS[M[m]]+' — '+tph(v)).join(', ');
  const {rec,sources,makeup,rate}=best;
  return buildChoice(world,rec.processId,GROUP_TYPES[rec.processId].label,'Перенаправить из текущей отгрузки '+list(sources)+'. '+
    (Object.keys(makeup).length?'Дополнительно подвести '+list(makeup)+'. ':'')+
    'При этих условиях подача основного сырья составит '+tph(rate)+'. Не менее 20% текущей отгрузки каждого сорта останется на продажу.','Вариант перераспределения',rec.material);

}
function currentDeliveries(snapshot,groupId){
  // Already committed flows provide a navigable endpoint when a working
  // train has no extra output to assign to a new line.
  const deliveries=snapshot.transfers.filter(f=>f.from===groupId&&f.to!==groupId&&f.acceptedTph>.01)
    .sort((a,b)=>b.acceptedTph-a.acceptedTph);
  return deliveries.map(f=>{
    const recipient=snapshot.groups.get(f.to),s=f.sample,grade=MATERIALS[M[f.material]];
    let reason='Получатель принимает '+tph(f.acceptedTph)+' действующей подачи.';
    if(['diesel','finishedDiesel','gasoline'].includes(f.material) && s){
      const o=quoteSale(f.material,s);
      reason+=' По пробе линии: '+o.channel+', '+fmt.format(s.sulfurWtPct*10000)+' мг/кг серы, '+money.format(o.pricePerTonne)+' ₽/т.';
    }
    return {title:grade+' → '+recipient.label,reason,origin:'Действующая подача',material:f.material,action:{kind:'inspect',groupId:recipient.id}};
  });
}

export function gameAdvice(world,groupId=null){
  const snapshot=gamePlanningSnapshot(world),{state,byGroup,groups}=snapshot;
  const group=groups.get(groupId),stages=byGroup.get(groupId)??[];
  if(groupId&&!group)return {rows:[],note:'Выбранная установка удалена.'};
  if(group?.qualitative)return {rows:[],note:'Для этого объекта не заданы количественные материальные потоки.'};
  if(group&&!effectiveGroupOnline(world,group))return {rows:[],note:'Установка остановлена. После ввода в работу обновите рекомендации.'};
  const options={installedProcesses:snapshot.installed,installedBasis,imports:capImports(state)};
  const advice=stages.length?stages.flatMap(u=>recommendAfter(state,u.id,options)):recommendNext(state,options);
  const plan=planProcessRoutes(world,group),items=[],seen=new Set();
  const take=row=>{
    if(!row)return;
    const a=row.action,key=[a.kind,a.type,a.groupId,a.from,a.to,a.material,a.mode].join('|');
    if(!seen.has(key)){seen.add(key);items.push(row);}
  };
  if(!state.units.length && (!Object.keys(state.surplus).length || (state.supply.crude??0)>0)){
    const first='card:1.01',spec=gameProcessSpec(first);
    take(buildChoice(world,first,GROUP_TYPES[first].label,'Для начала подготовки нефти подведите '+Object.keys(spec.inputs).map(m=>MATERIALS[M[m]]).join(', ')+'.','Первичная переработка'));
  }
  const lines=plan.routes.map(r=>routeChoice(world,snapshot,plan,r,groupId)).filter(Boolean);
  for(const r of lines.slice(0,group?3:2))take(r);
  if(group){
    const backup=planBackupFeeds(world,group).find(r=>r.cost<=availableFunds(world) && !lines.some(l=>l.action.to===r.to.id && l.action.material===r.material));
    if(backup){
      const supplier=snapshot.groups.get(backup.from.groupId);
      take({title:'Резервная подача · '+MATERIALS[backup.material],origin:'Надёжность снабжения',material:keys[backup.material],cost:backup.cost,
        reason:'При остановке основной подачи «'+supplier.label+'» сможет подать до '+tph(backup.rate*hour)+' на вход «'+backup.to.label+'».',
        action:{kind:'connect',groupId:group.id,from:backup.from.id,to:backup.to.id,material:backup.material,routeKind:backup.kind,receiptPriority:'surplus'}});
    }
  }
  const park=group && inspectProductPark(world,group.id,inventoryQuality);
  if(park && park.strategy==='separate' && park.blend.stream){
    take({title:'Дозировать две партии ДТ',origin:'Анализ запасов',
      reason:'Доступна смесь '+fmt.format(park.blend.a)+' т из РВС-А и '+fmt.format(park.blend.b)+' т из РВС-Б. Расчёт: '+
        fmt.format(park.blend.stream.sulfurWtPct*10000)+' мг/кг серы, ЦЧ '+fmt.format(park.blend.stream.cetane)+'. Выберите «Смешение до спецификации» в настройках парка.',
      material:park.grade,action:{kind:'inspect',groupId:group.id}});
  }
  if(snapshot.sales.length && (!group || stages.some(u=>[...u.exportable].some(m=>snapshot.sales.some(l=>l.stream.material===m))))) {
    const alternative=salesAlternative(world,snapshot,options);
    if(!group || alternative && stages.some(u=>Object.keys(gameProcessSpec(alternative.action.type).inputs).some(m=>u.exportable.has(m))))take(alternative);
  }

  for(const r of advice){
    if(items.length>=6)break;
    if(r.kind==='import'&&plan.routes.some(l=>l.inputMaterial===M[r.material]&&l.to.groupId===snapshot.owners.get(r.targetUnitId)))continue;
    // Sub-percent regulation ripples and conditional 0 t/h processes do not
    // warrant new construction unless the site has a measurable feed.
    if(r.kind==='process' && !(r.rateTph>.01) && !(r.startupCoverage>.1))continue;
    if((r.kind==='import'||r.kind==='supply') && !(r.rateTph>.01))continue;
    const converted=rowForPlan(world,snapshot,r);
    if(converted)take(converted);
  }
  if(group && !stages.length && !lines.length && world.groups.some(g=>g.id!==group.id)){
    // Informational advice for an infrastructure selection must remain local.
    for(let i=items.length-1;i>=0;i--)if(items[i].material!=null &&
      !(snapshot.members.get(group.id)??[]).some(n=>n.inputs.includes(M[items[i].material])||n.outputs.includes(M[items[i].material])||items[i].action.to===n.id))items.splice(i,1);
  }
  for(const r of lines.slice(group?3:2)){if(items.length>=6)break;take(r);}
  if(groupId)for(const r of currentDeliveries(snapshot,groupId)){if(items.length>=6)break;take(r);}
  const note=items.length?'Расходы приведены по последнему расчётному шагу. Варианты используют один и тот же доступный поток.':
    availableFunds(world)<=0?'Нет средств на доступные соединения и строительство.':'Сейчас доступных новых линий и обеспеченных вариантов строительства не найдено.';
  return {rows:items,note};
}

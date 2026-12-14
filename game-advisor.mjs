import {displayNumber} from './display-number.mjs';
import {formatDaily} from './capacity-units.mjs';
import {availableFunds} from './game-money.mjs';
import {receivedMaterial} from './feed-services.mjs';
import {GROUP_TYPES, connectionOptions, effectiveGroupOnline, getOperatingCase, inventoryQuality, isNodeOnline, portMaterials} from './engine.mjs';
import {M, MATERIALS} from './scenario-data.mjs';
import {calculateGameProcess,gameProcessSpec} from './game-process.mjs';
import {recommendNext,recommendAfter} from './model/planning.mjs';
import {makeStream,mixStreams,processAssay} from './model/quality.mjs';
import {quoteSale} from './game-market.mjs';
import {inspectProductPark} from './game-product-park.mjs';
import {availableRouteGroups,planProcessRoutes,planBackupFeeds} from './process-routing.mjs';
import {planHookup} from './hookup-plan.mjs';
import {planOutletRepair} from './game-outlet-repair.mjs';
import {constructionDuties,immediateRoute,initialChoices,missingFeeds,newProcesses} from './game-advisor-design.mjs';

const EPS=1e-6;
const hour=3600;
const keys=Object.keys(M).sort((a,b)=>M[a]-M[b]);
const fmt=displayNumber({maximumFractionDigits:2});
const money=displayNumber({maximumFractionDigits:0});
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
  if(rate>EPS)lots.push({id:group,stream:makeStream(material,rate,processAssay(quality)??{})});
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
        type:node.type,key:node.key,etherShare:node.etherShare,mode:group.operatingMode??'normal',capacityTph:0,actualTph:0,online:false,
        feedQuality:{},outputQuality:{},actualOutputs:{},outputSurplus:{},exportable:new Set()};
      stages.set(stageKey,unit);
    }
    unit.online=unit.online || on;unit.actualTph+=actual;
    // Alternating drums share one feed pump. A stopped parallel chamber is
    // never counted as a second nameplate of simultaneous cracking duty.
    unit.capacityTph=Math.max(unit.capacityTph,node.nominalRate*node.setting*hour,unit.actualTph);
    for(const m of Object.keys(input))unit.feedQuality[m]=processAssay(op?.inputQuality?.[M[m]] ?? inventoryQuality(node,M[m]));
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
        add(u.outputSurplus,m,attributed);addLot(lots,u.id,m,attributed,quality);u.outputQuality[m]=processAssay(quality);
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
    const c=calculateGameProcess(raw.type,raw.key,qualities,mode,{etherShare:raw.etherShare});
    if(!c)return null;
    return {inputs:Object.fromEntries(c.inputs.map(([i,x])=>[keys[i],makeStream(keys[i],x,qualities[keys[i]])])),
      outputs:Object.fromEntries(c.outputs.map(([i,x])=>[keys[i],makeStream(keys[i],x,c.outputQuality[i])])),
      duty:c.energy,maxLoadFraction:c.hydrotreating?.maxLoadFraction};
  }catch(error){
    if(!(error instanceof RangeError)||!error.message.includes('баланс физически несовместим'))throw error;
    return {inputs:{},outputs:{},duty:{},issues:[{side:'input',reason:error.message}]};
  }
}
function operationalChoice(snapshot,rec){
  const target=snapshot.owners.get(rec.targetUnitId);
  if(!target)return null;
  if(rec.kind==='mode'){
    // A single stage cannot predict a regime change for a coupled complex.
    if(snapshot.byGroup.get(target)?.length!==1)return null;
    return {title:'Изменить технологический режим',reason:rec.reason,origin:'Модель режима',action:{kind:'mode',groupId:target,mode:rec.mode}};
  }
  if(rec.kind==='quality')return {title:snapshot.groups.get(target).label,reason:rec.reason,
    origin:'Состояние установки',action:{kind:'inspect',groupId:target}};
  return null;
}
function routeChoice(world,snapshot,plan,r,groupId){
  if(r.cost>availableFunds(world) || !connectionOptions(world,r.from.id,r.to.id,r.kind).includes(r.material))return null;
  const from=snapshot.groups.get(r.from.groupId),to=snapshot.groups.get(r.to.groupId);
  const endpoint=(g,n)=>g.label+' ('+g.id+') / '+n.label+' ('+n.id+')';
  const paths=endpoint(from,r.from)+' → '+endpoint(to,r.to)+'.'+(r.inputMaterial!==r.material?' Приём в составе потока «'+MATERIALS[r.inputMaterial]+'».':'');
  const shared=world.edges.some(e=>plan.diversions.includes(e.id)&&e.from===r.from.id&&e.materials.includes(r.material));
  return {title:'Подключить · '+MATERIALS[r.material],
    reason:paths+' Оценка подачи '+formatDaily(r.rate*hour)+'.'+(shared?' Потребуется отвести часть потока от действующей отгрузки.':''),
    origin:'Проект линии',cost:r.cost,material:keys[r.material],
    action:{kind:'connect',groupId:groupId??to.id,from:r.from.id,to:r.to.id,material:r.material,routeKind:r.kind,planned:groupId?'unit':'site'}};
}
function currentDeliveries(snapshot,groupId,prices){
  // Already committed flows provide a navigable endpoint when a working
  // train has no extra output to assign to a new line.
  const deliveries=snapshot.transfers.filter(f=>f.from===groupId&&f.to!==groupId&&f.acceptedTph>.01)
    .sort((a,b)=>b.acceptedTph-a.acceptedTph);
  return deliveries.map(f=>{
    const recipient=snapshot.groups.get(f.to),s=f.sample,grade=MATERIALS[M[f.material]];
    let reason='Получатель принимает '+formatDaily(f.acceptedTph)+' действующей подачи.';
    if(['diesel','finishedDiesel','gasoline'].includes(f.material) && s){
      const o=quoteSale(f.material,s,prices);
      reason+=' По пробе линии: '+o.channel+', '+fmt.format(s.sulfurWtPct*10000)+' мг/кг серы, '+money.format(o.pricePerTonne)+' ₽/т.';
    }
    return {title:grade+' → '+recipient.label,reason,origin:'Действующая подача',material:f.material,action:{kind:'inspect',groupId:recipient.id}};
  });
}

function repairChoice(world,group,plan){
  const repair=planOutletRepair(world,group);
  if(repair.status!=='ready'||!repair.issues.length)return null;
  // Connect the installed equipment first. A new receiving station may no
  // longer be necessary when those lines have been commissioned.
  if(repair.issues.some(p=>plan.routes.some(r=>r.from.id===p.nodeId&&r.material===p.material)))return null;
  const grades=[...new Set(repair.issues.map(p=>MATERIALS[p.material]))];
  return {title:'Обеспечить отвод продукции',origin:'Отгрузка и обработка',cost:repair.cost,
    reason:grades.join(', ')+'. Новых узлов — '+repair.builds.length+', линий — '+repair.routes.length+'.',
    action:{kind:'repair',groupId:group?.id??null}};
}
export function gameAdvice(world,groupId=null,measurements=world){
  const group=world.groups.find(g=>g.id===groupId);
  if(groupId&&!group)return {rows:[],note:'Выбранная установка удалена.'};
  if(group?.qualitative)return {rows:[],note:'Для этого объекта не заданы количественные материальные потоки.'};
  if(group&&!availableRouteGroups(world).has(group.id))return {rows:[],note:'Установка остановлена. Проверьте оборудование и снабжение, затем обновите рекомендации.'};
  if(measurements!==world && (measurements.groups.length!==world.groups.length ||
    world.groups.some((g,i)=>measurements.groups[i].id!==g.id) || measurements.edges.length!==world.edges.length))measurements=world;
  const items=[],seen=new Set();
  const take=row=>{
    if(!row||items.length>=6)return;
    const a=row.action,key=[a.kind,a.type,a.groupId,a.from,a.to,a.material,a.mode].join('|');
    if(!seen.has(key)){seen.add(key);items.push(row);}
  };
  if(!world.groups.length){
    for(const r of initialChoices(world))take(r);
  }else{
    // Use measurements for operating and quality checks only. All changes to
    // the topology are proposed against the actual editable design.
    const snapshot=gamePlanningSnapshot(measurements),{state,byGroup}=snapshot;
    const plan=planProcessRoutes(world,group),duties=constructionDuties(world,plan);
    const lines=plan.routes.filter(r=>immediateRoute(duties,r))
      .map(r=>routeChoice(world,snapshot,plan,r,groupId)).filter(Boolean);
    for(const r of lines.slice(0,3))take(r);
    for(const r of missingFeeds(world,group,duties)){
      if(r?.action.type==='import:distillate'&&world.groups.some(g=>g.type==='card:2.05'&&(!group||group.id===g.id))){
        // Reassigning part of an established feed needs an explicit plan
        // with the affected unit shown before the user confirms.
        const preview=planHookup(world,groupId);
        const split=preview.routes.find(l=>l.priority==='metered');
        if(split&&!preview.builds.some(b=>b.type===r.action.type)){
          take({title:'Разделить подачу дистиллятов',origin:'Мастер обвязки',reason:split.reason,
            action:{kind:'hookup',groupId}});
          continue;
        }
      }
      take(r);
    }
    if(items.length<6)take(repairChoice(world,group,plan));
    if(items.length<6){
      const stages=byGroup.get(groupId)??[];
      if(group?stages.length:state.units.length){
        const options={installedProcesses:snapshot.installed,installedBasis,operatingOnly:true};
        const suggestions=group?stages.flatMap(u=>recommendAfter(state,u.id,options)):recommendNext(state,options);
        for(const rec of suggestions)take(operationalChoice(snapshot,rec));
      }
    }
    const park=group && inspectProductPark(measurements,group.id,inventoryQuality);
    if(park && park.strategy==='separate' && park.blend.stream){
      take({title:'Дозировать две партии ДТ',origin:'Анализ запасов',
        reason:'Доступна смесь '+fmt.format(park.blend.a)+' т из РВС-А и '+fmt.format(park.blend.b)+' т из РВС-Б. В смеси '+
          fmt.format(park.blend.stream.sulfurWtPct*10000)+' мг/кг серы, ЦЧ '+fmt.format(park.blend.stream.cetane)+'. Выберите «Смешение до спецификации» в настройках парка.',
        material:park.grade,action:{kind:'inspect',groupId:group.id}});
    }
    if(group && items.length<6){
      const backup=planBackupFeeds(world,group).find(r=>r.cost<=availableFunds(world) &&
        !plan.routes.some(l=>l.to.id===r.to.id && l.inputMaterial===r.inputMaterial));
      if(backup){
        const supplier=snapshot.groups.get(backup.from.groupId);
        take({title:'Резервная подача · '+MATERIALS[backup.material],origin:'Надёжность снабжения',material:keys[backup.material],cost:backup.cost,
          reason:'При остановке основной подачи «'+supplier.label+'» сможет подать до '+formatDaily(backup.rate*hour)+' на вход «'+backup.to.label+'».',
          action:{kind:'connect',groupId:group.id,from:backup.from.id,to:backup.to.id,material:backup.material,routeKind:backup.kind,receiptPriority:'surplus',planned:'backup'}});
      }
    }
    for(const r of lines.slice(3))take(r);
    if(items.length<6)for(const r of newProcesses(world,group,duties))take(r);
    if(groupId)for(const r of currentDeliveries(snapshot,groupId,world.prices))take(r);
  }
  const note=items.length?'Подключения учитывают занятые линии. Варианты строительства могут использовать одно и то же сырьё. Стоимость блока указана без внешних трубопроводов.':
    availableFunds(world)<=0?'Нет средств на доступные соединения и строительство.':'Сейчас доступных новых линий и обеспеченных вариантов строительства не найдено.';
  return {rows:items,note};
}

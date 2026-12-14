// Construction is sized against continuous duties at real external ports.
// Finite tank stocks may justify a transfer but cannot feed a new train
// throughout the year. A planned connection takes priority over a purchase.
import {constructionCost} from './construction.mjs';
import {permitsSupply} from './routing-policy.mjs';
import {GROUP_TYPES,buildGroup,createEmptyWorld,inventoryQuality,portMaterials} from './engine.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {processes} from './model/catalog.mjs';
import {mixStreams,processAssay} from './model/quality.mjs';
import {gameProcessSpec,calculateGameProcess,gameMaterialKey} from './game-process.mjs';
import {rekeyAssay,supplyQuality} from './game-transport.mjs';
import {availableFunds} from './game-money.mjs';
import {quoteProcessSize} from './game-sizing.mjs';
import {formatPlantCapacity} from './gas-capacity.mjs';
import {formatCapacity,formatDaily} from './capacity-units.mjs';
import {receivedMaterial,intakeMaterial} from './feed-services.mjs';
import {currentPortDuties,planProcessRoutes,DISPATCH_RESERVE_SHARE} from './process-routing.mjs';

const EPS=1e-6,HOUR=3600;
const makeup=new Set(['water','demulsifier','steam','dieselAdditive','hydrogen','air','acidMakeup',
  'methanol','deminWater','leanAmine','catalystMakeup','coalCatalyst','caustic']);
const scope=(node,group)=>!group||node.groupId===group.id;
const sum=values=>values.reduce((a,b)=>a+b,0);
const portKey=(node,m)=>node.id+'|'+m;
const keyOf=p=>portKey(p.node,p.material);
const index=ports=>new Map(ports.map(p=>[keyOf(p),p]));

export function constructionDuties(world,plan){
  const current=currentPortDuties(world);
  const future=plan.routes.length?currentPortDuties(world,plan):current;
  return {inputs:index(current.inlets),outputs:index(current.outlets),future};
}
export function immediateRoute(duties,r){
  const source=duties.outputs.get(portKey(r.from,r.material));
  const available=r.toRole==='process'?source?.reclaimable:source?.free;
  return available+EPS>=r.rate && duties.inputs.get(portKey(r.to,r.inputMaterial))?.free>EPS;
}

function feedTerminal(world,m,rate,targets){
  const material=gameMaterialKey(m),type='import:'+material,spec=GROUP_TYPES[type];
  if(!spec||!permitsSupply(world,m))return null;
  const size=quoteProcessSize(type,Math.max(.001,rate),world),cost=size?.cost??constructionCost(world,type);
  if(cost>availableFunds(world))return null;
  const capacity=size?.capacityTph??spec.nominalRate*HOUR;
  return {title:'Подвести сырьё · '+MATERIALS[m],origin:'Внешняя поставка',material,cost,
    reason:targets+'. Требуется '+formatDaily(rate)+'. Один узел поставки обеспечивает '+formatCapacity(capacity)+'.',
    action:{kind:'build',type,capacityTph:size?.capacityTph}};
}

export function initialChoices(world){
  const type='card:1.01',spec=processes[type],capacityTph=spec.nominalTph;
  const {cost}=quoteProcessSize(type,capacityTph,world);
  const start={title:spec.label,origin:'Первичная переработка',cost,action:{kind:'build',type,capacityTph},
    reason:'Подготовка нефти · '+formatCapacity(capacityTph)+'. Подведите '+Object.keys(spec.inputs).map(m=>MATERIALS[M[m]]).join(', ')+'.'};
  return [cost<=availableFunds(world)?start:null,...Object.entries(spec.inputs).map(([m,c])=>feedTerminal(world,M[m],capacityTph*c,spec.label))];
}

export function missingFeeds(world,group,duties){
  const requests=new Map(),connected=new Set(),checks=new Map();
  const sources=world.nodes.filter(n=>n.process==='source');
  const outputs=[...duties.outputs.values()];
  for(const e of world.edges)if(!e.groupId)for(const m of e.materials??[])
    connected.add(e.to+'|'+receivedMaterial(e,m));
  for(const p of duties.future.inlets){
    if(!scope(p.node,group)||p.role!=='process'||p.free<=EPS)continue;
    // Existing supply, including a compatible alternate grade or a stopped
    // supplier, is not a missing connection. Never buy a duplicate to cure
    // an isolated feed, transient startup, or internal control restriction.
    if(p.free+EPS<p.capacity)continue;
    const paused=sources.find(n=>n.groupId!==p.node.groupId && n.outputs.some(m=>
      intakeMaterial(p.node,m,portMaterials(p.node,'inputs'))===p.material &&
      !outputs.some(o=>o.node.groupId===n.groupId&&o.material===m&&o.rate>EPS)));
    if(paused){
      checks.set(paused.groupId,{title:'Проверить подачу · '+MATERIALS[paused.outputs[0]],origin:'Установленный источник',
        reason:'Установленный узел '+paused.groupId+' не обеспечивает подачу в '+p.node.groupId+'. Проверьте состояние и нагрузку оборудования.',
        action:{kind:'inspect',groupId:paused.groupId}});
      continue;
    }
    if(connected.has(keyOf(p)))continue;
    if(!requests.has(p.material))requests.set(p.material,{rate:0,targets:new Set()});
    const request=requests.get(p.material);
    request.rate+=p.free*HOUR;
    request.targets.add((GROUP_TYPES[p.node.type]?.label??p.node.label)+' ('+p.node.groupId+')');
  }
  const builds=[...requests].map(([m,r])=>feedTerminal(world,m,r.rate,[...r.targets].join(', ')));
  return [...checks.values(),...builds];
}

// Trial placement uses fresh arrays and cash ledger. It never mutates an
// installed unit, spends funds, adds pipes or consumes real project IDs.
function trialRoutes(world,type,capacityTph){
  const trial=Object.assign(createEmptyWorld(),{engineeringMode:world.engineeringMode,capitalFx:world.capitalFx,cash:1e16,nextId:world.nextId,reference:world.reference,
    groups:[...world.groups],nodes:[...world.nodes],edges:[...world.edges],serviceDependencies:world.serviceDependencies});
  const x=world.groups.reduce((prev,g)=>Math.max(prev,g.x+g.width/2),0)+GROUP_TYPES[type].width/2+100;
  const added=buildGroup(trial,type,x,0,{capacityTph});
  return planProcessRoutes(trial,added).routes.filter(r=>r.to.groupId===added.id);
}
function feedQualities(world,routes){
  const samples={};
  for(const r of routes){
    const i=r.material,m=r.inputMaterial,n=r.from;
    const source=!n.stock[i]&&r.fromRole==='import'&&world.nodes.find(v=>v.groupId===n.groupId&&v.process==='source'&&v.outputs.includes(i));
    const sample=source?supplyQuality(source):inventoryQuality(n,i);
    (samples[m]??=[]).push({...rekeyAssay(processAssay(sample),m),tph:r.rate*HOUR});
  }
  return Object.fromEntries(Object.entries(samples).map(([m,list])=>[m,list.length===1?list[0]:mixStreams(list)]));
}
function sizeFor(world,spec,available){
  let capacity=Math.min(available,spec.nominalTph);
  if(capacity<.001)return null;
  let size=quoteProcessSize(spec.id,capacity,world);
  // Avoid commissioning below the minimum load of the selected hardware.
  if(capacity+EPS<size.installedTph*spec.modes.normal.minLoad){
    capacity=size.installedTph/2;
    if(capacity>available || capacity<.001)return null;
    size=quoteProcessSize(spec.id,capacity,world);
  }
  return capacity+EPS>=size.installedTph*spec.modes.normal.minLoad?size:null;
}
function candidate(world,group,spec,ports,targets){
  const type=spec.id,primary=M[spec.primary],inputKeys=Object.keys(spec.inputs).map(m=>M[m]);
  const sources=ports.filter(p=>intakeMaterial({type},p.material,inputKeys)===primary);
  if(!sources.some(p=>scope(p.node,group)))return null;
  const primarySupply=sum(sources.map(p=>p.reclaimable))*HOUR/spec.inputs[spec.primary];
  let size=sizeFor(world,spec,primarySupply);
  if(targets&&size){
    // Size an on-site supplier to the missing duty, allowing for the minimum
    // process load. Several coproduct needs can be met by the same charge.
    const byGrade=new Map();
    for(const t of targets)byGrade.set(t.material,(byGrade.get(t.material)??0)+t.requiredTph);
    const request=Math.max(...Array.from(byGrade,([m,q])=>q/spec.outputs[gameMaterialKey(m)]));
    if(request>0&&request<size.capacityTph){
      const q=Math.max(.001,request);
      const minimum=quoteProcessSize(type,q,world).installedTph*spec.modes.normal.minLoad;
      size=sizeFor(world,spec,Math.min(size.capacityTph,Math.max(q,minimum)));
    }
  }
  if(!size||size.cost>availableFunds(world))return null;
  const {cost,capacityTph}=size;
  const routes=trialRoutes(world,type,capacityTph),incoming=routes.filter(r=>r.inputMaterial===primary);
  if(!incoming.some(r=>scope(r.from,group)))return null;
  const available=new Map(ports.map(p=>[keyOf(p),p]));
  const supply={},grades=new Set();
  let diverted=false;
  for(const r of routes){
    const p=available.get(portKey(r.from,r.material));
    if(!p || r.rate>p.reclaimable+EPS)return null;
    if(r.rate>p.free+EPS)diverted=true;
    supply[r.inputMaterial]=(supply[r.inputMaterial]??0)+r.rate*HOUR;
    if(r.inputMaterial===primary)grades.add(MATERIALS[r.material]+' ('+r.from.groupId+')');
  }
  let run;
  try{run=calculateGameProcess(type,null,feedQualities(world,routes));}
  catch(error){if(error instanceof RangeError)return null;throw error;}
  const loading=Math.min(1,run.hydrotreating?.maxLoadFraction??1);
  const missing=[];
  let extraCost=sum(routes.map(r=>r.cost));
  for(const [m,c] of run.inputs){
    const shortfall=capacityTph*loading*c-(supply[m]??0);
    if(shortfall<=EPS)continue;
    // A scarce co-product in a blend is not an available feed. A make-up
    // chemical may be proposed only if an actual terminal can cover it.
    const terminalType='import:'+gameMaterialKey(m),terminal=GROUP_TYPES[terminalType];
    if(!permitsSupply(world,m)||m===primary||!makeup.has(gameMaterialKey(m))||!terminal||shortfall>terminal.nominalRate*HOUR+EPS)return null;
    missing.push(MATERIALS[m]+' · '+formatDaily(shortfall));
    extraCost+=constructionCost(world,terminalType);
  }
  if(cost+extraCost>availableFunds(world))return null;
  const reserve=Math.round(DISPATCH_RESERVE_SHARE*100);
  const reason='Мощность · '+formatPlantCapacity(type,capacityTph)+'. '+(diverted?'Часть подачи из текущей отгрузки. Резерв отгрузки '+reserve+' %. ':'')+
    'Сырьё · '+[...grades].join(', ')+'.'+(loading<1?' По составу сырья подача ограничена до '+formatDaily(capacityTph*loading)+'.':'')+
    (missing.length?' Дополнительно подвести '+missing.join(', ')+'.':'');
  return {title:GROUP_TYPES[type].label,material:spec.primary,origin:diverted?'Вариант перераспределения':'Расчёт переработки',
    cost,reason,action:{kind:'build',type,capacityTph},missing:missing.length,
    sourceMaterial:incoming.find(r=>scope(r.from,group)).material};
}

export function newProcesses(world,group,duties,eligible=null){
  const present=new Set(world.groups.map(g=>g.type));
  for(const n of world.nodes)if(n.recipe)present.add(gameProcessSpec(n.type,n.key)?.id);
  const steady=currentPortDuties(world,null,{includeInventory:false});
  const reserved=index(duties.future.outlets);
  const ports=steady.outlets.map(p=>({...p,reclaimable:Math.min(p.reclaimable,reserved.get(keyOf(p))?.reclaimable??0)}))
    .filter(p=>p.reclaimable>EPS);
  if(!ports.some(p=>scope(p.node,group)))return [];
  return Object.values(processes).filter(spec=>GROUP_TYPES[spec.id]&&!present.has(spec.id)&&(!eligible||eligible.has(spec.id)))
    .map(spec=>candidate(world,group,spec,ports,eligible?.get(spec.id))).filter(Boolean)
    .sort((a,b)=>a.missing-b.missing||b.action.capacityTph-a.action.capacityTph||a.action.type.localeCompare(b.action.type));
}

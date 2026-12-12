// A header is dedicated to one registered material service for its whole life.
import {M,MATERIALS,MATERIAL_PHASES} from './scenario-data.mjs';
import {receivedMaterial} from './feed-services.mjs';
import {inventoryQuality} from './game-transport.mjs';

const services={
  gas:{label:'Газовый коллектор',receipt:'Приёмная гребёнка',chamber:'Газосборная камера',dispatch:'Распределительная гребёнка',shape:'vessel',tph:450,cost:280000},
  liquid:{label:'Жидкостный коллектор',receipt:'Приёмная гребёнка',chamber:'Камера смешения',dispatch:'Распределительная гребёнка',shape:'mixer',tph:650,cost:250000},
  heavy:{label:'Обогреваемый коллектор',receipt:'Обогреваемая приёмная гребёнка',chamber:'Обогреваемая камера смешения',dispatch:'Обогреваемая распределительная гребёнка',shape:'heatedTank',tph:350,cost:320000},
  solid:{label:'Узел пересыпки',receipt:'Приёмные конвейеры',chamber:'Усреднительный бункер',dispatch:'Распределитель материала',shape:'cokeSilo',tph:180,cost:270000},
};
const pressurized=new Set(['lpg','propane','iButane','nButane','c3OlefinCut','c4OlefinCut','c4Raffinate']);
export const headerGroups={};
export const headerOptions=[];
for(const [key,material] of Object.entries(M)){
  const phase=MATERIAL_PHASES[material],s=services[phase],rate=(key==='hydrogen'?40:s.tph)/3600;
  const type='header:'+key,label=MATERIALS[material],name=pressurized.has(key)?'Напорный жидкостный коллектор':s.label;
  const stage=(key,label,equipmentType,x,residence,holdSeconds)=>({key,label,equipmentType,x,y:0,
    inputs:[material],outputs:[material],process:'transfer',residence,capacity:rate*holdSeconds});
  const link=(from,to)=>({from,to,kind:phase,materials:[material],throughput:rate,label});
  const dry=phase==='solid';
  headerGroups[type]={label:name+' · '+label,reference:'Сбор и распределение одного сорта',header:true,headerMaterial:material,
    nominalRate:rate,cost:s.cost,width:500,height:195,
    units:[stage('receipt',s.receipt,dry?'conveyor':'meter',-150,1,7),
      stage('chamber',s.chamber,s.shape,0,dry?12:4,dry?80:24),
      stage('dispatch',s.dispatch,dry?'conveyor':'meter',150,1,7)],
    links:[link('receipt','chamber'),link('chamber','dispatch')],ports:{inputs:['receipt'],outputs:['dispatch']}};
  headerOptions.push({type,material,label,phase,cost:s.cost,capacityTph:rate*3600});
}
headerOptions.sort((a,b)=>a.label.localeCompare(b.label,'ru'));

// Each dedicated source pipe has its own check direction and last-cell inventory.
// Allocate shared receiver room before visiting any of the competing pipes.
export function makeSharedReceivers(pipes,inletDuty){
  const candidates=new Map();
  for(const p of pipes){
    const {edge,dest,materials}=p;
    if(edge.groupId || materials.length!==1)continue;
    const m=receivedMaterial(edge,materials[0]),k=dest.id+'|'+m;
    if(!candidates.has(k))candidates.set(k,{dest,m,branches:[],grades:p.inventoryGrades,duty:inletDuty(dest,m),
      lanes:dest.receivingLots?[[],[]]:null});
    candidates.get(k).branches.push(edge);
  }
  return [...candidates.values()].filter(r=>r.dest.receivingLots?
    r.branches.length>1 && r.branches.some(e=>e.headerInletPriority==='surplus'):
    r.branches.length>1 || headerGroups[r.dest.type] && r.dest.key==='receipt');
}

function shareRoom(branches,room){
  let duty=0,standby=0;
  for(const e of branches){
    if(e.headerInletPriority==='surplus')standby+=e.receiptAllowance;
    else duty+=e.receiptAllowance;
  }
  const mainFactor=duty>0?Math.min(1,room/duty):0;
  const spareFactor=standby>0?Math.min(1,Math.max(0,room-duty)/standby):0;
  for(const e of branches)e.receiptAllowance*=e.headerInletPriority==='surplus'?spareFactor:mainFactor;
}

export function allocateReceipts(receivers,lotIndex){
  for(const {dest,m,branches,grades,lanes,duty:designDuty} of receivers){
    let occupied=0;
    for(const grade of grades)occupied+=dest.stock[grade];
    let room=Math.max(0,dest.capacity-occupied);
    const feedLimit=dest.feedLimits?.find(([grade])=>grade===m);
    if(feedLimit)room=Math.min(room,Math.max(0,feedLimit[1]-dest.stock[m]+(dest.finished?.[m]??0)));
    if(designDuty!=null)room=Math.min(room,designDuty*dest.setting);
    else if(dest.inputs.length===1)room=Math.min(room,dest.nominalRate*dest.setting);
    if(lanes)for(const lane of lanes)lane.length=0;
    for(const edge of branches){
      const last=edge.cells.length-1;
      const carried=edge.materials[0];
      edge.receiptAllowance=edge.cells[last][carried]*Math.min(1,edge.cells.length/edge.transit);
      if(lanes && edge.receiptAllowance>0)lanes[lotIndex(edge,carried,last)].push(edge);
    }
    // A blocked industrial pocket must not consume the admission allowance
    // of an available road-diesel pocket. Actual parcels stay in their lines.
    if(lanes)for(let k=0;k<lanes.length;k++)shareRoom(lanes[k],Math.max(0,dest.capacity/2-dest.receivingLots[k].mass));
    shareRoom(branches,room);
  }
}

export function updateHeaderPriority(world,groupId,edgeId,priority){
  const group=world.groups.find(g=>g.id===groupId),spec=headerGroups[group?.type];
  const edge=world.edges.find(e=>e.id===edgeId && !e.groupId);
  if(!spec||!edge||!['normal','surplus'].includes(priority))throw new Error('Неизвестный отвод или приоритет коллектора.');
  const node=world.nodes.find(n=>n.groupId===groupId && ((n.key==='receipt' && n.id===edge.to)||(n.key==='dispatch' && n.id===edge.from)));
  if(!node)throw new Error('Линия не подключена к этому коллектору.');
  if(node.key==='receipt')edge.headerInletPriority=priority;
  else edge.priority=priority;
  return priority;
}

export function inspectHeader(world,groupOrId){
  const group=typeof groupOrId==='string'?world.groups.find(g=>g.id===groupOrId):groupOrId;
  const spec=headerGroups[group?.type];
  if(!spec)return null;
  const material=spec.headerMaterial,local=world.nodes.filter(n=>n.groupId===group.id);
  const chamber=local.find(n=>n.key==='chamber'),receipt=local.find(n=>n.key==='receipt'),dispatch=local.find(n=>n.key==='dispatch');
  const inputs=[],outputs=[];
  for(const e of world.edges){
    if(e.groupId || e.schematic)continue;
    const incoming=e.to===receipt?.id;
    if(!incoming && e.from!==dispatch?.id)continue;
    const peer=world.nodes.find(n=>n.id===(incoming?e.from:e.to));
    if(!peer)continue;
    const peerGroup=world.groups.find(g=>g.id===peer.groupId);
    const grades=e.materials.filter(i=>(incoming?receivedMaterial(e,i):i)===material);
    const online=group.online!==false && peerGroup?.online!==false && peer.online!==false && (incoming?receipt:dispatch).online!==false;
    const rates=incoming?e.deliveryRates:e.injectionRates;
    const rate=grades.reduce((sum,m)=>sum+(rates?.[e.materials.indexOf(m)]??0),0);
    (incoming?inputs:outputs).push({id:e.id,groupId:peer.groupId,nodeId:peer.id,label:(peerGroup?peerGroup.label+' ('+peerGroup.id+') · ':'')+peer.label+' ('+peer.id+')',
      rateTph:online?rate*3600:0,capacityTph:e.throughput*3600,tonnes:e.cells.reduce((s,c)=>s+grades.reduce((q,m)=>q+c[m],0),0),online,
      priority:(incoming?e.headerInletPriority:e.priority)==='surplus'?'surplus':'normal'});
  }
  const lines=world.edges.filter(e=>e.groupId===group.id && !e.schematic);
  const stockTonnes=local.reduce((s,n)=>s+n.stock[material],0)+lines.reduce((s,e)=>s+e.cells.reduce((v,c)=>v+c[material],0),0);
  const capacityTonnes=local.reduce((s,n)=>s+n.capacity,0)+lines.reduce((s,e)=>s+e.cellCapacity*e.cells.length,0);
  return {material,phase:MATERIAL_PHASES[material],capacityTph:spec.nominalRate*3600,stockTonnes,capacityTonnes,
    fillPercent:capacityTonnes?100*stockTonnes/capacityTonnes:0,
    quality:chamber?.stock[material]>0?inventoryQuality(chamber,material):null,
    inletTph:inputs.reduce((s,l)=>s+l.rateTph,0),outletTph:outputs.reduce((s,l)=>s+l.rateTph,0),inputs,outputs};
}

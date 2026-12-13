// A park is a constraint on the drawing only. Its members retain their own
// tags, boundary ports, controls, inventories and equipment histories.
import {arrangeBlocks,layoutCandidates} from './auto-layout.mjs';

const zones={
  receipt:['Приём и хранение сырья','Сырьё','#58e1d4'],
  buffer:['Промежуточный парк','Промпарк','#6bcbff'],
  product:['Товарный парк','Товары','#8ae3af'],
  shipment:['Парк отгрузки','Отгрузка','#ffc378'],
  gas:['Производство и подача газов','Газы','#55f1d7'],
  water:['Водоподготовка и охлаждение','Вода','#63b6ff'],
  energy:['Топливо, пар и энергия','Энергия','#ffad70'],
  effluent:['Водоотведение и очистка','Стоки','#84bbc9'],
  recovery:['Газоочистка, сера и утилизация','Очистка','#d4a9fa'],
  supply:['Общезаводские сети','Сети','#c097ff'],
  lab:['Контроль качества','Анализы','#8cc3ff'],
  services:['Общеплощадочные службы','Службы','#90b2cd'],
};

const groupKinds={
  source:'receipt',intermediate:'buffer',primaryStorage:'buffer',tank:'product',
  finishedDieselPark:'product',market:'shipment',primaryRail:'shipment',
  utility:'supply',psa:'gas',waterSupply:'water',wastewater:'effluent',hydrogenSupply:'gas',offsites:'recovery',
  'card:2.09':'gas','card:2.10':'recovery','card:2.11':'effluent','card:2.12':'recovery',
  'card:5.04':'gas','card:5.05':'energy','card:5.06':'energy','card:5.10':'gas',
  'card:6.07':'gas','card:6.08':'recovery'
};
const networks={
  hydrogen:'gas',oxygen:'gas',nitrogen:'gas',air:'gas',richGas:'gas',syngas:'gas',
  steam:'energy',hpSteam:'energy',steamCondensate:'energy',fuelGas:'energy',methane:'energy',
  water:'water',deminWater:'water',brine:'effluent',sourWater:'effluent',chlorideWastewater:'effluent',
  reactionWater:'effluent',saltConcentrate:'effluent',sludge:'effluent',
  acidGas:'recovery',sourGas:'recovery',stripperAcidGas:'recovery',flueGas:'recovery',
  richAmine:'recovery',leanAmine:'recovery'
};
function facility(g) {
  // A reference train may have its own process passport and still be a
  // service plant. Persist the role with the group across project reloads.
  if(Object.hasOwn(zones,g.offsiteZone))return g.offsiteZone;
  const code=g.offsiteId;
  if(code){
    if(/^P0[12]$/.test(code))return 'receipt';
    if(/^P0[349]$/.test(code))return 'buffer';
    if(/^L0[123]$/.test(code))return 'supply';
    return ({W:'water',D:'effluent',T:'energy',E:'energy',G:'gas',S:'recovery',P:'product',
      L:'shipment',Q:'lab'})[code[0]]??'services';
  }
  const type=g.type??'';
  if(Object.hasOwn(groupKinds,type))return groupKinds[type];
  const [family,key]=type.split(':');
  if(family==='card'&&Object.hasOwn(groupKinds,'card:'+key))return groupKinds['card:'+key];
  if(family==='dispatch')return 'shipment';
  if(family==='import'||family==='header'){
    if(Object.hasOwn(networks,key))return networks[key];
    return family==='import'?'receipt':'supply';
  }
  return null;
}

// Dispatch of waste is a sink, not an extra commercial train. A multipurpose
// primary fraction park is intermediate if it supplies a secondary process.
export function offsiteAssignments(world){
  const result=new Map(),primary=new Set(),storage=new Set(),owner=new Map();
  for(const g of world.groups??[]){
    const zone=facility(g);
    if(zone)result.set(g.id,zone);
    if(g.type==='primaryStorage')primary.add(g.id);
  }
  for(const n of world.nodes){
    owner.set(n.id,n.groupId??n.id);
    if(!n.groupId){
      if(n.type==='tank'){result.set(n.id,'buffer');storage.add(n.id);}
      else if(n.type==='source'||n.type==='market')result.set(n.id,groupKinds[n.type]);
    }
    if(n.type?.startsWith('dispatch:') && n.process==='sink'){
      const key=n.type.split(':')[1];
      result.set(n.groupId,networks[key]??'recovery');
    }
  }
  const customers=new Map();
  for(const e of world.edges){
    const a=owner.get(e.from),b=owner.get(e.to);
    if(a===b||(!storage.has(a)&&!primary.has(a)))continue;
    if(!customers.has(a))customers.set(a,new Set());
    customers.get(a).add(b);
  }
  for(const [id,targets] of customers)if([...targets].every(t=>result.get(t)==='shipment'))result.set(id,'product');
  return result;
}

export function canGroupOffsites(world) {
  return (world.groups?.length??0)+world.nodes.filter(n=>!n.groupId).length>1 && offsiteAssignments(world).size>0;
}

const inset=26,head=76;
function lots(world,owner){
  const boxes=new Map((world.groups??[]).map(g=>[g.id,g]));
  for(const n of world.nodes)if(owner?owner.get(n.id)===n.id:!n.groupId)boxes.set(n.id,{id:n.id,x:n.x,y:n.y-15,width:144,height:160});
  return boxes;
}
function overlap(a,b){
  return 2*Math.abs(a.x-b.x)<a.width+b.width && 2*Math.abs(a.y-b.y)<a.height+b.height;
}

// Recompute from real drawing coordinates on scene changes. A removed object
// disappears. A park is never drawn over an unrelated newly built installation.
export function offsiteFrames(world) {
  if(!Array.isArray(world.offsiteZones))return [];
  const boxes=lots(world),frames=[];
  for(const z of world.offsiteZones){
    if(!z||!Object.hasOwn(zones,z.kind)||!Array.isArray(z.members))continue;
    const ids=new Set(z.members.filter(id=>boxes.has(id)));
    if(!ids.size)continue;
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
    for(const id of ids) {
      const g=boxes.get(id);
      l=Math.min(l,g.x-g.width/2);r=Math.max(r,g.x+g.width/2);
      t=Math.min(t,g.y-g.height/2);b=Math.max(b,g.y+g.height/2);
    }
    const [label,shortLabel,color]=zones[z.kind];
    const group={x:(l+r)/2,y:(t+b+inset-head)/2,width:r-l+2*inset,height:b-t+head+inset};
    if([...boxes.values()].some(box=>!ids.has(box.id)&&overlap(box,group)))continue;
    frames.push({...group,kind:z.kind,label,shortLabel,color,ids,head});
  }
  return frames.filter(a=>!frames.some(b=>a!==b&&overlap(a,b)));
}

function zoneList(assignments) {
  const grouped=new Map();
  for(const [id,kind] of assignments){
    if(!grouped.has(kind))grouped.set(kind,[]);
    grouped.get(kind).push(id);
  }
  return Array.from(grouped,([kind,members])=>({kind,members:members.sort()})).sort((a,b)=>a.kind.localeCompare(b.kind));
}

// Pack rows into parallel lanes. Sort connected tanks/terminals by the height
// of the actual nozzles they serve, to avoid crossings between product lanes.
function park(kind,items,anchor,tall){
  const contents=items.slice().sort((a,b)=>anchor(a)-anchor(b)||a.id.localeCompare(b.id));
  const area=items.reduce((n,b)=>n+(b.width+60)*(b.height+50),0);
  const limit=Math.sqrt(area*(tall?2.4:1.1));
  const columns=[];
  let c;
  for(const b of contents){
    if(!c||c.height+50+b.height>limit){
      c={parts:[],width:0,height:0};columns.push(c);
    }
    c.parts.push(b);c.width=Math.max(c.width,b.width);
    c.height+=b.height+(c.parts.length>1?50:0);
  }
  const width=columns.reduce((n,c)=>n+c.width+60,-60),height=Math.max(...columns.map(c=>c.height));
  const offsets=new Map();
  let x=-width/2;
  for(const column of columns){
    let y=(-column.height+head-inset)/2;
    for(const box of column.parts) {
      offsets.set(box.id,{x:x+column.width/2,y:y+box.height/2});
      y+=box.height+50;
    }
    x+=column.width+60;
  }
  return {id:'@'+kind,width:width+2*inset,height:height+head+inset,offsets};
}

function groupedPlan(world,seed,zones,owner,variant){
  const boxes=lots(seed,owner),points=new Map(seed.nodes.map(n=>[n.id,n]));
  const related=new Map(),links=[];
  function attach(id,y) {
    if(!related.has(id))related.set(id,[]);
    related.get(id).push(y);
  }
  for(const e of world.edges){
    const a=owner.get(e.from),b=owner.get(e.to);
    if(!a||!b||a===b)continue;
    attach(a,points.get(e.to).y);attach(b,points.get(e.from).y);links.push([a,b]);
  }
  for(const {serviceId:a,dependentId:b} of world.serviceDependencies??[]){
    if(!boxes.has(a)||!boxes.has(b))continue;
    attach(a,boxes.get(b).y);links.push([a,b]);
  }
  const anchor=box=>{
    const rows=related.get(box.id);
    return rows?rows.reduce((n,y)=>n+y,0)/rows.length:box.y;
  };
  const blocks=new Map(),parents=new Map();
  for(const z of zones){
    const block=park(z.kind,z.members.map(id=>boxes.get(id)),anchor,variant.tall);
    block.supply=z.kind==='receipt';
    block.sale=z.kind==='shipment';
    blocks.set(block.id,block);
    for(const id of z.members)parents.set(id,block);
  }
  // Product storage and final dispatch form adjacent, separately framed
  // plots. This rule also holds for disconnected terminals awaiting piping.
  const product=blocks.get('@product'),shipment=blocks.get('@shipment');
  if(product&&shipment){
    const gap=88;
    const pair={id:'@end',width:product.width+gap+shipment.width,height:Math.max(product.height,shipment.height),
      offsets:new Map(),sale:true};
    for(const p of [product,shipment]){
      const dx=p===product?-(shipment.width+gap)/2:(product.width+gap)/2;
      for(const [id,pos] of p.offsets){
        pair.offsets.set(id,{x:pos.x+dx,y:pos.y});parents.set(id,pair);
      }
      blocks.delete(p.id);
    }
    blocks.set(pair.id,pair);
  }
  for(const [id,b] of boxes)if(!parents.has(id)){
    const block={id,width:b.width,height:b.height,offsets:new Map([[id,{x:0,y:0}]])};
    parents.set(id,block);blocks.set(id,block);
  }
  const macro=links.map(([a,b])=>[parents.get(a).id,parents.get(b).id]).filter(([a,b])=>a!==b);
  const centres=arrangeBlocks([...blocks.values()],macro,variant);
  const shift=new Map();
  for(const [id,p] of parents){
    const origin=centres.get(p.id),offset=p.offsets.get(id),b=boxes.get(id);
    shift.set(id,{x:origin.x+offset.x-b.x,y:origin.y+offset.y-b.y});
  }
  function translate(obj,id){
    const delta=shift.get(id);
    return {...obj,x:obj.x+delta.x,y:obj.y+delta.y};
  }
  return {groups:seed.groups.map(g=>translate(g,g.id)),nodes:seed.nodes.map(n=>translate(n,owner.get(n.id))),zones};
}

// Keep positions from the refined train when its parks are already together.
// Increasing only the pitch between plots can free the contour title strips.
function aligned(seed,zones,owner){
  if(zones.some(z=>z.members.length>1))return null;
  const boxes=lots(seed,owner);
  for(const expansion of [0,.14]){
    const widen=(b,id)=>({...b,x:b.x+boxes.get(id).x*expansion,y:b.y+boxes.get(id).y*expansion});
    const groups=seed.groups.map(g=>widen(g,g.id)),nodes=seed.nodes.map(n=>widen(n,owner.get(n.id)));
    const frames=offsiteFrames({groups,offsiteZones:zones,nodes:nodes.filter(n=>owner.get(n.id)===n.id)});
    if(frames.length!==zones.length)continue;
    const p=frames.find(f=>f.kind==='product'),s=frames.find(f=>f.kind==='shipment');
    if(p&&s && (Math.abs(p.y-s.y)>(p.height+s.height)/2 || Math.abs(s.x-p.x-(p.width+s.width)/2-88)>125))continue;
    return {groups,nodes,zones};
  }
  return null;
}

export function offsiteCandidates(world) {
  const zones=zoneList(offsiteAssignments(world)),owner=new Map(world.nodes.map(n=>[n.id,n.groupId??n.id]));
  if(!zones.length)return [];
  const seeds=layoutCandidates(world),options=[];
  const seen=new Set();
  function emit(p){
    const key=JSON.stringify(p.nodes);
    if(!seen.has(key)){options.push(p);seen.add(key);}
  }
  for(const [index,seed] of seeds.entries()){
    const direct=aligned(seed,zones,owner);
    if(direct)emit(direct);
    emit(groupedPlan(world,seed,zones,owner,{feedFirst:true,laneLimit:2.7,fold:index===2,tall:index%2===1}));
  }
  return options;
}

// Preserve the process trains of a hand-drawn site. Insert parks near the
// equipment they serve, keeping a clear corridor around the whole perimeter.
export function anchoredParks(world,seed){
  const zones=zoneList(offsiteAssignments(world));
  const owner=new Map(world.nodes.map(n=>[n.id,n.groupId??n.id]));
  const boxes=lots(seed,owner),shift=new Map(),related=new Map();
  const members=new Set(zones.flatMap(z=>z.members));
  const fixed=[...boxes.values()].filter(g=>!members.has(g.id));
  if(!zones.length||!fixed.length)return null;
  function attach(a,b){
    if(!members.has(a)||!boxes.has(b)||a===b)return;
    if(!related.has(a))related.set(a,[]);
    related.get(a).push(boxes.get(b));
  }
  for(const e of world.edges){const a=owner.get(e.from),b=owner.get(e.to);attach(a,b);attach(b,a);}
  const near=id=>related.get(id)??[boxes.get(id)];
  const mean=(arr,dir)=>arr.reduce((q,b)=>q+b[dir],0)/arr.length;
  for(const zone of [...zones].sort((a,b)=>b.members.length-a.members.length)){
    const area=park(zone.kind,zone.members.map(id=>boxes.get(id)),b=>mean(near(b.id),'y'),true);
    const links=zone.members.flatMap(near);
    const [cx,cy]=[mean(links,'x'),mean(links,'y')];
    const width=b=>(area.width+b.width)/2+92,height=b=>(area.height+b.height)/2+92;
    const columns=[cx,...fixed.flatMap(b=>[b.x-width(b),b.x+width(b)])];
    const rows=[cy,...fixed.flatMap(b=>[b.y-height(b),b.y+height(b)])];
    let score=Infinity,center;
    for(const x of columns)for(const y of rows){
      if(fixed.some(b=>Math.abs(x-b.x)<width(b)-1e-6&&Math.abs(y-b.y)<height(b)-1e-6))continue;
      let cost=links.reduce((q,b)=>q+Math.abs(x-b.x)+Math.abs(y-b.y),0);
      if(zone.kind==='receipt'||zone.kind==='shipment'){
        const sign=zone.kind==='receipt'?-1:1;
        cost+=links.length*Math.max(0,area.width-sign*(x-cx))*2;
      }
      if(cost<score){score=cost;center={x,y};}
    }
    if(!center)return null;
    fixed.push({...area,...center});
    for(const [id,p] of area.offsets){
      const b=boxes.get(id);
      shift.set(id,{x:p.x+center.x-b.x,y:p.y+center.y-b.y});
    }
  }
  function translate(item,id){
    const delta=shift.get(id);
    return delta?{...item,x:item.x+delta.x,y:item.y+delta.y}:item;
  }
  return {zones,groups:seed.groups.map(g=>translate(g,g.id)),nodes:seed.nodes.map(n=>translate(n,owner.get(n.id)))};
}

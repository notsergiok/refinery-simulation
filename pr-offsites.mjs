import {constructionCost} from './construction.mjs';
// One-click commissioning works on a scratch site. Keep ordinary process
// routing, startup and outlet diagnostics shared with the manual wizard.
import {buildGroup,connect,connectionOptions,GROUP_TYPES} from './engine.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {applyHookup,planHookup} from './hookup-plan.mjs';
import {applyProcessRoutes,currentPortDuties} from './process-routing.mjs';
import {isDewax} from './diesel-season.mjs';
import {calculateGameProcess} from './game-process.mjs';
import {connectionDesignRate} from './game-sizing.mjs';
import {shareFeeds} from './pr-sharing.mjs';
import {terminalPosition} from './game-outlet-repair.mjs';
import {availableFunds,postMoney} from './game-money.mjs';

const raw=[M.crude,M.water,M.air,M.steam,M.hydrogen,M.deminWater,M.methane,M.oxygen,
  M.leanAmine,M.demulsifier,M.acidMakeup,M.catalystMakeup,M.caustic,M.dieselAdditive,M.methanol,
  M.coal,M.lipidFeed,M.polyolefinWaste,M.coalCatalyst,M.steamCondensate];
const primary=[M.naphtha,M.distillate,M.atmosphericResidue,M.vgo,M.vacuumResidue];
const products=[M.gasoline,M.diesel,M.lpg,M.vgo,M.cokerHeavy,M.coke];
const drains=[M.hydrogen,M.acidGas,M.brine,M.fuelGas,M.loss];
const steady={dispatch:false,includeInventory:false};

function install(world,type,anchor,rate){
  const spec=GROUP_TYPES[type];
  const point=terminalPosition(world,anchor,spec,type==='source'||type.startsWith('import:')?-1:1);
  if(type==='source')return buildGroup(world,type,point.x,point.y,{capacityTph:Math.min(1e6,Math.max(.001,rate))});
  // Fixed catalogue terminals have no process sizing control. Parallel
  // identical loading lanes / vessels share one footprint and one outage.
  const count=Math.max(1,Math.ceil(rate/(spec.nominalRate*3600)-1e-8));
  const cost=constructionCost(world,type);
  if(count*cost>availableFunds(world))throw Error('Не хватает средств на строительство ОЗХ.');
  const group=buildGroup(world,type,point.x,point.y);
  if(count===1)return group;
  for(const n of world.nodes)if(n.groupId===group.id){
    n.capacity*=count;
    n.nominalRate*=count;
    n.equipmentCount=count;
  }
  for(const e of world.edges)if(e.groupId===group.id){
    e.throughput*=count;
    e.cellCapacity*=count;
  }
  group.capitalLanes=count;
  group.label+=' ×'+count;
  postMoney(world,'construction',cost*(count-1));
  postMoney(world,'cash',-cost*(count-1));
  return group;
}

// Aggregate the proposed duties, never a sum of the nameplate sizes of
// unrelated grades. Storage and rail parks have independent grade lanes.
function loads(world,plan){
  const output=new Map(),nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const proposed=new Map(plan.builds.filter(b=>b.type.startsWith('dispatch:')).map(b=>[b.groupId,b.type]));
  for(const r of plan.routes){
    if(!proposed.has(r.toGroup))continue;
    if(!output.has(r.material))output.set(r.material,{type:proposed.get(r.toGroup),rate:0,anchor:nodes.get(r.from)});
    output.get(r.material).rate+=r.rateTph;
  }
  return output;
}

function parks(world,plan){
  const pending=loads(world,plan);
  function cluster(grades,types,required){
    const lanes=grades.filter(m=>pending.has(m));
    if(!lanes.length||(!required&&lanes.length<2))return;
    const rate=Math.max(...lanes.map(m=>pending.get(m).rate));
    const anchor=pending.get(lanes[0]).anchor;
    for(const type of types)if(!world.groups.some(g=>g.type===type))install(world,type,anchor,rate);
    for(const m of lanes)pending.delete(m);
  }
  cluster(primary,['primaryStorage','primaryRail']);
  cluster(products,['tank','market'],pending.has(M.diesel));
  cluster([M.finishedDiesel],['finishedDieselPark'],true);
  cluster(drains,['offsites'],pending.has(M.hydrogen));
  cluster([M.brine],['wastewater'],true);
  for(const {type,rate,anchor} of pending.values()){
    if(rate>GROUP_TYPES[type].nominalRate*3600+1e-6)install(world,type,anchor,rate);
  }
}

// At a large site the standard wizard stops adding supply as soon as
// the first line has a non-zero flow. Size new supply for the requested
// duty, never by uprating a pre-existing terminal.
function feed(world,allowedImports,route){
  const installed=new Set();
  while(true){
    const plan=planHookup(world,null,{dispatch:false,allowedImports});
    if(plan.status!=='ready')return;
    const demands=new Map();
    for(const b of plan.builds){
      if(installed.has(b.type))continue;
      const lines=plan.routes.filter(r=>r.fromGroup===b.groupId);
      for(const r of lines){
        const d=plan.diagnostics.find(d=>d.nodeId===r.to&&d.material===r.inputMaterial);
        if(!d)continue;
        if(!demands.has(b.type))demands.set(b.type,{type:b.type,rate:0,anchor:world.nodes.find(n=>n.id===r.to)});
        demands.get(b.type).rate+=Math.max(r.rateTph,d.requiredTph-d.suppliedTph);
      }
    }
    const next=[...demands.values()].find(d=>d.type==='import:crude'||d.rate>GROUP_TYPES[d.type].nominalRate*3600+1e-6);
    if(!next){
      applyHookup(world,plan);
      route();
      return;
    }
    install(world,next.type==='import:crude'?'source':next.type,next.anchor,next.rate);
    installed.add(next.type);
    route();
  }
}

// An empty user-built hydrogen sales terminal is not an instruction to
// export. Keep the plant's consumers first, then burn surplus in-house.
// Reference sites also prohibit sales in the underlying manual wizard.
function recoverHydrogen(world,plan){
  const byId=new Map(world.nodes.map(n=>[n.id,n]));
  const reserves=new Map();
  for(const r of plan.routes)if(r.material===M.hydrogen&&
    (!byId.has(r.to)||byId.get(r.to).type==='dispatch:hydrogen'))reserves.set(r.from,r.spillAbove);
  for(const i of plan.issues)if(i.code==='internal-hydrogen')reserves.set(i.nodeId,undefined);
  if(!reserves.size)return false;
  const {inlets,outlets}=currentPortDuties(world,null,steady);
  const demand=outlets.filter(p=>p.material===M.hydrogen&&reserves.has(p.node.id)&&p.free>1e-9);
  const destinations=inlets.filter(p=>p.node.type==='offsites'&&p.material===M.hydrogen&&p.free>1e-9);
  for(const {node,free} of demand){
    let remaining=free;
    for(const sink of destinations){
      if(sink.free<=1e-9||!connectionOptions(world,node.id,sink.node.id).includes(M.hydrogen))continue;
      const throughput=Math.min(sink.free,remaining);
      connect(world,node.id,sink.node.id,MATERIAL_PHASES[M.hydrogen],[M.hydrogen],
        {throughput:sink.free,priority:'surplus',spillAbove:reserves.get(node.id)});
      remaining-=throughput;
      sink.free-=throughput;
      if(remaining<=1e-9)break;
    }
    if(remaining<=1e-9)continue;
    const group=install(world,'offsites',node,demand.reduce((q,p)=>q+p.free,0)*3600);
    const sink=world.nodes.find(n=>n.groupId===group.id&&n.key==='hydrogen');
    destinations.push({node:sink,free:sink.nominalRate-remaining});
    connect(world,node.id,sink.id,MATERIAL_PHASES[M.hydrogen],[M.hydrogen],
      {throughput:sink.nominalRate,priority:'surplus',spillAbove:reserves.get(node.id)});
  }
  return demand.length>0;
}

// An empty plant's first allocation is not necessarily the peak flow.
// Size new dedicated lines for the actual equipment and seasonal cases.
// Existing lines, metered splits and process setpoints must be preserved.
function sizeVariableLines(world,edgeStart){
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  const created=new Set(world.edges.slice(edgeStart).filter(e=>!e.groupId&&!e.schematic&&
    e.materials.length===1&&!e.productionTargets));
  const outlets=new Map();
  for(const e of world.edges)if(!e.schematic&&!e.groupId){
    for(const m of e.materials){
      const key=e.from+'|'+m;
      if(!outlets.has(key))outlets.set(key,[]);
      outlets.get(key).push(e);
    }
  }
  function cover(e,duty){
    if(!(duty>e.throughput))return;
    e.throughput=duty;
    e.cellCapacity=duty*e.transit/e.cells.length;
  }
  // Arctic dewaxing uses more H₂ and returns more naphtha. In summer
  // all the treated feed leaves as diesel. Use the process equations.
  const cold=new Map();
  for(const n of world.nodes.filter(isDewax)){
    const mode=groups.get(n.groupId).operatingMode??'normal';
    const run=calculateGameProcess(n.type,n.key,{},mode,{dieselGrade:'arctic'});
    const rate=n.nominalRate*n.setting;
    cold.set(n.groupId,{diesel:rate,hydrogen:rate*new Map(run.inputs).get(M.hydrogen),
      naphtha:rate*new Map(run.outputs).get(M.naphtha)});
  }
  for(const e of created){
    if(e.priority)continue;
    const from=nodes.get(e.from),to=nodes.get(e.to),m=e.materials[0];
    const peers=outlets.get(e.from+'|'+m).filter(p=>p!==e);
    if(m===M.hydrogen&&isDewax(to)){
      if(peers.every(p=>created.has(p)&&['surplus','branch'].includes(p.priority)))
        cover(e,cold.get(to.groupId).hydrogen);
      continue;
    }
    if(peers.length)continue;
    // In particular H₂S varies with the feed assay. A separator held
    // up by a small acid gas or LPG outlet blocks all of its co-products.
    if(m===M.acidGas&&to.type==='card:2.12'){
      const target=groups.get(to.groupId).sizing?.capacityTph/3600||GROUP_TYPES[to.type].nominalRate;
      cover(e,Math.min(target,connectionDesignRate(from,to,e.materials)));
    }else if(m===M.lpg&&to.type==='tank'){
      cover(e,connectionDesignRate(from,to,e.materials));
    }else if(from.type==='diesel'&&from.key==='finish'){
      const peak=cold.get(from.groupId);
      if(m===M.naphtha&&to.type==='primaryStorage')cover(e,peak.naphtha);
      if(m===M.diesel&&to.type==='tank')cover(e,peak.diesel);
    }
  }
}

export function completeOffsites(world){
  const start=world.groups.length,edgeStart=world.edges.length,cost=world.construction;
  const warnings=[];
  function route(){
    applyProcessRoutes(world,null,steady);
    warnings.push(...shareFeeds(world).warnings);
  }
  let plan=planHookup(world);
  if(plan.status==='ready'){
    route();
    // Re-evaluate co-products after the crude and service lines are live.
    // A secondary unit may already be supplied by the primary train.
    // Postpone any service with an on-site producer to the same pass as
    // its dependent processes. This lets the wizard recognise a cold
    // recycle, giving recovered steam or hydrogen priority after startup.
    const {outlets}=currentPortDuties(world,null,steady);
    const local=new Set(outlets.filter(p=>p.role==='process').map(p=>p.material));
    feed(world,raw.filter(m=>!local.has(m)),route);
    feed(world,null,route);
    plan=planHookup(world);
    parks(world,plan);
    plan=planHookup(world);
    if(recoverHydrogen(world,plan))plan=planHookup(world);
    if(plan.status==='ready'&&!plan.builds.some(b=>b.type==='dispatch:hydrogen')){
      applyHookup(world,plan);
    }
    sizeVariableLines(world,edgeStart);
    plan=planHookup(world);
  }
  return {
    addedGroups:world.groups.slice(start).map(g=>g.id),
    addedEdges:world.edges.slice(edgeStart).filter(e=>!e.groupId).map(e=>e.id),
    cost:world.construction-cost,issues:plan.issues,warnings:[...warnings,...plan.warnings]
  };
}

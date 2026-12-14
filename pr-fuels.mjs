// Prefer a real finishing train where both blending streams are produced
// locally. Do not buy a second component just to create a gasoline outlet.
import {buildGroup,connect,GROUP_TYPES,invalidateOperatingPoint} from './engine.mjs';
import {M,MATERIALS,MATERIAL_PHASES} from './scenario-data.mjs';
import {RECIPES} from './scenario-recipes.mjs';
import {currentPortDuties} from './process-routing.mjs';
import {terminalPosition} from './game-outlet-repair.mjs';
import {isMotorFuel,shipmentBreakdown} from './sankey-fuel.mjs';
import {displayNumber} from './display-number.mjs';

const ratio=RECIPES.blend.outputs[0][1];
const format=displayNumber({maximumFractionDigits:4});

function finishingPlan(world){
  if(world.reference||world.groups.some(g=>g.type==='blend'||g.type==='card:1.06'))return null;
  const {outlets,inlets}=currentPortDuties(world,null,{includeInventory:false});
  const buyers=new Set(inlets.filter(p=>p.role==='dispatch').map(p=>p.node.id));
  const idle=new Set(world.nodes.filter(n=>n.online===false||n.setting===0).map(n=>n.groupId));
  const sources=outlets.filter(p=>p.role==='process'&&[M.isomerate,M.reformate].includes(p.material)&&
    !idle.has(p.node.groupId)&&p.capacity>0&&
    // Existing common headers, fixed programme splits and other processes
    // have first call on the component. Dispatch can retain excess only.
    !world.edges.some(e=>!e.groupId&&e.from===p.node.id&&e.materials.includes(p.material)&&
      (!buyers.has(e.to)||e.materials.length!==1||e.productionTargets||e.priority==='metered')));
  const available=m=>sources.reduce((s,p)=>s+(p.material===m?p.capacity*3600:0),0);
  const reformate=available(M.reformate),isomerate=available(M.isomerate);
  if(!reformate||!isomerate)return null;
  // Reformate is the nameplate basis, but the meter and isomerate inlet
  // must accommodate both components even for parallel upstream plants.
  const capacityTph=Math.max(reformate,isomerate/(ratio-1));
  if(capacityTph<.001||capacityTph>1e6)return null;
  return {anchor:sources.find(p=>p.material===M.reformate).node,capacityTph,sources};
}

function legacyMeters(world){
  if(world.reference)return [];
  const meters=[];
  for(const g of world.groups)if(g.type==='blend'){
    const members=world.nodes.filter(n=>n.groupId===g.id);
    const meter=members.find(n=>n.key==='meter'),feed=members.find(n=>n.key==='ref');
    // Old catalogues set the outlet to the primary inlet rating only.
    // Preserve user load settings and non-standard equipment.
    if(meter&&feed&&meter.nominalRate===feed.nominalRate)meters.push(meter);
  }
  return meters;
}
export function needsFuelFinishing(world){
  return !!legacyMeters(world).length||!!finishingPlan(world);
}
export function repairFuelMeters(world){
  const meters=legacyMeters(world);
  for(const meter of meters)meter.nominalRate*=ratio;
  if(meters.length)invalidateOperatingPoint(world);
  return meters.length;
}
export function installFuelFinishing(world){
  const plan=finishingPlan(world);
  if(!plan)return [];
  const {x,y}=terminalPosition(world,plan.anchor,GROUP_TYPES.blend);
  const blender=buildGroup(world,'blend',x,y,{capacityTph:plan.capacityTph});
  // On an existing site, a surplus terminal already accepts any excess.
  // An ordinary manual diversion holds 20% for that sale. Here a new
  // physical blender can take the entire paired output before the spill.
  for(const {node,material,capacity} of plan.sources){
    const sales=world.edges.filter(e=>!e.groupId&&e.from===node.id&&e.materials.includes(material));
    if(!sales.length||!sales.every(e=>e.priority==='surplus'))continue;
    const dest=world.nodes.find(n=>n.groupId===blender.id&&n.key===(material===M.reformate?'ref':'iso'));
    const line=connect(world,node.id,dest.id,MATERIAL_PHASES[material],[material],{throughput:capacity});
    line.label=MATERIALS[material];
  }
  return [blender];
}

// Use the very same sold lots and grade screening as the annual Sankey.
// A target written on a tank must never promote an off-spec shipment.
export function fuelSummary(year){
  const rows=shipmentBreakdown(year.sales.filter(s=>isMotorFuel(s.material)));
  return rows.filter(r=>r.tonnes>1e-7).map(r=>{
    const why=r.reason?' · '+r.reason:'';
    return r.label+' · отгрузка за год '+(r.tonnes<.00005?'<0,0001':format.format(r.tonnes))+' т'+why;
  });
}

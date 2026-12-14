// Estimate a shared crude train from the three cut pools. Secondary
// co-products count once. No external draw of gasoline or gasoil is implied.
import {GROUP_TYPES,effectiveGroupOnline} from './engine.mjs';
import {M,OPERATING_HOURS} from './scenario-data.mjs';
import {processes} from './model/catalog.mjs';
import {supplyQuality,passport} from './game-transport.mjs';

const train={gasoline:'card:2.01',diesel:'card:2.04',coker:'card:4.07'};
const pools={'card:2.01':'light','card:2.04':'middle','card:4.07':'residue'};
const nominal=g=>g.sizing?.capacityTph??GROUP_TYPES[g.type].nominalRate*3600;
const EPS=1e-6;
export function jointCharge(world){
  if(world.reference)return null;
  const loads={light:0,middle:0,residue:0},minimum={...loads};
  const coke={light:0,middle:0};
  let origin;
  for(const g of world.groups){
    const type=train[g.type]??g.type,pool=pools[type];
    if(!pool||!effectiveGroupOnline(world,g))continue;
    const rate=nominal(g),p=processes[type];
    if(world.nodes.some(n=>n.groupId===g.id&&n.recipe&&(n.online===false||!n.setting)))continue;
    loads[pool]+=rate;
    minimum[pool]+=rate*p.modes[g.operatingMode??'normal'].minLoad;
    if(pool==='residue'){
      origin??=g;
      coke.light+=rate*p.outputs.naphtha;
      coke.middle+=rate*p.outputs.lightGasOil;
    }
  }
  if(!origin||!(loads.light||loads.middle))return null;
  const sources=world.nodes.filter(n=>n.process==='source'&&n.outputs[0]===M.crude);
  const receipts=sources.reduce((sum,n)=>sum+n.nominalRate*n.setting*3600,0);
  const mix=passport(M.crude).tbpFractions.map((f,i)=>receipts?sources.reduce((s,n)=>
    s+(supplyQuality(n).tbpFractions?.[i]??f)*n.nominalRate*n.setting*3600/receipts,0):f);
  const cuts={light:mix[0]+mix[1],middle:mix[2]+mix[3],residue:mix[5]};
  if(!(cuts.residue>0&&cuts.light>0&&cuts.middle>0))return null;
  // Below full coker feed each added tonne of crude supplies both straight
  // run material and coker cuts. Above that point only virgin yields rise.
  function required(goals){
    const plateau=loads.residue/cuts.residue;
    const basis=pool=>{
      const partial=goals[pool]/(cuts[pool]+coke[pool]/plateau);
      return partial<=plateau?partial:(goals[pool]-coke[pool])/cuts[pool];
    };
    return Math.max(basis('light'),basis('middle'),goals.residue/cuts.residue);
  }
  const minimumTph=required(minimum),fullTph=required(loads);
  // A complete set of secondary trains warrants at least its net design
  // charge. Size a single shared column, not one CDU per deficient stream.
  const net=loads.light&&loads.middle?loads.residue+Math.max(0,loads.light-coke.light)+Math.max(0,loads.middle-coke.middle):0;
  const estimate=Math.max(minimumTph,net);
  const step=(estimate*OPERATING_HOURS>=1e6?250000:estimate*OPERATING_HOURS>=1e5?25000:1000)/OPERATING_HOURS;
  const target=Math.min(1e6,Math.ceil(estimate/step-1e-9)*step);
  return {origin,minimumTph,fullTph,target,receipts,cuts,loads,coke};
}

export function sharedPrimary(world,paths){
  const idx=paths.findIndex(p=>['elouAt','avt','at'].includes(p.type));
  if(idx<0||world.groups.some(g=>['avt','elouAt','at','column','card:1.02','card:1.03',
    'import:naphtha','import:distillate','import:lightGasOil','import:vacuumResidue','import:atmosphericResidue'].includes(g.type)))return paths;
  const plan=jointCharge(world);
  if(!plan)return paths;
  // Never replace a separate atmospheric residue obligation or an
  // existing supply agreement just to consume more crude.
  const old=paths[idx];
  if(!['coker','card:4.07'].includes(old.targetType)||paths.some(p=>p.type==='card:1.03'))return paths;
  const capacityTph=plan.receipts>0?plan.receipts:plan.target;
  const next=paths.slice();
  next[idx]={...old,type:'avt',capacityTph,material:M.vacuumResidue,
    inputMaterial:M.vacuumResidue,requiredTph:plan.loads.residue,joint:true};
  return next;
}

// Earlier P.R. designs fed the coker directly with exactly the atmospheric
// residue of a single CDU. Recognize this narrow case by the actual mass
// equality and physical connection, never just by a saved site's name.
export function legacyCrudeTrain(world){
  const primary=world.groups.filter(g=>['avt','elouAt','at','column','card:1.02','card:1.03'].includes(g.type));
  if(primary.length!==1||primary[0].type!=='elouAt'||!effectiveGroupOnline(world,primary[0]))return null;
  const at=primary[0],meters=world.nodes.filter(n=>n.process==='source'&&n.outputs[0]===M.crude);
  if(meters.length!==1||!meters[0].setting||meters[0].online===false)return null;
  const meter=meters[0],source=world.groups.find(g=>g.id===meter.groupId);
  if(source?.type!=='source'||!effectiveGroupOnline(world,source))return null;
  const plan=jointCharge(world);
  if(!plan)return null;
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const lines=world.edges.filter(e=>!e.groupId&&nodes.get(e.from)?.groupId===at.id&&e.materials.includes(M.atmosphericResidue));
  if(!lines.length||!lines.every(e=>nodes.get(e.to)?.type==='coker'&&!e.productionTargets))return null;
  const oldFeed=lines.reduce((sum,e)=>sum+nodes.get(e.to).nominalRate*3600,0);
  const oldCharge=oldFeed/processes['card:1.02'].outputs.atmosphericResidue;
  const oldAT=Math.abs(nominal(at)-oldCharge)<EPS,oldMeter=Math.abs(plan.receipts-oldCharge)<EPS;
  if(!oldAT&&!oldMeter)return null;
  const target=oldAT&&oldMeter?plan.target:oldAT?plan.receipts:nominal(at);
  if(!(target>oldCharge+EPS))return null;
  return {at,source,target,oldAT,oldMeter};
}

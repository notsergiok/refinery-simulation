import {continuousStudy} from './continuous-study.mjs';
// Each study starts at the site's actual inventories. Rates, assays, elapsed
// time and ledger postings belong to a separate world, including during replay.
import {startDieselCampaign} from './diesel-season.mjs';
import {advanceTime,totals,refreshDisplayProcesses,invalidateOperatingPoint} from './engine.mjs';
import {resetLedger,DAY_SECONDS} from './game-ledger.mjs';
import {M} from './scenario-data.mjs';

export const horizons={day:1,week:7,month:30,year:360};
export const replayDurations=[300,180,60];
export function replayDuration(timing) {
  return timing?.period==='year' && replayDurations.includes(timing.duration) ? timing.duration : 180;
}
export function advanceReplay(day,elapsed,duration){
  return Math.min(horizons.year,day+Math.max(0,elapsed)*horizons.year/duration);
}
export function copyDesign(world){
  // Archived reports on the source site can be much larger than the flowsheet.
  const {periodLedger, ...design}=world;
  return typeof structuredClone==='function'?structuredClone(design):JSON.parse(JSON.stringify(design));
}

function frameState(world) {
  const points=[];
  function bind(object,keys) {
    for(const key of keys)points.push([object,key]);
  }
  for(const node of world.nodes){
    bind(node,['rate','travelRate','dischargeRate']);
    bind(node.stock,new Set([...node.inputs,...node.outputs]));
    if(node.finished)bind(node.finished,node.overlap);
  }
  for(const edge of world.edges)if(!edge.schematic) {
    bind(edge,['rate']);
    for(const cell of edge.cells)bind(cell,edge.materials);
    for(const field of ['flow','travelRate','injectionRates','deliveryRates']){
      edge[field]??=Array(field==='flow'||field==='travelRate'?edge.cells.length:edge.materials.length).fill(0);
      bind(edge[field],edge[field].keys());
    }
  }
  return points;
}

export function makeDisplay(world) {
  const view=copyDesign(world);
  const points=frameState(view);
  const sellers=view.nodes.filter(n=>n.process==='sale');
  let prior;
  return {view,show(frame){
    if(!frame)return;
    if(prior!==frame.state){
      const {values,nodes,assays}=frame.state;
      points.forEach(([obj,key],i)=>{obj[key]=values[i];});
      for(const [i,n] of view.nodes.entries())Object.assign(n,nodes[i]);
      for(const [i,e] of view.edges.entries())e.cellQuality=assays[i];
      refreshDisplayProcesses(view);
      prior=frame.state;
    }
    sellers.forEach((n,i)=>{n.soldTonnes=frame.sales[i];});
    view.time=frame.day*DAY_SECONDS;
  }};
}
function captureState(world,points,previous){
  // Between physical samples a projected cycle only changes assays when
  // it changes the inventory. Share the steady state across replay days.
  if(previous && points.every(([obj,key],i)=>previous.values[i]===(obj[key]??0)))return previous;
  const values=Float64Array.from(points,([obj,key])=>obj[key]??0);
  // Assays are immutable. A copy of each mutable store map detaches the sample
  // from the next physical tick while preserving shared assay references.
  const nodes=world.nodes.map(n=>({
    ...(n.type==='diesel'&&n.key==='dewax'?{dieselGrade:n.dieselGrade??null}:{}),...(n.recipe?.train?{recipe:n.recipe}:{}),
    quality:{...n.quality},finishedQuality:{...n.finishedQuality},
    receivingLots:n.receivingLots?.map(l=>({...l})),drumPhase:n.drumPhase
  }));
  const assays=world.edges.map(e=>e.cellQuality?.map(cell=>({...cell})));
  return {values,nodes,assays};
}

export function* calculateStudy(world) {
  world.forecastOnly=true;
  world.engineeringMode=true;
  if(world.time>0)delete world.startupPurchases;
  world.time=world.remainder=world.input=world.sold=world.offsite=world.recovered=world.distilledTonnes=0;
  for(const key of ['inputByMaterial','soldByMaterial','offsiteByMaterial'])world[key].fill(0);
  for(const n of world.nodes){
    n.processedTonnes=n.soldTonnes=0;
    n.boundaryByMaterial?.fill(0);
  }
  const points=frameState(world);
  delete world.dieselCampaign;
  const continuous=world.studyBasis==='continuous'?continuousStudy(world):null;
  const seasonal=continuous?null:startDieselCampaign(world,advanceTime,invalidateOperatingPoint);
  world.initial=totals(world).stored;
  resetLedger(world);
  const sellers=world.nodes.filter(n=>n.process==='sale');
  let state=captureState(world,points);
  const frame=day=>({day,state,sales:sellers.map(n=>n.soldTonnes),crude:world.inputByMaterial[M.crude],shipped:world.sold});
  let frames=[frame(0)];
  let measured=0;
  for(let day=1;day<=horizons.year;day++){
    const {exactSeconds}=continuous?continuous():seasonal?seasonal(day):advanceTime(world,DAY_SECONDS);
    measured+=exactSeconds;
    state=captureState(world,points,exactSeconds?null:state);
    frames.push(frame(day));
    const milestone=Object.values(horizons).includes(day);
    if(milestone||day%30===0){
      yield {day,measured,frames,world:milestone?world:null};
      frames=[];
    }
  }
}

// The report UI reads the first closed interval of each horizon. Transfer
// just those intervals, plus the bases needed to decode their delta records.
// Never trim the source ledger or the full result returned to model callers.
export function studyReport(world){
  const {periodLedger,time,forecastApproximation}=world;
  const {calendar}=periodLedger;
  const snapshots={},closed={};
  function keep(t){
    const box=calendar.snapshots[t];
    snapshots[t]=box;
    if(box?.base!=null)snapshots[box.base]=calendar.snapshots[box.base];
  }
  for(const [kind,rows] of Object.entries(calendar.closed)){
    closed[kind]=rows.slice(0,1);
    keep(calendar.open[kind].start);
    if(rows.length){keep(rows[0].start);keep(rows[0].end);}
  }
  return {time,dieselPlan:world.dieselPlan,dieselCampaign:world.dieselCampaign,studyBasis:world.studyBasis,forecastApproximation,startupPurchases:world.startupPurchases,periodLedger:{...periodLedger,calendar:{...calendar,snapshots,closed}}};
}

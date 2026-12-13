import {M} from './scenario-data.mjs';
import {makeStream,mixStreams} from './model/quality.mjs';
import {DIESEL_SPEC,quoteSale} from './game-market.mjs';

const grades={tank:'diesel',finishedDieselPark:'finishedDiesel'};
const requiredKeys=['diesel','dieselA','dieselB','dieselMix','dieselOut','dieselIndustrialOut'];
const meteringRoutes={selectA:['diesel','dieselA'],selectB:['diesel','dieselB'],
  aMixer:['dieselA','dieselMix'],bMixer:['dieselB','dieselMix'],
  aDispatch:['dieselA','dieselOut'],bDispatch:['dieselB','dieselIndustrialOut']};

function qualityKnown(q){
  return Number.isFinite(q?.sulfurWtPct)&&q.sulfurWtPct>=0&&Number.isFinite(q.cetane)&&q.cetane>=0&&Number.isFinite(q.densityKgM3)&&q.densityKgM3>0;
}
export function isRoadDiesel(q){
  if(q?.productGrade&&(q.material==='diesel'||q.material==='finishedDiesel'))return quoteSale(q.material,q).eligible;
  const rho=DIESEL_SPEC.densityKgM3;
  return qualityKnown(q)&&q.sulfurWtPct<=DIESEL_SPEC.sulfurWtPct.max+1e-8&&q.cetane>=DIESEL_SPEC.cetane.min-1e-8
    &&q.densityKgM3>=rho.min-1e-8&&q.densityKgM3<=rho.max+1e-8;
}
function dose(clean,lower,capA,capB){
  if(!(capA>0&&capB>0&&qualityKnown(clean)&&isRoadDiesel(clean)&&qualityKnown(lower)))return {a:0,b:0};
  // The two-tank dosing rule controls sulfur, density and cetane only.
  // Keep a cold order separate until a blend meets its cold specification.
  if([clean,lower].some(q=>q.productGrade==='arctic'||q.productGrade==='winter'))return {a:0,b:0};
  const bounds=[];
  const maxS=DIESEL_SPEC.sulfurWtPct.max,minCn=DIESEL_SPEC.cetane.min;
  // Sulfur mixes by mass. The cetane surrogate mixes by reference liquid volume.
  if(lower.sulfurWtPct>maxS)bounds.push((maxS-clean.sulfurWtPct)/(lower.sulfurWtPct-maxS));
  if(lower.cetane<minCn)bounds.push((clean.cetane-minCn)*lower.densityKgM3/((minCn-lower.cetane)*clean.densityKgM3));
  // Specific volume is additive by mass. Bound mB/mA on each side of the density window.
  const rho=DIESEL_SPEC.densityKgM3,vA=1/clean.densityKgM3,vB=1/lower.densityKgM3;
  if(lower.densityKgM3<rho.min)bounds.push((1/rho.min-vA)/(vB-1/rho.min));
  if(lower.densityKgM3>rho.max)bounds.push((vA-1/rho.max)/(1/rho.max-vB));
  if(!bounds.length)return {a:capA,b:capB};
  const ratio=Math.max(0,Math.min(...bounds))*.998; // small dispatch margin at the assay threshold
  if(!(ratio>0))return {a:0,b:0};
  const b=Math.min(capB,capA*ratio);
  return {a:b/ratio,b};
}

export function planDieselDose(a,b,availableA,availableB,grade='diesel',prices){
  if(![availableA,availableB].every(q=>Number.isFinite(q)&&q>=0))throw new RangeError('Некорректная доступная масса ДТ');
  const amounts=dose(a,b,availableA,availableB);
  let stream=null;
  if(amounts.b>0){
    const sample=(q,mass)=>makeStream(grade,mass,{sulfurWtPct:q.sulfurWtPct,cetane:q.cetane,densityKgM3:q.densityKgM3,
      ...(q.temperatureC!=null?{temperatureC:q.temperatureC}:{}),...(q.pressureBar!=null?{pressureBar:q.pressureBar}:{})});
    stream=mixStreams([sample(a,amounts.a),sample(b,amounts.b)]);
  }
  return {...amounts,stream,quote:stream?quoteSale(grade,stream,prices):null};
}

function parkNodes(world,g){
  const nodes=Object.fromEntries(world.nodes.filter(n=>n.groupId===g.id).map(n=>[n.key,n]));
  return requiredKeys.every(k=>nodes[k])?nodes:null;
}
export function createProductParkControls(world){
  const controls=[];
  for(const g of world.groups.filter(g=>Object.hasOwn(grades,g.type))){
    const nodes=parkNodes(world,g);
    if(!nodes)continue;
    const routes={};
    for(const [role,[from,to]] of Object.entries(meteringRoutes))
      routes[role]=world.edges.find(e=>e.from===nodes[from].id&&e.to===nodes[to].id);
    controls.push({group:g,nodes,routes,material:M[grades[g.type]]});
  }
  return controls;
}
export function setProductParkStrategy(world,groupId,strategy){
  if(!['separate','blend'].includes(strategy))throw new RangeError('Неизвестная стратегия товарного парка');
  const group=world.groups.find(g=>g.id===groupId&&Object.hasOwn(grades,g.type));
  if(!group||!parkNodes(world,group))throw new Error('В парке отсутствуют секции раздельного хранения ДТ');
  group.dieselStrategy=strategy;
  return strategy;
}
export function inspectProductPark(world,groupId,readQuality){
  const g=world.groups.find(g=>g.id===groupId&&Object.hasOwn(grades,g.type));
  if(!g)return null;
  const nodes=parkNodes(world,g);
  if(!nodes)return null;
  const grade=grades[g.type],material=M[grade];
  const tanks=['dieselA','dieselB'].map(key=>{
    const n=nodes[key], tonnes=n.stock[material],quality=tonnes>0?readQuality(n,material):null;
    return {key,label:n.label,tonnes,capacity:n.capacity,quality,quote:quality?quoteSale(material,quality,world.prices):null};
  });
  const blend=planDieselDose(tanks[0].quality,tanks[1].quality,tanks[0].tonnes,tanks[1].tonnes,grade,world.prices);
  return {grade,material,strategy:g.dieselStrategy??'separate',tanks,blend};
}
const discharge=(n,material)=>Math.min(n.stock[material]/n.residence,n.nominalRate*n.setting*n.outputRateFactor);
export function prepareProductPark(control,readQuality,inletRoom){
  const {group,nodes,routes,material}=control;
  for(const edge of Object.values(routes))if(edge)delete edge.parkLimit;
  const limit=(role,qty)=>{if(routes[role])routes[role].parkLimit=qty;};
  const room=role=>routes[role]?inletRoom(routes[role],material):0;
  // The receiving valve sends each incoming lot by its own assay in the engine.
  limit('aMixer',0);limit('bMixer',0);
  if(group.dieselStrategy!=='blend')return;
  // Clear provisional closure before reading hydraulic room on the two meters.
  if(routes.aMixer)delete routes.aMixer.parkLimit;
  if(routes.bMixer)delete routes.bMixer.parkLimit;
  const a=nodes.dieselA,b=nodes.dieselB;
  const availableA=discharge(a,material),availableB=discharge(b,material);
  const aLimit=a.online&&nodes.dieselMix.online?Math.min(availableA,room('aMixer')):0;
  const bLimit=b.online&&nodes.dieselMix.online?Math.min(availableB,room('bMixer')):0;
  const mix=aLimit>0&&bLimit>0?dose(readQuality(a,material),readQuality(b,material),aLimit,bLimit):{a:0,b:0};
  limit('aMixer',mix.a);limit('bMixer',mix.b);
  // Keep a working heel for the next arrival; surplus can be sold separately.
  for(const [role,n,available,used] of [['aDispatch',a,availableA,mix.a],['bDispatch',b,availableB,mix.b]])
    limit(role,Math.max(0,Math.min(available-used,n.stock[material]-used-.12*n.capacity)));
}

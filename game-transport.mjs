// Intensive states belong to the physical store (vessel or finite-volume cell).
// An empty map entry denotes the material's reference assay in a legacy save.
// Equal parcels share immutable state; mixing does not alter the donor.
import {M} from './scenario-data.mjs';
import {coldMixture} from './diesel-season.mjs';
import {blendCuts,densityProfile,makeStream} from './model/quality.mjs';

const keys=Object.fromEntries(Object.entries(M).map(([key,index])=>[index,key]));
const passports=[];
export function passport(i) {
  return passports[i]??=makeStream(keys[i],1);
}
// The same measured batch may have a different intake designation. Neither
// its quality nor its thermal state changes merely by crossing the flange.
const relabelled=new WeakMap();
export function rekeyAssay(batch,material) {
  if(batch.material===keys[material])return batch;
  let labels=relabelled.get(batch);
  if(!labels){labels=new Map();relabelled.set(batch,labels);}
  if(!labels.has(material))labels.set(material,{...batch,material:keys[material]});
  return labels.get(material);
}
export function supplyQuality(node) {
  const i=node.outputs[0];
  return node.sourceQuality??passport(i);
}

export function sameAssay(a,b,tol=1e-10) {
  if(a===b)return true;
  if(!a||!b || a.material!==b.material||a.productGrade!==b.productGrade)return false;
  const close=(x,y)=>x===y || (x!=null && y!=null && Math.abs(x-y)<=tol*Math.max(1e-3,Math.abs(x),Math.abs(y)));
  for(const key of ['sulfurWtPct','densityKgM3','ron','cetane','olefinsVolPct','temperatureC','pressureBar'])
    if(!close(a[key],b[key]))return false;
  if(a.coldTrace||b.coldTrace)return false;
  if((a.cfppC!=null||b.cfppC!=null)&&(!close(a.cfppC,b.cfppC)||!close(a.cloudC,b.cloudC)))return false;
  for(const key of ['tbpFractions','tbpSulfurWtPct','tbpDensityKgM3']) {
    const x=a[key],y=b[key];
    if(x===y || x==null&&y==null)continue;
    if(!x||!y || !x.every((v,i)=>close(v,y[i])))return false;
  }
  return true;
}

// Small fluctuations in a sampled campaign are normal. A new supply may
// have identical total sulfur and still change the duty of individual units.
export function changingAssay(a,b) {
  if(!a||!b||a===b)return false;
  // The change from arctic to winter fuel can leave sulfur, density
  // and cetane almost unchanged. Do not extrapolate last month's sale
  // while the new cold-flow properties are still crossing the park.
  if(a.productGrade!==b.productGrade || Boolean(a.coldTrace)!==Boolean(b.coldTrace))return true;
  for(const key of ['cfppC','cloudC']){
    const x=(a.coldTrace??a)[key],y=(b.coldTrace??b)[key];
    if(x!==y&&(x==null||y==null||Math.abs(x-y)>.1))return true;
  }
  const changedSulfur=(x,y)=>Math.abs(x-y)>.002*Math.max(.001,x,y);
  const changedDensity=(x,y)=>Math.abs(x-y)>.001*Math.max(x,y);
  if(changedSulfur(a.sulfurWtPct,b.sulfurWtPct)||changedDensity(a.densityKgM3,b.densityKgM3)
      ||Math.abs((a.olefinsVolPct??-1)-(b.olefinsVolPct??-1))>.05
      ||Math.abs(a.ron-b.ron)>.05||Math.abs(a.cetane-b.cetane)>.05)return true;
  if(!a.tbpFractions||!b.tbpFractions)return Boolean(a.tbpFractions)!==Boolean(b.tbpFractions);
  const checkDensity=a.tbpDensityKgM3||b.tbpDensityKgM3;
  const da=checkDensity&&densityProfile(a),db=checkDensity&&densityProfile(b);
  return a.tbpFractions.some((mass,i)=>{
    if(Math.abs(mass-b.tbpFractions[i])>.001)return true;
    if(Math.max(mass,b.tbpFractions[i])<.001)return false;
    return changedSulfur(a.tbpSulfurWtPct[i],b.tbpSulfurWtPct[i])||Boolean(da&&changedDensity(da[i],db[i]));
  });
}

export function mixedAssay(a,ma,b,mb) {
  if(ma<=1e-15 || a===b)return b;
  if(mb<=1e-15)return a;
  if(sameAssay(a,b))return b;
  const f=mb/(ma+mb), mix=(x,y)=>x+(y-x)*f;
  const v=(f/b.densityKgM3)/((1-f)/a.densityKgM3+f/b.densityKgM3);
  const volume=(x,y)=>x==null||y==null?null:x+(y-x)*v;
  return {material:a.material,tph:1,phase:a.phase,temperatureC:mix(a.temperatureC,b.temperatureC),
    pressureBar:Math.min(a.pressureBar,b.pressureBar),densityKgM3:1/mix(1/a.densityKgM3,1/b.densityKgM3),
    sulfurWtPct:mix(a.sulfurWtPct,b.sulfurWtPct),ron:volume(a.ron,b.ron),cetane:volume(a.cetane,b.cetane),
    ...(a.olefinsVolPct!=null&&b.olefinsVolPct!=null?{olefinsVolPct:volume(a.olefinsVolPct,b.olefinsVolPct)}:{}),
    ...coldMixture(a,b,v),...blendCuts([a,b],[ma,mb])};
}

export function rawQuality(node,i) {return node.quality?.[i]??passport(i);}
export function productQuality(node,i) {return node.finishedQuality?.[i]??passport(i);}
export function inventoryQuality(store,i,cell) {
  if(typeof i==='string')i=M[i];
  if(store.cells) return store.cellQuality?.[cell??store.cells.length-1]?.[i]??passport(i);
  if(store.receivingLots && i===store.outputs[0]){
    const [a,b]=store.receivingLots;
    if(a?.mass>0 && b?.mass>0)return mixedAssay(a.quality,a.mass,b.quality,b.mass);
    if(a?.mass>0)return a.quality;
    if(b?.mass>0)return b.quality;
  }
  if(store.finished?.[i]>0) {
    return mixedAssay(rawQuality(store,i),Math.max(0,store.stock[i]-store.finished[i]),productQuality(store,i),store.finished[i]);
  }
  return rawQuality(store,i);
}
export function receiveQuality(store,i,stock,newBatch,amount,cell,finished=false) {
  if(amount<=0)return;
  let map=cell!=null?store.cellQuality?.[cell]:finished?store.finishedQuality:store.quality;
  const previous=map?.[i]??passport(i);
  if(previous===newBatch)return;
  const next=stock<=1e-15?newBatch:mixedAssay(previous,stock,newBatch,amount);
  if(next===previous)return;
  if(!map) {
    if(cell!=null){store.cellQuality??=[];map=store.cellQuality[cell]??={};}
    else if(finished)map=store.finishedQuality??={};else map=store.quality??={};
  }
  map[i]=next;
}
export function configureSupply(node,overrides) {
  if(node.process!=='source')throw new Error('Паспорт поставки доступен только на внешнем источнике.');
  const i=node.outputs[0];
  node.sourceQuality=makeStream(keys[i],1,overrides);
  return node.sourceQuality;
}

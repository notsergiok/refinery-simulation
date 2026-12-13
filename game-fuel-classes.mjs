// At the plant boundary a tonne is counted once, even if several specification
// limits hold. Store additive evidence alongside the weighted commercial lot.
// Neither a month's blended assay nor an accelerated window can recover this
// distribution after the fact.
import {M} from './scenario-data.mjs';
import {screenFuel} from './model/fuel-classes.mjs';
import {referenceGrade,gradeDeviations} from './reference-products.mjs';
import {screeningLimits} from './model/product-standards.mjs';

export function additionalFuelLimits(product){
  const {sulfurWtPct,...extra}=screeningLimits(product==='gasoline'?'ai-92':'diesel-C');
  return extra;
}
const road={gasoline:Object.entries(additionalFuelLimits('gasoline')),diesel:Object.entries(additionalFuelLimits('diesel'))};
const productFor=m=>m===M.gasoline?'gasoline':m===M.diesel||m===M.finishedDiesel?'diesel':null;
const counts=()=>({K5:0,K4:0,K3:0,K2:0,outside:0,unknown:0});
function profile(){
  return {totalT:0,sulfur:counts(),screened:counts(),indicative:counts(),partialT:0,failed:{},missing:{}};
}

// Transport shares immutable assays between receipts. Cache the comparison,
// never the masses. The two commercial checks below are separate from the
// environmental class, so a low octane number alone cannot move K5 to K4.
const cache={gasoline:new WeakMap(),diesel:new WeakMap()};
function evaluate(product,sample){
  const target=referenceGrade(sample?.productGrade);
  const grade=target?.product===product?target:null;
  const result=screenFuel(product,sample,{season:grade?.season});
  const {sulfurClass,sulfurMgKg,ecoClass,classes}=result;
  const failed=new Set(classes.K5.failed),missing=new Set(classes.K5.missing);
  let failedRoad=false,missingRoad=false;
  if(grade){
    for(const key of gradeDeviations(grade,sample)){
      if(sample[key]==null){missing.add(key);missingRoad=true;}
      else{failed.add(key);failedRoad=true;}
    }
  }else for(const [key,rule] of road[product]){
    const value=sample[key];
    if(value==null){missing.add(key);missingRoad=true;}
    else if(!Number.isFinite(value)){failed.add(key);missingRoad=true;}
    else if(value<(rule.min??-Infinity)-1e-8||value>(rule.max??Infinity)+1e-8){failed.add(key);failedRoad=true;}
  }
  const other=sulfurMgKg==null?'unknown':'outside';
  const screened=ecoClass??(classes.K5.invalid.length?'unknown':other);
  const indicative=failedRoad||screened==='outside'?'outside':missingRoad?'unknown':screened;
  return {sulfur:sulfurClass??other,screened,indicative,
    partial:ecoClass!=null&&classes[ecoClass].status==='partial',failed,missing};
}
function credit(map,key,t){map[key]=(map[key]??0)+t;}
function addBatch(dst,row,t){
  dst.totalT+=t;
  dst.sulfur[row.sulfur]+=t;
  dst.screened[row.screened]+=t;
  dst.indicative[row.indicative]+=t;
  if(row.partial)dst.partialT+=t;
  for(const field of row.failed)credit(dst.failed,field,t);
  for(const field of row.missing)credit(dst.missing,field,t);
}
export function recordFuelSale(lot,material,sample,tonnes){
  const product=productFor(material);
  if(!product||!(tonnes>0))return;
  const assays=cache[product];
  let row=assays.get(sample);
  if(!row){
    row=evaluate(product,sample??{});
    if(sample&&typeof sample==='object')assays.set(sample,row);
  }
  addBatch(lot.fuelClasses??=profile(),row,tonnes);
}
function addProfile(dst,src,t){
  const factor=t/src.totalT;
  dst.totalT+=t;
  dst.partialT+=src.partialT*factor;
  for(const k of ['sulfur','screened','indicative','failed','missing'])
    for(const [field,q] of Object.entries(src[k]))credit(dst[k],field,q*factor);
}
// Projected campaigns scale a measured window to the actual amount posted.
// Calendar rollups keep its original mass, including partial legacy coverage.
export function mergeFuelSales(lot,src,tonnes=src?.totalT){
  if(src?.totalT>0&&tonnes>0)addProfile(lot.fuelClasses??=profile(),src,tonnes);
}

// Accept periodReport(...).sales or individual unaggregated receipts with
// {material,tonnes,quality}. Null profile marks a pre-classification archive.
export function fuelClassBreakdown(sales){
  const result={gasoline:{...profile(),legacyT:0},diesel:{...profile(),legacyT:0}};
  for(const lot of sales){
    const product=productFor(lot.material),t=lot.tonnes;
    if(!product||!(t>0)||!Number.isFinite(t))continue;
    const dst=result[product],src=lot.fuelClasses;
    if(src===undefined){
      addBatch(dst,evaluate(product,lot.quality??{}),t);
      continue;
    }
    const covered=Math.min(t,src?.totalT??0);
    if(covered>0)addProfile(dst,src,covered);
    const unknown=t-covered;
    dst.totalT+=unknown;
    dst.legacyT+=unknown;
    dst.sulfur.unknown+=unknown;
    dst.screened.unknown+=unknown;
    dst.indicative.unknown+=unknown;
  }
  return result;
}

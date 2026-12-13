// Short-window process duties and lot receipts used for a repeated campaign.
// Distinct retail and industrial lots on one meter retain their actual prices.
import {assayBasis,addAssay,readAssay} from './game-history-assay.mjs';
import {recordFuelSale} from './game-fuel-classes.mjs';
import {recordGradeAnalysis,gradeAnalysis} from './grade-analysis.mjs';
const records=new WeakMap();

// Aggregate long runs of identical parcels with one weighted addition.
function collectAssay(rows,index,batch,mass) {
  if(!(mass>0))return;
  let row=rows[index];
  if(!row){rows[index]={mass,batch,pending:mass,sums:null};return;}
  if(row.batch!==batch){
    row.sums=addAssay(row.sums,assayBasis(row.batch),row.pending);
    row.batch=batch;row.pending=0;
  }
  row.mass+=mass;row.pending+=mass;
}
export function sampleAssay(row){
  if(!row)return null;
  if(!row.sums)return row.batch;
  row.sums=addAssay(row.sums,assayBasis(row.batch),row.pending);
  row.pending=0;
  return {material:row.batch.material,...readAssay(row.sums),...gradeAnalysis(row.named,row.mass,row.sums[1])};
}
export function meterPipe(pipe,k,batch,mass,side){collectAssay(pipe.samples[side],k,batch,mass);}
export function meterOffsite(n,m,q,mass) {
  let r=records.get(n);if(!r){r={};records.set(n,r);}
  collectAssay(r,m,q,mass);
}
export function sampledOffsite(n,m){return sampleAssay(records.get(n)?.[m]);}

export function startSampling(graph) {
  for(const {node} of graph.stations)records.delete(node);
  for(const pipe of graph.pipes)pipe.samples={in:[],out:[]};
}
export function meterReaction(n,extent,energy,assays) {
  let r=records.get(n);
  if(!r){r={extent:0,inputs:{},outputs:{},qualities:{inputs:{},outputs:{}},energy:null};records.set(n,r);}
  r.extent+=extent;
  for(const side of ['inputs','outputs'])
    for(const [m,q] of n.recipe[side]){
      const mass=extent*q;
      r[side][m]=(r[side][m]??0)+mass;
      collectAssay(r.qualities[side],m,assays[side][m],mass);
    }
  if(energy){
    r.energy??={};
    for(const key in energy)r.energy[key]=(r.energy[key]??0)+extent*energy[key];
  }
}
export function sampledReaction(n) {
  const r=records.get(n);
  if(!r || !(r.extent>0))return null;
  const coeff=side=>Object.entries(r[side]).map(([m,q])=>[Number(m),q/r.extent]);
  const assays={};
  for(const side of ['inputs','outputs'])assays[side]=Object.fromEntries(Object.entries(r.qualities[side]).map(([m,row])=>[m,sampleAssay(row)]));
  return {recipe:{...n.recipe,inputs:coeff('inputs'),outputs:coeff('outputs')},assays,
    energy:r.energy&&Object.fromEntries(Object.entries(r.energy).map(([k,v])=>[k,v/r.extent]))};
}
export function meterSale(n,m,q,batch,offer) {
  let sales=records.get(n);if(!sales){sales={};records.set(n,sales);}
  const row=sales[m]??={};
  const key=batch?.productGrade?offer.marketId+'|'+batch.productGrade:offer.marketId;
  collectAssay(row,key,batch,q);
  if(batch?.productGrade&&batch.densityKgM3>0)recordGradeAnalysis(row[key].named??={},batch,q,q/batch.densityKgM3);
  row[key].offer=offer;
  recordFuelSale(row[key],m,batch,q);
}
export function sampledSales(n,m) {
  const lots=Object.values(records.get(n)?.[m]??{});
  const total=lots.reduce((a,l)=>a+l.mass,0);
  return lots.map(l=>({share:l.mass/total,offer:l.offer,batch:sampleAssay(l),fuelClasses:l.fuelClasses}));
}

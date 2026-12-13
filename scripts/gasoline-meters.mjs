import {M,MATERIALS} from '../scenario-data.mjs';

const sum=(rows,fn)=>rows.reduce((s,r)=>s+fn(r),0);
// Use delivered, not injected, quantities at the blend boundary. The plant
// ledger keeps the original material on the incoming side of a regraded line.
export function gasolineMeters(world,report){
  const groups=new Map(world.groups.map(g=>[g.id,g.type]));
  const mixers=new Set(['blend','etherDosing','card:1.06']);
  const streams=report.streams;
  const readings=new Map();
  for(const line of streams){
    if(line.direction!=='incoming'||line.fromGroupId===line.toGroupId||
      !mixers.has(groups.get(line.toGroupId))||mixers.has(groups.get(line.fromGroupId)))continue;
    const m=line.material,external=groups.get(line.fromGroupId)?.startsWith('import:')??false;
    const key=m+'|'+external;
    if(!readings.has(key))readings.set(key,{material:m,label:MATERIALS[m],external,delivered:0,
      received:external?world.inputByMaterial[m]/1000:null,shipped:external?null:world.soldByMaterial[m]/1000});
    readings.get(key).delivered+=line.tonnes/1000;
  }
  const gasoline=report.materials.find(r=>r.material===M.gasoline);
  const sales=report.sales.filter(r=>r.material===M.gasoline&&r.tonnes>0);
  const total=sum(sales,r=>r.tonnes);
  const quality=total>0?{density:null,ron:null,sulfurPpm:null}:null;
  if(total>0&&sales.every(s=>s.quality?.densityKgM3>0)){
    const volume=s=>s.tonnes/s.quality.densityKgM3;
    const v=sum(sales,volume);
    quality.density=total/v;
    if(sales.every(s=>Number.isFinite(s.quality.ron)))quality.ron=sum(sales,s=>volume(s)*s.quality.ron)/v;
  }
  if(total>0&&sales.every(s=>Number.isFinite(s.quality?.sulfurMgKg)))
    quality.sulfurPpm=sum(sales,s=>s.tonnes*s.quality.sulfurMgKg)/total;
  const direct=streams.some(r=>r.direction==='incoming'&&r.material===M.sweetFccNaphtha&&
    groups.get(r.toGroupId)==='etherDosing'&&r.acceptedMaterial===M.gasoline);
  const base=direct?(gasoline?.consumed??0)/1000:sum(streams.filter(r=>r.direction==='produced'&&r.material===M.gasoline&&
    ['blend','card:1.06'].includes(groups.get(r.groupId))),r=>r.tonnes)/1000;
  // An ether skid consumes base gasoline before re-making the same grade.
  // Cancel that intermediate. A direct FCC base is reclassified on receipt.
  const output=gasoline?(gasoline.produced-(direct?0:gasoline.consumed))/1000:0;
  return {base,output,metered:[...readings.values()].sort((a,b)=>b.delivered-a.delivered),
    quality,road:sum(sales.filter(s=>s.marketId==='roadGasoline'),r=>r.tonnes)/1000};
}

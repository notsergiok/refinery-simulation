// Short-window process duties and lot receipts used for a repeated campaign.
// Distinct retail and industrial lots on one meter retain their actual prices.
const records=new WeakMap();
export function startSampling(graph) {
  for(const {node} of graph.stations)records.delete(node);
}
export function meterReaction(n,extent,energy) {
  let r=records.get(n);
  if(!r){r={extent:0,inputs:{},outputs:{},energy:{}};records.set(n,r);}
  r.extent+=extent;
  for(const side of ['inputs','outputs'])
    for(const [m,q] of n.recipe[side])r[side][m]=(r[side][m]??0)+extent*q;
  if(energy)for(const key in energy)r.energy[key]=(r.energy[key]??0)+extent*energy[key];
}
export function sampledReaction(n) {
  const r=records.get(n);
  if(!r || !(r.extent>0))return null;
  const coeff=side=>Object.entries(r[side]).map(([m,q])=>[Number(m),q/r.extent]);
  return {recipe:{...n.recipe,inputs:coeff('inputs'),outputs:coeff('outputs')},
    energy:Object.fromEntries(Object.entries(r.energy).map(([k,v])=>[k,v/r.extent]))};
}
export function meterSale(n,m,q,batch,offer) {
  let sales=records.get(n);if(!sales){sales={};records.set(n,sales);}
  const row=sales[m]??={};
  let lot=row[offer.marketId];
  if(!lot)lot=row[offer.marketId]={tonnes:0,offer,sulfur:0,volume:0,ron:0,cetane:0,temperature:0,pressure:0,batch};
  const vol=q/batch.densityKgM3;
  lot.tonnes+=q;lot.sulfur+=q*batch.sulfurWtPct;lot.volume+=vol;
  lot.ron+=vol*(batch.ron??0);lot.cetane+=vol*(batch.cetane??0);
  lot.temperature+=q*batch.temperatureC;lot.pressure+=q*batch.pressureBar;
}
export function sampledSales(n,m) {
  const lots=Object.values(records.get(n)?.[m]??{});
  const total=lots.reduce((a,l)=>a+l.tonnes,0);
  return lots.map(l=>({share:l.tonnes/total,offer:l.offer,batch:{material:l.batch.material,
    sulfurWtPct:l.sulfur/l.tonnes,densityKgM3:l.tonnes/l.volume,
    ron:l.batch.ron==null?null:l.ron/l.volume,cetane:l.batch.cetane==null?null:l.cetane/l.volume,
    pressureBar:l.pressure/l.tonnes,temperatureC:l.temperature/l.tonnes}}));
}

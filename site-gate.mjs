// Settle provisional dispatch receipts exactly once, before archiving midnight.
// Physical throughput meters are cumulative and feed campaign fitting. Only
// the commercial postings change. Instant transfers have no pipe hold-up.
import {usesFuelDispatch} from './site-policy.mjs';
import {M} from './scenario-data.mjs';
import {dispatchUtilities,domesticShare} from './utility-dispatch.mjs';
import {planProductPools} from './product-pools.mjs';
import {bindScopePipe,recordScopeTransaction} from './game-scope-history.mjs';
import {addAssay,readAssay} from './game-history-assay.mjs';
import {recordEnergy,energyFields} from './game-energy-ledger.mjs';
import {postMoney} from './game-money.mjs';
import {mergeFuelSales} from './game-fuel-classes.mjs';

const labels={energy:'Топливная система и генерация',gasoline:'Смешение бензинов',
  diesel:'Смешение дизельных топлив',kerosene:'Керосиновый пул',fuelOil:'Смешение тяжёлых остатков'};
const expanded=s=>s.length===2?addAssay(null,s[1],s[0]):s;
const keyOf=(nodeId,m)=>nodeId+'|'+m;
function measurements(world,book,scope){
  const offsite={},received={},sold=new Map(),reclassifiedIn={},samples={},offsiteQuality={};
  const burners=new Map(world.groups.filter(g=>['card:2.09','card:5.05'].includes(g.type))
    .map(g=>[g.id,{feed:0,methane:0,used:0}]));
  const group=id=>book.scopes['process:'+id]?.groupId;
  for(const k in scope){
    const [kind,id,m]=book.keys[k],sample=scope[k],t=sample[0];
    if(kind==='incoming'){
      const [a,b,,map]=book.edges[id],dest=map?.[m]??m;
      if(dest!==m)reclassifiedIn[dest]=(reclassifiedIn[dest]??0)+t;
      const row=dest===M.fuelGas&&burners.get(group(b));
      if(row&&group(a)!==group(b)){row.feed+=t;if(m===M.methane)row.methane+=t;}
    }else if(kind==='offsite'||kind==='received'){
      const entries=kind==='received'?received:offsite;
      (entries[m]??=[]).push({id,k,sample});
      if(kind==='offsite')samples[m]=addAssay(samples[m],expanded(sample));
    }else if(kind==='sold')sold.set(keyOf(id,m),k);
    else if(kind==='consumed'&&m===M.fuelGas){
      const row=burners.get(group(id));if(row)row.used+=t;
    }
  }
  for(const [m,s] of Object.entries(samples))offsiteQuality[m]=readAssay(s);
  let assignedMethaneT=0;
  for(const b of burners.values())if(b.feed)assignedMethaneT+=b.methane*Math.min(1,b.used/b.feed);
  return {offsite,received,sold,offsiteQuality,assignedMethaneT,reclassifiedIn};
}
function saleParcel(lot,share,sampleValues){
  const {key:id,material,terminalId,terminal,tonnes,marketId,grade,sample:s}=lot;
  const q=sampleValues(s,tonnes);
  if(s.sulfurWeight<tonnes*(1-1e-9))q.sulfurWtPct=q.sulfurMgKg=null;
  if(s.densityWeight<tonnes*(1-1e-9))q.densityKgM3=null;
  for(const k of ['ron','cetane'])if(s[k+'Weight']<s.volume*(1-1e-9))q[k]=null;
  return {id,material,terminalId,terminal,tonnes,domesticT:tonnes*share,marketId,grade,unitPrice:lot.revenue/tonnes,quality:q};
}
function shrink(lot,tonnes){
  const scale=tonnes/lot.tonnes;
  lot.tonnes=tonnes;lot.revenue*=scale;
  for(const k in lot.sample)lot.sample[k]*=scale;
  if(lot.fuelClasses){
    const old=lot.fuelClasses;
    delete lot.fuelClasses;
    mergeFuelSales(lot,old,tonnes);
  }
}
export function activeGate(world){
  const p=world.sitePolicy;
  return world.engineeringMode&&p&&(p.pools||usesFuelDispatch(p.mode));
}
export function settleGate(world,book,data,record,sampleValues){
  const {mode,pools:poolsEnabled}=world.sitePolicy;
  const {plant,scope}=data,q=plant.quantities,opening=plant.startStock??{};
  const {offsite,received,sold,offsiteQuality,assignedMethaneT,reclassifiedIn}=measurements(world,book,scope);
  const lots=plant.sales.map(l=>{
    const m=l.material;
    return saleParcel(l,domesticShare(q.produced[m]??0,q.received[m]??0,opening[m]??0,
      reclassifiedIn[m]??0,m===M.fuelGas?assignedMethaneT:0),sampleValues);
  });
  const parcels=new Map(lots.map(l=>[l.id,l]));
  const utilities=usesFuelDispatch(mode)?dispatchUtilities({...q,lots,offsiteQuality,assignedMethaneT,
    reclassifiedIn,mode,opening,prices:world.prices,purchaseRubles:plant.purchaseRubles,energy:plant.energy}):null;
  const gate=plant.gate={days:1,utilities,poolsEnabled:!!poolsEnabled,pools:[],
    soldBeforeT:lots.reduce((s,l)=>s+l.tonnes,0),revenueDeltaRubles:0,purchasesDeltaRubles:0,operatingCreditRubles:0};
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const original=id=>nodes.get(id)??{id};
  function meter(name){
    const groupId='site-gate-'+name,id='group:'+groupId,label=labels[name];
    book.scopes[id]??={id,kind:'group',groupId,label};
    return {id:groupId+'-meter',groupId,label};
  }
  function transfer(from,to,m,t,quality){
    const id='site-gate-'+from.id+'-'+to.id+'-'+m;
    const edge={id,from:from.id,to:to.id,label:from.label+' → '+to.label};
    const write=bindScopePipe(book,edge,from,to,world);
    write(scope,m,t,quality,'in');
    write(scope,m,t,quality,'out');
  }
  function count(category,m,t){
    const field=category==='received'?'input':category;
    world[field]+=t;world[field+'ByMaterial'][m]+=t;
  }
  function cancel(category,m,t){
    count(category,m,-t);
    q[category][m]=Math.max(0,q[category][m]-t);
  }
  // Keep the historical source/sink in balance even with several terminals
  // for the same grade. Use original samples on both sides of each transfer.
  function redirect(row,energy,steam){
    const {material:m,tonnes:t}=row,kind=steam?'received':'offsite';
    const ratio=Math.min(1,t/q[kind][m]);
    for(const {id,k,sample} of (steam?received:offsite)[m]){
      const basis=expanded(sample),quality=readAssay(basis),node=original(id);
      if(ratio===1)delete scope[k];else scope[k]=addAssay(null,basis,1-ratio);
      transfer(steam?energy:node,steam?node:energy,m,sample[0]*ratio,quality);
    }
    cancel(kind,m,t);
    if(steam)plant.purchaseRubles[m]=Math.max(0,plant.purchaseRubles[m]-row.costRubles);
  }
  const changed=new Set();
  function divert(row,dest){
    const parcel=parcels.get(row.id),{material:m,terminalId,quality,unitPrice}=parcel,t=row.tonnes;
    if(!(t>0)||t>parcel.domesticT+1e-7)throw new Error('Недостаточно собственного продукта для отбора');
    parcel.domesticT=Math.max(0,parcel.domesticT-t);
    parcel.tonnes=Math.max(0,parcel.tonnes-t);
    const source=original(terminalId);
    if(source.soldTonnes!=null)source.soldTonnes-=t;
    cancel('sold',m,t);
    gate.revenueDeltaRubles-=t*unitPrice;
    changed.add(keyOf(terminalId,m));
    transfer(source,dest,m,t,quality);
    return {id:row.id,material:m,terminalId,terminal:parcel.terminal,quality,unitPrice,tonnes:t};
  }
  if(utilities){
    const energy=meter('energy'),u=utilities.totals;
    for(const r of utilities.withdrawals){
      if(r.from==='offsite')redirect(r,energy,false);
      else Object.assign(r,divert(r,energy));
    }
    for(const r of utilities.replacements)redirect(r,energy,true);
    for(const r of utilities.purchases){
      count('received',r.material,r.tonnes);
      record(world,'received',r.material,r.tonnes,r.costRubles,energy,null,r.quality);
    }
    for(const r of utilities.inputs)record(world,'consumed',r.material,r.tonnes,0,energy,null,r.quality);
    for(const r of utilities.outputs){
      record(world,'produced',r.material,r.tonnes,0,energy,null,r.quality);
      if(r.material!==M.steam&&r.material!==M.hpSteam){
        count('offsite',r.material,r.tonnes);
        record(world,'offsite',r.material,r.tonnes,0,energy,null,r.quality);
      }
    }
    // Furnace heat already sits on process meters. Post only the extra
    // first-law boundary of the utility island, including rejected heat.
    if(u.chpKWh+u.boilerKWh>0){
      const duty=Object.fromEntries(energyFields.map(k=>[k,0]));
      Object.assign(duty,{fuelKWh:u.chpKWh+u.boilerKWh,generatedKWh:u.generatedKWh,
        boundaryOutputKWh:u.steamKWh,exhaustRejectionKWh:u.lossKWh});
      recordEnergy(data,{node:energy,recipe:{}},1,duty);
      world.generatedKWh+=u.generatedKWh;
    }
    gate.purchasesDeltaRubles=u.purchasedRubles-u.steamCreditRubles;
    gate.operatingCreditRubles=u.operatingCreditRubles=plant.utilityCredit??0;
  }
  if(poolsEnabled)gate.pools=planProductPools(lots,world.prices);
  for(const batch of gate.pools){
    const node=meter(batch.pool);
    batch.inputs=batch.inputs.map(input=>{
      const r=divert(input,node);
      record(world,'consumed',r.material,r.tonnes,0,node,null,r.quality);
      return r;
    });
    const {material:m,tonnes:t,quality,quote}=batch,revenue=t*quote.pricePerTonne;
    record(world,'produced',m,t,0,node,null,quality);
    record(world,'sold',m,t,revenue,node,quote,quality);
    count('sold',m,t);
    gate.revenueDeltaRubles+=revenue;
  }
  // A terminal can have several grades in one day. Restore the assays of
  // only the remaining grades instead of prorating a mixed measurement.
  for(const key of changed)delete scope[sold.get(key)];
  for(const lot of plant.sales){
    if(!changed.has(keyOf(lot.terminalId,lot.material)))continue;
    const parcel=parcels.get(lot.key);
    shrink(lot,parcel.tonnes);
    recordScopeTransaction(world,book,scope,'sold',lot.material,lot.tonnes,original(lot.terminalId),parcel.quality);
  }
  if(changed.size)plant.sales=plant.sales.filter(l=>l.tonnes>0);
  postMoney(world,'revenue',gate.revenueDeltaRubles);
  postMoney(world,'purchases',gate.purchasesDeltaRubles);
  postMoney(world,'operating',-gate.operatingCreditRubles);
  postMoney(world,'cash',gate.revenueDeltaRubles-gate.purchasesDeltaRubles+gate.operatingCreditRubles);
}

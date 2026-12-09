// Averaged production campaigns. Stoichiometric extents are fitted to measured
// one-second operations subject to material conservation on each connected
// material network. A positive storage trend can continue only to its limit.
import {recordProcessing,recordTransaction} from './game-ledger.mjs';
import {inventoryQuality,receiveQuality,rawQuality,productQuality,mixedAssay,supplyQuality,passport} from './game-transport.mjs';
import {processWork} from './game-transport-process.mjs';
import {saleOffer} from './game-transport-market.mjs';
import {startSampling,sampledSales,sampledReaction} from './game-transport-sample.mjs';
import {fitSaleGrades} from './game-transport-constraints.mjs';
import {fitToCapacity} from './campaign-fit.mjs';

const forecasts = new WeakMap();
const total = a => a.reduce((n,x) => n+x,0);

// Several apparatus can share a published block balance. Their measured
// extents all use the same primary-feed basis, including in an averaged
// campaign. Each constraint ties successive sites of that one unit together.
function tieExtents(jobs) {
  const previous=new Map();
  for(const job of jobs) if(job.recipe?.coupled) {
    const last=previous.get(job.node.groupId);
    if(last) {
      const key='coupled:'+job.node.id;
      last.terms.push([key,1]);job.terms.push([key,-1]);
    }
    previous.set(job.node.groupId,job);
  }
}

function network(world, graph) {
  const count = world.soldByMaterial.length;
  const index = new Map(graph.stations.map(({node},i) => [node,i]));
  const parents = new Int32Array(index.size * count).map((_,i)=>i);
  function root(i) {
    while (i !== parents[i]) { parents[i]=parents[parents[i]]; i=parents[i]; }
    return i;
  }
  const key = (n,m) => root(index.get(n)*count+m);
  const stores = [], transactions = [], incoming=new Map();
  function store(stock, materials, capacity, n, finished,limits,owner=n,cell) {
    const indices = [...new Set(materials)];
    stores.push({stock,indices,capacity,n,owner,cell,finished,limits,keys:indices.map(i => key(n,i))});
  }
  for(const {edge,source,dest,materials} of graph.pipes) for(const m of materials)
    parents[key(source,m)] = key(dest,m);
  for(const {node:n} of graph.stations) {
    store(n.stock,[...n.inputs,...n.outputs],n.capacity,n,n.finished,n.compartmentLimits);
    if(n.recipe) {
      const basis=total(n.recipe.inputs.map(([,v])=>v));
      transactions.push({node:n,recipe:n.recipe,basis,limit:n.nominalRate*n.setting,
        meter:()=>n.reactionExtent??0,
        terms:[...n.recipe.inputs.map(([m,v])=>[key(n,m),-v]),...n.recipe.outputs.map(([m,v])=>[key(n,m),v])]});
    } else if(['source','sink','sale'].includes(n.process)) {
      const supply=n.process==='source';
      for(const m of (supply?n.outputs:n.inputs))
        transactions.push({node:n,m,limit:n.nominalRate*n.setting,
          meter:()=>n.boundaryByMaterial?.[m]??0,terms:[[key(n,m),supply?1:-1]]});
    }
  }
  for(const {edge,source,materials} of graph.pipes)
    edge.cells.forEach((v,j)=>store(v,materials,edge.cellCapacity,source,null,edge.compartmentLimits,edge,j));
  for (const pipe of graph.pipes) {
    pipe.campaignMeter=new Float64Array(pipe.materials.length);
    if(!incoming.has(pipe.dest))incoming.set(pipe.dest,[]);
    incoming.get(pipe.dest).push(pipe);
  }
  tieExtents(transactions);
  return {transactions,stores,graph,index,count,key,incoming};
}

function sample(net) {
  return {
    meters: net.transactions.map(tx=>tx.meter()),
    samples: net.stores.map(s=>s.indices.map(i=>s.stock[i]>1e-8?inventoryQuality(s.owner,i,s.cell):null)),
    stocks: net.stores.map(s=>s.indices.map(i=>s.stock[i])),
    travel: net.graph.stations.map(({node})=>node.travel),
    lineTravel: net.graph.pipes.map(({edge})=>edge.travel.slice()),
    deliveries:net.graph.pipes.map(p=>p.campaignMeter.slice())
  };
}

// A material island may have one-way branches. Check that fitted unit
// transactions can actually be routed, without reversing a valve or sharing
// more pipe capacity between grades than the pipe can deliver.
function canRoute(supplies, arcs) {
  const N=supplies.length, source=N, sink=N+1;
  const g=Array.from({length:N+2},()=>[]);
  function link(a,b,room) {
    const forward={to:b,room,reverse:g[b].length}, back={to:a,room:0,reverse:g[a].length};
    g[a].push(forward);g[b].push(back);
  }
  let needed=0;
  for(let i=0;i<N;i++) {
    if(supplies[i]>0) link(source,i,supplies[i]);
    if(supplies[i]<0) {link(i,sink,-supplies[i]);needed-=supplies[i];}
  }
  if(needed<1e-10) return true;
  for(const [a,b,room] of arcs) link(a,b,room);
  const tolerance=1e-9*Math.max(1,needed);
  let shipped=0;
  while(needed-shipped>tolerance) {
    const via=Array(N+2).fill(-1), chosen=Array(N+2), queue=[source]; via[source]=source;
    for(let i=0;i<queue.length && via[sink]===-1;i++) {
      const current=queue[i];
      for(const path of g[current]) if(path.room>1e-12 && via[path.to]===-1) {
        via[path.to]=current;chosen[path.to]=path;queue.push(path.to);
      }
    }
    if(via[sink]===-1) return false;
    let increment=needed-shipped;
    for(let i=sink;i!==source;i=via[i]) increment=Math.min(increment,chosen[i].room);
    for(let i=sink;i!==source;i=via[i]) {
      chosen[i].room-=increment;g[i][chosen[i].reverse].room+=increment;
    }
    shipped+=increment;
  }
  return true;
}

function routable(net,columns,start,end,period) {
  const balance=Array.from({length:net.count},()=>new Float64Array(net.index.size));
  const arcs=balance.map(()=>[]);
  for(const c of columns) {
    const n=net.index.get(c.node ?? c.store.n);
    if(c.store) balance[c.i][n]-=c.sign*c.fitted;
    else if(c.recipe) {
      for(const [i,q] of c.recipe.inputs) balance[i][n]-=q*c.fitted;
      for(const [i,q] of c.recipe.outputs) balance[i][n]+=q*c.fitted;
    } else balance[c.m][n]+=(c.node.process==='source'?1:-1)*c.fitted;
  }
  net.graph.pipes.forEach((p,j)=>{
    const observed=end.deliveries[j].map((v,k)=>v-start.deliveries[j][k]),all=total(observed);
    if(all<=1e-12) return;
    for(let i=0;i<p.materials.length;i++) if(observed[i]>0)
      arcs[p.materials[i]].push([net.index.get(p.source),net.index.get(p.dest),
        p.edge.throughput*period*observed[i]/all]);
  });
  return balance.every((b,i)=>canRoute(b,arcs[i]));
}

// A growing buffer receives a real assay during repeated operation. Apply
// the measured inlet blend to its added tonnes instead of scaling up old stock.
function incomingQuality(net,store,i) {
  const {n,owner,cell}=store;
  if(cell!=null) {
    if(cell>0)return inventoryQuality(owner,i,cell-1);
    return n.overlap?.includes(i)?productQuality(n,i):inventoryQuality(n,i);
  }
  if(n.process==='source')return supplyQuality(n);
  const production=processWork(n)?.outputs?.[i];
  let batch=production,weight=production ? (n.recipe.outputs.find(([m])=>m===i)?.[1]??0)*n.rate : 0;
  for(const pipe of net.incoming.get(n)??[]) {
    const k=pipe.materials.indexOf(i),rate=pipe.edge.deliveryRates?.[k]??0;
    if(rate<=0)continue;
    const incoming=inventoryQuality(pipe.edge,i);
    batch=weight?mixedAssay(batch,weight,incoming,rate):incoming;
    weight+=rate;
  }
  return batch??rawQuality(n,i);
}
function profile(net,start,end,prev,period,allowStorage) {
  const columns=[];
  let gross=0;
  net.transactions.forEach((tx,j)=>{
    const amount=end.meters[j]-start.meters[j];
    if(amount>1e-12) {
      const c={...tx,amount};
      if(tx.recipe){
        const measured=sampledReaction(tx.node);
        c.recipe=measured?.recipe??tx.node.recipe;
        c.energy=measured?.energy;
        c.basis=total(c.recipe.inputs.map(([,v])=>v));
        c.terms=[...c.recipe.inputs.map(([m,v])=>[net.key(c.node,m),-v]),
          ...c.recipe.outputs.map(([m,v])=>[net.key(c.node,m),v]),
          ...tx.terms.filter(([key])=>typeof key==='string')];
      }else if(c.node.process==='sale'){
        c.lots=sampledSales(c.node,c.m);
        if(!c.lots.length){
          const batch=inventoryQuality(c.node,c.m);
          c.lots=[{share:1,offer:saleOffer(c.m,batch),batch}];
        }
        c.salePrice=total(c.lots.map(l=>l.share*l.offer.pricePerTonne));
      }
      if(c.node?.type==='blend' && c.node.key==='mixer' && c.recipe?.inputs.length===2){
        // A variable-ratio gasoline mixer meters each inlet independently.
        // Tying them to the transient sample ratio makes stationarity
        // algebraically impossible even if that ratio changes by only 1 ppm.
        const totalFeed=c.basis, product=c.recipe.outputs[0][0];
        for(let k=0;k<c.recipe.inputs.length;k++){
          const [m,coefficient]=c.recipe.inputs[k];
          if(!(coefficient>0))continue;
          const primary=k===0, recipe={...c.recipe,inputs:[[m,1]],outputs:[[product,1]],cost:primary?c.recipe.cost:0};
          const energy=Object.fromEntries(Object.entries(c.energy??{}).map(([name,value])=>[name,value/totalFeed]));
          columns.push({...c,amount:amount*coefficient,basis:1,recipe,energy,secondaryBlend:!primary,
            limit:primary?c.limit:c.node.nominalRate*c.node.outputRateFactor,
            terms:[[net.key(c.node,m),-1],[net.key(c.node,product),1]]});
        }
      }else columns.push(c);
      gross+=amount;
    }
  });
  const drift = [];
  let moving=0;
  net.stores.forEach((s,j)=>{
    const d=end.stocks[j].map((quantity,k)=>quantity-start.stocks[j][k]);
    drift.push(d);
    for(let k=0;k<d.length;k++) {
      const mass=d[k],old=prev?.[j]?.[k];
      moving+=Math.abs(mass);
      // A nearly constant stock trend is a batch being filled or drawn down.
      // Oscillating hold-up in a coke cycle does not qualify as long-term storage.
      if(allowStorage && !s.finished && !s.owner.receivingLots && old != null && Math.abs(mass)>1e-9 &&
          Math.abs(mass-old)<Math.abs(mass)*0.075)
        columns.push({store:s,i:s.indices[k],amount:Math.abs(mass),sign:Math.sign(mass),
          terms:[[s.keys[k],-Math.sign(mass)]]});
    }
  });
  for(const c of columns)
    if(c.store && c.sign>0)c.batch=incomingQuality(net,c.store,c.i);
  fitSaleGrades(net,columns);
  const fitted=fitToCapacity(columns,period);
  let distortion=0, measuredNet=0;
  const changes = new Map();
  for(let j=0;j<columns.length;j++) {
    const c=columns[j];
    c.fitted=fitted[j];
    distortion+=Math.abs(c.amount-c.fitted);
    if(c.store && c.fitted>1e-13) {
      if(!changes.has(c.store)) changes.set(c.store,[]);
      changes.get(c.store).push([c.i,c.sign*c.fitted]);
      measuredNet+=c.fitted;
    }
  }
  // Reject startup and unstable measurements. A sample with no boundary flow
  // can still be a slug progressing through a long pipeline.
  const scale=Math.max(1e-9,gross);
  const changingQuality=net.stores.some((s,j)=>s.indices.some((m,k)=>{
    const a=start.samples[j][k], b=end.samples[j][k];
    if(!a || !b || a===b)return false;
    return Math.abs(a.sulfurWtPct-b.sulfurWtPct)>.002*Math.max(.001,a.sulfurWtPct,b.sulfurWtPct)
      || Math.abs(a.ron-b.ron)>.05 || Math.abs(a.cetane-b.cetane)>.05
      || a.tbpFractions && b.tbpFractions && a.tbpFractions.some((v,i)=>Math.abs(v-b.tbpFractions[i])>.001);

  }));
  const reachable=routable(net,columns,start,end,period);
  return {columns,changes,drift,period,reachable,changingQuality,distortion:distortion/scale,unsettled:Math.max(0,moving-measuredNet)/scale,
    travel:end.travel.map((v,i)=>v-start.travel[i]),
    lineTravel:end.lineTravel.map((a,i)=>a.map((v,k)=>v-start.lineTravel[i][k]))};
}

// If a custom topology has not settled, solve the stricter apparatus-level
// balance. Forward transfers are nonnegative columns with their own observed
// grade split and pipe capacity. An isolated branch can thus idle while an
// independent, productive branch continues. Recalibrate after a short horizon.
function localBalance(net,p,start,end,period,prices,cash) {
  const key=(n,m)=>net.index.get(n)*net.count+m;
  const jobs=p.columns.filter(c=>!c.store).map(c=>{
    const terms=c.recipe
      ? [...c.recipe.inputs.map(([m,q])=>[key(c.node,m),-q]),...c.recipe.outputs.map(([m,q])=>[key(c.node,m),q])]
      : [[key(c.node,c.m),c.node.process==='source'?1:-1]];
    return {...c,terms:[...terms,...(c.gradeTerms??[])]};
  });
  tieExtents(jobs);
  const financial=cycleCash(p,prices);
  if(financial.net<0 && cash<2*(financial.purchases+financial.operating)) {
    // At a cash boundary retain only campaigns able to finance themselves.
    const currency=net.count*net.index.size;
    for(const job of jobs) {
      const rate=job.recipe ? -(job.recipe.cost??0) : job.node.process==='source'
        ? -(job.node.price??prices[job.m]) : job.node.process==='sale'?job.salePrice:0;
      if(rate) job.terms.push([currency,rate]);
    }
  }
  const lines=[];
  net.graph.pipes.forEach((pipe,j)=>{
    const flows=end.deliveries[j].map((v,k)=>v-start.deliveries[j][k]),all=total(flows);
    for(let k=0;k<flows.length;k++) if(flows[k]>1e-12) {
      const m=pipe.materials[k];
      lines.push({amount:flows[k],limit:pipe.edge.throughput*flows[k]/all,
        terms:[[key(pipe.source,m),-1],[key(pipe.dest,m),1]]});
    }
  });
  const variables=[...jobs,...lines];
  const fitted=fitToCapacity(variables,period);
  jobs.forEach((c,i)=>c.fitted=fitted[i]);
  return {...p,columns:jobs,changes:new Map(),reachable:true,cash:undefined};
}

function cycleCash(profile,prices) {
  let purchases=0,operating=0,revenue=0;
  for(const c of profile.columns) {
    if(c.recipe) operating+=c.fitted*(c.recipe.cost??0);
    else if(c.node?.process==='sale') revenue+=c.fitted*c.salePrice;
    else if(c.node?.process==='source') purchases+=c.fitted*(c.node.price??prices[c.m]);
  }
  return {purchases,operating,revenue,net:revenue-purchases-operating};
}

function allowedCycles(w,p,requested,prices) {
  if (!p.cash) p.cash=cycleCash(p,prices);
  let count=requested;
  if(p.cash.net<0) {
    const reserve=(p.cash.purchases+p.cash.operating)*2/p.period;
    count=Math.min(count,Math.max(0,w.cash-reserve)/-p.cash.net);
  }
  for(const [s,changes] of p.changes) {
    let growth=0;
    for(const [i,d] of changes) {
      growth+=d;
      if(d<0) count=Math.min(count,s.stock[i]/-d);
      const reagentLimit=s.limits?.[i]??(s.stock===s.n.stock ? s.n.feedLimits?.find(([m])=>m===i)?.[1] : null);
      if(d>0 && reagentLimit!=null) count=Math.min(count,Math.max(0,reagentLimit-s.stock[i])/d);
    }
    if(growth>0) count=Math.min(count,Math.max(0,s.capacity-total(s.stock))/growth);
  }
  return Math.max(0,Math.floor(count));
}

function apply(w,net,p,count,prices) {
  for(const c of p.columns) {
    const amount=c.fitted*count, n=c.node;
    if(c.store) {
      // A boundary-limited subtraction can round a few ulps past zero.
      if(c.sign>0)receiveQuality(c.store.owner,c.i,c.store.stock[c.i],c.batch??passport(c.i),amount,c.store.cell);
      c.store.stock[c.i]=Math.max(0,c.store.stock[c.i]+c.sign*amount);
    }
    else if(c.recipe) {
      n.processedTonnes+=amount*c.basis;
      if(!c.secondaryBlend)n.reactionExtent=(n.reactionExtent??0)+amount;
      const legacy=c.recipe.energyKWhPerT??0;
      w.generatedKWh=(w.generatedKWh??0)+amount*(c.energy?.generatedKWh??Math.max(0,legacy));
      w.consumedKWh=(w.consumedKWh??0)+amount*(c.energy?.electricityKWh??Math.max(0,-legacy));
      recordProcessing(w,c,amount,c.energy);
      if(c.recipe.distillation) w.distilledTonnes+=amount*(c.recipe.primaryBasis??c.recipe.inputs[0][1]);
    } else {
      n.boundaryByMaterial[c.m]+=amount;
      if(n.process==='source') {
        w.input+=amount;w.inputByMaterial[c.m]+=amount;
        recordTransaction(w,'received',c.m,amount,amount*(n.price??prices[c.m]),n);
      }
      else if(n.process==='sale') {
        w.sold+=amount;w.soldByMaterial[c.m]+=amount;n.soldTonnes+=amount;
        for(const lot of c.lots)recordTransaction(w,'sold',c.m,amount*lot.share,amount*lot.share*lot.offer.pricePerTonne,n,lot.offer,lot.batch);
      }
      else {w.offsite+=amount;w.offsiteByMaterial[c.m]+=amount;recordTransaction(w,'offsite',c.m,amount,0,n);}
    }
  }
  w.cash=Math.max(0,w.cash+p.cash.net*count);
  w.purchases+=p.cash.purchases*count; w.operating+=p.cash.operating*count; w.revenue+=p.cash.revenue*count;
  net.graph.stations.forEach(({node},i)=>node.travel+=p.travel[i]*count);
  net.graph.pipes.forEach(({edge},i)=>p.lineTravel[i].forEach((v,k)=>edge.travel[k]+=v*count));
  w.time+=p.period*count;
}

// A forecast is tied to a topology generation, clock and observed operating
// point. Controls and construction invalidate it. Remainders use the exact
// solver, retaining the filling/unloading phase and physical stock in each cell.
export function advanceCampaign(w,seconds,graph,step,prices) {
  if(!Number.isFinite(seconds)||seconds<0) throw new Error('Некорректный интервал времени.');
  const elapsed=w.remainder+seconds;
  let left=Math.floor(elapsed+1e-10);
  w.remainder=Math.max(0,elapsed-left);
  let exactSeconds=0,projectedSeconds=0;
  if(!left) return {exactSeconds,projectedSeconds};
  let c=forecasts.get(w);
  if(!c||c.net.graph!==graph||c.time!==w.time) {
    const net=network(w,graph);
    const connectedCard=graph.coupledGroups.length>0 && graph.pipes.some(p=>!p.edge.groupId && (p.source.cardId || p.dest.cardId));
    c={net,period:graph.cokerGroups.size?360:32,time:w.time,sinceEdit:w.time,connectedCard,start:sample(net),taken:0,attempts:0};
    forecasts.set(w,c);
  }
  while(left>0) {
    if(c.profile) {
      const p=c.profile;
      const cap=Math.min(Math.floor(left/c.period),c.validCycles);
      const cycles=allowedCycles(w,p,cap,prices);
      if(cycles>0) {
        apply(w,c.net,p,cycles,prices);
        left-=cycles*c.period; projectedSeconds+=cycles*c.period; c.validCycles-=cycles;
      }
      if(c.validCycles<=0||cycles<cap) {
        c.profile=null;c.start=sample(c.net);c.taken=0;c.attempts=0;c.previous=null;
        continue;
      }
      if(left>0) {step(w,left);exactSeconds+=left;left=0;}
      break;
    }
    const run=Math.min(left,c.period-c.taken);
    if(c.taken===0)startSampling(graph);
    graph.measuring=true;
    try { step(w,run); } finally { graph.measuring=false; }
    c.taken+=run;left-=run;exactSeconds+=run;
    if(c.taken<c.period) break;
    const end=sample(c.net);
    let p=profile(c.net,c.start,end,c.previous,c.period,true);
    if(c.attempts>=7 && (!p.reachable || p.distortion>=0.015 || p.unsettled>=0.025)) {
      p=localBalance(c.net,p,c.start,end,c.period,prices,w.cash);
      // A conservative stationary lower-throughput regime for an unresolved
      // transient is intentionally short-lived; the exact solver rechecks it.
      p.fallback=true;
    }
    c.previous=p.drift; c.start=end; c.taken=0;c.attempts++;
    if(p.reachable && (!p.changingQuality || c.attempts>=8) && (p.distortion<0.015 && p.unsettled<0.025 || p.fallback)) {
      c.profile=p;
      // Periodically remeasure even a stationary campaign. A still evolving
      // fallback gets short projections and hence more frequent physical samples.
      // A newly connected process card can still be filling successive
      // headers. Recheck unresolved startup hourly on its first operating day.
      // Settled production retains the normal weekly horizon.
      const recentCardStartup=c.connectedCard && w.time-c.sinceEdit<86400;
      const fallbackSeconds=recentCardStartup?3600:43200;
      c.validCycles=p.changingQuality?1:p.fallback
        ? Math.max(1,Math.floor(fallbackSeconds/c.period)) : p.changes.size ? 120 : Math.max(1,Math.floor(604800/c.period));
    }
  }
  c.time=w.time;
  return {exactSeconds,projectedSeconds};
}

// The interactive clock yields between exact steps. A measured production
// cycle, once available, can advance an entire interval in one bounded call.
export function campaignSlice(w, graph, due, exactLimit, prices, force) {
  const c=forecasts.get(w);
  if(c?.net.graph===graph && c.time===w.time && c.profile) {
    const cap=Math.min(c.validCycles,Math.floor((due+w.remainder)/c.period));
    if(cap>0) {
      const cycles=allowedCycles(w,c.profile,cap,prices);
      if(cycles>0)return cycles*c.period-w.remainder;
      forecasts.delete(w); // A physical stock or cash constraint requires a fresh measurement.
    } else if(!force && due+w.remainder<c.period)return 0;
  }
  return Math.min(due,exactLimit);
}

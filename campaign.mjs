// Averaged production campaigns. Stoichiometric extents are fitted to measured
// one-second operations subject to material conservation on each connected
// material network. A positive storage trend can continue only to its limit.
import {purchasePrice,operatingPrice} from './project-prices.mjs';
import {postMoney,availableFunds} from './game-money.mjs';
import {recordProcessing,recordTransaction} from './game-ledger.mjs';
import {receivedMaterial} from './feed-services.mjs';
import {rekeyAssay,inventoryQuality,receiveQuality,rawQuality,productQuality,mixedAssay,supplyQuality,passport,changingAssay} from './game-transport.mjs';
import {processWork,validBlendRatio} from './game-transport-process.mjs';
import {saleOffer} from './game-transport-market.mjs';
import {startSampling,sampledSales,sampledReaction,sampledOffsite,sampleAssay} from './game-transport-sample.mjs';
import {fittedPipeFlows} from './campaign-flow.mjs';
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
  // Keep fresh feed and converted stock on distinct vertices when their
  // material code is identical. A net yield alone would let the cycle fit
  // send fresh gasoline through the doser without consuming its ether.
  const outlets=new Map();
  for(const {node} of graph.stations)if(node.overlap?.length)outlets.set(node,index.size+outlets.size);
  const size=index.size+outlets.size;
  const outputIndex=(n,m)=>n.overlap?.includes(m)?outlets.get(n):index.get(n);
  const parents = new Int32Array(size * count).map((_,i)=>i);
  function root(i) {
    while (i !== parents[i]) { parents[i]=parents[parents[i]]; i=parents[i]; }
    return i;
  }
  const key = (n,m,out=false) => root((out?outputIndex(n,m):index.get(n))*count+m);
  const stores = [], transactions = [], incoming=new Map();
  function store(stock, materials, capacity, n, finished,limits,owner=n,cell) {
    const indices = [...new Set(materials)];
    stores.push({stock,indices,capacity,n,owner,cell,finished,limits,keys:indices.map(i => key(n,i,cell!=null))});
  }
  for(const {edge,source,dest,materials} of graph.pipes) for(const m of materials)
    parents[key(source,m,true)] = key(dest,receivedMaterial(edge,m));
  for(const {node:n,charge} of graph.stations) {
    store(n.stock,[...n.inputs,...n.outputs],n.capacity,n,n.finished,n.compartmentLimits);
    if(n.recipe) {
      const basis=total(n.recipe.inputs.map(([,v])=>v));
      // A campaign spans full 360-second cycles. Each alternating coke
      // drum receives the common furnace charge for only half a cycle.
      const limit=charge?Math.min(n.nominalRate*n.setting,charge.limit)*.5:n.nominalRate*n.setting;
      transactions.push({node:n,recipe:n.recipe,basis,limit,
        meter:()=>n.reactionExtent??0,
        terms:[...n.recipe.inputs.map(([m,v])=>[key(n,m),-v]),...n.recipe.outputs.map(([m,v])=>[key(n,m,true),v])]});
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
  return {transactions,stores,graph,index,count,key,incoming,outputIndex,size};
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
    for(const [k,carried] of pipe.materials.entries()){
      const rate=pipe.edge.deliveryRates?.[k]??0;
      if(rate<=0 || receivedMaterial(pipe.edge,carried)!==i)continue;
      const incoming=rekeyAssay(inventoryQuality(pipe.edge,carried),i);
      batch=weight?mixedAssay(batch,weight,incoming,rate):incoming;
      weight+=rate;
    }
  }
  return batch??rawQuality(n,i);
}
function profile(net,start,end,prev,period,allowStorage,prices) {
  const columns=[];
  let gross=0;
  net.transactions.forEach((tx,j)=>{
    const amount=end.meters[j]-start.meters[j];
    if(amount>1e-12) {
      const c={...tx,amount};
      if(tx.recipe){
        c.limit=Math.min(c.limit,tx.node.nominalRate*(processWork(tx.node)?.maxLoadFraction??1));
        const measured=sampledReaction(tx.node);
        c.recipe=measured?.recipe??tx.node.recipe;
        c.energy=measured?.energy;
        c.assays=measured?.assays;
        c.basis=total(c.recipe.inputs.map(([,v])=>v));
        c.terms=[...c.recipe.inputs.map(([m,v])=>[net.key(c.node,m),-v]),
          ...c.recipe.outputs.map(([m,v])=>[net.key(c.node,m,true),v]),
          ...tx.terms.filter(([key])=>typeof key==='string')];
      }else if(c.node.process==='sale'){
        c.lots=sampledSales(c.node,c.m);
        if(!c.lots.length){
          const batch=inventoryQuality(c.node,c.m);
          c.lots=[{share:1,offer:saleOffer(c.m,batch,prices),batch}];
        }
        c.salePrice=total(c.lots.map(l=>l.share*l.offer.pricePerTonne));
      }
      if(c.node?.process==='sink')c.offsiteAssay=sampledOffsite(c.node,c.m)??rawQuality(c.node,c.m);
      if(c.node?.type==='blend' && c.node.key==='mixer' && c.recipe?.inputs.length===2 &&
          !validBlendRatio(c.node.blendRatio)){
        // A fixed ratio must keep both quantities in the same extent.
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
            terms:[[net.key(c.node,m),-1],[net.key(c.node,product,true),1]]});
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
  const changingQuality=net.stores.some((s,j)=>s.indices.some((m,k)=>
    changingAssay(start.samples[j][k],end.samples[j][k])));
  const transfers=fittedPipeFlows(net,columns,start,end,period),reachable=transfers!==null;
  return {columns,changes,drift,period,reachable,transfers,changingQuality,distortion:distortion/scale,unsettled:Math.max(0,moving-measuredNet)/scale,
    travel:end.travel.map((v,i)=>v-start.travel[i]),
    lineTravel:end.lineTravel.map((a,i)=>a.map((v,k)=>v-start.lineTravel[i][k]))};
}

// If a custom topology has not settled, solve the stricter apparatus-level
// balance. Forward transfers are nonnegative columns with their own observed
// grade split and pipe capacity. An isolated branch can thus idle while an
// independent, productive branch continues. Recalibrate after a short horizon.
function localBalance(net,p,start,end,period,prices,cash) {
  const key=(n,m,out=false)=>(out?net.outputIndex(n,m):net.index.get(n))*net.count+m;
  const jobs=p.columns.filter(c=>!c.store).map(c=>{
    const terms=c.recipe
      ? [...c.recipe.inputs.map(([m,q])=>[key(c.node,m),-q]),...c.recipe.outputs.map(([m,q])=>[key(c.node,m,true),q])]
      : [[key(c.node,c.m),c.node.process==='source'?1:-1]];
    return {...c,terms:[...terms,...(c.gradeTerms??[])]};
  });
  tieExtents(jobs);
  const financial=cycleCash(p,prices);
  if(financial.net<0 && cash<2*(financial.purchases+financial.operating)) {
    // At a cash boundary retain only campaigns able to finance themselves.
    const currency=net.count*net.size;
    for(const job of jobs) {
      const rate=job.recipe ? -operatingPrice(job.recipe,job.energy,prices,job.secondaryBlend) : job.node.process==='source'
        ? -purchasePrice(prices,job.m,job.node.price) : job.node.process==='sale'?job.salePrice:0;
      if(rate) job.terms.push([currency,rate]);
    }
  }
  const lines=[];
  net.graph.pipes.forEach((pipe,j)=>{
    const flows=end.deliveries[j].map((v,k)=>v-start.deliveries[j][k]),all=total(flows);
    for(let k=0;k<flows.length;k++) if(flows[k]>1e-12) {
      const m=pipe.materials[k];
      lines.push({pipe,k,m,amount:flows[k],limit:pipe.edge.throughput*flows[k]/all,
        terms:[[key(pipe.source,m,true),-1],[key(pipe.dest,receivedMaterial(pipe.edge,m)),1]]});
    }
  });
  const variables=[...jobs,...lines];
  const fitted=fitToCapacity(variables,period);
  jobs.forEach((c,i)=>c.fitted=fitted[i]);
  const transfers=lines.map((l,i)=>({pipe:l.pipe,k:l.k,m:l.m,intake:fitted[i+jobs.length],delivery:fitted[i+jobs.length]}));
  return {...p,columns:jobs,transfers,changes:new Map(),reachable:true,cash:undefined};
}

// A mass-conserving fit can be far from the physical meters during startup.
// In particular a refinery that has just filled its first delivery line can
// project zero sales, or extrapolate an unrepresentative trickle to full load.
// Compare individual transfers so opposing errors cannot cancel out.
function changingBoundary(p){
  let metered=0,fitted=0,error=0;
  for(const c of p.columns){
    if(c.recipe||c.store)continue;
    metered+=c.amount;
    fitted+=c.fitted;
    error+=Math.abs(c.amount-c.fitted);
  }
  return error>.02*Math.max(1e-8,metered,fitted);
}

function cycleCash(profile,prices) {
  let purchases=0,operating=0,revenue=0;
  for(const c of profile.columns) {
    if(c.recipe) operating+=c.fitted*operatingPrice(c.recipe,c.energy,prices,c.secondaryBlend);
    else if(c.node?.process==='sale') revenue+=c.fitted*c.salePrice;
    else if(c.node?.process==='source') purchases+=c.fitted*purchasePrice(prices,c.m,c.node.price);
  }
  return {purchases,operating,revenue,net:revenue-purchases-operating};
}

function allowedCycles(w,p,requested,prices) {
  if (!p.cash) p.cash=cycleCash(p,prices);
  let count=requested;
  if(p.cash.net<0) {
    const reserve=(p.cash.purchases+p.cash.operating)*2/p.period;
    count=Math.min(count,Math.max(0,availableFunds(w)-reserve)/-p.cash.net);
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
      recordProcessing(w,c,amount,c.energy,c.assays);
      if(c.recipe.distillation) w.distilledTonnes+=amount*(c.recipe.primaryBasis??c.recipe.inputs[0][1]);
    } else {
      n.boundaryByMaterial[c.m]+=amount;
      if(n.process==='source') {
        w.input+=amount;w.inputByMaterial[c.m]+=amount;
        recordTransaction(w,'received',c.m,amount,amount*purchasePrice(prices,c.m,n.price),n,null,supplyQuality(n));
      }
      else if(n.process==='sale') {
        w.sold+=amount;w.soldByMaterial[c.m]+=amount;n.soldTonnes+=amount;
        for(const lot of c.lots)recordTransaction(w,'sold',c.m,amount*lot.share,amount*lot.share*lot.offer.pricePerTonne,n,lot.offer,lot.batch,lot.fuelClasses);
      }
      else {w.offsite+=amount;w.offsiteByMaterial[c.m]+=amount;recordTransaction(w,'offsite',c.m,amount,0,n,null,c.offsiteAssay);}
    }
  }
  const income=p.cash.revenue*count,purchases=p.cash.purchases*count,operating=p.cash.operating*count;
  postMoney(w,'cash',income-purchases-operating);
  postMoney(w,'purchases',purchases);
  postMoney(w,'operating',operating);
  postMoney(w,'revenue',income);
  for(const flow of p.transfers){
    const {pipe,m,intake,delivery}=flow;
    if(intake>0)pipe.history?.(m,intake*count,flow.inAssay,'in');
    if(delivery>0)pipe.history?.(m,delivery*count,flow.outAssay,'out');
  }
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
  if(!c||c.net.graph!==graph||c.time!==w.time||c.prices!==prices) {
    const net=network(w,graph);
    const connectedCard=graph.coupledGroups.length>0 && graph.pipes.some(p=>!p.edge.groupId && (p.source.cardId || p.dest.cardId));
    c={net,prices,observed:0,period:graph.cokerGroups.size?360:32,time:w.time,sinceEdit:w.time,connectedCard,start:sample(net),taken:0,attempts:0};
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
    c.observed+=c.period;
    if(c.observed<c.recheck){
      // The exact solver has already posted all receipts, stocks and sales.
      // Preserve the previous window's stock trend for the next comparison.
      c.previous=end.stocks.map((a,j)=>a.map((v,k)=>v-c.start.stocks[j][k]));
      c.start=end;c.taken=0;c.attempts++;
      continue;
    }
    let p=profile(c.net,c.start,end,c.previous,c.period,true,prices);
    // In a design study an unresolved loop can oscillate indefinitely. After
    // sampling at least 16 complete cycles and allowing time for line fill,
    // reconcile the last cycle to a stationary, capacity-limited flowsheet.
    const freeze=w.forecastOnly && c.observed>=Math.max(16*c.period,1800);
    const unsettled=!p.reachable || p.distortion>=0.015 || p.unsettled>=0.025;
    if((freeze&&(unsettled||p.changingQuality||c.observed>=Math.max(24*c.period,3600))) || (!w.forecastOnly&&c.attempts>=7&&unsettled)) {
      p=localBalance(c.net,p,c.start,end,c.period,prices,availableFunds(w));
      // A conservative stationary lower-throughput regime for an unresolved
      // transient is intentionally short-lived; the exact solver rechecks it.
      p.fallback=true;
    }
    c.previous=p.drift; c.start=end; c.taken=0;c.attempts++;
    if(freeze && p.fallback){
      // Allow up to a further half-hour only if the measured boundary still
      // disagrees with the stationary fit. Check at eight-cycle intervals
      // rather than solving a large constrained system every 32 seconds.
      if(c.observed<3600 && changingBoundary(p)){
        c.recheck=Math.min(3600,c.observed+8*c.period);
        continue;
      }
      w.forecastApproximation=true;
    }
    if(p.reachable && (freeze || !p.changingQuality || c.attempts>=8) && (p.distortion<0.015 && p.unsettled<0.025 || p.fallback)) {
      for(const flow of p.transfers){
        flow.inAssay=sampleAssay(flow.pipe.samples.in[flow.k]);
        flow.outAssay=sampleAssay(flow.pipe.samples.out[flow.k]);
      }
      c.profile=p;
      // Periodically remeasure even a stationary campaign. A still evolving
      // fallback gets short projections and hence more frequent physical samples.
      // A newly connected process card can still be filling successive
      // headers. Recheck unresolved startup hourly on its first operating day.
      // Settled production retains the normal weekly horizon.
      const recentCardStartup=c.connectedCard && w.time-c.sinceEdit<86400;
      const fallbackSeconds=recentCardStartup?3600:43200;
      if(w.forecastOnly && (freeze || (!p.changingQuality && !p.fallback))) {
        // The storage bounds in allowedCycles still end a campaign early.
        c.validCycles=Math.floor(360*86400/c.period);
      } else if(p.changingQuality)c.validCycles=1;
      else if(p.fallback)c.validCycles=Math.max(1,Math.floor(fallbackSeconds/c.period));
      else c.validCycles=p.changes.size?120:Math.max(1,Math.floor(604800/c.period));
    }
  }
  c.time=w.time;
  return {exactSeconds,projectedSeconds};
}

// The interactive clock yields between exact steps. A measured production
// cycle, once available, can advance an entire interval in one bounded call.
export function campaignSlice(w, graph, due, exactLimit, prices, force) {
  const c=forecasts.get(w);
  if(c?.net.graph===graph && c.time===w.time && c.prices===prices && c.profile) {
    const cap=Math.min(c.validCycles,Math.floor((due+w.remainder)/c.period));
    if(cap>0) {
      const cycles=allowedCycles(w,c.profile,cap,prices);
      if(cycles>0)return cycles*c.period-w.remainder;
      forecasts.delete(w); // A physical stock or cash constraint requires a fresh measurement.
    } else if(!force && due+w.remainder<c.period)return 0;
  }
  return Math.min(due,exactLimit);
}

// Averaged production campaigns. Stoichiometric extents are fitted to measured
// one-second operations subject to material conservation on each connected
// material network. A positive storage trend can continue only to its limit.
const forecasts = new WeakMap();
const norm = v => Math.sqrt(dot(v,v));
const total = a => a.reduce((n,x) => n+x,0);
const dot = (a,b) => a.reduce((n,x,i) => n+x*b[i],0);

function network(world, graph) {
  const count = world.soldByMaterial.length;
  const index = new Map(graph.stations.map(({node},i) => [node,i]));
  const parents = new Int32Array(index.size * count).map((_,i)=>i);
  function root(i) {
    while (i !== parents[i]) { parents[i]=parents[parents[i]]; i=parents[i]; }
    return i;
  }
  const key = (n,m) => root(index.get(n)*count+m);
  const stores = [], transactions = [];
  function store(stock, materials, capacity, n, finished) {
    const indices = [...new Set(materials)];
    stores.push({stock, indices, capacity, n, finished, keys:indices.map(i => key(n,i))});
  }
  for(const {edge,source,dest,materials} of graph.pipes) for(const m of materials)
    parents[key(source,m)] = key(dest,m);
  for(const {node:n} of graph.stations) {
    store(n.stock,[...n.inputs,...n.outputs],n.capacity,n,n.finished);
    if(n.recipe) {
      const basis=total(n.recipe.inputs.map(([,v])=>v));
      transactions.push({node:n,recipe:n.recipe,basis,limit:n.nominalRate*n.setting,
        meter:()=>n.processedTonnes/basis,
        terms:[...n.recipe.inputs.map(([m,v])=>[key(n,m),-v]),...n.recipe.outputs.map(([m,v])=>[key(n,m),v])]});
    } else if(['source','sink','sale'].includes(n.process)) {
      const supply=n.process==='source';
      for(const m of (supply?n.outputs:n.inputs))
        transactions.push({node:n,m,limit:n.nominalRate*n.setting,
          meter:()=>n.boundaryByMaterial?.[m]??0,terms:[[key(n,m),supply?1:-1]]});
    }
  }
  for(const {edge,source,materials} of graph.pipes)
    for(const cell of edge.cells) store(cell,materials,edge.cellCapacity,source,null);
  for (const pipe of graph.pipes) pipe.campaignMeter=new Float64Array(pipe.materials.length);
  return {transactions,stores,graph,index,count};
}

function sample(net) {
  return {
    meters: net.transactions.map(tx=>tx.meter()),
    stocks: net.stores.map(s=>s.indices.map(i=>s.stock[i])),
    travel: net.graph.stations.map(({node})=>node.travel),
    lineTravel: net.graph.pipes.map(({edge})=>edge.travel.slice()),
    deliveries:net.graph.pipes.map(p=>p.campaignMeter.slice())
  };
}

// Project nonnegative measured rates onto A·q = 0. Rows enumerate material
// islands, columns are boundary transactions, reactions and (when observed)
// inventory changes. Working in relative rates keeps trace reagents represented.
function conservativeFit(columns) {
  if(!columns.length) return [];
  const rows=new Map();
  // Setpoint-controlled crude/water purchases and primary throughput carry
  // more weight than the phase-dependent purge measured in a short cycle.
  const weights=columns.map(c=>c.recipe?.distillation || c.node?.process==='source' && !c.node.control ? 64 : 1);
  for(let j=0;j<columns.length;j++) for(const [key,factor] of columns[j].terms) {
    if(!rows.has(key)) rows.set(key,new Float64Array(columns.length));
    rows.get(key)[j] += columns[j].amount * factor / weights[j];
  }
  let basis=[];
  const excluded=new Set();
  for(let trial=0;trial<=columns.length;trial++) {
    basis=[];
    for(const original of rows.values()) {
      const row=Float64Array.from(original);
      for(const j of excluded) row[j]=0;
      const initial=norm(row);
      if(!initial) continue;
      for(const q of basis) {
        const d=dot(q,row);
        for(let i=0;i<row.length;i++) row[i]-=d*q[i];
      }
      const mag=norm(row);
      if(mag<=initial*1e-9) continue;
      for(let i=0;i<row.length;i++) row[i]/=mag;
      basis.push(row);
    }
    const factors=columns.map((_,j)=>excluded.has(j)?0:weights[j]);
    for(const q of basis) {
      const d=dot(factors,q);
      for(let i=0;i<factors.length;i++) factors[i]-=d*q[i];
    }
    for(let i=0;i<factors.length;i++) factors[i]/=weights[i];
    const worst=factors.reduce((idx,v,i)=>v<factors[idx]?i:idx,0);
    if(factors[worst]>=-1e-9) return factors.map(f=>Math.max(0,f));
    excluded.add(worst);
  }
  return columns.map(()=>0);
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

function profile(net,start,end,prev,period,allowStorage) {
  const columns=[];
  let gross=0;
  net.transactions.forEach((tx,j)=>{
    const amount=end.meters[j]-start.meters[j];
    if(amount>1e-12) {
      columns.push({...tx,amount});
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
      if(allowStorage && !s.finished && old != null && Math.abs(mass)>1e-9 &&
          Math.abs(mass-old)<Math.abs(mass)*0.075)
        columns.push({store:s,i:s.indices[k],amount:Math.abs(mass),sign:Math.sign(mass),
          terms:[[s.keys[k],-Math.sign(mass)]]});
    }
  });
  const factors=conservativeFit(columns);
  let multiplier=1, distortion=0, measuredNet=0;
  for(let j=0;j<columns.length;j++) {
    const c=columns[j];
    if(c.limit!=null && factors[j]*c.amount>0)
      multiplier=Math.min(multiplier,c.limit*period/(factors[j]*c.amount));
  }
  const changes = new Map();
  for(let j=0;j<columns.length;j++) {
    const c=columns[j];
    c.fitted=c.amount*factors[j]*multiplier;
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
  const reachable=routable(net,columns,start,end,period);
  return {columns,changes,drift,period,reachable,distortion:distortion/scale,unsettled:Math.max(0,moving-measuredNet)/scale,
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
    return {...c,terms};
  });
  const financial=cycleCash(p,prices);
  if(financial.net<0 && cash<2*(financial.purchases+financial.operating)) {
    // At a cash boundary retain only campaigns able to finance themselves.
    const currency=net.count*net.index.size;
    for(const job of jobs) {
      const rate=job.recipe ? -(job.recipe.cost??0) : job.node.process==='source'
        ? -(job.node.price??prices[job.m]) : job.node.process==='sale'?prices[job.m]:0;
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
  const factors=conservativeFit(variables);
  let multiplier=1;
  for(let i=0;i<variables.length;i++) if(factors[i]>0) {
    const v=variables[i];
    multiplier=Math.min(multiplier,v.limit*period/(v.amount*factors[i]));
  }
  jobs.forEach((c,i)=>c.fitted=c.amount*factors[i]*multiplier);
  return {...p,columns:jobs,changes:new Map(),reachable:true,cash:undefined};
}

function cycleCash(profile,prices) {
  let purchases=0,operating=0,revenue=0;
  for(const c of profile.columns) {
    if(c.recipe) operating+=c.fitted*(c.recipe.cost??0);
    else if(c.node?.process==='sale') revenue+=c.fitted*prices[c.m];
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
      const reagentLimit=s.stock===s.n.stock ? s.n.feedLimits?.find(([m])=>m===i)?.[1] : null;
      if(d>0 && reagentLimit!=null) count=Math.min(count,Math.max(0,reagentLimit-s.stock[i])/d);
    }
    if(growth>0) count=Math.min(count,Math.max(0,s.capacity-total(s.stock))/growth);
  }
  return Math.max(0,Math.floor(count));
}

function apply(w,net,p,count) {
  for(const c of p.columns) {
    const amount=c.fitted*count, n=c.node;
    if(c.store) {
      // A boundary-limited subtraction can round a few ulps past zero.
      c.store.stock[c.i]=Math.max(0,c.store.stock[c.i]+c.sign*amount);
    }
    else if(c.recipe) {
      n.processedTonnes+=amount*c.basis;
      if(c.recipe.distillation) w.distilledTonnes+=amount*c.recipe.inputs[0][1];
    } else {
      n.boundaryByMaterial[c.m]+=amount;
      if(n.process==='source') {w.input+=amount;w.inputByMaterial[c.m]+=amount;}
      else if(n.process==='sale') {w.sold+=amount;w.soldByMaterial[c.m]+=amount;n.soldTonnes+=amount;}
      else {w.offsite+=amount;w.offsiteByMaterial[c.m]+=amount;}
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
    c={net,period:graph.cokerGroups.size?360:32,time:w.time,start:sample(net),taken:0,attempts:0};
    forecasts.set(w,c);
  }
  while(left>0) {
    if(c.profile) {
      const p=c.profile;
      const cap=Math.min(Math.floor(left/c.period),c.validCycles);
      const cycles=allowedCycles(w,p,cap,prices);
      if(cycles>0) {
        apply(w,c.net,p,cycles);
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
    if(p.reachable && (p.distortion<0.015 && p.unsettled<0.025 || p.fallback)) {
      c.profile=p;
      // Periodically remeasure even a stationary campaign. A still evolving
      // fallback gets short projections and hence more frequent physical samples.
      c.validCycles=p.fallback
        ? Math.max(12,Math.floor(43200/c.period)) : p.changes.size ? 120 : Math.max(1,Math.floor(604800/c.period));
    }
  }
  c.time=w.time;
  return {exactSeconds,projectedSeconds};
}

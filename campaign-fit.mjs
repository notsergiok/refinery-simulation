import {M} from './scenario-data.mjs';

function norm(row){
  let sum=0;
  for(let i=0;i<row.length;i++)sum+=row[i]*row[i];
  return Math.sqrt(sum);
}

// A material balance normally touches a few pipes and one apparatus.
// Keep the nonzero positions of each normalized row in ascending order:
// skipping exact zeros retains the original order of floating point sums.
function dot(row,q){
  const {indices,values}=q;
  let sum=0;
  for(let j=0;j<indices.length;j++){
    const i=indices[j];
    sum+=row[i]*values[i];
  }
  return sum;
}
function subtract(row,q,d){
  const {indices,values}=q;
  for(let j=0;j<indices.length;j++){
    const i=indices[j];
    row[i]-=d*values[i];
  }
}

// Project nonnegative measured rates onto A·q = 0. Rows enumerate material
// islands, columns are boundary transactions, reactions and (when observed)
// inventory changes. Working in relative rates keeps trace reagents represented.
export function fitToCapacity(columns,period) {
  if(!columns.length)return [];
  const rows=new Map();
  // Weight setpoint-controlled purchasing and primary throughput more strongly
  // than the phase-dependent purge measured in a short cycle.
  const weights=columns.map(c=>{
    const metered=c.node?.process==='source'&&!c.node.control;
    // A crude inlet at its exact setpoint for the entire interval is observed more
    // reliably than transitional sales or a purge after a grade change.
    // Unconstrained observations remain soft even at full throughput.
    if(metered&&c.m===M.crude&&Math.abs(c.amount-c.limit*period)<=1e-8*c.amount)return 1024;
    return c.recipe?.distillation||metered?64:1;
  });
  const ceiling=columns.map((c,i)=>c.limit==null ? Infinity : c.limit*period*weights[i]/c.amount);
  for(const [j,c] of columns.entries())for(const [key,factor] of c.terms){
    if(!rows.has(key))rows.set(key,new Float64Array(columns.length));
    rows.get(key)[j]+=c.amount*factor/weights[j];
  }

  if(columns.length>=220){
    const fast=constrainedProjection(rows,weights,ceiling);
    if(fast)return columns.map((c,i)=>fast[i]*c.amount/weights[i]);
  }
  // Starting at the feasible zero-flow point, project the observations on the
  // mass, reaction-extent and cash equations. Walk towards that solution only
  // up to the next binding valve/nameplate. Fix it and refit the remaining
  // degrees of freedom, so other suppliers can continue serving a shared buyer.
  const feasible=new Float64Array(columns.length),fixed=new Map();
  for(let trial=0;trial<=columns.length;trial++){
    const basis=[];
    for(const original of rows.values()){
      const row=Float64Array.from(original);
      let right=0;
      for(const [i,x] of fixed){right-=row[i]*x;row[i]=0;}
      const initial=norm(row);
      if(!initial)continue;
      for(const q of basis){
        const d=dot(row,q);
        if(d===0)continue;
        subtract(row,q,d);
        right-=d*q.right;
      }
      const mag=norm(row);
      if(mag<=initial*1e-9)continue;
      const indices=[];
      for(let i=0;i<row.length;i++)if(row[i]!==0){
        row[i]/=mag;
        indices.push(i);
      }
      basis.push({values:row,indices,right:right/mag});
    }
    const target=weights.map((w,i)=>fixed.get(i)??w);
    for(const q of basis){
      const d=dot(target,q)-q.right;
      if(d!==0)subtract(target,q,d);
    }
    let fraction=1,bind=-1,bound=0;
    for(let i=0;i<target.length;i++){
      if(fixed.has(i))continue;
      const limit=Math.max(0,Math.min(ceiling[i],target[i]));
      if(Math.abs(target[i]-limit)<=1e-10*weights[i])continue;
      const f=(limit-feasible[i])/(target[i]-feasible[i]);
      if(f<fraction){fraction=Math.max(0,f);bind=i;bound=limit;}
    }
    for(let i=0;i<target.length;i++)feasible[i]+=fraction*(target[i]-feasible[i]);
    if(bind<0)break;
    feasible[bind]=bound;fixed.set(bind,bound);
  }
  return columns.map((c,i)=>Math.min(ceiling[i],Math.max(0,feasible[i]))*c.amount/weights[i]);
}

// For large systems, retain the orthogonal basis and append the constraint
// x[i] = bound after each step. Rebuilding the same rows for every saturated
// pipe made commissioning quadratic in the number of simultaneous closures.
// Two passes suppress round-off along nearly dependent recirculation paths.
function constrainedProjection(rows,weights,ceiling){
  const n=weights.length,basis=[],pinned=new Uint8Array(n);
  function append(values,right){
    const initial=norm(values);
    if(!initial)return;
    for(let pass=0;pass<2;pass++)for(const q of basis){
      const d=dot(values,q);
      if(!d)continue;
      subtract(values,q,d);
      right-=d*q.right;
    }
    const length=norm(values);
    if(length<=initial*1e-10)return;
    const indices=[];
    for(let i=0;i<n;i++)if(values[i]!==0){values[i]/=length;indices.push(i);}
    basis.push({values,indices,right:right/length});
  }
  for(const row of rows.values())append(row.slice(),0);
  const point=new Float64Array(n),target=Float64Array.from(weights);
  let used=0;
  for(let trial=0;trial<=n;trial++){
    while(used<basis.length){
      const q=basis[used++];
      subtract(target,q,dot(target,q)-q.right);
    }
    let fraction=1,bind=-1,bound=0;
    for(let i=0;i<n;i++){
      if(pinned[i])continue;
      const limit=Math.max(0,Math.min(ceiling[i],target[i]));
      if(Math.abs(target[i]-limit)<=1e-10*weights[i])continue;
      const step=(limit-point[i])/(target[i]-point[i]);
      if(step<fraction){fraction=Math.max(0,step);bind=i;bound=limit;}
    }
    for(let i=0;i<n;i++)if(!pinned[i])point[i]+=fraction*(target[i]-point[i]);
    if(bind<0)break;
    pinned[bind]=1;point[bind]=bound;
    const values=new Float64Array(n);values[bind]=1;
    append(values,bound);
  }
  for(let i=0;i<n;i++)point[i]=Math.min(ceiling[i],Math.max(0,point[i]));
  // Use the original elimination solver if round-off could compromise
  // annual mass reconciliation, especially on trace components.
  for(const row of rows.values()){
    let d=0;
    for(let i=0;i<n;i++)d+=row[i]*point[i];
    if(!Number.isFinite(d)||Math.abs(d)>1e-12)return null;
  }
  return point;
}

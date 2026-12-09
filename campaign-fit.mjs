const dot = (a,b) => a.reduce((n,x,i) => n+x*b[i],0);
const norm = v => Math.sqrt(dot(v,v));

// Project nonnegative measured rates onto A·q = 0. Rows enumerate material
// islands, columns are boundary transactions, reactions and (when observed)
// inventory changes. Working in relative rates keeps trace reagents represented.
export function fitToCapacity(columns,period) {
  if(!columns.length)return [];
  const rows=new Map();
  // Weight setpoint-controlled purchasing and primary throughput more strongly
  // than the phase-dependent purge measured in a short cycle.
  const weights=columns.map(c=>c.recipe?.distillation || c.node?.process==='source' && !c.node.control ? 64 : 1);
  const ceiling=columns.map((c,i)=>c.limit==null ? Infinity : c.limit*period*weights[i]/c.amount);
  for(const [j,c] of columns.entries())for(const [key,factor] of c.terms){
    if(!rows.has(key))rows.set(key,new Float64Array(columns.length));
    rows.get(key)[j]+=c.amount*factor/weights[j];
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
        const d=dot(q.row,row);
        for(let i=0;i<row.length;i++)row[i]-=d*q.row[i];
        right-=d*q.right;
      }
      const mag=norm(row);
      if(mag<=initial*1e-9)continue;
      for(let i=0;i<row.length;i++)row[i]/=mag;
      basis.push({row,right:right/mag});
    }
    const target=weights.map((w,i)=>fixed.get(i)??w);
    for(const q of basis){
      const d=dot(target,q.row)-q.right;
      for(let i=0;i<target.length;i++)target[i]-=d*q.row[i];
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

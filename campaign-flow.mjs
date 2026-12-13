// Reconstruct a repeated cycle at the actual pipe boundaries. The measured
// discharge is the starting flow (including circulation). Residual arcs can
// only increase/decrease it within observed directions and available capacity.
import {receivedMaterial} from './feed-services.mjs';

function reconcile(balance, arcs) {
  if(!arcs.length)return balance.every(q=>Math.abs(q)<=1e-12);
  const N=balance.length,source=N,sink=N+1;
  const g=Array.from({length:N+2},()=>[]);
  function link(a,b,room,reverseRoom=0){
    const forward={to:b,room,reverse:g[b].length},back={to:a,room:reverseRoom,reverse:g[a].length};
    g[a].push(forward);g[b].push(back);
    return forward;
  }
  for(const arc of arcs) {
    if(arc.hi<arc.lo-1e-10)return false;
    const guess=Math.max(arc.lo,Math.min(arc.hi,arc.measured));
    balance[arc.a]-=guess;balance[arc.b]+=guess;
    arc.forward=link(arc.a,arc.b,Math.max(0,arc.hi-guess),Math.max(0,guess-arc.lo));
  }
  let needed=0,offered=0;
  for(let i=0;i<N;i++) {
    if(balance[i]>0){link(source,i,balance[i]);offered+=balance[i];}
    if(balance[i]<0){link(i,sink,-balance[i]);needed-=balance[i];}
  }
  let shipped=0;
  const tolerance=1e-11+1e-11*Math.max(needed,offered);
  if(Math.abs(needed-offered)>tolerance)return false;
  while(needed-shipped>tolerance){
    const via=Array(N+2).fill(-1),chosen=Array(N+2),queue=[source];via[source]=source;
    for(let i=0;i<queue.length && via[sink]===-1;i++){
      const n=queue[i];
      for(const path of g[n])if(path.room>1e-14 && via[path.to]===-1){
        via[path.to]=n;chosen[path.to]=path;queue.push(path.to);
      }
    }
    if(via[sink]===-1)return false;
    let increment=needed-shipped;
    for(let i=sink;i!==source;i=via[i])increment=Math.min(increment,chosen[i].room);
    for(let i=sink;i!==source;i=via[i]){
      const chosenPath=chosen[i];chosenPath.room-=increment;g[i][chosenPath.reverse].room+=increment;
    }
    shipped+=increment;
  }
  for(const arc of arcs)arc.delivery=Math.max(0,arc.hi-arc.forward.room);
  return true;
}

export function fittedPipeFlows(net,columns,start,end,period){
  const balance=Array.from({length:net.count},()=>new Float64Array(net.size));
  const arcs=balance.map(()=>[]);
  // Only service codes actually joined by a line share a network solve.
  // Keep a separate vertex for each apparatus AND local material code.
  const families=Array.from({length:net.count},(_,m)=>m);
  function family(m){while(families[m]!==m)m=families[m];return m;}
  const changes=new Map();
  for(const c of columns){
    const n=net.index.get(c.node??c.store.n);
    if(c.store){
      const delta=c.sign*c.fitted;
      balance[c.i][c.store.cell!=null?net.outputIndex(c.store.n,c.i):n]-=delta;
      if(c.store.cell!=null){
        const edge=c.store.owner;
        if(!changes.has(edge))changes.set(edge,new Map());
        const grades=changes.get(edge);
        grades.set(c.i,(grades.get(c.i)??0)+delta);
      }
    }else if(c.recipe){
      for(const [m,q] of c.recipe.inputs)balance[m][n]-=q*c.fitted;
      for(const [m,q] of c.recipe.outputs)balance[m][net.outputIndex(c.node,m)]+=q*c.fitted;
    }else balance[c.m][n]+=(c.node.process==='source'?1:-1)*c.fitted;
  }
  net.graph.pipes.forEach((p,j)=>{
    const observed=end.deliveries[j].map((v,k)=>Math.max(0,v-start.deliveries[j][k]));
    const outTotal=observed.reduce((a,b)=>a+b,0);
    const intake=p.samples.in;
    const inTotal=intake.reduce((a,s)=>a+(s?.mass??0),0);
    const cap=p.edge.throughput*period;
    for(let k=0;k<p.materials.length;k++){
      const m=p.materials[k],delta=changes.get(p.edge)?.get(m)??0;
      const inMass=intake[k]?.mass??0;
      if(!(observed[k]>0 || inMass>0 || delta))continue;
      const inMax=inTotal>0?cap*inMass/inTotal:0,outMax=outTotal>0?cap*observed[k]/outTotal:0;
      const lo=Math.max(0,-delta),hi=Math.min(outMax,inMax-delta);
      const accepted=receivedMaterial(p.edge,m);
      families[family(m)]=family(accepted);
      arcs[m].push({pipe:p,k,m,accepted,delta,measured:observed[k],lo,hi,a:net.outputIndex(p.source,m),b:net.index.get(p.dest)});
    }
  });
  const components=new Map();
  for(let m=0;m<net.count;m++){
    const id=family(m);
    if(!components.has(id))components.set(id,[]);
    components.get(id).push(m);
  }
  const result=[];
  for(const grades of components.values()){
    let residual=balance[grades[0]],rows=arcs[grades[0]];
    if(grades.length>1){
      residual=new Float64Array(grades.length*net.size);
      const offset=new Map(grades.map((m,i)=>[m,i*net.size]));
      rows=[];
      for(const m of grades){
        residual.set(balance[m],offset.get(m));
        for(const arc of arcs[m]){
          arc.a+=offset.get(m);arc.b+=offset.get(arc.accepted);rows.push(arc);
        }
      }
    }
    if(!reconcile(residual,rows))return null;
    for(const a of rows){
      const intake=Math.max(0,a.delivery+a.delta);
      if(intake>0 || a.delivery>0)result.push({pipe:a.pipe,k:a.k,m:a.m,intake,delivery:a.delivery});
    }
  }
  return result;
}

// A common analyzer is one topological vertex, but its quality lanes are
// physically distinct. Keep conserved blend properties when the fitted
// campaign dispatches two sale grades from one material network.
import {M} from './scenario-data.mjs';
import {inventoryQuality,supplyQuality,passport} from './game-transport.mjs';
import {processWork} from './game-transport-process.mjs';

const traffic=new Set([M.diesel,M.finishedDiesel,M.gasoline]);
const properties={
  sulfur:q=>q.sulfurWtPct,volume:q=>1/q.densityKgM3,
  cetaneVolume:q=>q.cetane==null?null:q.cetane/q.densityKgM3,
  octaneVolume:q=>q.ron==null?null:q.ron/q.densityKgM3
};
export function fitSaleGrades(net,columns) {
  const pools=new Map(),watched=new Set();
  for(const c of columns)if(c.node?.process==='sale' && traffic.has(c.m))watched.add(net.key(c.node,c.m));
  if(!watched.size)return;
  function add(c,node,i,factor,q,buyer) {
    const key=net.key(node,i,c.store?.cell!=null||Boolean(c.recipe&&factor>0));
    if(!watched.has(key)||factor===0)return;
    if(!pools.has(key))pools.set(key,{rows:[],buyers:new Set()});
    const pool=pools.get(key);
    pool.rows.push({c,factor,q});
    if(buyer)pool.buyers.add(buyer);
  }
  for(const c of columns) {
    const n=c.node;
    if(c.store){
      const s=c.store,m=c.i;
      if(watched.has(net.key(s.n,m,s.cell!=null)))add(c,s.n,m,-c.sign,c.sign>0?c.batch:inventoryQuality(s.owner,m,s.cell));
    }else if(c.recipe){
      for(const [m,v] of c.recipe.inputs)
        if(watched.has(net.key(n,m)))add(c,n,m,-v,inventoryQuality(n,m));
      for(const [m,v] of c.recipe.outputs)
        if(watched.has(net.key(n,m,true)))add(c,n,m,v,processWork(n)?.outputs?.[m]??passport(m));
    }else if(watched.has(net.key(n,c.m))){
      if(n.process==='source')add(c,n,c.m,1,supplyQuality(n));
      else if(n.process==='sale')
        for(const l of c.lots)add(c,n,c.m,-l.share,l.batch,l.offer.marketId);
      else add(c,n,c.m,-1,inventoryQuality(n,c.m));
    }
  }
  for(const [key,pool] of pools){
    if(pool.buyers.size<2)continue;
    for(const [name,read] of Object.entries(properties)){
      const values=pool.rows.map(r=>read(r.q));
      if(values.some(v=>v==null || !Number.isFinite(v)))continue;
      const lo=Math.min(...values),hi=Math.max(...values);
      if(hi-lo<Math.max(1e-12,1e-6*Math.abs(hi)))continue;
      pool.rows.forEach(({c,factor},k)=>{
        const term=['assay:'+key+':'+name,factor*(values[k]-lo)/(hi-lo)];
        (c.gradeTerms??=[]).push(term);
        c.terms.push(term);
      });
    }
  }
}

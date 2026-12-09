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
  const pools=new Map();
  function add(c,node,i,factor,q,buyer) {
    if(!traffic.has(i)||factor===0)return;
    const key=net.key(node,i);
    if(!pools.has(key))pools.set(key,{rows:[],buyers:new Set()});
    const pool=pools.get(key);
    pool.rows.push({c,factor,q});
    if(buyer)pool.buyers.add(buyer);
  }
  for(const c of columns) {
    const n=c.node;
    if(c.store){
      const s=c.store,m=c.i;
      if(traffic.has(m))add(c,s.n,m,-c.sign,c.sign>0?c.batch:inventoryQuality(s.owner,m,s.cell));
    }else if(c.recipe){
      for(const [m,v] of c.recipe.inputs)
        if(traffic.has(m))add(c,n,m,-v,inventoryQuality(n,m));
      for(const [m,v] of c.recipe.outputs)
        if(traffic.has(m))add(c,n,m,v,processWork(n)?.outputs?.[m]??passport(m));
    }else if(traffic.has(c.m)){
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

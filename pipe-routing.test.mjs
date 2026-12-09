import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutPipes} from './pipe-routing.mjs';
import {createWorld} from './engine.mjs';

function checkSeparated(routes) {
  const prior=[];
  for(const [id,r] of routes) {
    for(const s of r.spans) {
      for(const t of prior) {
        const parallel=Math.abs(s.ux*t.uy-s.uy*t.ux)<1e-8;
        if(!parallel) continue;
        const perpendicular=Math.abs((t.x-s.x)*s.uy-(t.y-s.y)*s.ux);
        if(perpendicular>0.01) continue;
        const a=s.x*s.ux+s.y*s.uy,b=t.x*s.ux+t.y*s.uy;
        const end=b+t.length*(t.ux*s.ux+t.uy*s.uy);
        const overlap=Math.min(a+s.length,Math.max(b,end))-Math.max(a,Math.min(b,end));
        assert.ok(overlap<2,`Coincident pipeline runs on ${id} and ${t.id}`);
      }
    }
    prior.push(...r.spans.map(s=>({...s,id})));
  }
}

test('parallel streams, return lines and shared ports occupy individual tracks',()=>{
  const nodes=[['a',0,0],['b',300,0],['c',350,120],['d',150,130]]
    .map(([id,x,y])=>({id,x,y,type:'tank'}));
  const edges=[['a','b'],['b','a'],['a','b'],['a','c'],['a','d'],['d','b']]
    .map(([from,to],i)=>({id:'p'+i,from,to}));
  const routes=layoutPipes({nodes,edges});
  assert.equal(routes.size,edges.length);
  const aSockets=edges.filter(e=>e.from==='a').map(e=>routes.get(e.id).points[0].join(','));
  assert.equal(new Set(aSockets).size,aSockets.length);
  checkSeparated(routes);
});

test('scenario lines can be individually traced and crossings have bridges',()=>{
  const w=createWorld(),routes=layoutPipes(w);
  assert.equal(routes.size,w.edges.length);
  assert.ok([...routes.values()].some(r=>r.bridges.length>0));
  checkSeparated(routes);
});

test('moving an occupied track keeps adjacent runs separated in a dense retrofit',()=>{
  const nodes=Array.from({length:42},(_,i)=>({id:'N'+i,x:(i%7)*150,y:Math.floor(i/7)*128}));
  let seed=51;
  function site() {
    seed=(seed*1664525+1013904223)>>>0;
    return nodes[Math.floor(seed/2**32*nodes.length)].id;
  }
  const edges=[];
  for(let i=0;i<110;i++) {
    const from=site(),to=site();
    if(from!==to) edges.push({id:'L'+i,from,to});
  }
  checkSeparated(layoutPipes({nodes,edges}));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutPipes} from './pipe-routing.mjs';
import {createWorld} from './engine.mjs';
import {measureLayout} from './layout-quality.mjs';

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
  const world={nodes,edges,groups:[]};
  const classic=layoutPipes(world);
  checkSeparated(classic);
  const optimized=layoutPipes(world,{mode:'optimized'});
  const quality=measureLayout(world,optimized);
  assert.equal(quality.unroutedEdges,0);
  assert.equal(quality.overlaps,0);
  assert.ok(quality.intrusions<measureLayout(world,classic).intrusions);
});


test('optimized orthogonal routes separate parallel and reciprocal streams on both ends',()=>{
  const world={groups:[],nodes:[{id:'a',x:0,y:0},{id:'b',x:440,y:0},{id:'barrier',x:220,y:0}],
    edges:[['a','b'],['b','a'],['a','b'],['b','a']].map(([from,to],i)=>({id:'L'+i,from,to}))};
  const routes=layoutPipes(world,{mode:'optimized'});
  const quality=measureLayout(world,routes);
  assert.equal(quality.unroutedEdges,0);
  assert.equal(quality.intrusions,0);
  assert.equal(quality.overlaps,0);
  const sockets=new Set();
  for(const e of world.edges) {
    const path=routes.get(e.id).centerline;
    const start=path[0],end=path[path.length-1];
    assert.equal(start[0]<end[0],e.from==='a');
    for(const [i,p] of path.entries()) if(i) assert.ok(p[0]===path[i-1][0] || p[1]===path[i-1][1]);
    sockets.add((e.from==='a'?start:end).join(','));
  }
  assert.equal(sockets.size,world.edges.length);
  const restored=JSON.parse(JSON.stringify({...world,layoutRouting:'optimized'}));
  assert.deepEqual(layoutPipes(restored),routes);
});

test('a widely separated pair keeps a short orthogonal path around a third plot',()=>{
  const group={id:'plant',x:450000,y:0,width:4000,height:8000};
  const world={groups:[group],nodes:[{id:'start',x:0,y:0},{id:'stop',x:900000,y:0},
    {id:'vessel',x:450000,y:0,groupId:'plant'}],edges:[{id:'long',from:'start',to:'stop'}]};
  const route=layoutPipes(world,{mode:'optimized'}).get('long');
  assert.ok(route.length<910000);
  for(let i=1;i<route.centerline.length;i++) {
    const [xa,ya]=route.centerline[i-1], [xb,yb]=route.centerline[i];
    if(ya===yb && Math.abs(ya)<4000) assert.ok(Math.max(xa,xb)<=448000 || Math.min(xa,xb)>=452000);
    if(xa===xb && Math.abs(xa-450000)<2000) assert.ok(Math.max(ya,yb)<=-4000 || Math.min(ya,yb)>=4000);
  }
});

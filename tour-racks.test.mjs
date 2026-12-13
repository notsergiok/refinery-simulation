import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRacks} from './tour-racks.mjs';
import {layoutPipes} from './pipe-routing.mjs';
import {createEmptyWorld,createWorld} from './engine.mjs';
import {createReferenceWorld} from './reference-refinery.mjs';

function drawing(lines,omit=[]){
  const world={nodes:[],edges:lines.map((_,id)=>({id}))};
  const routes=new Map(lines.map((centerline,id)=>[id,{centerline}]));
  for(const id of omit)routes.delete(id);
  return buildRacks(world,routes);
}
function checkSupports({pipes,racks}){
  const paths=new Map(pipes.map(p=>[p.id,p.points]));
  for(const {a,b,width,ids} of racks){
    const d=a[0]===b[0]?1:0,t=1-d;
    assert.ok(a[d]<b[d]&&a[t]===b[t]);
    assert.ok(width>=14&&width<=60);
    assert.equal(ids.length,new Set(ids).size);
    assert.ok(ids.length>0&&ids.length<=8);
    let previous=-Infinity;
    for(const id of ids){
      const path=paths.get(id);
      const lane=path.find((p,i)=>{
        const q=path[i+1];
        return q&&p[t]===q[t]&&Math.min(p[d],q[d])<=a[d]&&Math.max(p[d],q[d])>=b[d]&&
          Math.abs(p[t]-a[t])+7<=width/2+1e-6;
      });
      assert.ok(lane,'pipe '+id+' must run along this deck, not just cross it');
      assert.ok(lane[t]-previous>=6.49,'independent lane for '+id);
      previous=lane[t];
    }
  }
}

test('five pipes, including return lines, share a narrow rack and keep their own direction and ends',()=>{
  for(const vertical of [false,true]){
    const lines=Array.from({length:5},(_,i)=>[0,500].map(x=>vertical?[i*14,x]:[x,i*14]));
    lines[1].reverse();
    const result=drawing(lines);
    checkSupports(result);
    const common=result.racks.filter(r=>r.ids.length>1);
    assert.equal(common.length,1);
    assert.equal(common[0].width,40);
    assert.deepEqual(common[0].ids,[0,1,2,3,4]);
    for(const {id,points} of result.pipes){
      assert.deepEqual(points[0],lines[id][0]);
      assert.deepEqual(points.at(-1),lines[id][1]);
    }
  }
});

test('branches share only their actual common length, and a crossing or a filtered pipe does not join',()=>{
  const lines=[[[0,0],[600,0]],[[100,30],[500,30],[500,150]],[[250,-200],[250,200]],
    [[20,200],[450,200]],[[0,12],[600,12]]];
  const result=drawing(lines,[4]);
  checkSupports(result);
  assert.deepEqual(result.pipes.map(p=>p.id),[0,1,2,3]);
  const common=result.racks.filter(r=>r.ids.length>1);
  assert.equal(common.length,1);
  assert.deepEqual(common[0].ids,[0,1]);
  assert.ok(common[0].a[0]>=100&&common[0].b[0]<=500);
  assert.ok(common[0].b[0]-common[0].a[0]>350);
  assert.equal(result.racks.filter(r=>r.ids.includes(2)).length,1);
});

test('an intervening vessel keeps two otherwise close lines on opposite sides',()=>{
  const world={nodes:[{id:'reactor',x:200,y:25}],edges:[{id:0},{id:1}]};
  const routes=new Map([[0,{centerline:[[0,0],[400,0]]}],[1,{centerline:[[0,48],[400,48]]}]]);
  const {pipes,racks}=buildRacks(world,routes);
  assert.deepEqual(pipes.map(p=>p.points),Array.from(routes.values(),r=>r.centerline));
  assert.equal(racks.length,2);
});

test('dense parallel lines are split into decks, disconnected runs stay apart',()=>{
  const dense=drawing(Array.from({length:12},()=>[[0,0],[500,0]]));
  checkSupports(dense);
  assert.equal(dense.racks.length,2);
  assert.equal(new Set(dense.pipes.map(p=>p.points[1][1])).size,12);
  const apart=drawing([[[0,0],[100,0]],[[125,12],[300,12]],[[50,200],[300,200]]]);
  assert.equal(apart.racks.length,3);
  assert.ok(apart.racks.every(r=>r.ids.length===1));
  assert.deepEqual(buildRacks(createEmptyWorld(),new Map()),{pipes:[],racks:[]});
});

for(const mode of ['demo','island','grid'])test(mode+' · rack paths preserve all sockets and leave engineering routes untouched',()=>{
  const world=mode==='demo'?createWorld():createReferenceWorld(mode);
  const routes=layoutPipes(world);
  const snapshot=()=>JSON.stringify([world.edges,world.nodes,[...routes].map(([id,r])=>[id,r.centerline])]);
  const before=snapshot(),result=buildRacks(world,routes);
  assert.ok(snapshot()===before);
  assert.deepEqual(result.pipes.map(p=>p.id),world.edges.map(e=>e.id));
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  function connected(id,p){
    const n=nodes.get(id);
    assert.ok(Math.hypot(n.x-p[0],n.y-p[1])<=10.001);
  }
  for(const [i,{points}] of result.pipes.entries()){
    assert.ok(points.length>=2&&points.every(p=>p.every(Number.isFinite)));
    connected(world.edges[i].from,points[0]);
    connected(world.edges[i].to,points.at(-1));
  }
  checkSupports(result);
  const onRacks=new Set(result.racks.filter(r=>r.ids.length>1).flatMap(r=>r.ids));
  assert.ok(onRacks.size>world.edges.length/3);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutCandidates } from './auto-layout.mjs';
import { layoutPipes } from './pipe-routing.mjs';
import { measureLayout } from './layout-quality.mjs';

const world={
  groups:[{id:'plant'},{id:'train-a'},{id:'train-b'},{id:'unused'},{id:'reference',qualitative:true}],
  nodes:[
    {id:'feed',groupId:'plant',process:'source'},
    {id:'pump',groupId:'plant'}, {id:'in-a',groupId:'train-a'}, {id:'out-a',groupId:'train-a'},
    {id:'in-b',groupId:'train-b'}, {id:'out-b',groupId:'train-b'},
    {id:'freestanding'},{id:'island'},{id:'mix',groupId:'reference'},
    {id:'perimeter',equipmentType:'outlet',groupId:'reference'}
  ],
  edges:[
    ['feed','pump'],['pump','in-a'],['in-a','out-a'],['out-a','in-a'],
    ['out-a','freestanding'],['out-b','freestanding'],['pump','in-b'],['in-b','out-b'],
    ['mix','perimeter'],['pump','in-a']
  ].map(([from,to],i)=>({id:'L-'+i,from,to})),
};

function validate(world,plan) {
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const groups=new Map(plan.groups.map(g=>[g.id,g]));
  const boxes=[];
  assert.equal(plan.nodes.length,nodes.size);
  assert.equal(plan.groups.length,(world.groups||[]).length);
  for(const g of plan.groups){
    assert.ok(g.width>0 && g.height>0 && Number.isFinite(g.x) && Number.isFinite(g.y));
    boxes.push({id:g.id,x:g.x,y:g.y,width:g.width,height:g.height,space:null});
  }
  for(const n of plan.nodes){
    const original=nodes.get(n.id), group=groups.get(original.groupId);
    const port=['inlet','outlet'].includes(original.equipmentType);
    const box={id:n.id,x:n.x,y:n.y-(port?-24:15),width:144,height:port?100:160,space:group?.id??null};
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y));
    if(group) {
      assert.ok(Math.abs(group.x-box.x)*2+box.width+48 <= group.width);
      assert.ok(Math.abs(group.y-box.y)*2+box.height+48 <= group.height);
    }
    boxes.push(box);
  }
  for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
    const a=boxes[i],b=boxes[j];
    if(a.space!==b.space) continue;
    assert.ok(Math.abs(a.x-b.x)*2 >= a.width+b.width+20 || Math.abs(a.y-b.y)*2 >= a.height+b.height+20,`${a.id} overlaps ${b.id}`);
  }
}

test('directed layouts preserve grouping and clear space for captions, frames, isolated items and cycles',()=>{
  const before=structuredClone(world);
  const results=layoutCandidates(world);
  for(const plan of results) validate(world,plan);
  assert.ok(results.length>=2 && results.length<=6);
  assert.deepEqual(world,before);
  assert.deepEqual(results,layoutCandidates({
    groups:[...world.groups].reverse(),nodes:[...world.nodes].reverse(),edges:[...world.edges].reverse(),
  }));
  const withCoordinates={
    nodes:world.nodes.map(n=>({...n,...results[0].nodes.find(p=>p.id===n.id)})),
    groups:world.groups.map(g=>({...g,...results[0].groups.find(p=>p.id===g.id)})),edges:world.edges,
  };
  assert.deepEqual(results,layoutCandidates(withCoordinates));
});

test('folded layout keeps a long chain bounded in both dimensions',()=>{
  const nodes=Array.from({length:220},(_,i)=>({id:'n'+i}));
  const edges=nodes.slice(1).map((n,i)=>({id:i,from:nodes[i].id,to:n.id}));
  const results=layoutCandidates({nodes,edges});
  validate({nodes,edges},results[2]);
  const xs=results[2].nodes.map(n=>n.x), ys=results[2].nodes.map(n=>n.y);
  assert.ok(Math.max(...xs)-Math.min(...xs)<10000 && Math.max(...ys)-Math.min(...ys)<10000);
});

test('empty map and cyclic engineering diagram are repeatable and finite',()=>{
  const blank={nodes:[],edges:[]};
  for(const plan of layoutCandidates(blank)) assert.deepEqual(plan,{groups:[],nodes:[]});
  const cycle={groups:[{id:'ring'}],nodes:Array.from({length:20},(_,i)=>({id:i,groupId:'ring'}))};
  cycle.edges=cycle.nodes.map((n,i)=>({id:i,from:n.id,to:(i+1)%cycle.nodes.length}));
  for(const plan of layoutCandidates(cycle)) validate(cycle,plan);
});

test('tank and loading lanes follow the physical connections even when all unit IDs are scrambled',()=>{
  const stages=['supplier','inventory','delivery'];
  const site={groups:stages.map(id=>({id})),nodes:[],edges:[]};
  const tankOrder=[3,0,4,1,2], loadingOrder=[4,2,1,3,0];
  const connect=(from,to)=>site.edges.push({id:site.edges.length+1,from,to});
  for(let i=0;i<5;i++) {
    for(const groupId of stages) {
      for(const end of ['in','out']) {
        const node={id:groupId+end+i,groupId};
        if(groupId==='supplier' && end==='in')node.process='source';
        if(groupId==='delivery' && end==='out')node.process='sale';
        site.nodes.push(node);
      }
      connect(groupId+'in'+i,groupId+'out'+i);
    }
    connect('supplierout'+i,'inventoryin'+tankOrder[i]);
    connect('inventoryout'+i,'deliveryin'+loadingOrder[i]);
  }
  const plans=layoutCandidates(site);
  assert.ok(plans.length>4);
  const crossings=plans.map(plan=>{
    validate(site,plan);
    const points=new Map(plan.nodes.map(n=>[n.id,n]));
    const current={groups:plan.groups,nodes:site.nodes.map(n=>({...n,...points.get(n.id)})),edges:site.edges};
    return measureLayout(current,layoutPipes(current,{mode:'optimized'})).crossings;
  });
  assert.ok(Math.min(...crossings.slice(0,4))>0);
  assert.equal(Math.min(...crossings.slice(4)),0);
});

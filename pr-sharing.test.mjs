import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,connect,createEmptyWorld,setGroupOnline,setNodeOnline,setLoad,step,totals} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {receivedMaterial} from './feed-services.mjs';
import {applyHookup,planHookup} from './hookup-plan.mjs';
import {applyProcessRoutes,currentPortDuties} from './process-routing.mjs';
import {shareFeeds} from './pr-sharing.mjs';

const route=w=>applyProcessRoutes(w,null,{dispatch:false,includeInventory:false});
function plant(...types){
  const w=createEmptyWorld();
  w.engineeringMode=true;
  for(const [i,spec] of types.entries()){
    const [type,capacityTph]=Array.isArray(spec)?spec:[spec];
    buildGroup(w,type,1800*i,0,capacityTph?{capacityTph}:{});
  }
  return w;
}
function verifyNoChange(w){
  const saved=structuredClone(w);
  assert.deepEqual(shareFeeds(w),{addedEdges:[],cost:0,warnings:[]});
  assert.deepEqual(w,saved);
}

for(const [type,material,rate,types] of [
  ['avt',M.crude,100,[['source',100],'avt','avt','waterSupply']],
  ['diesel',M.distillate,90.3,[['source',300],'avt','diesel','diesel','waterSupply']],
  ['card:3.01',M.heavyNaphtha,75.4,['import:sweetNaphtha','card:1.04','card:3.01','card:3.01']]
])test('P.R. commissions two '+type+' trains from a single constrained feed',()=>{
  const w=plant(...types);
  route(w);
  const receipts=()=>currentPortDuties(w,null,{includeInventory:false}).inlets
    .filter(p=>p.node.type===type&&p.material===material).map(p=>(p.capacity-p.free)*3600);
  assert.equal(receipts().filter(q=>q>1e-6).length,1);
  const before=structuredClone(w);
  const result=shareFeeds(w);
  assert.equal(result.addedEdges.length,1);
  assert.equal(result.addedEdges[0],w.edges.at(-1).id);
  assert.equal(result.cost,w.construction-before.construction);
  assert.equal(result.warnings[0].material,material);
  assert.deepEqual(w.edges.slice(0,-1),before.edges);
  assert.deepEqual(w.groups,before.groups);
  assert.deepEqual(w.nodes,before.nodes);
  assert.equal(receipts().length,2);
  for(const q of receipts())assert.ok(Math.abs(q-rate/2)<1e-7);
  verifyNoChange(w);
  const plan=planHookup(w);
  assert.ok(!plan.builds.some(b=>b.type.startsWith('import:')&&b.material===material));
  applyHookup(w,plan);
  step(w,1800);
  for(const g of w.groups.filter(g=>g.type===type))
    assert.ok(w.nodes.some(n=>n.groupId===g.id&&n.recipe&&n.processedTonnes>1));
  assert.ok(w.sold>0);
  assert.ok(Math.abs(totals(w).error)<1e-7);
});

test('P.R. can share an accepted substitute without relabelling its physical grade',()=>{
  const w=plant('import:sweetGasOil',['diesel',400],['diesel',400]);
  route(w);
  assert.equal(shareFeeds(w).addedEdges.length,1);
  const e=w.edges.at(-1);
  assert.deepEqual(e.materials,[M.sweetGasOil]);
  assert.equal(receivedMaterial(e,M.sweetGasOil),M.distillate);
  verifyNoChange(w);
});

test('P.R. honours the primary line and divides the remaining flow in the branch tier',()=>{
  const w=plant(['source',400],'avt','avt','avt');
  route(w);
  const saved=structuredClone(w.edges);
  assert.equal(shareFeeds(w).addedEdges.length,1);
  assert.equal(w.edges.at(-1).priority,'branch');
  assert.deepEqual(w.edges.slice(0,-1),saved);
  const q=currentPortDuties(w).inlets.filter(p=>p.material===M.crude)
    .map(p=>Math.round((p.capacity-p.free)*360000)).sort((a,b)=>a-b);
  assert.deepEqual(q,[4375,4375,31250]);
});

test('P.R. leaves healthy, protected, reference and stopped designs untouched',()=>{
  const ready=plant(['source',625],'avt','avt','waterSupply');
  route(ready);
  verifyNoChange(ready);
  const base=plant(['source',100],'avt','avt');
  route(base);
  for(const change of [
    w=>{w.reference={mode:'island'};},
    w=>{w.edges.at(-1).priority='metered';},
    w=>{w.edges.at(-1).productionTargets={[M.crude]:100};},
    w=>{w.edges.at(-1).spillAbove=.5;},
    w=>{w.engineeringMode=false;w.cash=0;},
    w=>setGroupOnline(w,w.groups[2].id,false),
    w=>setNodeOnline(w,w.nodes.find(n=>n.groupId===w.groups[2].id&&n.recipe).id,false)
  ]){
    const w=structuredClone(base);
    change(w);
    verifyNoChange(w);
  }
});

test('P.R. does not close a recycle through a hydrogen supplier',()=>{
  const w=plant('utility','gasoline','gasoline');
  const id=(i,key)=>w.nodes.find(n=>n.groupId===w.groups[i].id&&n.key===key).id;
  setLoad(w,id(0,'h2in'),.1);
  route(w);
  assert.equal(shareFeeds(structuredClone(w)).addedEdges.length,1);
  connect(w,id(2,'refSep'),id(0,'psa'),'gas',[M.richGas]);
  verifyNoChange(w);
});

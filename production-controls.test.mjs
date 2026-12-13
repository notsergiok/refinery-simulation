import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {createEmptyWorld,addNode,buildGroup,connect,step,advanceTime,totals,setNodeOnline,
  setSourceQuality,setProductParkStrategy,setOperatingMode} from './engine.mjs';
import {applyProductionControls,restoreProductionControls,snapshotProductionControls,clearProductionTargets} from './production-controls.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';
import {planHookup,applyHookup} from './hookup-plan.mjs';
import {PROCESS_TYPES} from './process-catalog.mjs';
import {optimizeNetwork} from './production-network.mjs';

const close=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b);
const clone=x=>JSON.parse(JSON.stringify(x));
const line=(edge,rateTph,material=M.crude)=>({id:edge.id,rateTph,material});
function fork(){
  const w=createEmptyWorld();
  w.engineeringMode=true;
  const s=addNode(w,'source',0,0),a=addNode(w,'market',300,0),b=addNode(w,'market',600,0);
  const x=connect(w,s.id,a.id,'liquid',[M.crude]);
  const y=connect(w,s.id,b.id,'liquid',[M.crude],{priority:'surplus'});
  return {w,s,a,b,x,y};
}
test('production branch targets apportion a limited feed and preserve priority, equipment and held inventory',()=>{
  const {w,s,b,x,y}=fork(),before=clone(w);
  const undo=applyProductionControls(w,{nodes:[{id:s.id,setting:.4}],edges:[line(x,150),line(y,450)]});
  step(w,1);
  close(x.rate*3600,75);close(y.rate*3600,225);
  for(const [i,e] of w.edges.entries()){
    for(const key of ['cellCapacity','transit','throughput','priority'])assert.equal(e[key],before.edges[i][key]);
  }
  // Losing one recipient is not an order to curtail the whole source.
  setNodeOnline(w,b.id,false);step(w,1);
  close(x.rate*3600,300);
  const held=clone(w.edges.map(e=>e.cells));
  restoreProductionControls(w,clone(undo));
  assert.deepEqual(w.edges.map(e=>e.cells),held);
  assert.equal(b.online,false);
  assert.equal(s.setting,1);
  assert.equal(x.productionTargets,undefined);
  setNodeOnline(w,b.id,true);step(w,1);
  close(x.rate*3600,750);close(y.rate,0);
  close(totals(w).error,0);
});

test('a new branch split invalidates the averaged campaign without resizing the pipeline',()=>{
  const {w,a,b,x,y}=fork();
  const period=86400;
  const run=advanceTime(w,period);
  assert.ok(run.projectedSeconds>0);
  close(b.soldTonnes,0);
  const startA=a.soldTonnes;
  applyProductionControls(w,{edges:[line(x,300),line(y,450)]});
  assert.ok(advanceTime(w,period).projectedSeconds>0);
  close((a.soldTonnes-startA)/24,300,1);
  close(b.soldTonnes/24,450,1);
  const prior=b.soldTonnes;
  clearProductionTargets(w);
  advanceTime(w,period);
  close((b.soldTonnes-prior)/24,0,1);
  close(totals(w).error,0,1e-6);
});

test('parallel grades are dispatched by their own targets with a common physical pipe limit',()=>{
  const w=createEmptyWorld();
  w.engineeringMode=true;
  const t=addNode(w,'tank',0,0),a=addNode(w,'market',200,0),b=addNode(w,'market',400,0);
  const pair=[M.crude,M.naphtha];
  const x=connect(w,t.id,a.id,'liquid',pair),y=connect(w,t.id,b.id,'liquid',pair);
  t.stock[M.crude]=t.stock[M.naphtha]=.1;
  w.initial=.2;
  applyProductionControls(w,{edges:[line(x,360),line(y,0),line(x,90,M.naphtha),line(y,270,M.naphtha)]});
  step(w,1);
  close(x.injectionRates[0]*3600,360);close(y.injectionRates[0]*3600,0);
  close(x.injectionRates[1]*3600,90);close(y.injectionRates[1]*3600,270);
  close(totals(w).error,0);
  assert.throws(()=>applyProductionControls(w,{edges:[line(x,900),line(x,900,M.naphtha)]}),/пропускную/);
});

test('invalid proposals or stale rollback snapshots cannot partially alter the flowsheet',()=>{
  const {w,x,y,s}=fork();
  const controls={nodes:[{id:s.id,setting:.5}],edges:[line(x,0),line(y,375)]};
  const prior=clone(w);
  for(const invalid of [
    {...controls,edges:[line(x,NaN)]},
    {...controls,edges:[line(x,5,M.diesel)]},
    {...controls,edges:[line(x,1),line(x,2)]},
    {...controls,nodes:[{id:s.id,setting:1.1}]},
    {...controls,nodes:[{id:'lost',setting:.2}]}
  ])assert.throws(()=>applyProductionControls(w,invalid));
  assert.deepEqual(clone(w),prior);
  const snapshot=applyProductionControls(w,controls);
  const saved=readSavedWorld(clone({version:SAVE_VERSION,world:w,scenario:'fork'}),'fork');
  for(const invalid of [null,'5',[],{[M.crude]:-1},{[M.crude]:2000},{[M.diesel]:20}]){
    const record=clone(saved);
    record.world.edges[0].productionTargets=invalid;
    assert.equal(readSavedWorld(record,'fork'),null);
  }
  step(saved.world,1);
  close(saved.world.edges[1].rate*3600,375);
  const wrong=clone(snapshot);
  wrong.edges[1].throughput=2;
  const check=clone(w);
  assert.throws(()=>restoreProductionControls(w,wrong),/Схема изменилась/);
  assert.deepEqual(clone(w),check);
  restoreProductionControls(w,clone(snapshot));
  assert.deepEqual(clone(w),prior);
});

test('undo restores delivery assay, operating mode, blend and diesel strategy after a JSON round trip',()=>{
  const w=createEmptyWorld();
  w.engineeringMode=true;
  const s=addNode(w,'source',0,0);
  const blend=buildGroup(w,'blend',1500,0);
  const park=buildGroup(w,'finishedDieselPark',3000,0);
  const mix=w.nodes.find(n=>n.groupId===blend.id&&n.key==='mixer');
  const sale=w.nodes.find(n=>n.groupId===park.id&&n.process==='sale');
  setSourceQuality(w,s.id,{sulfurWtPct:1});s.assayName='custom';
  setProductParkStrategy(w,park.id,'blend');
  const before=snapshotProductionControls(w);
  setSourceQuality(w,s.id,{sulfurWtPct:3});s.assayName='other';
  setProductParkStrategy(w,park.id,'separate');setOperatingMode(w,blend.id,'high');
  const plan={nodes:[{id:mix.id,setting:.55},{id:sale.id,setting:.7,force:true}],blends:[{id:mix.id,ratio:.86}]};
  applyProductionControls(w,plan);
  assert.equal(mix.setting,1);assert.equal(mix.blendRatio,undefined);assert.equal(sale.setting,.7);
  applyProductionControls(w,plan,{applyBlends:true});
  assert.equal(mix.blendRatio,.86);
  restoreProductionControls(w,clone(before));
  assert.deepEqual(snapshotProductionControls(w),before);
});

test('every isolated process admits the solved controls and recovers the original settings after startup',()=>{
  for(const type of Object.keys(PROCESS_TYPES)){
    const w=createEmptyWorld();
    w.engineeringMode=true;
    const g=buildGroup(w,type,0,0);
    applyHookup(w,planHookup(w,g.id));
    const result=optimizeNetwork(w,{objective:'throughput'});
    assert.equal(result.status,'optimal',type);
    const before=snapshotProductionControls(w);
    const undo=applyProductionControls(w,result.controls);
    step(w,40);
    assert.ok(Math.abs(totals(w).error)<1e-7,type);
    restoreProductionControls(w,clone(undo));
    assert.deepEqual(snapshotProductionControls(w),before,type);
  }
});

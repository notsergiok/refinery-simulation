import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,createEmptyWorld} from '../engine.mjs';
import {M} from '../scenario-data.mjs';
import {planHookup,applyHookup} from '../hookup-plan.mjs';
import {readSavedWorld,SAVE_VERSION} from '../saved-world.mjs';
import {optimizeNetwork} from '../production-network.mjs';
import {sizeFeedBranches} from './branch-capacity.mjs';

function trains(source='import:crude',plant='avt',limits=[256,220]){
  const world=Object.assign(createEmptyWorld(),{engineeringMode:true});
  const supplier=buildGroup(world,source,0,0,source==='import:crude'?{capacityTph:390}:{});
  limits.forEach((capacityTph,i)=>buildGroup(world,plant,(i+1)*2000,0,{capacityTph}));
  const plan=planHookup(world);
  const routes=plan.routes.filter(r=>r.fromGroup===supplier.id);
  applyHookup(world,plan);
  return {world,routes};
}

test('two crude branches retain flexibility while their common meter caps annual purchases',()=>{
  const {world,routes}=trains();
  assert.equal(routes.length,2);
  const branch=routes.find(r=>r.priority==='branch');
  assert.ok(Math.abs(branch.rateTph-134)<1e-7);
  assert.ok(Math.abs(branch.throughput*3600-220)<1e-7);
  const load=()=>{
    const result=optimizeNetwork(world,{objective:'throughput',hours:8640});
    assert.equal(result.status,'optimal');
    return result.purchases.filter(r=>r.material===M.crude).reduce((s,r)=>s+r.tonnes,0)/8640;
  };
  assert.ok(Math.abs(load()-390)<1e-6);
  // Throttle train one below the original allocation and recover the
  // difference in train two. Neither the meter nor a column is enlarged.
  const first=routes.find(r=>r!==branch);
  const tower=world.nodes.find(n=>n.groupId===first.toGroup&&n.key==='tower');
  tower.setting=.75;
  assert.ok(Math.abs(load()-390)<1e-6);
});

test('VGO branches follow both hydrocracker inlet ratings while the initial allocation remains split',()=>{
  const {routes}=trains('import:vgo','card:4.05',[220,220]);
  assert.equal(routes.length,2);
  assert.ok(Math.abs(routes.reduce((s,r)=>s+r.rateTph,0)-250)<1e-7);
  assert.ok(routes.every(r=>Math.abs(r.throughput*3600-220)<1e-7));
});

test('offline branch migration leaves controls in place and resizes pipe holdup exactly once',()=>{
  const {world,routes}=trains();
  const route=routes.find(r=>r.priority==='branch');
  const edge=world.edges.find(e=>e.id===route.edgeId);
  edge.throughput=route.rateTph/3600;
  edge.cellCapacity=edge.throughput*edge.transit/edge.cells.length;
  edge.productionTargets={[M.crude]:route.rateTph};
  const meter=world.nodes.find(n=>n.type==='import:crude'&&n.process==='source');
  meter.setting=.25;
  const changes=sizeFeedBranches(world);
  assert.equal(changes.length,1);
  assert.equal(changes[0].id,edge.id);
  assert.equal(meter.setting,.25);
  assert.equal(edge.productionTargets[M.crude],route.rateTph);
  assert.ok(Math.abs(edge.throughput*3600-220)<1e-7);
  assert.equal(edge.cellCapacity,edge.throughput*edge.transit/edge.cells.length);
  assert.deepEqual(sizeFeedBranches(world),[]);
  const record={scenario:'cold',world,version:SAVE_VERSION};
  assert.ok(readSavedWorld(JSON.parse(JSON.stringify(record)),record.scenario));
  edge.cells[0][M.crude]=.01;
  assert.throws(()=>sizeFeedBranches(world),/пустыми/);
});

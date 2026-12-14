import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {buildGroup,createEmptyWorld,resizeCrudeIntake,resizePrimaryPlant,resizeGasPlant,step,totals} from './engine.mjs';
import {completeOffsites} from './pr-offsites.mjs';
import {planHookup} from './hookup-plan.mjs';
import {plantEstimate} from './construction.mjs';
import {capacityCheck} from './pr-capacity.mjs';

function plant(types){
  const w=createEmptyWorld();
  w.engineeringMode=true;
  for(const [i,[type,capacityTph]] of types.entries())buildGroup(w,type,i*1800,0,{capacityTph});
  assert.deepEqual(completeOffsites(w).issues,[]);
  return w;
}
const group=(w,type)=>w.groups.find(g=>g.type===type);
const node=(w,type,key)=>w.nodes.find(n=>n.type===type&&n.key===key);
function line(w,from,to,m){
  return w.edges.find(e=>e.from===node(w,...from).id&&e.to===node(w,...to).id&&e.materials.includes(m));
}

test('P.R. widens old connections to cover arctic naphtha return and a shared hydrogen branch',()=>{
  const w=plant([['diesel',312.5],['coker',143.75],['gasoline',143.75],['card:2.12',7.96875],
    ['card:2.09',15],['avt',562.5],['blend',70.739]]);
  const returnLine=line(w,['diesel','finish'],['gasoline','feed'],M.naphtha);
  const hydrogen=line(w,['card:2.09','out:3'],['diesel','dewax'],M.hydrogen);
  // A nominal-only calculation used to provision 7.74 t/h of naphtha
  // and 0.31 t/h of hydrogen. January needs both peaks at once.
  const peak=node(w,'diesel','dewax');
  const rate=peak.nominalRate*peak.setting;
  assert.ok(returnLine.throughput>=rate*.057-1e-10);
  assert.ok(hydrogen.throughput>=rate*.0014-1e-10);
  for(const e of [returnLine,hydrogen]){
    e.throughput*=.5;
    e.cellCapacity*=.5;
  }
  const result=completeOffsites(w);
  assert.deepEqual(new Set(result.upgradedEdges),new Set([hydrogen.id,returnLine.id]));
  assert.deepEqual(result.addedGroups,[]);
  assert.deepEqual(result.upgradedGroups,[]);
  assert.ok(returnLine.throughput>=rate*.057-1e-10);
  assert.ok(hydrogen.throughput>=rate*.0014-1e-10);
  assert.deepEqual(completeOffsites(w).upgradedEdges,[]);
});

test('enlarged crude service resizes water, drains, pumps and rail by parallel lanes without duplicating parks',()=>{
  const w=plant([['avt',300]]);
  const ids=w.groups.map(g=>g.id);
  resizeCrudeIntake(w,group(w,'source').id,9000);
  resizePrimaryPlant(w,group(w,'avt').id,9000);
  const old=plantEstimate(w).total;
  const r=completeOffsites(w);
  assert.deepEqual(w.groups.map(g=>g.id),ids);
  assert.deepEqual(r.issues,[]);
  assert.equal(group(w,'import:water').capitalLanes,2);
  assert.equal(group(w,'wastewater').capitalLanes,12);
  assert.equal(group(w,'primaryStorage').capitalLanes,7);
  assert.equal(group(w,'primaryRail').capitalLanes,7);
  assert.equal(node(w,'primaryStorage','distillateOut').equipmentCount,7);
  assert.ok(r.cost>0&&plantEstimate(w).total>old);
  assert.equal(planHookup(w).status,'complete');
  const repeat=completeOffsites(w);
  assert.deepEqual(repeat.upgradedGroups,[]);
  assert.deepEqual(repeat.upgradedEdges,[]);
  assert.equal(repeat.cost,0);
  step(w,900);
  const start=w.inputByMaterial[M.crude];
  step(w,120);
  assert.ok(Math.abs((w.inputByMaterial[M.crude]-start)*30-9000)<.01);
  assert.ok(Math.abs(totals(w).error)<1e-6);
});

test('a methane meter serves both the feed and furnace. An already connected network can need a second lane',()=>{
  const w=plant([['card:2.09',12]]);
  resizeGasPlant(w,group(w,'card:2.09').id,140);
  // Both independent demands (140 and 35 t/h) are below the 160 t/h
  // single-meter limit, but their simultaneous draw exceeds it.
  assert.equal(group(w,'import:methane').capitalLanes,undefined);
  const r=completeOffsites(w);
  assert.deepEqual(r.upgradedGroups,[group(w,'import:methane').id]);
  assert.equal(group(w,'import:methane').capitalLanes,2);
  assert.deepEqual(r.addedGroups,[]);
  assert.equal(completeOffsites(w).cost,0);
});

test('an undersized old discharge pump is restored without bypassing a user limit or changing inventory',()=>{
  const w=plant([['avt',300]]);
  const source=node(w,'source','out'),pump=node(w,'primaryStorage','naphthaOut');
  source.nominalRate=pump.nominalRate=10/3600;
  pump.stock[M.naphtha]=.015;
  // An operator's explicit cap on another pump is independent of sizing.
  const limited=node(w,'primaryStorage','vgoOut');
  limited.nominalRate=15/3600;
  limited.setting=.5;
  const capped=line(w,['avt','strip'],['primaryStorage','distillate'],M.distillate);
  capped.throughput=10/3600;capped.productionTargets={[M.distillate]:10};
  const check=capacityCheck(w,w.groups.length,w.edges.length);
  check.run();
  assert.ok(source.nominalRate*3600>=300&&pump.nominalRate*3600>=57.6);
  assert.equal(pump.stock[M.naphtha],.015);
  assert.equal(limited.nominalRate*3600,15);
  assert.equal(limited.setting,.5);
  assert.equal(capped.throughput*3600,10);
  assert.deepEqual(new Set(check.changes().upgradedGroups),new Set([source.groupId,pump.groupId]));
});

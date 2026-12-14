import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {buildGroup,connect,createEmptyWorld,isPrimaryPlant,resizeCrudeIntake,resizePrimaryPlant,
  setGroupOnline,setLoad,step,totals} from './engine.mjs';
import {calculateStudy} from './annual-study.mjs';
import {periodReport,massAccount} from './game-ledger.mjs';
import {applyProcessRoutes} from './process-routing.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';

const near=(actual,expected,tol=1e-6)=>assert.ok(Math.abs(actual-expected)<tol,actual+' vs '+expected);
const fresh=()=>Object.assign(createEmptyWorld(),{engineeringMode:true});
const restore=w=>readSavedWorld(JSON.parse(JSON.stringify({version:SAVE_VERSION,scenario:'site',world:w})),'site').world;
const unit=(w,type,key)=>w.nodes.find(n=>n.type===type&&n.key===key);

function connected(types){
  const w=fresh();
  for(const entry of types){
    const [type,capacityTph]=Array.isArray(entry)?entry:[entry];
    buildGroup(w,type,w.groups.length*1500,0,{capacityTph});
  }
  assert.equal(applyProcessRoutes(w).status,'ready');
  return w;
}

function parcels(w){
  return JSON.stringify({
    vessels:w.nodes.map(n=>[n.id,n.stock,n.quality,n.processedTonnes]),
    transfers:w.edges.map(e=>[e.id,e.from,e.to,e.cells,e.cellQuality]),
    accounting:[w.time,w.input,w.sold,w.offsite]
  });
}

for(const integrated of [false,true])test('an installed '+(integrated?'AVT':'AT + VDU')+' ramps up from 2500 to 4500 kt/y including crude, water and side cuts',()=>{
  const base=2500/8,target=4500/8;
  const type=integrated?'avt':'elouAt';
  const w=connected([['source',base],[type,base],...(integrated?[]:[['card:1.03',base*.507],'import:steam','dispatch:sourWater']),
    'import:deminWater','dispatch:naphtha','dispatch:distillate','dispatch:brine','dispatch:vgo','dispatch:vacuumResidue']);
  const [intake,at,vt]=w.groups;
  step(w,550);
  const old=parcels(w),before=w.construction;
  // Changing the upstream and downstream capacities in either order must
  // produce the same line duty. A separate VDU takes residue, not crude.
  if(integrated)resizeCrudeIntake(w,intake.id,target);
  assert.equal(resizePrimaryPlant(w,at.id,target),at);
  if(!integrated){
    resizePrimaryPlant(w,vt.id,target*.507);
    resizeCrudeIntake(w,intake.id,target);
  }
  assert.equal(parcels(w),old);
  assert.ok(w.construction>before);
  const paid=w.construction;
  assert.equal(unit(w,type,'desalter').equipmentCount,4);
  const loaded=restore(w);
  assert.equal(parcels(loaded),old);
  step(loaded,1800);
  const opening=loaded.inputByMaterial[M.crude];
  step(loaded,360);
  near((loaded.inputByMaterial[M.crude]-opening)*10,target,.01);
  near(unit(loaded,type,'tower').rate*3600,target,.01);
  near(unit(loaded,type,'water').rate*3600,target*.05,.01);
  near((integrated?unit(loaded,type,'vac'):unit(loaded,'card:1.03','c')).rate*3600,target*.507,.01);
  near(totals(loaded).error,0);
  const full=parcels(loaded);
  resizePrimaryPlant(loaded,at.id,base);
  resizePrimaryPlant(loaded,at.id,target);
  assert.equal(parcels(loaded),full);
  assert.equal(loaded.construction,paid);
});

test('primary resizing preserves a restricted manual branch and disabled equipment, rejects inappropriate targets',()=>{
  const w=fresh(),intake=buildGroup(w,'source',0,0,{capacityTph:100});
  const tower=buildGroup(w,'at',1400,0,{capacityTph:100});
  const e=connect(w,unit(w,'source','out').id,unit(w,'at','feed').id,'liquid',[M.crude],{throughput:40/3600});
  setGroupOnline(w,tower.id,false);
  setLoad(w,unit(w,'at','tower').id,0);
  resizeCrudeIntake(w,intake.id,500);
  resizePrimaryPlant(w,tower.id,500);
  near(e.throughput*3600,40);
  assert.equal(tower.online,false);
  assert.equal(unit(w,'at','tower').setting,0);
  const before=JSON.stringify(w);
  for(const bad of [0,-5,Infinity,NaN,undefined])assert.throws(()=>resizePrimaryPlant(w,tower.id,bad));
  assert.throws(()=>resizePrimaryPlant(w,intake.id,200));
  assert.equal(JSON.stringify(w),before);
  for(const type of ['column','at','elouAt','avt','card:1.01','card:1.02','card:1.03'])assert.ok(isPrimaryPlant(type));
  for(const type of ['source','coker','card:2.09'])assert.ok(!isPrimaryPlant(type));
});

test('a saved 1150 kt/y coker observes one feed limit across overlapping drum phases and annual projection',()=>{
  const target=1150/8;
  const w=connected(['import:vacuumResidue',['coker',target],
    ...['fuelGas','lpg','naphtha','distillate','cokerHeavy','coke'].map(m=>'dispatch:'+m)]);
  const feed=unit(w,'coker','feed'),heater=unit(w,'coker','heater');
  for(const n of [feed,heater]){
    near(n.nominalRate*n.setting*3600,target);
    // Previous saves had the installed 155 t/h pump and furnace at 100%.
    n.setting=1;
  }
  const old=restore(w),drums=old.nodes.filter(n=>n.drumSlot!=null);
  step(old,1800);
  const before=drums.map(n=>n.processedTonnes);
  for(let second=0;second<720;second++){
    step(old,1);
    assert.ok(drums.reduce((s,n)=>s+n.rate*3600,0)<=target+1e-8);
  }
  near(drums.reduce((s,n,i)=>s+(n.processedTonnes-before[i])*5,0),target,.01);
  near(totals(old).error,0);
  for(const _ of calculateStudy(w)){}
  const annual=periodReport(w,'year',0);
  const residue=annual.materials.find(t=>t.material===M.vacuumResidue);
  assert.equal(massAccount(annual).state,'closed');
  assert.ok(annual.energy.account.closed);
  assert.ok(residue.consumed<=target*8640+.01&&residue.consumed>target*8640*.99);
});

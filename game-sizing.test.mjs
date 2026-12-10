import test from 'node:test';
import assert from 'node:assert/strict';
import {GROUP_TYPES,buildGroup,connect,createEmptyWorld,portMaterials,setLoad,step,totals} from './engine.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {processes} from './model/catalog.mjs';
import {quoteProcessSize,installedProcessSize,sizingOptions} from './game-sizing.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';

const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,`${a} ≠ ${b} ± ${tol}`);
const fresh=()=>Object.assign(createEmptyWorld(),{cash:1e10});
function commissioned(type,capacityTph,inputs,outputs){
  const world=fresh(),group=buildGroup(world,type,0,0,{capacityTph});
  const stages=world.nodes.filter(n=>n.groupId===group.id);
  for(const [side,materials] of [['inputs',inputs],['outputs',outputs]]){
    const incoming=side==='inputs';
    for(const [j,key] of materials.entries()){
      const m=M[key],terminal=buildGroup(world,(incoming?'import:':'dispatch:')+key,(incoming?-1:1)*1400,(j-2)*330);
      const buffer=world.nodes.find(n=>n.groupId===terminal.id&&n.key==='buffer');
      const endpoint=stages.find(n=>portMaterials(n,side).includes(m));
      assert.ok(endpoint,type+'/'+side+'/'+key);
      const [a,b]=incoming?[buffer,endpoint]:[endpoint,buffer];
      connect(world,a.id,b.id,MATERIAL_PHASES[m],[m]);
    }
  }
  return {world,stages,group};
}
function windowTph(world,material,delay=1600,duration=720){
  const i=M[material],delivered=()=>world.soldByMaterial[i]+world.offsiteByMaterial[i];
  step(world,delay);const before=delivered();step(world,duration);
  near(totals(world).error,0,1e-6);
  return (delivered()-before)*3600/duration;
}

test('all 57 catalogue choices and starter technologies quote capacity, equipment and cost before mutating a site',()=>{
  const types=[...Object.keys(processes),'avt','at','elouAt','column','cracker','gasoline','blend','diesel','coker'];
  for(const type of types){
    const opt=sizingOptions(type),def=quoteProcessSize(type),smaller=quoteProcessSize(type,.45*opt.defaultTph),larger=quoteProcessSize(type,3.8*opt.defaultTph);
    assert.ok(opt.presets.includes(opt.defaultTph)||opt.presets.some(q=>Math.abs(q-opt.defaultTph)<1e-7));
    assert.equal(def.cost,GROUP_TYPES[type].cost); assert.ok(smaller.cost<def.cost && def.cost<larger.cost,type);
    assert.ok(larger.installedTph+1e-6>=larger.capacityTph);
    assert.ok(larger.equipment.every(e=>Number.isSafeInteger(e.count)&&e.count===e.parallel*e.serial&&e.capacityPerUnitTph>0));
  }
  const world=fresh(),cash=world.cash;
  for(const q of [-1,0,NaN,Infinity,'150'])assert.throws(()=>buildGroup(world,'avt',0,0,{capacityTph:q}));
  assert.equal(world.cash,cash);assert.equal(world.groups.length,0);
  assert.equal(sizingOptions('tank'),null);assert.throws(()=>buildGroup(world,'tank',0,0,{capacityTph:120}));
  const g=buildGroup(world,'avt',0,0);assert.equal(installedProcessSize(g).capacityTph,312.5);
  assert.equal(world.cash,cash-GROUP_TYPES.avt.cost);
  const original=JSON.stringify(world);assert.throws(()=>buildGroup(world,'card:1.03',0,0,{capacityTph:230}));
  assert.equal(JSON.stringify(world),original);
});
test('electrodes in series, alternating coke chambers, recordable diameters and independent skid counts',()=>{
  const avt=quoteProcessSize('avt',1250);
  const at=avt.equipment.find(e=>e.key==='tower'),wash=avt.equipment.find(e=>e.key==='desalter');
  assert.deepEqual([wash.parallel,wash.serial,wash.count],[3,2,6]);assert.equal(at.count,2);near(at.dimension.diameterM,7*Math.sqrt(625/750));
  assert.equal(avt.equipment.find(e=>e.key==='vac').parallel,2); assert.ok(wash.dimension.volumeM3>0);
  const coker=quoteProcessSize('coker',415);for(const key of ['drumA','drumB'])assert.equal(coker.equipment.find(e=>e.key===key).count,3);
  const mix=quoteProcessSize('card:1.06',125),skids=mix.equipment.find(e=>e.key==='m');assert.equal(skids.count,3);near(skids.dimension.ratedVolumeFlowM3h,200);
});
test('two differently sized AVTs on identical external services sustain their specified crude loads and vacuum products',()=>{
  for(const capacity of [112.5,600]){
    const {world,stages,group}=commissioned('avt',capacity,['crude','water'],['brine','naphtha','distillate','vgo','vacuumResidue']);
    near(windowTph(world,'vgo'),capacity*.283,.01*capacity*.283);
    near(stages.find(n=>n.key==='tower').rate*3600,capacity,.5);
    assert.equal(stages.find(n=>n.key==='desalter').equipmentCount,capacity===600?4:2);
    assert.equal(group.sizing.capacityTph,capacity);
  }
});
test('catalogue splitters physically deliver different rates after loading a serialized site',()=>{
  for(const q of [101.75,240]){
    const fixture=commissioned('card:1.04',q,['sweetNaphtha'],['lightNaphtha','heavyNaphtha']);
    const original=fixture.world,record=JSON.parse(JSON.stringify({version:SAVE_VERSION,scenario:'design',world:original,paused:false}));
    const restored=readSavedWorld(record,'design').world;
    assert.deepEqual(installedProcessSize(restored.groups[0]),installedProcessSize(fixture.group));
    assert.equal(restored.nodes.find(n=>n.groupId===fixture.group.id&&n.key==='c').equipmentCount,q===240?2:1);
    near(windowTph(restored,'lightNaphtha'),q*.42,.01*q*.42);
  }
});
test('a discrete train can use installed headroom and its internal pipes and holdup scale with the equipment',()=>{
  // 61.75 t/h orders a half-size 95 t/h diesel hydrotreating train.
  const type='card:2.04',q=61.75;
  const {world,stages,group}=commissioned(type,q,['distillate','hydrogen'],['sweetDiesel','acidGas','naphtha','fuelGas','loss']);
  near(group.sizing.installedTph,95);
  const atDesign=windowTph(world,'sweetDiesel');
  for(const n of stages.filter(n=>n.recipe))setLoad(world,n.id,1);
  const atMaximum=windowTph(world,'sweetDiesel');near(atMaximum/atDesign,95/q,.01);
  const largeWorld=fresh(),large=buildGroup(largeWorld,type,0,0,{capacityTph:300});near(large.sizing.installedTph,380);
  const pair=(w,g)=>w.edges.find(e=>e.groupId===g.id&&e.kind!=='design');
  near(pair(largeWorld,large).throughput/pair(world,group).throughput,4);
  near(largeWorld.nodes.find(n=>n.groupId===large.id&&n.key===stages[0].key).capacity/stages[0].capacity,4);
});

test('new connecting headers match installed ports and discrete shell volumes set the physical working inventory',()=>{
  const world=fresh();
  const wash=buildGroup(world,'card:1.01',0,0,{capacityTph:2400}),tower=buildGroup(world,'card:1.02',1800,0,{capacityTph:2500});
  const stages=g=>world.nodes.filter(n=>n.groupId===g.id);
  const from=stages(wash).find(n=>portMaterials(n,'outputs').includes(M.desalted)),to=stages(tower).find(n=>portMaterials(n,'inputs').includes(M.desalted));
  const link=connect(world,from.id,to.id,'liquid',[M.desalted]);
  assert.ok(link.throughput>2400/3600);
  for(const key of ['d1','d2']){
    const eq=wash.sizing.equipment.find(e=>e.key===key),node=stages(wash).find(n=>n.key===key);
    near(node.capacity,eq.dimension.volumeM3*eq.count*.8*.8735);
    near(node.feedLimits.reduce((s,[,q])=>s+q,0),node.capacity);
  }
});

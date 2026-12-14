import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {buildGroup,connect,createEmptyWorld,setGroupOnline} from './engine.mjs';
import {currentPortDuties} from './process-routing.mjs';
import {RECIPES} from './scenario-recipes.mjs';
import {changingAssay} from './game-transport.mjs';
import {needsFuelFinishing,installFuelFinishing,repairFuelMeters,fuelSummary} from './pr-fuels.mjs';

const fresh=()=>Object.assign(createEmptyWorld(),{engineeringMode:true});
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' ≠ '+y);
const at=(w,g,key)=>w.nodes.find(n=>n.groupId===g.id&&n.key===key);

test('one local gasoline mixer accepts the combined isomerate and reformate from parallel plants',()=>{
  const w=fresh();
  buildGroup(w,'gasoline',0,0,{capacityTph:1150/8});
  buildGroup(w,'gasoline',0,1000,{capacityTph:500/8});
  assert.equal(needsFuelFinishing(w),true);
  const gross=m=>currentPortDuties(w).outlets.filter(p=>p.material===m).reduce((s,p)=>s+p.capacity*3600,0);
  const iso=gross(M.isomerate),ref=gross(M.reformate);
  const [mix]=installFuelFinishing(w);
  near(mix.sizing.capacityTph,ref);
  near(gross(M.gasoline),iso+ref);
  assert.ok(at(w,mix,'meter').nominalRate*3600>=iso+ref);
  assert.equal(needsFuelFinishing(w),false);
  assert.deepEqual(installFuelFinishing(w),[]);
  assert.equal(repairFuelMeters(w),0);
  assert.deepEqual(w.groups.map(g=>g.type),['gasoline','gasoline','blend']);
});

test('missing, imported, unavailable or allocated ingredients do not trigger duplicate gasoline processing',()=>{
  for(const second of ['import:reformate','card:3.01']){
    const w=fresh();
    buildGroup(w,'card:3.03',0,0);
    const ref=buildGroup(w,second,2400,0);
    if(second==='card:3.01')setGroupOnline(w,ref.id,false);
    assert.deepEqual(installFuelFinishing(w),[]);
  }
  for(const type of ['blend','card:1.06']){
    const w=fresh();
    buildGroup(w,'gasoline',0,0);
    buildGroup(w,type,2400,0);
    assert.deepEqual(installFuelFinishing(w),[]);
  }
});

test('surplus component terminals remain open but give the new fuel train first call on the full output',()=>{
  const w=fresh(),unit=buildGroup(w,'gasoline',0,0,{capacityTph:1150/8});
  const old=[];
  for(const [j,[stage,m]] of [['isoSep','isomerate'],['refSep','reformate']].entries()){
    const outlet=buildGroup(w,'dispatch:'+m,1800,j*800);
    old.push(connect(w,at(w,unit,stage).id,at(w,outlet,'buffer').id,'liquid',[M[m]],{priority:'surplus'}));
  }
  old[0].productionTargets={[M.isomerate]:1};
  assert.deepEqual(installFuelFinishing(w),[]);
  delete old[0].productionTargets;
  const before=structuredClone(old);
  const [mix]=installFuelFinishing(w);
  for(const p of currentPortDuties(w).outlets.filter(p=>[M.isomerate,M.reformate].includes(p.material))){
    const e=w.edges.find(e=>e.from===p.node.id&&w.nodes.find(n=>n.id===e.to).groupId===mix.id);
    near(e.throughput,p.capacity);
  }
  assert.deepEqual(old,before);
});

test('a legacy gasoline outlet is corrected once without clearing inventory or changing user settings',()=>{
  const w=fresh(),blend=buildGroup(w,'blend',0,0,{capacityTph:71});
  const meter=at(w,blend,'meter'),ref=at(w,blend,'ref');
  meter.nominalRate=ref.nominalRate;
  meter.stock[M.gasoline]=1;
  meter.setting=.75;
  assert.ok(needsFuelFinishing(w));
  assert.equal(repairFuelMeters(w),1);
  assert.equal(repairFuelMeters(w),0);
  near(meter.nominalRate,ref.nominalRate*RECIPES.blend.outputs[0][1]);
  assert.equal(meter.stock[M.gasoline],1);
  assert.equal(meter.setting,.75);
});

test('a changing cold assay invalidates the sampled cycle even at constant sulfur, density and cetane',()=>{
  const arctic={material:'diesel',productGrade:'arctic',cfppC:-49,cloudC:-41,densityKgM3:835,cetane:52,sulfurWtPct:.0007};
  assert.equal(changingAssay(arctic,{...arctic}),false);
  assert.equal(changingAssay(arctic,{...arctic,cfppC:-46}),true);
  assert.equal(changingAssay(arctic,{...arctic,productGrade:'winter',cfppC:-37,cloudC:-29}),true);
});

test('P.R. reports measured seasonal gasoil and calculated octane separately from non-road shipments',()=>{
  const sales=[
    {marketId:'roadGasoline',material:M.gasoline,quality:{ron:93,densityKgM3:745,sulfurMgKg:5},tonnes:327},
    {marketId:'roadDiesel',material:M.diesel,quality:{productGrade:'winter'},tonnes:500},
    {marketId:'industrialDistillate',material:M.diesel,grade:'off-spec',reason:'Цетановое число',quality:{productGrade:'winter'},tonnes:12},
    {marketId:'component',material:M.vgo,tonnes:30}
  ];
  const report=fuelSummary({sales});
  assert.equal(report.length,3);
  assert.match(report[0],/ДТ-З.+500 т/);
  assert.match(report[1],/АИ-92.+327 т/);
  assert.match(report[2],/12 т.+Цетановое число/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {M,MATERIALS} from './scenario-data.mjs';
import {buildGroup,createEmptyWorld,advanceTime,removeGroup} from './engine.mjs';
import {applyProcessRoutes} from './process-routing.mjs';
import {DAY_SECONDS,resetLedger,beginLedger,periodReport,recordProcessing,massAccount} from './game-ledger.mjs';
import {energyFields,heatAccount} from './game-energy-ledger.mjs';
import {meterReaction,sampledReaction} from './game-transport-sample.mjs';

function near(x,y,tol=1e-7){assert.ok(Math.abs(x-y)<tol,`${x} != ${y}`);}
const blank=()=>Object.fromEntries(energyFields.map(k=>[k,0]));
const duties={...blank(),boundaryInputKWh:-2,boundaryOutputKWh:4,explicitFuelKWh:3,fuelKWh:10,heatingKWh:8,
  generatedKWh:2,electricityKWh:4,ancillaryWorkKWh:4,reactionKWh:-2,coolingKWh:4,
  processLossKWh:1,furnaceLossKWh:2,recoveredKWh:12};

function fixture(){
  const world=createEmptyWorld();
  const node=id=>({id,groupId:'G',stock:Array(MATERIALS.length).fill(0),
    recipe:{inputs:[[M.crude,1]],outputs:[[M.naphtha,1]]}});
  const a=node('A'),b=node('B');
  a.stock[M.crude]=b.stock[M.crude]=30;
  world.groups.push({id:'G',label:'Секция'});world.nodes.push(a,b);
  resetLedger(world);
  return {world,a,b};
}
function post(world,node,extent,energy=duties){
  recordProcessing(world,node,extent,energy);
  node.stock[M.crude]-=extent;node.stock[M.naphtha]+=extent;
}

test('heat reconciliation handles exothermic reactions and negative enthalpies, and exposes a corrupted posting',()=>{
  const e={...duties,thermalBasisT:1};
  const a=heatAccount(e);
  assert.equal(a.closed,true);
  near(a.inputKWh,19);near(a.outputKWh,19);
  near(a.rows.find(r=>r.key==='reactionKWh').incoming,2);
  near(a.rows.find(r=>r.key==='boundaryInputKWh').outgoing,2);
  assert.ok(!a.rows.some(r=>r.key==='recoveredKWh'||r.key==='heatingKWh'));
  const b=heatAccount({...e,coolingKWh:e.coolingKWh-1});
  assert.equal(b.closed,false);near(b.residualKWh,1);
  assert.equal(heatAccount({...e,boundaryInputKWh:undefined}),null);
  assert.equal(heatAccount({...e,thermalBasisT:0}),null);
});

test('scoped duties follow actual extents, survive period rotation and retain their historic owners',()=>{
  const {world,a,b}=fixture();
  post(world,a,3);
  world.time=DAY_SECONDS;beginLedger(world);
  post(world,b,2);post(world,a,4);
  world.time+=10;
  const site=periodReport(world,'month',0),group=periodReport(world,'month',0,'group:G');
  near(site.energy.thermalBasisT,9);near(site.energy.netElectricityKWh,18);
  for(const k of energyFields)near(site.energy[k],group.energy[k]);
  assert.equal(group.energy.account.closed,true);
  near(periodReport(world,'day',0,'process:A').energy.heatingKWh,24);
  assert.equal(periodReport(world,'day',0,'process:B').energy,null);
  near(periodReport(world,'day',1,'process:A').energy.heatingKWh,32);
  near(periodReport(world,'week',0,'process:B').energy.coolingKWh,8);
  world.time=DAY_SECONDS*2;beginLedger(world);
  world.nodes=[];world.groups=[];
  const copy=JSON.parse(JSON.stringify(world));
  const historic=periodReport(copy,'day',1,'group:G');
  assert.equal(historic.energy.meters[0].groupLabel,'Секция');
  near(historic.energy.heatingKWh,48);near(historic.energy.coolingKWh,24);
});

test('old aggregate readings survive, missing local meters and incomplete thermal observations are not filled from design',()=>{
  const {world,a}=fixture();
  post(world,a,2);
  delete world.periodLedger.calendar.open.day.data.energyByProcess;
  const site=periodReport(world,'day',0);
  near(site.energy.heatingKWh,16);assert.equal(site.energy.meters,null);
  assert.equal(periodReport(world,'day',0,'group:G').energy,null);
  world.time=DAY_SECONDS;beginLedger(world);
  post(world,a,1,{electricityKWh:2});
  assert.equal(periodReport(world,'day',1,'process:A').energy.account,null);
  assert.equal(periodReport(world,'month',0,'group:G').energy,null);
  assert.equal(periodReport(world,'month',0).energy.account,null);
  a.recipe.energyKWhPerT=-3;
  meterReaction(a,1,null,{inputs:{},outputs:{}});
  const sampled=sampledReaction(a);
  assert.equal(sampled.energy,null);
  recordProcessing(world,{node:a,recipe:sampled.recipe},3,sampled.energy);
  near(periodReport(world,'day',1,'process:A').energy.electricityKWh,11);
});

test('boundary check does not silently balance unexplained material creation against produced tonnes',()=>{
  const {world,a}=fixture();
  a.recipe.outputs[0][1]=1.5;
  recordProcessing(world,a,2,duties);
  a.stock[M.crude]-=2;a.stock[M.naphtha]+=3;
  const r=periodReport(world);
  near(r.balance.residual,0);near(massAccount(r).boundaryResidualT,-1);
  assert.equal(massAccount(r).state,'open');
  assert.equal(massAccount({...r,scope:{kind:'process',coupled:true}}).state,'shared');
});

test('accelerated coupled card posts one energy meter and reconciles all periods after demolition',()=>{
  const w=createEmptyWorld();w.cash=4e10;
  const [,train]=['import:sweetNaphtha','card:1.04','dispatch:lightNaphtha','dispatch:heavyNaphtha']
    .map((type,i)=>buildGroup(w,type,i*1300,0));
  assert.equal(applyProcessRoutes(w).added.length,3);
  resetLedger(w);
  const timing=advanceTime(w,30*DAY_SECONDS);
  assert.ok(timing.projectedSeconds>29*DAY_SECONDS);
  removeGroup(w,train.id);
  for(const kind of ['day','week','month']){
    const site=periodReport(w,kind,0);
    const local=periodReport(w,kind,0,'group:'+train.id);
    assert.equal(massAccount(local).state,'closed');
    assert.equal(local.energy.meters.length,1);
    const [m]=local.energy.meters;
    assert.equal(m.coupled,true);
    const process=periodReport(w,kind,0,m.id);
    assert.ok(process.energy.heatingKWh>0);
    for(const e of [local.energy,site.energy,process.energy]){
      assert.ok(e.account.closed);
      near(e.heatingKWh,site.energy.heatingKWh,.0001);
      near(e.recoveredKWh,site.energy.recoveredKWh,.0001);
    }
  }
});

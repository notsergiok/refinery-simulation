import test from 'node:test';
import assert from 'node:assert/strict';
import {yearBoundary,operatingStudy,gateStudy} from './operating-study.mjs';
import {operatingTargets} from './calibrate-gasoline.mjs';
import {M} from '../scenario-data.mjs';

const row=(material,value)=>({material,value});
const year=()=>({
  day:360,meters:{mismatchT:0,groups:[{id:'a',tonnes:800,capacityT:1000},{id:'b',tonnes:0,capacityT:1000}],
    transfers:[{id:'sale',m:M.distillate,t:800}]},
  crude:1,input:1.1,sold:.8,offsite:.29,stocks:.01,residualT:0,residualLedgerT:0,maxMaterialResidualT:0,
  inputs:[row(M.crude,1),row(M.water,.1)],outputs:[row(M.distillate,.8)],discharges:[row(M.brine,.29)]
});

test('sales include intermediate parcels, but not utility drains or internal receipts',()=>{
  const run=year(),r=yearBoundary(run);
  assert.equal(r.intermediate,.8);
  assert.equal(r.motor,0);
  assert.equal(r.loss,0);
  for(const invalid of [{day:359},{input:1.12},{residualT:.1},{meters:{mismatchT:1}},{maxMaterialResidualT:.1}])
    assert.throws(()=>yearBoundary({...run,...invalid}));
});

test('gate review reconciles the full year and keeps terminal identities out of the dispatch index',()=>{
  const policy={mode:'gas',pools:true};
  const run={...year(),money:{residual:.01},fuel:{lossT:2,actual:{mode:'gas',totals:{
    ownFuelLossT:32,grossFuelLossT:42,ownFuelLossPct:3.2,grossFuelLossPct:4.2,
    residualKWh:0,heatResidualKWh:0,divertedT:20,offsiteUsedT:10,ownFuelT:30,lostRevenueRubles:120}}},
    gate:{days:360,soldBeforeT:820,poolsEnabled:true,utilities:{},revenueDeltaRubles:-10,
      pools:[{pool:'diesel',material:M.finishedDiesel,tonnes:800,deltaRubles:110,
        inputs:[{terminalId:'a',material:M.sweetDiesel,tonnes:100},{terminalId:'b',material:M.sweetDiesel,tonnes:700}]}]}};
  const {dispatch,gate}=gateStudy(run,policy);
  assert.equal(dispatch.poolT.diesel,800);
  assert.equal(dispatch.externalFuelT,10);
  assert.equal(dispatch.ownFuelT,30);
  assert.equal(gate.utilities,undefined);
  assert.deepEqual(gate.pools[0].inputs,[{material:M.sweetDiesel,tonnes:800}]);
  for(const diff of [{days:359},{soldBeforeT:840},{revenueDeltaRubles:0},{poolsEnabled:false}])
    assert.throws(()=>gateStudy({...run,gate:{...run.gate,...diff}},policy));
  run.gate.pools[0].inputs[0].tonnes++;
  assert.throws(()=>gateStudy(run,policy));
});

test('the annual review distinguishes a zero assignment from no line and uses measured transfers only',()=>{
  const groups=[{id:'a',label:'AT'},{id:'b',label:'GO'}];
  const nodes=groups.map(g=>({...g,groupId:g.id,type:'unit'})).concat({id:'exit',groupId:'o',type:'dispatch:distillate'});
  const edge=(id,from,to)=>({id,from,to,materials:[M.distillate]});
  const world={groups,nodes,edges:[edge('sale','a','exit'),edge('empty','b','exit'),edge('idle','a','b')]};
  const after=groups.map(g=>({...g,missing:[],blocked:[],stranded:[]}));
  const repair={before:after,after,expanded:[],added:[],loads:[]};
  const before=year(),run=year();
  before.meters.groups[1].tonnes=10;
  const plan=groups.map((g,i)=>({...g,throughputT:i?0:800}));
  const {diagnostics,metrics,sold}=operatingStudy(world,{groups:plan,run,repair},before);
  assert.deepEqual(sold[0].outlets,[{id:'a',label:'AT',tonnes:800}]);
  assert.equal(sold[0].downstream.length,0);
  assert.equal(metrics.disconnected,0);
  assert.equal(metrics.stopped,1);
  assert.equal(metrics.idle,1);
  assert.match(diagnostics[1].reason,/План не назначил подачу/);
  assert.match(diagnostics[1].reason,/отгрузка/);
  before.meters.groups.pop();
  repair.before=after.slice(0,1);
  assert.throws(()=>operatingStudy(world,{groups:plan,run,repair},before));
  repair.newGroups=['b'];
  const revised=operatingStudy(world,{groups:plan,run,repair},before);
  assert.equal(revised.diagnostics[1].was,null);
  assert.equal(revised.metrics.priorIdle,0);
  assert.equal(revised.metrics.stopped,0);
  assert.equal(revised.metrics.newUnits,1);
  run.meters.groups.pop();
  assert.throws(()=>operatingStudy(world,{groups:plan,run,repair},before),/Не сопоставлена/);
});

test('fitting a duty does not force a receipt or credit speculative hydrogen sales',()=>{
  const model={upper:[20,25,3],constraints:[],objective:[1,2,-3]};
  const problem={groups:new Map([['a',{terms:[[0,1]]}]]),meters:[
    {n:{process:'sale'},entries:[{m:M.hydrogen,j:1}]},{n:{process:'source'},entries:[{m:M.hydrogen,j:2}]}
  ],model};
  const duty=operatingTargets(problem,[{id:'a',kt:8.64}]);
  assert.deepEqual(duty,[[0,1],[3,-2]]);
  assert.deepEqual(model.upper,[20,25,3,1]);
  assert.deepEqual(model.objective,[1,0,-3,0]);
  assert.deepEqual(model.constraints,[{terms:[[0,1],[3,-1]],op:'>=',rhs:0}]);
  assert.throws(()=>operatingTargets(problem,[{id:'unknown',kt:2}]));
});

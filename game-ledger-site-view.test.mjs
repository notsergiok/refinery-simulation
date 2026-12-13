import test from 'node:test';
import assert from 'node:assert/strict';
import {M,OPERATING_HOURS} from './scenario-data.mjs';
import {siteSummary} from './game-ledger-site-view.mjs';
import {referenceGradeIds,aviationAssay} from './reference-products.mjs';

const source=(id,assayName)=>({id,process:'source',outputs:[M.crude],nominalRate:15e6/3600/OPERATING_HOURS,assayName});
const plant={
  nodes:[source('a','urals'),source('b','eagleFordCondensate'),{groupId:'wash',recipe:{}},{groupId:'wash',recipe:{}},
    {groupId:'avt',recipe:{}},{groupId:'drawing',recipe:{}},{groupId:'tank'}],
  groups:[{id:'wash'},{id:'avt'},{id:'drawing',qualitative:true},{id:'tank'}]
};

test('depth uses actual residue sales and metered losses, separately disclosing accumulation and idle units',()=>{
  const r={
    materials:[{material:M.crude,received:30000,consumed:29000,opening:0,closing:1000},
      {material:M.atmosphericResidue,sold:15,offsite:120},{material:M.vacuumResidue,sold:100},
      {material:M.visResidue,sold:5},{material:M.bunkerFuel,sold:150,opening:0,closing:40},
      {material:M.loss,offsite:24,sold:6},{material:M.bitumen,sold:700}],
    streams:[{direction:'received',nodeId:'a',material:M.crude,tonnes:15000},
      {direction:'received',nodeId:'b',material:M.crude,tonnes:14500},{direction:'received',nodeId:'b',material:M.crude,tonnes:500},
      {direction:'incoming',nodeId:'a',material:M.crude,tonnes:50},
      {direction:'consumed',groupId:'wash',tonnes:29000},{direction:'produced',groupId:'avt',tonnes:15}]
  };
  const a=siteSummary(plant,r);
  assert.equal(a.depth,99);
  assert.deepEqual(a.growth,[{material:M.crude,delta:1000},{material:M.bunkerFuel,delta:40}]);
  assert.equal(a.groups,2);
  assert.deepEqual(a.idle,[{id:'avt'}]);
  assert.deepEqual(a.inlets.map(n=>n.received),[15000,15000]);
  assert.ok(a.inlets.every(n=>Math.abs(n.capacityKt-15000)<1e-8));
  assert.match(a.inlets[1].assay,/Eagle Ford/);
  assert.deepEqual(a.missing,[]);
});

test('no crude receipt, partial stream archive or incomplete power metering has no inferred result',()=>{
  for(const scopeCoverage of [null,{start:100,end:200}]){
    const a=siteSummary(plant,{materials:[],streams:[],scopeCoverage,start:0,end:200,
      energy:{incomplete:true,netElectricityKWh:0,generatedKWh:0}});
    assert.equal(a.idle,null);
    assert.equal(a.depth,null);
    assert.equal(a.bought,null);
    assert.equal(a.generated,null);
    assert.equal(a.inlets[0].received,null);
    assert.deepEqual(a.products,[]);
  }
});

test('steam, natural gas and hydrogen are physical transfers, electricity import is net and never negative zero',()=>{
  for(const [net,bought,surplus] of [[-2000,0,2],[0,0,0],[1e-10,0,0],[6000,6,0]]){
    const a=siteSummary(plant,{energy:{netElectricityKWh:net,electricityKWh:6000,generatedKWh:6000-net},
      materials:[{material:M.methane,received:325},{material:M.hydrogen,sold:2,offsite:6,received:3},
        {material:M.steam,produced:50,received:4,sold:6},{material:M.hpSteam,produced:30,received:5,sold:7}]});
    assert.equal(a.bought,bought);
    assert.equal(a.surplus,surplus);
    assert.equal(a.generated,(6000-net)/1000);
    assert.equal(a.methane,325);
    assert.equal(a.hydrogen,2);
    assert.equal(a.boughtH2,3);
    assert.equal(a.steamBought,9);
    assert.equal(a.steamMade,80);
    assert.equal(a.steamSold,13);
  }
});

test('shipments are grouped by grade and market, weighted by mass or volume and checked for missing or incomplete analyses',()=>{
  const lot=(id,tonnes,q,marketId='roadGasoline')=>({marketId,material:M.gasoline,tonnes,quality:{productGrade:id,...q}});
  const a=siteSummary({...plant,reference:{mode:'grid'}},{materials:[],sales:[
    lot('ai92',700,{densityKgM3:700,sulfurMgKg:5,ron:92,mon:84}),
    lot('ai92',800,{densityKgM3:800,sulfurMgKg:8,ron:94}),
    lot('ai95',800,{densityKgM3:750,sulfurMgKg:6,ron:95}),
    lot(null,100,{ron:84},'industrialGasoline'),
    {material:M.finishedDiesel,tonnes:125,quality:{productGrade:'arctic',cfppC:-45,sulfurWtPct:.0007}}
  ]});
  assert.equal(a.products.length,4);
  const gas=a.products.find(p=>p.id==='ai92');
  assert.equal(gas.tonnes,1500);
  assert.equal(gas.densityKgM3,750);
  assert.equal(gas.ron,93);
  assert.equal(gas.sulfurMgKg,6.6);
  assert.equal(gas.mon,null);
  assert.equal(gas.unchecked,true);
  const diesel=a.products.find(p=>p.id==='arctic');
  assert.equal(diesel.cfppC,-45);
  assert.equal(diesel.sulfurMgKg,7);
  assert.deepEqual(a.missing,referenceGradeIds.filter(id=>!['ai92','ai95','arctic'].includes(id)));
});

test('Авиакеросин показан по двум маркам с разными методами холодных испытаний и учётом запасов',()=>{
  const ts=aviationAssay('ts1',{densityKgM3:793,sulfurWtPct:.0016,tbpFractions:[0,.3,.7,0,0,0]});
  const jet=aviationAssay('jetA1',{densityKgM3:805,sulfurWtPct:.0027,tbpFractions:[0,0,.81,.19,0,0]});
  const lots=[
    {material:M.ts1,tonnes:750,quality:ts},
    {material:M.ts1,tonnes:750,quality:{...ts,sulfurWtPct:.0018,sulfurMgKg:18}},
    {material:M.jetA1,tonnes:500,quality:jet}
  ];
  const a=siteSummary({...plant,reference:{mode:'island'}},{
    materials:[{material:M.jetA1,opening:1,closing:3}],sales:lots.map(l=>({...l,marketId:'aviation'}))});
  assert.deepEqual(a.growth,[{material:M.jetA1,delta:2}]);
  assert.deepEqual(a.missing,referenceGradeIds.filter(id=>!['ts1','jetA1'].includes(id)));
  assert.deepEqual(a.products.map(p=>[p.id,p.tonnes,p.channel,p.unchecked,p.sulfurMgKg,p.crystallizationC,p.freezingPointC]),[
    ['ts1',1500,'Авиатопливо',false,17,-63,null],
    ['jetA1',500,'Авиатопливо',false,27,null,-52]
  ]);
});

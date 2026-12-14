import test from 'node:test';
import assert from 'node:assert/strict';
import {M,MATERIALS} from './scenario-data.mjs';
import {createEmptyWorld} from './engine.mjs';
import {periodReport,resetLedger,recordTransaction,recordPipeFlow,massAccount} from './game-ledger.mjs';
import {boundaryLabels,boundaryCategory,plantBoundary} from './game-boundary-view.mjs';

test('all plant materials have a role and component grades are not finished motor fuels',()=>{
  for(const [name,m] of Object.entries(M)){
    const key=boundaryCategory(m);
    assert.ok(Object.hasOwn(boundaryLabels,key));
    assert.notEqual(key,'other',name);
    assert.equal(boundaryCategory(name),key);
  }
  for(const m of [M.sweetDiesel,M.sweetKerosene,M.hydroDiesel,M.vgo,M.fccNaphtha,M.mtbe,M.vacuumResidue])
    assert.equal(boundaryCategory(m),'intermediate');
  assert.equal(boundaryCategory(M.finishedDiesel),'motor');
  assert.equal(boundaryCategory(M.sulfur),'sulfur');
  assert.equal(boundaryCategory(M.acidGas),'gas');
  assert.equal(boundaryCategory(M.hydrogen),'hydrogen');
  assert.equal(boundaryCategory(M.richGas),'gas');
});

test('all external media, product sales, discharges and actual losses are disjoint',()=>{
  const row=(material,received,sold,offsite)=>({material,received,sold,offsite,produced:100,consumed:100});
  const report={materials:[
    row(M.crude,100,0,0),row(M.air,35,0,0),row(M.water,12,0,0),row(M.methane,3,0,0),
    row(M.hydrogen,1,1,0),row(M.gasoline,0,40,0),row(M.sweetDiesel,0,54,0),
    row(M.loss,0,0,1),row(M.flueGas,0,0,39),row(M.sourWater,0,0,12),row(M.fuelGas,0,1,3)
  ]};
  const {received,sold,offsite}=plantBoundary(report);
  const total=o=>Object.values(o).reduce((a,b)=>a+b,0);
  assert.equal(received.crude,100);
  assert.equal(total(received),151);
  assert.equal(total(sold),96);
  assert.equal(sold.motor,40);
  assert.equal(sold.intermediate,54);
  assert.equal(sold.gas,1);
  assert.equal(total(offsite),55);
  assert.equal(offsite.loss,1);
  assert.equal(offsite.gas,3);
  assert.equal(total(received),total(sold)+total(offsite));
});

test('plant annual assays and masses exclude both meters of internal transfers',()=>{
  const world=createEmptyWorld();
  const node=id=>({id,groupId:id,label:id,stock:Array(MATERIALS.length).fill(0),quality:{}});
  const a=node('a'),b=node('b'),pipe={id:'pipe',from:a.id,to:b.id,cells:[[]],cellQuality:[{}]};
  world.nodes.push(a,b);world.edges.push(pipe);
  world.groups.push({id:'a',label:'A'},{id:'b',label:'B'});
  const m=M.crude;
  const initial={sulfurWtPct:2,densityKgM3:845};
  const incoming={...initial,sulfurWtPct:.5},old={...initial,sulfurWtPct:1};
  a.stock[m]=5;a.quality[m]=initial;
  b.stock[m]=2;b.quality[m]=old;
  resetLedger(world);
  recordTransaction(world,'sold',m,2,0,b,null,old);
  recordPipeFlow(world,pipe,a,b,m,5,initial,'in');
  recordPipeFlow(world,pipe,a,b,m,5,initial,'out');
  recordTransaction(world,'received',m,10,0,a,null,incoming);
  a.stock[m]=10;a.quality[m]=incoming;
  b.stock[m]=5;b.quality[m]=initial;
  world.time=60;
  const report=periodReport(world,'year',0);
  const r=report.materials.find(row=>row.material===m);
  assert.equal(massAccount(report).state,'closed');
  assert.equal(report.streams.filter(s=>s.internal).length,2);
  assert.equal(plantBoundary(report).received.crude,10);
  assert.equal(plantBoundary(report).sold.crude,2);
  assert.equal(r.inputQuality.measuredTonnes,10);
  assert.equal(r.outputQuality.measuredTonnes,2);
  assert.equal(r.inputQuality.sulfurMgKg,5000);
  assert.equal(r.outputQuality.sulfurMgKg,10000);
});

test('air, industrial gases, wet flue gas and concentrated CO₂ each have their own posting',()=>{
  const materials=['air','oxygen','nitrogen','flueGas','co2','capturedCO2','offGas','airBallast']
    .map((key,i)=>({material:M[key],received:i+1,sold:i+11,offsite:i+21}));
  const {received,sold,offsite}=plantBoundary({materials});
  assert.deepEqual([received.air,received.oxygen,received.nitrogen],[1,2,3]);
  assert.deepEqual([offsite.exhaust,offsite.co2,offsite.capturedCO2,offsite.offGas,offsite.airBallast],[24,25,26,27,28]);
  assert.equal(sold.co2,15);
  assert.equal(Object.values(offsite).reduce((a,b)=>a+b),196);
});

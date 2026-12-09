import test from 'node:test';
import assert from 'node:assert/strict';
import {processes,materials,profiles,offsites,sizeEquipment} from './catalog.mjs';
import {cards} from '../catalog.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} vs ${b}`);
const total=record=>Object.values(record).reduce((a,b)=>a+b,0);

test('engineering index reproduces the source apparatus and offsite interfaces for every quantitative process',()=>{
  assert.equal(Object.keys(processes).length,57);
  assert.equal(Object.keys(offsites).length,114);
  assert.equal(Object.keys(materials).length,118);
  for(const [id,p] of Object.entries(processes)){
    const card=cards.find(c=>c.id===p.cardId);
    assert.deepEqual(p.equipment.map(e=>e.id),card.apparatus.map(e=>e.id));
    assert.deepEqual(p.stages.map(s=>s.name),card.stages.map(s=>s.name));
    assert.ok(p.interfaces.every(i=>offsites[i]));
    assert.equal(p.inputs[p.primary],1);
    near(total(p.inputs),total(p.outputs));
    near(total(p.inputs)*p.nominalTph,p.totalFeedTph);
    assert.ok([...Object.keys(p.inputs),...Object.keys(p.outputs)].every(key=>materials[key]));
    assert.ok(p.equipment.some(e=>e.id===p.primaryEquipmentKey));
    assert.equal(profiles[id.slice(5)].modes,p.modes);
    for(const mode of Object.values(p.modes)){
      assert.ok(mode.temperatureC>-273.15 && Number.isFinite(mode.temperatureC));
      assert.ok(mode.pressureBar>0 && Number.isFinite(mode.pressureBar));
      assert.ok(mode.minLoad>0 && mode.minLoad<mode.maxLoad);
    }
    assert.equal(p.modes.normal.severity,1);
    for(const key of ['heatRecoveryFraction','heaterEfficiency','heatLossFraction','electricWorkFraction']){
      assert.ok(p.utilities[key]>=0 && p.utilities[key]<=1);
    }
    assert.ok(p.equipment.every(e=>e.count>=1 && e.unitCapacityTph>0 && e.maintenance.runHours>e.maintenance.plannedHours));
  }
});

test('column and vessel sizes reproduce the source anchors with discrete jumps at standard size limits',()=>{
  for(const [id,rate,diameter] of [['1.02',750,7],['1.03',300,9],['1.04',150,4.7]]){
    const c=sizeEquipment('card:'+id,rate).equipment.find(e=>e.id==='c');
    near(c.sizing.diameterM,diameter);
  }
  const split=sizeEquipment('card:1.04',150);
  near(split.equipment.find(e=>e.id==='c').sizing.heightBetweenTangentsM,40);
  const sparse=sizeEquipment('card:1.01',.85*882,{crudeDensityTonnesM3:.85});
  assert.equal(sparse.trainCount,1);
  assert.equal(sparse.equipment.find(e=>e.id==='d2').sizing.volumeM3,200);
  const dense=sizeEquipment('card:1.01',.86*882,{crudeDensityTonnesM3:.86});
  assert.equal(dense.trainCount,2);
  assert.equal(dense.equipment.find(e=>e.id==='d1').sizing.volumeM3,200);
  const blend=sizeEquipment('card:1.06',60);
  assert.equal(blend.trainCount,1);
  assert.equal(sizeEquipment('card:1.06',60.01).trainCount,2);
  const coke=sizeEquipment('card:4.07',310);
  assert.equal(coke.trainCount,2);
  assert.equal(coke.equipment.filter(e=>e.parallelGroup==='cokeDrums').reduce((n,e)=>n+e.quantity,0),4);
  assert.throws(()=>sizeEquipment('card:1.02',-1),RangeError);
});

test('reactant and energy bases distinguish co-feed, furnace fuel, generated power and the water reference phase',()=>{
  const units=processes;
  const mixed=units['card:2.07:cokerGasOil'];
  near(mixed.inputs.cokerHeavy*mixed.nominalTph,38);
  near(mixed.inputs.hydrogen*mixed.nominalTph,2.185);
  near(mixed.outputs.fccFeed*mixed.nominalTph,183.445);
  assert.deepEqual(units['card:2.09'].utilities.explicitFuel,{fuelGas:1});
  assert.deepEqual(units['card:4.01'].utilities.explicitFuel,{});
  assert.ok(units['card:4.01'].utilities.reactionKJPerKg<0);
  assert.ok(units['card:2.09'].utilities.reactionKJPerKg>15000);
  near(units['card:6.07'].utilities.electricityKWhPerT,5050);
  assert.equal(units['card:6.07'].utilities.electricWorkFraction,1);
  assert.equal(units['card:5.05'].utilities.electricityKWhPerT,0);
  assert.equal(units['card:5.05'].utilities.netElectricityKWhPerT,-4600);
  assert.equal(units['card:1.02'].utilities.referenceFuelMJPerT,535.9);
});

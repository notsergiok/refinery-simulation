import test from 'node:test';
import assert from 'node:assert/strict';
import {reweightAssay,sizeRegeneratorAir} from './review-utilities.mjs';
import {makeStream} from '../model/quality.mjs';
import {buildGroup,connect,createEmptyWorld} from '../engine.mjs';
import {currentPortDuties} from '../process-routing.mjs';
import {M} from '../scenario-data.mjs';

test('reweighting preserves measured yields, component sulfur mass and specific volume',()=>{
  const source=makeStream('crude',1);
  const cuts=[.3,.3,.15,.15,.05,.05];
  const result=reweightAssay(cuts,source);
  assert.deepEqual(result.tbpFractions,cuts);
  assert.notEqual(result.tbpFractions,cuts);
  assert.ok(result.sulfurWtPct<source.sulfurWtPct);
  assert.ok(result.densityKgM3<source.densityKgM3);
  assert.equal(result.sulfurWtPct,cuts.reduce((s,q,i)=>s+q*source.tbpSulfurWtPct[i],0));
  const volume=cuts.reduce((s,q,i)=>s+q/result.tbpDensityKgM3[i],0);
  assert.ok(Math.abs(volume*result.densityKgM3-1)<1e-10);
  for(const invalid of [null,[.5,.5],[1,0,0,0,0,.1],[-.1,.2,.3,.4,.1,.1]])assert.throws(()=>reweightAssay(invalid));
});

test('regenerator airflow can be resized on a cold design up to its rated duty without prescribing flow',()=>{
  const world=Object.assign(createEmptyWorld(),{engineeringMode:true});
  buildGroup(world,'card:4.01',0,0);
  buildGroup(world,'import:air',2200,0);
  const {inlets,outlets}=currentPortDuties(world,null,{includeInventory:false});
  const air=p=>p.material===M.air;
  const inlet=inlets.find(air),source=outlets.find(air);
  const edge=connect(world,source.node.id,inlet.node.id,'gas',[M.air],{throughput:inlet.capacity/3});
  const change=sizeRegeneratorAir(world);
  assert.equal(change.length,1);
  assert.equal(change[0].id,edge.id);
  assert.equal(edge.throughput,inlet.capacity);
  assert.equal(edge.cellCapacity,inlet.capacity*edge.transit/edge.cells.length);
  assert.equal(edge.rate,0);
  assert.deepEqual(sizeRegeneratorAir(world),[]);
  world.time=1;
  assert.throws(()=>sizeRegeneratorAir(world));
});

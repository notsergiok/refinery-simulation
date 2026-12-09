import test from 'node:test';
import assert from 'node:assert/strict';
import {assignQuotas,MapDamage} from './map-layers.mjs';

test('a sparse particle budget covers every occupied line across simulation ticks',()=>{
  const lines=Array.from({length:97},()=>({max:5,weight:1}));
  const seen=new Set();
  for(let tick=0;tick<lines.length;tick++) {
    assignQuotas(lines,24,tick);
    assert.equal(lines.reduce((sum,line)=>sum+line.quota,0),24);
    lines.forEach((line,i)=>{if(line.quota)seen.add(i);});
  }
  assert.equal(seen.size,lines.length);
});

test('visible items retain one sample each before extra detail is distributed',()=>{
  const lines=[{weight:5,max:20},{weight:1,max:4},{weight:1,max:2}];
  assignQuotas(lines,12);
  assert.equal(lines.reduce((sum,line)=>sum+line.quota,0),12);
  assert.ok(lines[0].quota>lines[1].quota);
  assert.ok(lines.every(line=>line.quota>=1 && line.quota<=line.max));
  assignQuotas(lines,0);
  assert.ok(lines.every(line=>line.quota===0));
});

test('offscreen particles create no erase commands and adjacent damaged tiles merge',()=>{
  const d=new MapDamage();d.resize(640,480);
  const clears=[];
  const ctx={setTransform(){},clearRect(...args){clears.push(args);}};
  d.mark(-100,0,-10,47);
  d.clear(ctx,1.25);
  assert.equal(clears.length,0);
  d.mark(20,25,105,46);d.mark(79,35,111,52);
  assert.equal(d.count,2);
  d.clear(ctx,1.25);
  assert.deepEqual(clears,[[0,0,128,64]]);
  d.clear(ctx,1.25);
  assert.equal(clears.length,1);
});

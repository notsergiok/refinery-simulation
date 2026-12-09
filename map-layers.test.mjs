import test from 'node:test';
import assert from 'node:assert/strict';
import {MapDamage} from './map-layers.mjs';

test('offscreen streams create no erase commands and adjacent damaged tiles merge',()=>{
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

import test from 'node:test';
import assert from 'node:assert/strict';
import {reweightAssay} from './review-utilities.mjs';
import {makeStream} from '../model/quality.mjs';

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

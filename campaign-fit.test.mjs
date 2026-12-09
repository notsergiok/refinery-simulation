import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitToCapacity} from './campaign-fit.mjs';

test('when one source reaches a cap, a second supplier can still feed the same buyer at full rate',()=>{
  const supply=(limit)=>({amount:10,limit,terms:[['pool',1]]});
  const jobs=[supply(5),supply(10),{amount:20,limit:20,terms:[['pool',-1]]}];
  const [a,b,sold]=fitToCapacity(jobs,1);
  assert.ok(Math.abs(a-5)<1e-8 && Math.abs(b-10)<1e-8);
  assert.ok(Math.abs(sold-a-b)<1e-8);
});

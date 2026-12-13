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

test('large networks keep independent feed constraints and nearly dependent recycles balanced',()=>{
  const jobs=[];
  for(let j=0;j<80;j++){
    const row='pool'+j;
    jobs.push({amount:10,limit:5,terms:[[row,1]]},{amount:10,limit:10,terms:[[row,1]]},
      {amount:20,limit:20,terms:[[row,-1]]});
  }
  jobs.push({amount:5,limit:2,terms:[['a',1],['b',-1]]},{amount:8,terms:[['a',-1],['b',1]]});
  const fitted=fitToCapacity(jobs,1);
  for(let j=0;j<240;j+=3){
    const [a,b,c]=fitted.slice(j,j+3);
    assert.ok(Math.abs(a-5)<1e-9&&Math.abs(b-10)<1e-9);
    assert.ok(Math.abs(c-a-b)<1e-12);
  }
  assert.ok(Math.abs(fitted[240]-2)<1e-9&&Math.abs(fitted[241]-fitted[240])<1e-12);
});

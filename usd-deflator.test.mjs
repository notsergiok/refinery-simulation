import test from 'node:test';
import assert from 'node:assert/strict';
import {usdDeflator} from './usd-deflator.mjs';

test('US GDP deflator scales benchmark dollars to the mean of Q1–Q3 2026',()=>{
  assert.equal(usdDeflator(2026),1);
  for(const [year,index] of [[1929,8.778],[1990,59.305],[2000,72.722],[2010,89.632],
    [2017,100],[2020,105.377],[2025,128.893]]){
    assert.ok(Math.abs(index*usdDeflator(year)-132.957)<1e-10,String(year));
  }
  for(let year=1929;year<=2026;year++)assert.ok(usdDeflator(year)>0);
});

test('an unknown price year cannot silently use current dollars',()=>{
  for(const year of [1928,2027,2001.5,NaN,Infinity,null,undefined,'2019'])
    assert.throws(()=>usdDeflator(year),RangeError);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {displayNumber,limitLabel,outsideLimit} from './display-number.mjs';

test('display rounds both signs from ten in the selected unit, not at the source',()=>{
  const {format}=displayNumber({maximumFractionDigits:2});
  assert.equal(format(54911446.73).replace(/\s/g,''),'54911447');
  assert.equal(format(-58045059.86).replace(/\s/g,''),'-58045060');
  assert.equal(format(3120044.769/1e6),'3,12');
  assert.equal(format(10.5),'11');
  assert.equal(format(-10.5),'-11');
  assert.equal(format(-9.87),'-9,87');
  assert.equal(format(-0),'0');
  assert.equal(displayNumber({maximumSignificantDigits:3}).format(.000123456),'0,000123');
});

test('fixed precision and explicit signs cannot create 10,00 after rounding',()=>{
  const {format}=displayNumber({minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'always',useGrouping:false});
  assert.equal(format(9.999),'+10');
  assert.equal(format(-9.999),'-10');
  assert.equal(format(-9.99),'-9,99');
  assert.equal(format(10000.5),'+10001');
});

test('an excursion hidden by rounding stays on the correct side of the actual specification',()=>{
  const {format}=displayNumber({maximumFractionDigits:2});
  assert.equal(outsideLimit(10.05,{max:10},format),'> 10');
  assert.equal(outsideLimit(94.96,{min:95},format),'< 95');
  assert.equal(outsideLimit(98.86,{min:100},format),'99');
  assert.equal(outsideLimit(42.79,{min:42.8},format),'< 42,8');
  assert.equal(limitLabel(42.8),'42,8');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {gasolineStudy} from './source-review.mjs';

const run=(site,target,before,after,options={},group=site)=>({
  id:site,label:'Площадка '+site,
  summary:{site,group,gasoline:{year:2030,target,before,after,...options}}
});

test('group comparisons use one frozen total even when one of the sites is hidden',()=>{
  const totals={grouped:true,groupBefore:70,groupAfter:90};
  const first=run('A',100,30,45,totals,'AB'),second=run('B',100,40,45,totals,'AB');
  for(const items of [[first,second],[second]]){
    const [period]=gasolineStudy(items);
    assert.equal(period.rows.length,1);
    assert.equal(period.rows[0].sites.length,items.length);
    assert.equal(period.target,100);
    assert.equal(period.before,70);
    assert.equal(period.after,90);
    assert.equal(period.wapeBefore,30);
    assert.equal(period.wapeAfter,10);
  }
});

test('WAPE counts explicit zero, excludes missing data and does not cancel opposite errors',()=>{
  const [period]=gasolineStudy([run('A',100,80,105),run('B',100,120,95),
    run('C',0,10,0),run('D',null,40,45),run('E',800,null,810)]);
  assert.equal(period.rows.length,5);
  assert.equal(period.count,3);
  assert.equal(period.target,200);
  assert.equal(period.before,210);
  assert.equal(period.after,200);
  assert.equal(period.wapeBefore,25);
  assert.equal(period.wapeAfter,5);
});

test('distinct periods and scenarios never share a denominator and zero does not mean full agreement',()=>{
  const periods=gasolineStudy([{summary:{}},run('A',0,80,40),run('B',100,80,95,{scenario:true}),
    run('C',null,0,0,{year:2031})]);
  assert.equal(periods.length,3);
  assert.equal(periods[0].wapeBefore,null);
  assert.equal(periods[0].target,0);
  assert.equal(periods[1].wapeAfter,5);
  assert.equal(periods[2].count,0);
  assert.equal(periods[2].target,null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {gasolineStudy,utilityGroups,dispatchTotals,dispatchComparison} from './source-review.mjs';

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

test('fuel totals share a group boundary, keep absent gas distinct and exclude incomparable profiles',()=>{
  const site=(group,crude,gas,comparable=true)=>({summary:{utility:{group,comparable,aggregate:{crude,gas,fuel:5,loss:1}}}});
  const groups=utilityGroups([site('a',100,5),site('a',100,5),site('b',200,0),site('c',300,null),site('d',10000,0,false)]);
  assert.deepEqual(groups,[[3,600,15,3,3],[1,100,5,1,6],[1,200,5,1,3],[1,300,5,1,2]]);
  assert.equal(utilityGroups([])[0][4],null);
});

test('model fuel shares use measured crude at each site even when two sites share a profile',()=>{
  const site=crude=>({summary:{operation:{actual:{crude}},utility:{group:'AB',dispatch:{
    ownFuelT:30,externalFuelT:10,lossT:5,divertedT:20,poolGainRubles:100,
    poolT:{gasoline:70,diesel:10,kerosene:5,fuelOil:0}}}}});
  const result=dispatchTotals([site(1),site(3),{summary:{}}]);
  assert.equal(result.ownPct,1.75);
  assert.equal(result.grossPct,2.25);
  assert.equal(result.poolT.gasoline,140);
  assert.equal(result.poolGainRubles,200);
  assert.equal(dispatchTotals([site(0)]).ownPct,null);
});

test('comparison of actual fuel use excludes unmatched sites on both sides and counts shared profiles once',()=>{
  const site=(group,crude,comparable=true)=>({summary:{operation:{actual:{crude}},
    utility:{group,comparable,aggregate:{crude:100,gas:0,fuel:4,loss:1},dispatch:{
      ownFuelT:30,externalFuelT:10,lossT:5,divertedT:0,poolGainRubles:0,
      poolT:{gasoline:0,diesel:0,kerosene:0,fuelOil:0}}}}});
  const stats=dispatchComparison([site('A',1),site('A',1),site('B',1),site('C',100,false)]);
  assert.deepEqual(stats,{sites:3,groups:2,sourcePct:5,ownPct:3.5,grossPct:4.5});
  assert.equal(dispatchComparison([]),null);
});

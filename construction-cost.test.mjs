import test from 'node:test';
import assert from 'node:assert/strict';
import {constructionQuote,constructionCost,constructionRate,formatUsdMillion,formatConstruction,plantEstimate} from './construction.mjs';
import {createEmptyWorld,buildGroup,resizeCrudeIntake,connect,GROUP_TYPES} from './engine.mjs';
import {quoteProcessSize,sizingOptions} from './game-sizing.mjs';
import {createReferenceWorld} from './reference-refinery.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';
import {fallbackRate} from './cbr-rate.mjs';

const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,a+' ≠ '+b);
const q=constructionQuote;
const design=()=>Object.assign(createEmptyWorld(),{engineeringMode:true,capitalFx:{
  automatic:true,source:'cbr',rate:82.252121,days:35,asOf:'2026-02-04'}});

test('Every costed catalogue group has a positive price, and all process cards have sources',()=>{
  const w=design();
  let cards=0;
  for(const type of Object.keys(GROUP_TYPES)){
    const b=q(type);
    assert.ok(b.usdMillion>0&&Number.isFinite(b.usdMillion),type);
    assert.ok([.6,.7].includes(b.exponent));
    if(type.startsWith('card:')){
      cards++;
      assert.ok(b.sourceLabel&&b.method!=='model',type);
    }
    if(!sizingOptions(type))continue;
    const size=quoteProcessSize(type,b.capacityTph,w);
    near(size.usdMillion,b.usdMillion);
    assert.equal(size.costRub,Math.round(b.usdMillion*1e6*w.capitalFx.rate));
    assert.equal(size.cost,constructionCost(w,type));
    near(q(type,b.capacityTph*2).usdMillion/b.usdMillion,2**b.exponent);
  }
  assert.ok(cards>=63);
  assert.equal(q('offsite:unrated'),null);
});

test('EIA/IPA US costs in 2013 dollars, one deflator and one source/destination location ratio',()=>{
  const at='card:1.02',base=250000*.158987294928*.87/24;
  const expected=370*132.957/94.771;
  near(q(at,base,'US').usdMillion,expected);
  near(q(at,base,'CN').usdMillion,expected*.8);
  near(q(at,base,'FR').usdMillion,expected*1.3);
  near(q(at,base*2).usdMillion,expected*1.3*2**.6);
  const complex=q('card:4.04');
  near(q('card:4.04',complex.referenceTph*2).usdMillion,280*132.957/94.771*1.3*2**.7);
  near(q('card:5.08',200).usdMillion,1500*132.957/88.556/.8*1.3);
  near(q('card:6.06',18.75).usdMillion,111*1.0817*132.957/122.451);
});

test('Nelson factors apply once on a volume basis, assemblies use the duty of each section',()=>{
  for(const [key,nelson,kbd] of [['4.09',2.75,30],['5.02',1.5,30],['3.06',10,10]]){
    const b=q('card:'+key);
    near(b.usd,370/250*kbd*nelson);
    near(q('card:'+key,b.referenceTph).usdMillion,b.usd*132.957/94.771*1.3);
    assert.equal(b.nelsonFactor,nelson);
  }
  const rate=312.5;
  near(q('avt',rate).usdMillion,q('card:1.01',rate).usdMillion+
    q('card:1.02',rate).usdMillion+q('card:1.03',rate*.507).usdMillion);
  near(q('card:4.04:cokerGasOil',80).usdMillion,q('card:4.04',100).usdMillion);
});

test('Display precision only, including zero, credits and sub-million lines',()=>{
  for(const [n,shown] of [[-0,'0'],[0,'0'],[.00001234,'0,00001234'],[.97,'0,97'],
      [1,'1,0'],[5.678,'5,7'],[9.99,'10'],[10,'10'],[99.68,'100'],[-30.44,'-30']])
    assert.equal(formatUsdMillion(n),shown);
  assert.equal(formatConstruction(15.63e6*80,80),'16 млн $');
  assert.equal(formatConstruction(15000,75),'0,0002 млн $');
  assert.equal(formatUsdMillion(NaN),'—');
});

test('The cash account receives unrounded estimates in RUB and no duplicate charge after revaluation',()=>{
  const w=design(),start=w.cash;
  const intake=buildGroup(w,'source',0,0,{capacityTph:120});
  const unit=buildGroup(w,'avt',2000,0,{capacityTph:120});
  const a=w.nodes.find(n=>n.groupId===intake.id&&n.key==='out');
  const b=w.nodes.find(n=>n.groupId===unit.id&&n.key==='feed');
  connect(w,a.id,b.id,'liquid');
  const bill=plantEstimate(w),paid=w.construction;
  assert.equal(bill.rows.length,2);
  assert.equal(bill.lineCount,1);
  assert.ok(bill.pipes>0);
  near(paid,bill.total*1e6*constructionRate(w),1.51);
  assert.equal(start-w.cash,paid);
  w.capitalFx.rate=100;
  assert.equal(plantEstimate(w).total,bill.total);
  resizeCrudeIntake(w,intake.id,70);
  resizeCrudeIntake(w,intake.id,120);
  assert.equal(w.construction,paid);
  resizeCrudeIntake(w,intake.id,200);
  assert.equal(w.construction-paid,constructionCost(w,'source',200)-constructionCost(w,'source',120));
  assert.equal(constructionRate(w),100);
  const record={scenario:'empty',world:w,version:SAVE_VERSION};
  assert.equal(constructionRate(readSavedWorld(structuredClone(record),'empty').world),100);
  w.capitalFx.days=0;
  assert.equal(constructionRate(readSavedWorld(structuredClone(record),'empty').world),fallbackRate);
});

test('Reference sites price every installed train and compare reformers by hydrogen output',()=>{
  const sites=['island','grid'].map(mode=>plantEstimate(createReferenceWorld(mode,{layout:false})));
  for(const site of sites){
    assert.deepEqual(site.unpriced,[]);
    assert.ok(site.total>site.processes&&site.processes>0);
    assert.ok(site.rows.every(r=>r.usdMillion>0));
  }
  const [island,grid]=sites.map(s=>s.rows.find(r=>r.type==='train:smr'));
  assert.notEqual(island.capacityTph,grid.capacityTph);
  near(island.usdMillion,grid.usdMillion);
});

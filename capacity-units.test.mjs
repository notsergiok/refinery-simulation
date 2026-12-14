import test from 'node:test';
import assert from 'node:assert/strict';
import {bindCapacityFields,capacityMarkup,formatAnnual,formatCapacity,formatDaily} from './capacity-units.mjs';
import {sizingOptions} from './game-sizing.mjs';
import {GROUP_TYPES} from './plant.mjs';
import {equipmentPassport} from './build-sizing-view.mjs';

function pair(){
  const field=()=>({
    setCustomValidity(message){ this.problem=message; },
    edit(text){this.value=text;this.oninput();}
  });
  const day=field(),year=field();
  const result={day,year};
  result.set=bindCapacityFields(day,year,(tph,error)=>Object.assign(result,{tph,error}));
  return result;
}

test('a daily rating uses 24 h and the annual nameplate uses 8,000 h, even when the forecast spans 360 days',()=>{
  const clean=s=>s.replace(/\s/g,' ');
  assert.equal(clean(formatCapacity(625)),'5 000 ттг · 15 000 т/сут');
  assert.equal(clean(formatDaily(312.5)),'7 500 т/сут');
  assert.equal(clean(formatAnnual(312.5)),'2 500 ттг');
  assert.match(formatAnnual(.001),/^0,008 /);
  assert.match(clean(capacityMarkup(312.5)),/2 500 ттг <small class="capacity-day">7 500 т\/сут<\/small>/);
});

test('capacity labels round each unit independently without rounding its editable counterpart',()=>{
  const f=pair();
  f.set(1.1875,sizingOptions('avt'));
  assert.equal(formatCapacity(f.tph),'9,5 ттг · 29 т/сут');
  assert.equal(f.year.value,'9,5');
  assert.equal(f.day.value,'28,5');
  f.year.edit('10,25');
  assert.equal(formatCapacity(f.tph),'10 ттг · 31 т/сут');
  assert.equal(f.day.value,'30,75');
  assert.equal(f.tph,10.25/8);
});

test('editing either field accepts a pasted Russian measurement and clears stale quotes on invalid entry',()=>{
  const f=pair(),options=sizingOptions('avt');
  f.set(312.5,options);
  assert.equal(f.day.value,'7500');assert.equal(f.year.value,'2500');
  f.year.edit('1\u202f234,5');
  assert.equal(f.day.value,'3703,5');assert.equal(f.tph,1234.5/8);
  f.day.edit('3 000.25');
  assert.equal(f.tph,3000.25/24);
  for(const invalid of ['',' ','-1','0','1 00','1,2,3','0,0079','8000001','Infinity','NaN']){
    f.year.edit(invalid);
    assert.equal(f.tph,null);
    assert(f.error && f.year.problem);
    assert(!f.error.includes('т/ч'));
  }
  f.day.edit('0,024');
  assert.equal(f.tph,options.minTph);
  assert(!f.error&&!f.day.problem&&!f.year.problem);
  f.year.edit('8 000 000');
  assert.equal(f.tph,options.maxTph);
});

test('every scalable installation keeps the exact preset and publishes daily and annual equipment ratings',()=>{
  const f=pair();
  for(const type of Object.keys(GROUP_TYPES)){
    const options=sizingOptions(type);
    if(!options)continue;
    for(const q of options.presets){
      f.set(q,options);
      assert.equal(f.tph,q,type);
      const annual=f.year.value;
      f.day.edit(f.day.value);
      assert(Math.abs(f.tph-q)<1e-8,type);
      f.year.edit(annual);
      assert(Math.abs(f.tph-q)<1e-8,type);
    }
    const html=equipmentPassport({type});
    assert(html.includes('ттг')&&html.indexOf('т/сут')>html.indexOf('ттг'),type);
    assert(!/коэффициент|показатель степени/i.test(html),type);
    assert(!html.includes('т/ч'),type);
  }
});

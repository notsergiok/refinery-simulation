import test from 'node:test';
import assert from 'node:assert/strict';
import {findProduction,offsiteCatalogue} from './build-menu.mjs';
import {GROUP_TYPES} from './plant.mjs';
import {offsites} from './catalog.mjs';
import {sizingOptions,quoteProcessSize} from './game-sizing.mjs';
import {bindCapacityFields,formatCapacity,normalHydrogenFlow} from './capacity-units.mjs';
import {ratedProduct,formatPlantCapacity} from './gas-capacity.mjs';

function controls(){
  const field=()=>({
    setCustomValidity(problem){this.problem=problem;},
    edit(value){this.value=value;this.oninput();}
  });
  const day=field(),year=field(),volume=field(),feed=field();
  const form={day,year,volume,feed};
  const bind=bindCapacityFields(day,year,(tph,error)=>Object.assign(form,{tph,error}),{volume,feed});
  form.open=(type,tph=2)=>bind(tph,{...sizingOptions(type),product:ratedProduct(type)});
  return form;
}

test('the same production catalogue finds the principal plants, alternative H₂ sources and Claus by their usual names',()=>{
  for(const [type,terms] of [
    ['card:2.09',['УПВ','водород','H2','H₂','  smr ','2.09','производство водорода']],
    ['card:2.12',['УПС','сера','серу','серы','клаус','Claus','2.12','извлечение серы']]
  ])for(const q of terms){
    const results=findProduction(q).map(x=>x.type);
    assert.equal(results[0],type,q);
    assert.equal(results.length,new Set(results).size);
    assert.ok(!results.some(t=>t.startsWith('offsite:')));
  }
  assert.deepEqual(new Set(findProduction('H₂').map(x=>x.type)),new Set(['card:2.09','psa','card:5.10','card:6.07']));
  assert.ok(!findProduction('H₂S').some(x=>x.type==='card:2.09'));
  assert.equal(findProduction('ЭЛОУ-АВТ')[0].type,'avt');
});

test('hydrogen and sulfur offsite sections reference real equipment and keep service symbols separate',()=>{
  const contents=(scope,main,required)=>{
    const groups=offsiteCatalogue(scope);
    const types=groups.flatMap(g=>g.rows.map(o=>o.type));
    assert.equal(types[0],main);
    assert.equal(types.length,new Set(types).size);
    for(const type of required)assert.ok(types.includes(type),type);
    for(const group of groups)for(const row of group.rows){
      assert.equal(row.type.startsWith('offsite:'),!!group.service);
      if(group.service)assert.ok(offsites.some(s=>s.id===row.code&&s.name===row.label));
      else assert.equal(GROUP_TYPES[row.type].label,row.label);
    }
    return types;
  };
  const h=contents('hydrogen','card:2.09',['psa','card:5.10','card:6.07','hydrogenSupply','header:hydrogen',
    'header:richGas','import:hydrogen','import:richGas','offsite:G05','offsite:G06','offsite:G07']);
  const s=contents('sulfur','card:2.12',['card:2.10','card:2.10:amine','card:2.11','header:acidGas',
    'header:sulfur','dispatch:sulfur','offsite:S01','offsite:S02','offsite:S03','offsite:S04','offsite:S05']);
  assert.ok(!h.includes('card:2.12')&&!s.includes('card:2.09'));
  assert.ok(!h.includes('import:acidGas')&&!s.includes('import:hydrogen'));
});

test('normal gas volume, H₂ mass and methane feed agree without rounding the calculation',()=>{
  const f=controls();
  f.open('card:2.09');
  f.volume.edit('10 000');
  assert.equal(f.year.value,'7,1904');
  assert.equal(f.day.value,'21,5712');
  assert.equal(f.feed.value,'14,3808');
  assert.equal(f.volume.value,'10 000');
  assert.ok(Math.abs(f.tph-1.7976)<1e-12);
  assert.ok(Math.abs(normalHydrogenFlow(f.tph*.5)-10000)<1e-9);
  f.year.edit('10');
  assert.equal(f.feed.value,'20');
  assert.equal(f.day.value,'30');
  assert.equal(f.tph,2.5);
  assert.equal(quoteProcessSize('card:2.09',f.tph).capacityTph,2.5);
  assert.equal(formatPlantCapacity('card:2.09',f.tph),'H₂ · 10 ттг · 30 т/сут');
  for(const bad of ['0','-1','10тыс','12,3.4','']){
    f.volume.edit(bad);
    assert.ok(f.error&&f.volume.problem);
    assert.equal(f.tph,null);
    assert.equal(f.year.value,'');
  }
  f.feed.edit('20,05');
  assert.equal(f.year.value,'10,025');
  assert.equal(f.volume.problem,'');
});

test('Claus rates are elemental sulfur, and form switches remove hidden fields and validation',()=>{
  const f=controls();
  f.open('card:2.09');
  f.volume.edit('-1');
  f.open('card:2.12');
  assert.ok(f.volume.disabled&&!f.volume.problem&&!f.volume.oninput&&!f.volume.value);
  f.day.edit('28,2');
  assert.equal(f.year.value,'9,4');
  assert.ok(Math.abs(f.tph-9.4/8*34/32)<1e-12);
  f.feed.edit('10,625');
  assert.equal(f.year.value,'10');
  assert.equal(f.day.value,'30');
  assert.equal(formatPlantCapacity('card:2.12',f.tph),'Сера · 10 ттг · 30 т/сут');
  f.feed.edit('bad');
  assert.equal(f.tph,null);
  f.open('avt',375);
  assert.ok(f.feed.disabled&&!f.feed.oninput&&!f.feed.problem&&!f.feed.value);
  assert.equal(f.year.value,'3000');
  assert.equal(formatPlantCapacity('avt',375),formatCapacity(375));
  f.year.edit('3250');
  assert.equal(f.tph,406.25);
});

test('changing product units keeps the engineering basis of alternate hydrogen processes',()=>{
  const f=controls();
  for(const type of ['psa','card:5.10','card:6.07']){
    f.open(type);
    assert.ok(!f.volume.disabled);
    f.year.edit('5');
    assert.ok(Math.abs(f.tph*ratedProduct(type).yieldPerT*8-5)<1e-12);
    assert.equal(f.day.value,'15');
  }
});

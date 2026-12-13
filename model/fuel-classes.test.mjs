import test from 'node:test';
import assert from 'node:assert/strict';
import {classLimits,fuelLabels,gradeLimits,screenFuel} from './fuel-classes.mjs';

const gasoline={ron:95,mon:85,sulfurMgKg:10,benzeneVolPct:1,vaporPressureKPa:80,monomethylanilineVolPct:0,
  oxygenWtPct:2.7,aromaticsVolPct:35,olefinsVolPct:18,ethanolVolPct:0,ethersVolPct:15};
const diesel={sulfurMgKg:10,cetane:51,flashClosedC:55,t95VolC:360,polyaromaticsWtPct:8,lubricityUm:460,fameVolPct:7};

test('Порог серы включителен и зависит от вида топлива. Проба только по сере всегда неполна',()=>{
  for(const [product,third] of [['gasoline',150],['diesel',350]]){
    for(const [sulfurMgKg,expected] of [[0,'K5'],[10,'K5'],[10.01,'K4'],[50,'K4'],[50.01,'K3'],
      [third,'K3'],[third+.01,'K2'],[500,'K2'],[500.01,null]]){
      const q=screenFuel(product,{sulfurWtPct:sulfurMgKg/1e4});
      assert.equal(q.sulfurClass,expected);
      assert.equal(q.ecoClass,expected);
      if(expected){
        assert.equal(q.classes[expected].status,'partial');
        assert.deepEqual(q.classes[expected].checked,['sulfurMgKg']);
      }
      assert.equal(q.grade,null);
    }
  }
});

test('Экологический класс смеси и марка бензина независимы',()=>{
  for(const [ron,mon,grade] of [[100,88,100],[99,88,95],[98,87,95],[95,84,92],[92,82,null],[80,76,null]]){
    const q=screenFuel('gasoline',{...gasoline,ron,mon});
    assert.equal(q.grade,grade);
    assert.equal(q.classes.K5.status,'pass');
    assert.equal(q.ecoClass,'K5');
  }
  const q=screenFuel('gasoline',{...gasoline,ron:98,mon:88,sulfurMgKg:500});
  assert.equal(q.grade,95);
  assert.equal(q.grades[95].status,'pass');
  assert.equal(q.grades[100].status,'fail');
  assert.deepEqual(Object.keys(q.grades),['92','95','100']);
  assert.equal(q.ecoClass,'K2');
  assert.equal(screenFuel('gasoline',{ron:98}).grades[95].status,'partial');
  assert.equal(screenFuel('gasoline',{mon:88}).grade,null);
});

test('При 10 мг/кг серы бензол, ароматика и монометиланилин ограничивают достижимый класс',()=>{
  for(const [changes,expected] of [
    [{monomethylanilineVolPct:.1},'K4'],[{aromaticsVolPct:42},'K3'],[{benzeneVolPct:5},'K2'],
    [{oxygenWtPct:3},'K2'],[{ethanolVolPct:5.001},'K2'],[{ethersVolPct:15.001},'K2'],[{olefinsVolPct:19},'K2'],
    [{ron:79},null],[{mon:75},null],[{benzeneVolPct:5.001},null],[{monomethylanilineVolPct:1.4},null]
  ]){
    const q=screenFuel('gasoline',{...gasoline,...changes});
    assert.equal(q.sulfurClass,'K5');
    assert.equal(q.ecoClass,expected);
    assert.deepEqual(q.classes.K5.failed,Object.keys(changes));
  }
  assert.equal(classLimits('gasoline','K2').oxygenWtPct,undefined);
});

test('Давление паров ограничивает все классы и зависит от сезона',()=>{
  for(const [vaporPressureKPa,summer,winter] of [[34,null,null],[35,'K5','K5'],[81,null,'K5'],[100,null,'K5'],[101,null,null]]){
    const sample={...gasoline,vaporPressureKPa};
    assert.equal(screenFuel('gasoline',sample).ecoClass,summer);
    assert.equal(screenFuel('gasoline',sample,{season:'winter'}).ecoClass,winter);
  }
});

test('Летнее ДТ учитывает ЦЧ, вспышку, перегонку, ПАУ, смазывающую способность и эфиры',()=>{
  const q=screenFuel('diesel',diesel);
  assert.equal(q.classes.K5.status,'pass');
  assert.deepEqual(q.grades,{});
  for(const [changes,expected] of [
    [{cetane:45},'K2'],[{cetane:44.9},null],[{polyaromaticsWtPct:11},'K4'],[{polyaromaticsWtPct:12},'K2'],
    [{flashClosedC:40},'K3'],[{flashClosedC:39},null],[{t95VolC:361},null],[{fameVolPct:7.1},null],
    [{lubricityUm:461},'K2']
  ])assert.equal(screenFuel('diesel',{...diesel,...changes}).ecoClass,expected);
});

test('Зимнее, арктическое и межсезонное ДТ имеют отдельные температурные пределы',()=>{
  for(const [season,limit] of [['winter',-20],['arctic',-38],['transition',-15]]){
    const sample={...diesel,cetane:47,cfppC:limit,flashClosedC:season==='transition'?55:30};
    assert.equal(screenFuel('diesel',sample,{season}).ecoClass,'K5');
    assert.equal(screenFuel('diesel',{...sample,cfppC:limit+1},{season}).ecoClass,null);
  }
  assert.equal(classLimits('diesel','K2','winter').cetane,undefined);
  assert.equal(classLimits('diesel','K5','summer').cfppC,undefined);
});

test('Пробелы в анализе, ошибки единиц и значения вне диапазона не создают класс',()=>{
  const empty=screenFuel('diesel',null);
  assert.equal(empty.classes.K5.status,'unknown');
  assert.equal(empty.ecoClass,null);
  for(const sample of [{sulfurMgKg:'10'},{sulfurWtPct:-1},{sulfurMgKg:Infinity},{sulfurWtPct:101},
    {sulfurMgKg:8,sulfurWtPct:.01}]){
    const q=screenFuel('diesel',sample);
    assert.equal(q.sulfurClass,null);
    assert.equal(q.sulfurMgKg,null);
    assert.equal(q.ecoClass,null);
    assert.deepEqual(q.classes.K5.invalid,['sulfurMgKg']);
  }
  const incomplete=screenFuel('gasoline',{...gasoline,sulfurMgKg:null});
  assert.equal(incomplete.ecoClass,null);
  assert.deepEqual(incomplete.classes.K5.missing,['sulfurMgKg']);
  assert.equal(incomplete.grade,95);
  assert.equal(screenFuel('gasoline',{...gasoline,oxygenWtPct:-1}).ecoClass,null);
  assert.equal(screenFuel('gasoline',{...gasoline,sulfurWtPct:.001}).ecoClass,'K5');
});

test('Метки соответствуют доступным критериям, неверные запросы отклоняются',()=>{
  for(const product of ['diesel','gasoline'])for(const season of ['summer','winter','transition','arctic']){
    for(const id of ['K5','K4','K3','K2']){
      for(const k of Object.keys(classLimits(product,id,season)))assert.ok(fuelLabels[k],k);
    }
  }
  assert.throws(()=>classLimits('oil','K5'),RangeError);
  assert.throws(()=>classLimits('diesel','K1'),RangeError);
  assert.throws(()=>classLimits('diesel','K5','cool'),RangeError);
  for(const ron of [80,98,99])assert.throws(()=>gradeLimits(ron),RangeError);
});

test('Локальная правка условий и результатов не затрагивает следующие пробы',()=>{
  classLimits('gasoline','K5').sulfurMgKg.max=1;
  gradeLimits(95).mon.min=100;
  screenFuel('gasoline',gasoline).classes.K5.failed.push('ron');
  const q=screenFuel('gasoline',gasoline);
  assert.equal(q.ecoClass,'K5');
  assert.equal(q.grade,95);
  assert.deepEqual(q.classes.K5.failed,[]);
  assert.throws(()=>screenFuel('kerosene',gasoline),RangeError);
  assert.throws(()=>screenFuel('gasoline',gasoline,{season:'cool'}),RangeError);
});

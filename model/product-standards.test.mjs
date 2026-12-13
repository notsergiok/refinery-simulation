import test from 'node:test';
import assert from 'node:assert/strict';
import {materials} from './catalog.mjs';
import {solveFlowsheet} from './flowsheet.mjs';
import {exampleSite} from './examples.mjs';
import {assessSpecification,screeningLimits,standardsFor,productStandards} from './product-standards.mjs';
import {commodityBenchmarks,gasoilFuture} from './commodity-benchmarks.mjs';

test('У каждой спецификации есть ссылка, корректная привязка и явный статус при отсутствии испытаний',()=>{
  assert.equal(new Set(productStandards.map(p=>p.id)).size,productStandards.length);
  for(const p of productStandards){
    assert.match(p.url,/^https:\/\//);
    const probe=assessSpecification(p.id);
    assert.equal(probe.status,'unknown');
    assert.ok(probe.total>0&&probe.rows.every(row=>row.label&&row.status==='missing'));
    for(const k of p.materials)assert.ok(Object.hasOwn(materials,k)&&standardsFor(k).includes(p));
  }
  assert.throws(()=>screeningLimits('unknown'),RangeError);
});

test('Контракт ДТ в отдельной модели отсеивает каждую партию по трём параметрам до усреднения',()=>{
  const diesel=screeningLimits('diesel-C');
  assert.deepEqual(exampleSite().productSpecs.finishedDiesel,diesel);
  assert.deepEqual(diesel,{sulfurWtPct:{max:.001},cetane:{min:51},densityKgM3:{min:820,max:845}});
  const lot=(densityKgM3,sulfurWtPct)=>({material:'diesel',tph:10,quality:{densityKgM3,sulfurWtPct,cetane:51}});
  const plant=solveFlowsheet({feeds:{ok:lot(845,.001),light:lot(818,.0008),highS:lot(830,.0011)},
    productSpecs:{diesel},commitments:{diesel:30}});
  assert.equal(plant.contracts.diesel.deliveredTph,10);
  assert.equal(plant.contracts.diesel.qualityIssues.length,2);
  assert.equal(plant.boundary.diesel.tph,30);
});

test('Сера в мг/кг, ЦЧ, температура фильтруемости и вспышка зависят от спецификации',()=>{
  const stream={sulfurWtPct:.001,densityKgM3:828,cetane:51};
  const a=assessSpecification('diesel-C',stream,{sulfurMgKg:55});
  assert.equal(a.status,'partial');assert.equal(a.measured,3);
  assert.equal(a.rows.find(r=>r.key==='sulfurMgKg').value,10);
  assert.equal(assessSpecification('diesel-C',stream,{flashClosedC:55}).status,'outside');
  assert.equal(assessSpecification('diesel-C',stream,{cfppC:-5}).status,'partial');
  assert.equal(assessSpecification('diesel-class-0',stream,{cfppC:-5}).status,'outside');
  const lowDensity={...stream,densityKgM3:812,cetane:49};
  assert.equal(assessSpecification('diesel-class-0',lowDensity,{flashClosedC:55}).status,'partial');
  assert.equal(assessSpecification('diesel-C',lowDensity).status,'outside');
  assert.equal(assessSpecification('ulsd',{sulfurWtPct:.0015}).status,'screened');
  assert.equal(assessSpecification('diesel-C',{sulfurWtPct:.0015}).status,'outside');
  assert.equal(assessSpecification('ulsd',{sulfurWtPct:-.001}).status,'invalid');
});

test('Проверка отличает общую серу от меркаптановой, плотность при разных температурах и испытания на битум',()=>{
  const q={sulfurWtPct:.1,densityKgM3:780};
  assert.equal(assessSpecification('ts-1',q).measured,1);
  assert.equal(assessSpecification('pbt',q).status,'unknown');
  assert.equal(assessSpecification('bnd-70',q).status,'unknown');
  const lab={penetration25:70,softeningC:49};
  assert.equal(assessSpecification('en-bitumen-70',q,lab).status,'partial');
  assert.equal(assessSpecification('bnd-70',q,lab).status,'outside');
  assert.equal(assessSpecification('bnd-70',q,{...lab,penetration25:71,ductility0:3.7,
    brittleC:-18,flashOpenC:230,massChangeAbsPct:.6,softeningChangeC:7}).status,'screened');
});

test('Границы I–III групп базовых масел по API и сравнение с индустриальным маслом И-20А',()=>{
  const q={sulfurWtPct:.03},lab={saturatesWtPct:90,viscosityIndex:119};
  assert.equal(assessSpecification('api-I',q,lab).status,'outside');
  assert.equal(assessSpecification('api-I',q,{viscosityIndex:105}).status,'partial');
  assert.equal(assessSpecification('api-I',q,{...lab,saturatesWtPct:88}).status,'screened');
  assert.equal(assessSpecification('api-I',{sulfurWtPct:.04},{viscosityIndex:80}).status,'screened');
  assert.equal(assessSpecification('api-II',q,lab).status,'screened');
  lab.viscosityIndex=120;
  assert.equal(assessSpecification('api-II',q,lab).status,'outside');
  assert.equal(assessSpecification('api-III',q,lab).status,'screened');
  assert.equal(assessSpecification('i-20',q,{viscosity40:36}).status,'outside');
});

test('Котировки хранят исходные единицы, период и условия поставки отдельно от спецификации ICE',()=>{
  for(const item of commodityBenchmarks){
    assert.ok(item.unit&&item.basis&&item.period&&item.price>0);
    assert.match(item.url,/^https:\/\//);
    if(item.high)assert.ok(item.price<item.high);
  }
  const contract=gasoilFuture;
  assert.ok(Math.abs(contract.tonneLot-contract.deliveryVolumeM3*contract.density15KgM3/1000)<.01);
});

test('Керосин Jet A-1 проверяется по отдельным пределам и методу холодного испытания',()=>{
  assert.deepEqual(standardsFor('ts1').map(p=>p.id),['ts-1']);
  assert.deepEqual(standardsFor('jetA1').map(p=>p.id),['jet-a-1']);
  const q={densityKgM3:775,sulfurWtPct:.3,mercaptanSulfurMgKg:30,aromaticsVolPct:25,
    t10VolC:205,finalBoilingC:300,flashClosedC:38,crystallizationC:-60,viscosityMinus20:8,netHeatMjKg:42.8};
  assert.equal(assessSpecification('ts-1',q).status,'outside');
  assert.equal(assessSpecification('jet-a-1',q).status,'partial');
  assert.equal(assessSpecification('jet-a-1',q,{freezingPointC:-47}).status,'screened');
  assert.equal(assessSpecification('jet-a-1',q,{freezingPointC:-46}).status,'outside');
  assert.equal(assessSpecification('jet-a-1',{...q,flashClosedC:37}).status,'outside');
});

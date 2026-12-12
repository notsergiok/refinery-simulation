import test from 'node:test';
import assert from 'node:assert/strict';
import {recommendNext,recommendAfter} from './planning.mjs';
import {processes} from './catalog.mjs';
import {makeStream,transform} from './quality.mjs';
import {energyBalance} from './energy.mjs';

const hds={id:'ГО-ДТ',process:'card:2.04',capacityTph:100};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} ≠ ${b}`);
const find=(rows,kind,fields={})=>{
  const row=rows.find(item=>item.kind===kind && Object.entries(fields).every(([k,v])=>item[k]===v));
  assert.ok(row,`Нет ${kind} ${JSON.stringify(fields)}`);return row;
};

test('добавление ГО-ДТ показывает нехватку водорода, его закупку и альтернативное производство с обязательными подачами',()=>{
  const state={units:[hds],supply:{distillate:100}};
  const rows=recommendAfter(state,hds);
  assert.equal(find(rows,'connect').status,'conditional');
  near(find(rows,'connect').missing.find(s=>s.key==='hydrogen').shortfall,.5);
  near(find(rows,'import',{material:'hydrogen'}).rateTph,.5);
  const reformer=find(rows,'supply',{processId:'card:2.09'});
  assert.equal(reformer.status,'conditional');
  assert.ok(reformer.missing.some(s=>s.key==='methane') && reformer.missing.some(s=>s.key==='air'));
  assert.deepEqual(recommendAfter(state,hds.id),rows);
});
test('действующая загрузка и приоритетная отгрузка резервируют общий дефицитный поток',()=>{
  const second={...hds,id:'ГО-2'};
  const rows=recommendAfter({units:[hds,second],supply:{distillate:160,hydrogen:1},commitments:{distillate:20}},second);
  const r=find(rows,'connect',{targetUnitId:second.id});
  assert.equal(r.status,'conditional'); // only 40 t/h remain, below 60 t/h turndown
  near(r.available,0);near(r.missing.find(x=>x.key==='distillate').available,40);
});
test('фактический пул и фактические мощности используются без повторного выпуска продукции',()=>{
  const only={...hds,actualTph:80};
  const state={units:[only],supply:{distillate:999,hydrogen:999},surplus:{distillate:5,hydrogen:.1}};
  const r=find(recommendAfter(state,only),'connect');
  near(r.rateTph,5);near(r.required,20);near(r.shortfall,15);
  assert.equal(r.status,'limited');
  assert.ok(!recommendNext(state).some(x=>x.kind==='storage' && x.material==='sweetDiesel'));
});
test('наличие одной фракции не гарантирует достижимость всего сырья для смешения и рекомендации не складываются',()=>{
  const rows=recommendNext({surplus:{reformate:300}});
  const blending=find(rows,'process',{processId:'card:1.06'});
  assert.equal(blending.status,'conditional');assert.ok(blending.missing.some(s=>s.key==='alkylate'));
  const vgo=recommendNext({surplus:{vgo:220,hydrogen:10,leanAmine:50,water:200}});
  assert.ok(vgo.some(r=>r.sharedInputs?.some(s=>s.material==='vgo' && s.alternatives>1)));
});
test('качество проверяется по месту потребления, для отгрузки и на выходе смешения',()=>{
  const rule={sulfurWtPct:{max:.2}};
  const loaded={...hds,actualTph:0};
  const rows=recommendAfter({units:[loaded],surplus:{distillate:100,hydrogen:.5},quality:{distillate:{sulfurWtPct:1}},qualityLimits:{'card:2.04':{inputs:{distillate:rule}}}},loaded);
  assert.equal(find(rows,'connect').rateTph,0);near(find(rows,'quality').qualityIssues[0].value,1);
  const blend=processes['card:1.06'];
  const state={surplus:Object.fromEntries(Object.entries(blend.inputs).map(([m,k])=>[m,blend.nominalTph*k])),productSpecs:{gasoline:{ron:{min:115}}}};
  const r=find(recommendNext(state),'process',{processId:blend.id});
  assert.equal(r.status,'conditional');assert.equal(r.qualityIssues[0].side,'output');
  const sale=find(recommendNext({surplus:{gasoline:100},dispatch:{gasoline:90},quality:{gasoline:{ron:82}},productSpecs:{gasoline:{ron:{min:95}}}}),'dispatch');
  assert.equal(sale.status,'conditional');near(sale.rateTph,0);
});
test('ограничение электрической мощности выражается в МВт и указывает ОЗХ',()=>{
  const p=processes[hds.process],feeds=Object.fromEntries(Object.entries(p.inputs).map(([m,t])=>[m,makeStream(m,t)]));
  const normal=energyBalance(p,feeds,transform(p,feeds,p.modes.normal).outputs,p.modes.normal);
  const rows=recommendAfter({units:[hds],surplus:{distillate:100,hydrogen:1},utilities:{electricityMW:normal.electricityMW*75}},hds);
  near(find(rows,'connect').rateTph,75);
  const service=find(rows,'utility',{resource:'electricityMW'});near(service.shortfall,normal.electricityMW*25);assert.equal(service.unit,'МВт');assert.equal(service.offsiteId,'E01');
});
test('адресная рекомендация учитывает работающего получателя и не приписывает ему остатки другого производителя',()=>{
  const producer={id:'АТ',process:'card:1.02',actualTph:100,actualOutputs:{distillate:20},outputSurplus:{distillate:10}};
  const state={units:[producer,{...hds,actualTph:80}],surplus:{distillate:30,hydrogen:.5,finishedDiesel:200}};
  const rows=recommendAfter(state,producer);
  const delivery=find(rows,'connect',{targetUnitId:hds.id,sourceUnitId:producer.id});
  near(delivery.rateTph,10);near(delivery.sourceContributionTph,10);
  assert.ok(!rows.some(r=>r.kind==='dispatch'&&r.material==='finishedDiesel'));
  const terminal=find(rows,'dispatch',{material:'distillate'});near(terminal.required,10);
});
test('объём буфера, отгрузка и обработка стоков перечисляются раздельно',()=>{
  const rows=recommendNext({surplus:{naphtha:20,brine:5},storage:{naphtha:{freeTonnes:60}},dispatch:{naphtha:8},offsiteCapacityTph:{D02:4}}, {storageHours:6});
  const tank=find(rows,'storage',{material:'naphtha'});near(tank.capacityTonnes,120);near(tank.rateTph,10);
  near(find(rows,'dispatch',{material:'naphtha'}).rateTph,8);const drainage=find(rows,'offsite',{material:'brine'});assert.equal(drainage.offsiteId,'D02');near(drainage.rateTph,4);
});
test('отсутствие действующих установок допускается, неверный id, часы и отрицательные расходы диагностируются',()=>{
  assert.ok(recommendNext({}).some(r=>r.kind==='import'&&r.material==='crude'));assert.deepEqual(recommendNext({},{limit:0}),[]);
  assert.throws(()=>recommendAfter({},'отсутствует'));assert.throws(()=>recommendNext({},{storageHours:0}));assert.throws(()=>recommendNext({supply:{crude:-1}}));
});

test('повышенная жёсткость предлагается, если в штатном режиме не выполняется заданный критерий по сере',()=>{
  const state={units:[hds],surplus:{distillate:100,hydrogen:.75},productSpecs:{sweetDiesel:{sulfurWtPct:{max:.0006}}}};
  const rows=recommendAfter(state,hds);
  assert.equal(find(rows,'connect').status,'conditional');
  const high=find(rows,'mode',{mode:'high'});
  assert.equal(high.status,'ready');near(high.rateTph,100);
});
test('сырьё неприемлемого качества не получает статус готовой закупки',()=>{
  const state={units:[hds],surplus:{hydrogen:10},importQuality:{distillate:{sulfurWtPct:1}},qualityLimits:{'card:2.04':{inputs:{distillate:{sulfurWtPct:{max:.1}}}}}};
  const rows=recommendAfter(state,hds,{imports:{distillate:500}});
  const contract=find(rows,'import',{material:'distillate'});
  assert.equal(contract.status,'conditional');near(contract.rateTph,0);assert.equal(contract.qualityIssues[0].side,'input');
});

test('результат УЗК и ГО-ДТ сортируется по применимым действиям, поставка без чистого выхода исключена', async()=>{
  const {exampleSite}=await import('./examples.mjs');
  const {planningState,solveFlowsheet}=await import('./flowsheet.mjs');
  const scheme=exampleSite(),result=solveFlowsheet(scheme),state=planningState(scheme,result);
  const coker=recommendAfter(state,'УЗК'),hdsRows=recommendAfter(state,'ГО-ДТ');
  assert.ok(coker.slice(0,5).some(r=>r.kind==='process' && r.processId==='card:2.07:cokerGasOil'));
  assert.ok(coker.slice(0,5).some(r=>r.kind==='storage' && r.capacityTonnes>0));
  assert.ok(!coker.some(r=>r.kind==='supply' && r.processId==='card:4.05' && r.material==='vacuumResidue'));
  for(const rows of [coker,hdsRows,recommendNext(state)])assert.ok(rows.slice(0,5).every(r=>r.rateTph>0 || r.freeMaterialTph>0 || r.qualityIssues.length>0 || r.kind==='utility'));
});
test('адресная отгрузка и сырьё нового получателя проверяются по качеству выхода конкретной установки',()=>{
  const split={id:'A',process:'card:1.04',actualTph:100,outputSurplus:{heavyNaphtha:58},outputQuality:{heavyNaphtha:{sulfurWtPct:.1}}};
  const spec={sulfurWtPct:{max:.055}};
  const state={units:[split],surplus:{heavyNaphtha:150},quality:{heavyNaphtha:{sulfurWtPct:.05}},dispatch:{heavyNaphtha:150},productSpecs:{heavyNaphtha:spec},qualityLimits:{'card:3.01':{inputs:{heavyNaphtha:spec}}}};
  assert.equal(find(recommendNext(state),'dispatch',{material:'heavyNaphtha'}).status,'ready');
  const after=recommendAfter(state,split);
  const bad=find(after,'dispatch',{material:'heavyNaphtha'});near(bad.rateTph,0);near(bad.qualityIssues[0].value,.1);
  const downstream=find(after,'process',{processId:'card:3.01'});assert.equal(downstream.status,'conditional');near(downstream.qualityIssues[0].value,.1);
});

test('резерв мощности терминала распределяется только между кондиционными физическими партиями',()=>{
  const state={surplus:{heavyNaphtha:150},quality:{heavyNaphtha:{sulfurWtPct:.05}},dispatch:{heavyNaphtha:150},productSpecs:{heavyNaphtha:{sulfurWtPct:{max:.055}}},
    lots:[{id:'A',stream:makeStream('heavyNaphtha',75,{sulfurWtPct:.1})},{id:'B',stream:makeStream('heavyNaphtha',75,{sulfurWtPct:0})}]};
  const terminal=find(recommendNext(state),'dispatch',{material:'heavyNaphtha'});
  assert.equal(terminal.status,'limited');near(terminal.rateTph,75);near(terminal.eligibleTph,75);near(terminal.shortfall,75);assert.equal(terminal.qualityIssues[0].source,'A');
});
test('фактический контрактный дефицит вызывает отдельную закупку кондиционного сорта',()=>{
  const state={surplus:{},supply:{heavyNaphtha:100},commitments:{heavyNaphtha:80},contractShortfall:{heavyNaphtha:30},importQuality:{heavyNaphtha:{sulfurWtPct:.1}},productSpecs:{heavyNaphtha:{sulfurWtPct:{max:.055}}}};
  const purchase=find(recommendNext(state,{imports:{heavyNaphtha:200}}),'import',{material:'heavyNaphtha'});
  near(purchase.required,30);near(purchase.rateTph,0);assert.equal(purchase.status,'conditional');
});

test('полная загрузка не скрывает возможность сменить режим для соблюдения спецификации',()=>{
  const state={units:[{...hds,actualTph:100,outputQuality:{sweetDiesel:{sulfurWtPct:.01}}}],surplus:{hydrogen:.25},productSpecs:{sweetDiesel:{sulfurWtPct:{max:.0006}}}};
  const high=find(recommendAfter(state,hds),'mode',{mode:'high'});
  near(high.rateTph,100);near(high.additionalTph,0);
});

test('состав тяжёлого дистиллята меняет доступную подачу, расход водорода и предложение подключения',()=>{
  function assess(sulfurWtPct){
    const unit={...hds,feedQuality:{distillate:{sulfurWtPct,cetane:42,densityKgM3:880}}};
    const state={units:[unit],surplus:{distillate:200,hydrogen:2}};
    const options=recommendNext(state);
    assert.ok(!options.some(r=>r.kind==='process'&&r.processId===unit.process));
    return find(options,'connect',{targetUnitId:unit.id});
  }
  const light=assess(.5),sour=assess(1.8);
  assert.ok(sour.rateTph<light.rateTph && sour.rateTph>=60);
  assert.ok(sour.inputs.hydrogen/sour.rateTph>light.inputs.hydrogen/light.rateTph);
});

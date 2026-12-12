import test from 'node:test';
import assert from 'node:assert/strict';
import { solveFlowsheet, planningState } from './flowsheet.mjs';
import { exampleSite } from './examples.mjs';

const near = (a,b,eps=1e-7) => assert.ok(Math.abs(a-b) <= eps, a+' ≠ '+b);
const byId = (result,id) => result.units.find(u => u.id === id);
test('Полная схема Urals. Независимые линии, качество, граница, сырьё и utilities', () => {
  const scheme = exampleSite(), plant = solveFlowsheet(scheme);
  assert.ok(plant.units.every(u => u.actualTph > 0), plant.units.filter(u => !u.actualTph).map(u=>u.id).join(', '));
  for (const id of ['ЭЛОУ-A','ЭЛОУ-B']) near(byId(plant,id).actualTph, 312.5);
  near(plant.balance.massResidualTph, 0); near(plant.balance.sulfurResidualTph, 0);
  assert.ok(plant.boundary.finishedDiesel.tph > 100);
  assert.ok(plant.energy.coolingMW > 0 && plant.energy.fuelMW > 0 && plant.energy.electricityMW > 0);
  near(plant.energy.residualMW, 0);
  const state = planningState(scheme, plant);
  const delivered=plant.contracts.finishedDiesel.deliveredTph;
  near(delivered,scheme.commitments.finishedDiesel);
  near(plant.contracts.finishedDiesel.shortfallTph,0);
  const low=solveFlowsheet(exampleSite({hdsMode:'low'}));
  assert.ok(low.boundary.finishedDiesel.sulfurWtPct>.001);
  near(low.contracts.finishedDiesel.deliveredTph,0);
  near(low.contracts.finishedDiesel.shortfallTph,scheme.commitments.finishedDiesel);
  near(state.surplus.finishedDiesel,plant.boundary.finishedDiesel.tph-delivered);
  assert.deepEqual(state.quality.finishedDiesel,{...plant.boundary.finishedDiesel,tph:state.surplus.finishedDiesel});
});
test('Зависимость выходов ВТ и качества сырья ГО от assay и режима', () => {
  const a = solveFlowsheet(exampleSite({assay:'light'})), b = solveFlowsheet(exampleSite({assay:'heavy'}));
  assert.ok(byId(a,'ВТ-A').outputs.vacuumResidue.tph < byId(b,'ВТ-A').outputs.vacuumResidue.tph);
  assert.ok(byId(a,'ГО-ДТ').consumed.distillate.sulfurWtPct < byId(b,'ГО-ДТ').consumed.distillate.sulfurWtPct);
  const low = byId(solveFlowsheet(exampleSite({hdsMode:'low'})), 'ГО-ДТ');
  const high = byId(solveFlowsheet(exampleSite({hdsMode:'high'})), 'ГО-ДТ');
  assert.ok(high.outputs.sweetDiesel.sulfurWtPct < low.outputs.sweetDiesel.sulfurWtPct);
});
test('Дефицит водорода/электричества останавливает зависимые процессы и сохраняет сырьё', () => {
  const lean = solveFlowsheet(exampleSite({hydrogenTph:.1}));
  assert.equal(byId(lean,'ГО-ДТ').status, 'feed-shortage');
  assert.equal(byId(lean,'Смешение-ДТ').actualTph, 0);
  assert.ok(lean.boundary.distillate.tph > 100);
  const noPower = solveFlowsheet(exampleSite({utilities:{electricityMW:0}}));
  near(noPower.energy.electricityMW,0); near(noPower.balance.massResidualTph,0);
  assert.equal(byId(noPower,'ЭЛОУ-A').status, 'utility-shortage');
  assert.equal(noPower.boundary.crude.tph,625);
});
test('Ошибки обвязки и несошедшиеся решения не публикуются как рассчитанные', () => {
  const s = exampleSite();
  assert.throws(()=>solveFlowsheet({...s, lines:[...s.lines,s.lines[0]]}),/100/);
  assert.throws(()=>solveFlowsheet({...s, lines:[{from:'pipeline',to:'ГК',material:'crude'}]}),/Несовместимая/);
  assert.throws(()=>solveFlowsheet(s,{maxIterations:1}),/не сошлось/);
});
test('Реальный рецикл непрореагировавшего остатка сходится по расходу и составу', () => {
  const key = 'vacuumResidue';
  const unit = {id:'reactor',process:'card:4.06',capacityTph:100};
  const feeds = Object.fromEntries(Object.entries({[key]:80,hydrogen:10,water:20,catalystMakeup:10})
    .map(([material,tph])=>['s-'+material,{material,tph}]));
  const lines = [...Object.entries(feeds).map(([from,s])=>({from,to:'reactor',material:s.material})),
    {from:'reactor',to:'reactor',material:key,share:.5}];
  const r = solveFlowsheet({feeds,lines,units:[unit]});
  assert.ok(r.iterations>3 && byId(r,'reactor').actualTph>80);
  near(r.balance.massResidualTph,0); near(r.balance.sulfurResidualTph,0);
});

test('Отгруженный по контракту продукт не может быть повторно предложен потребителю', async () => {
  const {recommendNext} = await import('./planning.mjs');
  const site={feeds:{s:{material:'sweetNaphtha',tph:130}},commitments:{sweetNaphtha:140}};
  const result=solveFlowsheet(site),state=planningState(site,result);
  near(result.contracts.sweetNaphtha.deliveredTph,130);near(result.contracts.sweetNaphtha.shortfallTph,10);
  near(state.surplus.sweetNaphtha,0);near(state.contractShortfall.sweetNaphtha,10);
  assert.ok(!recommendNext(state).some(r=>r.kind==='process' && r.processId==='card:1.04' && r.status==='ready'));
  const failed=solveFlowsheet({...site,productSpecs:{sweetNaphtha:{sulfurWtPct:{max:0}}}});
  near(failed.contracts.sweetNaphtha.deliveredTph,0);
  assert.equal(failed.contracts.sweetNaphtha.qualityIssues.length,1);
});
test('Избыточную наработку одного источника нельзя приписать другому', () => {
  const scheme=exampleSite(),result=solveFlowsheet(scheme);
  for(const [m,s] of Object.entries(result.boundary)) {
    const total=Object.values(result.freeAtSource).reduce((n,row)=>n+(row[m]??0),0);
    near(total,s.tph);
  }
  for(const transfer of result.transfers.filter(l=>l.tph>0)) {
    near(transfer.stream.tph,transfer.tph);
    assert.ok(transfer.acceptedTph<=transfer.tph);
  }
  near(result.energy.boundaryResidualMW,0);
});
test('Общезаводская когенерация покрывает электрическую нагрузку и отдаёт только избыток', async () => {
  const {processes}=await import('./catalog.mjs'),p=processes['card:5.05'];
  const feeds=Object.fromEntries(Object.entries(p.inputs).map(([m,k])=>[m,{material:m,tph:20*k}]));
  Object.assign(feeds,{crude:{material:'crude',tph:100},water:{material:'water',tph:5},demulsifier:{material:'demulsifier',tph:.005}});
  const units=[{id:'gen',process:p.id,capacityTph:20},{id:'desalt',process:'card:1.01',capacityTph:100}];
  const lines=Object.keys(feeds).map(m=>({from:m,to:Object.hasOwn(p.inputs,m)?'gen':'desalt',material:m}));
  const r=solveFlowsheet({units,feeds,lines,utilities:{electricityMW:0}});
  assert.equal(byId(r,'desalt').status,'running');
  near(r.energy.electricityMW,0);
  near(r.energy.grossElectricityMW+r.energy.exportElectricityMW,r.energy.generatedMW);
  near(r.energy.boundaryResidualMW,0);
});
test('Предел давления на линии и спецификация приёмки действуют на фактическую поставку', () => {
  const scheme=exampleSite();
  const pipe=scheme.lines.find(l=>l.to==='ГО-ДТ'&&l.material==='hydrogen');
  pipe.minPressureBar=60;
  const blocked=solveFlowsheet(scheme);
  assert.equal(blocked.transfers.find(l=>l.to==='ГО-ДТ'&&l.material==='hydrogen').status,'low-pressure');
  assert.equal(byId(blocked,'ГО-ДТ').actualTph,0);
  pipe.minPressureBar=28;
  scheme.qualityLimits={'card:2.04':{inputs:{distillate:{sulfurWtPct:{max:.1}}}}};
  const held=solveFlowsheet(scheme);
  assert.equal(byId(held,'ГО-ДТ').status,'quality-hold');
  assert.ok(byId(held,'ГО-ДТ').qualityIssues[0].value>.1);
  near(held.balance.massResidualTph,0);
});
test('Раздельные партии разного качества испытываются по отдельности при отгрузке', () => {
  const feeds={dirty:{material:'distillate',tph:40,quality:{sulfurWtPct:1}},
    clean:{material:'distillate',tph:60,quality:{sulfurWtPct:.1}}};
  const scheme={feeds,commitments:{distillate:100},productSpecs:{distillate:{sulfurWtPct:{max:.5}}}};
  const r=solveFlowsheet(scheme),state=planningState(scheme,r);
  assert.ok(r.boundary.distillate.sulfurWtPct<.5);
  near(r.contracts.distillate.deliveredTph,60);near(state.surplus.distillate,40);
  near(state.quality.distillate.sulfurWtPct,1);
  near(r.availableAtSource.clean.distillate,0);
});

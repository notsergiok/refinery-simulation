import initial from '../docs/sources/NPZ_I_data.json' with {type:'json'};
import survey from '../docs/sources/NPZ_data.json' with {type:'json'};
import {URALS_ASSAY} from '../urals-assay.mjs';
import {processes} from './catalog.mjs';
import {solveFlowsheet} from './flowsheet.mjs';
import {makeStream} from './quality.mjs';
import {thermalProperties,enthalpyKJkg} from './energy-properties.mjs';

// Expected values belong to the cited reference. No process parameter is fitted here.
const names={at:'card:1.02',vt:'card:1.03',splitter:'card:1.04'};
function citation(index){
  const [card,indicator,value,scope,title,url]=initial.references[index];
  return {title,url,record:`NPZ_I_data.json / references[${index}]`,card,indicator,value,scope};
}
function metric(key,unit,value,reference,kind){
  const [low,high]=Array.isArray(reference)?reference:[reference,reference];
  if(![value,low,high].every(Number.isFinite)||low>high)throw new Error('Некорректный показатель '+key);
  const nearest=Math.max(low,Math.min(high,value)),difference=value-nearest;
  return {key,unit,value,reference,kind,difference,relativeDifferencePct:nearest?100*difference/Math.abs(nearest):null};
}
function firstUnit(scheme){return solveFlowsheet(scheme).units[0];}
function separateUnit(processId,capacityTph,feeds){
  const lines=Object.entries(feeds).map(([from,{material}])=>({from,to:'unit',material}));
  return firstUnit({feeds,units:[{id:'unit',process:processId,capacityTph}],lines});
}
function columns(){
  const feeds={oil:{material:'desalted',tph:100,quality:{temperatureC:122}},
    stripAT:{material:'steam',tph:2,quality:{temperatureC:184,pressureBar:10}},
    stripVT:{material:'steam',tph:2,quality:{temperatureC:184,pressureBar:10}}};
  const units=[{id:'at',process:names.at,capacityTph:100},{id:'vt',process:names.vt,capacityTph:60}];
  return solveFlowsheet({feeds,units,lines:[{from:'oil',to:'at',material:'desalted'},
    {from:'stripAT',to:'at',material:'steam'},{from:'at',to:'vt',material:'atmosphericResidue'},
    {from:'stripVT',to:'vt',material:'steam'}]}).units;
}
function assayCase(at,vt){
  const t=URALS_ASSAY.tbpWtPct,light=at.outputs.unstableNaphtha;
  return {id:'urals-tbp',kind:'calibration-reproduction',title:'Лабораторная TBP Urals через последовательно связанные АТ и ВТ',
    basis:'100 т/ч обессоленной нефти с исходным паспортом Urals. Каждый модельный выход отнесён к исходным 100 т/ч нефти.',
    sources:[{title:'Stratiev et al., Processes 2023, 11, 1879, табл. 1',url:URALS_ASSAY.source}],
    conditions:{mode:'normal',primaryTph:at.actualTph,atOutletResidueTph:at.outputs.atmosphericResidue.tph,vtPrimaryTph:vt.actualTph,
      tbpCutBoundariesC:[100,180,240,360,540],notes:'Первые два разреза взяты по составу общего потока нафты. Пар каждого блока отдельно конденсируется в воду.'},
    metrics:[['IBP–100',light.tph*light.tbpFractions[0],t.ibpTo100],['100–180',light.tph*light.tbpFractions[1],t.from100To180],
      ['180–240',at.outputs.kerosene.tph,t.from180To240],['240–360',at.outputs.distillate.tph,t.from240To360],
      ['360–540',vt.outputs.vgo.tph,t.from360To540],['540+',vt.outputs.vacuumResidue.tph,t.above540],
      ['AT-360+',at.outputs.atmosphericResidue.tph,t.from360To540+t.above540]]
      .map(([k,v,r])=>metric(k,'т/100 т нефти',v*100/at.actualTph,r,'calibration-reproduction'))};
}
function columnUtilityCase(unit){
  const at=unit.id==='at',r=unit.actualTph,e=unit.thermal,p=processes[unit.process];
  const model={fuel:e.fuelMW*3600/r,electricity:e.electricityMW*1000/r,
    steam:unit.consumed.steam.tph*1000/r,water10K:e.coolingWaterM3h/r};
  const indices=at?[14,15,16,17]:[21,22,23,24];
  const recap=at?{electricity:5.8,fuelGcal:.128,steam:65+18+4,water:1.2}:
    {electricity:4.7,fuelGcal:.059,steam:16+63,water:10.9};
  const bref=at?{fuel:[400,680],electricity:[4,6],steam:[25,30],water:4}:
    {fuel:[400,800],electricity:[1.5,4.5],steam:[20,60],water:[3,5]};
  return {id:`${unit.id}-utilities`,kind:'external-reference-comparison',title:p.label+' — удельные энергоносители',
    basis:'На 1 т основного сырья. Топливо по теплоте сгорания на входе печи. Оборотная вода при указанном нагреве воды.',
    sources:[citation(at?147:148),...indices.map(citation)],conditions:{primaryTph:r,
      feedTemperatureC:unit.consumed[p.primary].temperatureC,flashTemperatureC:p.modes.normal.temperatureC,
      flashPressureBar:p.modes.normal.pressureBar,steamTph:unit.consumed.steam.tph,
      steamTemperatureC:unit.consumed.steam.temperatureC,steamPressureBar:unit.consumed.steam.pressureBar,
      productTemperaturesC:Object.fromEntries(Object.entries(unit.outputs).map(([k,v])=>[k,v.temperatureC])),
      recoveryFraction:p.utilities.heatRecoveryFraction,heaterEfficiency:p.utilities.heaterEfficiency,
      usefulExternalHeatMJPerT:e.heatingMW*3600/r,heatRecoveredMJPerT:e.recoveredMW*3600/r,
      notes:at?'ReCAP включает стабилизацию и ГФУ. В расчёте только АТ после ЭЛОУ.':'ВТ получает горячий остаток АТ. Отдельный расход рабочего пара эжекторов в модельной рецептуре отсутствует.'},
    metrics:[metric('ReCAP-fuel','МДж/т',model.fuel,recap.fuelGcal*4186.8,'external-reference-comparison'),
      metric('ReCAP-electricity','кВт·ч/т',model.electricity,recap.electricity,'calibration-reproduction'),
      metric('ReCAP-steam','кг/т',model.steam,recap.steam,'scope-comparison'),
      metric('ReCAP-cooling-water-10K','м³/т',model.water10K,recap.water,'external-reference-comparison'),
      metric('BREF-fuel','МДж/т',model.fuel,bref.fuel,'industrial-range'),
      metric('BREF-electricity','кВт·ч/т',model.electricity,bref.electricity,'industrial-range'),
      metric('BREF-steam','кг/т',model.steam,bref.steam,'scope-comparison'),
      metric('BREF-cooling-water-17K','м³/т',model.water10K*10/17,bref.water,'external-reference-comparison')]};
}
function reactionCase(id){
  const ref=survey.balances.find(row=>row.id===id),reforming=id==='R21';
  const card=reforming?'card:2.09':'card:2.12',p=processes[card];
  const extent=reforming?ref.inputs['Метан']:ref.inputs.H2S;
  const feeds=Object.fromEntries(Object.entries(p.inputs).map(([material,coefficient])=>[material,{material,tph:extent*coefficient}]));
  const unit=separateUnit(card,extent,feeds),outputs=unit.outputs,inputs=unit.consumed;
  const measures=reforming?[
    ['H2',outputs.hydrogen.tph,ref.outputs.H2],['H2O-feed',inputs.deminWater.tph,ref.inputs['Водяной пар']],
    ['process-gas-by-difference',outputs.flueGas.tph-inputs.air.tph-inputs.fuelGas.tph,ref.outputs.CO2],
  ]:[['S',outputs.sulfur.tph,ref.outputs['Сера']],['H2O',outputs.sourWater.tph,ref.outputs['Вода']],
    ['O2-by-air-minus-ballast',inputs.air.tph-outputs.airBallast.tph,ref.inputs['Кислород воздуха']]];
  return {id,kind:'stoichiometry-check',title:ref.name,basis:ref.basis+' на один условный час.',
    sources:[{title:ref.name+' / '+ref.id,url:ref.source,record:'NPZ_data.json / balances'}],
    conditions:{card,actualPrimaryTph:unit.actualTph,inputsTph:Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.tph])),
      outputsTph:Object.fromEntries(Object.entries(outputs).map(([k,v])=>[k,v.tph])),
      notes:reforming?'R21 задаёт химическую границу. Расчёт с жидкой водой включает печь, метановое топливо и воздух. Вычитаем полную массу питания горелок из объединённого дымового газа. Это проверяет баланс, доля CO₂ в дымовом газе отдельно не рассчитана.':
        'R22 соответствует чистому H₂S и идеальному извлечению. Азот и прочий инертный воздух уходят в отдельный поток балласта.'},
    metrics:measures.map(([k,v,r])=>metric(k,'т/ч',v,r,'stoichiometry-check'))};
}
function haziraCase(){
  const unit=separateUnit(names.splitter,150,{feed:{material:'sweetNaphtha',tph:150,quality:{temperatureC:35}}});
  const e=unit.thermal,gcalhToMW=4186.8/3600;
  return {id:'hazira-splitter',kind:'external-design-comparison',title:'Проектный нафтовый сплиттер Hazira',
    basis:'1,2 млн т/год при принятых для сравнения 8 000 ч/год. Одинаковая суммарная нагрузка 150 т/ч.',
    sources:[citation(34),citation(35)],conditions:{feedTemperatureC:35,mode:'normal',referenceHoursPerYear:8000,
      notes:'Входная температура сценарная. Hazira делит подачу 50/50. Номинальный сценарий модели делит гидроочищенную нафту 42/58. В модели отвод тепла включает охлаждение всех продуктов и конденсацию паров, в проекте 13 Гкал/ч относятся к конденсатору.'},
    metrics:[metric('light-naphtha','т/ч',unit.outputs.lightNaphtha.tph,75,'external-design-comparison'),
      metric('fuel','МВт',e.fuelMW,18*gcalhToMW,'external-design-comparison'),
      metric('external-useful-heat','МВт',e.heatingMW,15*gcalhToMW,'scope-comparison'),
      metric('total-cooling-vs-condenser','МВт',e.coolingMW,13*gcalhToMW,'scope-comparison')]};
}
function waterProperties(){
  // Published IF97 tables 5 and 15 give h(p,T), in kJ/kg. Differences cancel the arbitrary datum.
  const points=[{material:'water',bar:30,temperaturesK:[300,500],h:[115.331273,975.542239],region:1,table:5},
    {material:'steam',bar:.035,temperaturesK:[300,700],h:[2549.91145,3335.68375],region:2,table:15}];
  const measures=points.map(row=>{
    const s=makeStream(row.material,1,{pressureBar:row.bar});
    const props=thermalProperties(s,row.material==='water'?'liquid':'gas');
    const [a,b]=row.temperaturesK.map(t=>enthalpyKJkg(props,t-273.15));
    return metric(row.material+'-delta-h','кДж/кг',b-a,row.h[1]-row.h[0],'property-reference');
  });
  return {id:'if97-properties',kind:'property-reference',title:'Однофазный нагрев воды и перегретого пара',
    basis:'Разность удельных энтальпий при постоянном давлении. Точки IF97 для проверки однофазной жидкости и пара вне линии насыщения.',
    sources:[{title:'IAPWS R7-97(2012), табл. 5 и 15',url:'https://iapws.org/documents/release/IF97-Rev'}],
    conditions:{points,notes:'Паспорт энергомодели использует отдельные точки насыщения IAPWS. Здесь сравниваются опубликованные однофазные приращения энтальпии с упрощённой теплоёмкостью модели.'},metrics:measures};
}
export function benchmarkCases(){
  const [at,vt]=columns();
  return {conventions:{difference:'модель минус ориентир; для интервала измеряется подписанное расстояние до его ближайшей границы, внутри равно нулю',
    relativeDifferencePct:'100 × разность / модуль выбранного ориентира',calibrationReproduction:'Источник использован при построении расчёта.',
    externalReferenceComparison:'Внешнее сравнение с проектом или отраслью при оговорённых границах; данные отдельной действующей установки в идентичном режиме отсутствуют.'},
    cases:[assayCase(at,vt),columnUtilityCase(at),columnUtilityCase(vt),reactionCase('R21'),reactionCase('R22'),haziraCase(),waterProperties()]};
}

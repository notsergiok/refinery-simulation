// Source-based preliminary sizes are available for the primary train. A generic
// secondary train is one copy of the scenario nameplate, not a pressure-vessel design.
const hours = {
  exchanger:[24000,96,10], mixer:[12000,48,3], desalter:[24000,144,12],
  separator:[24000,96,8], furnace:[24000,240,24], column:[32000,240,24],
  stripper:[24000,144,14], drum:[24000,120,12], boiler:[24000,192,20],
  splitter:[32000,192,18], tank:[48000,144,12], filter:[4000,16,2],
  reactor:[24000,336,40], absorber:[24000,120,12], compressor:[16000,144,10],
  psa:[16000,72,8], regenerator:[24000,240,24], extractor:[24000,144,12],
  turbine:[32000,240,24], electro:[40000,192,12],
};
const serviceAssumption='Сценарные интервалы наработки, планового останова и пуска. Поставщик, состояние оборудования и регламент площадки требуют собственной привязки.';
function maintenance([runHours,plannedHours,restartHours]) {
  return {runHours,plannedHours,restartHours,source:serviceAssumption};
}
export function lineMaintenance(type) {
  return maintenance(hours[type]??hours.reactor);
}

const distillationColumns={
  '1.02':{key:'c',density:.8735,limitKbblPerDay:175,benchmarkMinKbblPerDay:100,referenceTph:750,referenceDiameterM:7},
  '1.03':{key:'c',density:.97,limitKbblPerDay:65,benchmarkMinKbblPerDay:35,referenceTph:300,referenceDiameterM:9},
  '1.04':{key:'c',density:.74,limitKbblPerDay:40,benchmarkMinKbblPerDay:23,referenceTph:150,referenceDiameterM:4.7,heightM:40},
};
const desalters=[
  {maxDensity:.820,flows:[150,200,300,400,600,900],volumes:[63,80,100,125,160,160]},
  {maxDensity:.850,flows:[150,200,300,400,600,900],volumes:[80,100,100,160,160,200]},
  {maxDensity:.880,flows:[150,200,300,400,600],volumes:[100,160,160,160,200]},
  {maxDensity:Infinity,flows:[150,200,300],volumes:[160,160,200]},
];
const blendDensities={'1.06':.75,'1.07':.84,'1.08':.98};
const count=(value,maximum)=>Math.max(1,Math.ceil(value/maximum-1e-10));

function lineSizing(cardId,reference,throughput,recipe,density) {
  if(cardId==='1.01'){
    const row=desalters.find(r=>density<=r.maxDensity);
    const volumeFlow=throughput/density,maximum=row.flows.at(-1),trains=count(volumeFlow,maximum);
    const index=row.flows.findIndex(q=>q>=volumeFlow/trains-1e-9);
    return {trains,installed:trains*row.flows[index]*density,method:'standardDesalter',
      dimension:{volumeM3:row.volumes[index],perStage:true,primaryDensityTonnesM3:density,
        volumeFlowM3h:volumeFlow/trains,ratedVolumeFlowM3h:row.flows[index],
        source:'NPZ_I_data.json, 1.01. Таблица подбора горизонтальных электродегидраторов по плотности, две последовательные ступени.'}};
  }
  const column=distillationColumns[cardId];
  if(column){
    const densityUsed=cardId==='1.02'?density:column.density;
    const kbpd=throughput/densityUsed*24/.158987/1000;
    const trains=count(kbpd,column.limitKbblPerDay);
    return {trains,installed:throughput,method:'columnDiameter',
      dimension:{diameterM:column.referenceDiameterM*Math.sqrt(throughput/trains/column.referenceTph),
        ...(column.heightM?{heightBetweenTangentsM:column.heightM}:{}),primaryDensityTonnesM3:densityUsed,
        trainKbblPerDay:kbpd/trains,belowBenchmark:kbpd/trains<column.benchmarkMinKbblPerDay,
        referenceTph:column.referenceTph,referenceDiameterM:column.referenceDiameterM,
        source:'NPZ_I_data.json, '+cardId+'. Диаметр пропорционален квадратному корню подачи на одну колонну при одинаковой удельной паровой нагрузке.'}};
  }
  const blendDensity=blendDensities[cardId];
  if(blendDensity){
    const feedFactor=Object.values(recipe).reduce((a,b)=>a+b,0);
    const volumeFlow=throughput*feedFactor/blendDensity, maximum=200, trains=count(volumeFlow,maximum);
    return {trains,installed:trains*maximum*blendDensity/feedFactor,method:'blendingSkids',
      dimension:{ratedVolumeFlowM3h:maximum,volumeFlowM3h:volumeFlow/trains,mixtureDensityTonnesM3:blendDensity,
        source:'NPZ_I_data.json, '+cardId+'. Параллельные секции по 200 м³/ч. Здесь задана часовая подача в период работы смесителя.'}};
  }
  return {trains:count(throughput,reference),installed:count(throughput,reference)*reference,method:'nameplateCopies',dimension:null};
}

export function sizeTrain(card,model,throughput,options={}) {
  if(!Number.isFinite(throughput)||throughput<=0) throw new RangeError('Проектная подача должна быть положительной, т/ч');
  const density=options.crudeDensityTonnesM3??.8735;
  if(!Number.isFinite(density)||density<=0) throw new RangeError('Плотность нефти должна быть положительной, т/м³');
  const design=lineSizing(card.id,model.nominalTph,throughput,model.inputs,density);
  const trainCount=design.trains,trainTph=design.installed/trainCount;
  const equipment=card.apparatus.map(item=>{
    const chamber=card.id==='4.07' && (item.id==='a'||item.id==='b');
    const column=distillationColumns[card.id];
    const measured=(card.id==='1.01' && item.type==='desalter') || (column && item.id===column.key) ||
      (Object.hasOwn(blendDensities,card.id) && item.id==='m');
    const serialBank=(card.id==='3.01'||card.id==='3.02') && item.id==='r';
    const inventoryUnit=serialBank?'reactorBank':item.type==='psa'?'adsorberBank':'diagramItem';
    return {
      id:item.id,label:item.name,type:item.type,description:item.info,inventoryUnit,
      count:trainCount,quantity:trainCount,trainCount,installedPerTrain:1,requiredPerTrain:1,
      requiredCount:trainCount,standbyCount:0,unitCapacityTph:trainTph,capacityBasis:'primaryEquivalent',
      parallelGroup:chamber?'cokeDrums':item.id,groupRequiredPerTrain:1,
      ...(chamber?{groupMode:'alternating',requiredForContinuousServicePerTrain:2}:{}),
      sizing:measured?{...design.dimension,method:design.method}:{method:'perTrain',source:'Один показанный функциональный аппарат или банк на технологическую линию. Индивидуальная геометрия не приведена.'},
      maintenance:lineMaintenance(item.type),
    };
  });
  return {requestedTph:throughput,installedTph:design.installed,trainCount,method:design.method,equipment};
}

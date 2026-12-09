// External utility systems are separate material boundaries. Only supplemental
// furnace fuel and the selected share of external cooling enter this ledger.
import {waterCp} from './energy-properties.mjs';

const methane={name:'Метан',lhvMJkg:50,carbonWtFraction:.75,hydrogenWtFraction:.25,inertWtFraction:0};
function numeric(value,name,min,max=Infinity){
  if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw new RangeError('Некорректное значение '+name);
  return value;
}
function fuelSpecification(option){
  if(option==null)return null;
  if(option==='methane')return methane;
  if(typeof option!=='object'||Array.isArray(option))throw new RangeError('Укажите модель топлива или состав по массе');
  const spec={...option,
    lhvMJkg:numeric(option.lhvMJkg,'НТС добавочного топлива',.000001),
    carbonWtFraction:numeric(option.carbonWtFraction,'массовая доля углерода',0,1),
    hydrogenWtFraction:numeric(option.hydrogenWtFraction,'массовая доля водорода',0,1),
    inertWtFraction:numeric(option.inertWtFraction??0,'массовая доля газового инерта',0,1)};
  if(Math.abs(spec.carbonWtFraction+spec.hydrogenWtFraction+spec.inertWtFraction-1)>1e-10)
    throw new RangeError('Массовые доли C, H и газового инерта должны давать 1');
  return spec;
}
export function supplementalFuelLHV(fuel,override){
  const reported=fuelSpecification(fuel)?.lhvMJkg;
  const lhv=numeric(override??reported??47,'НТС внешнего топлива',.000001);
  if(reported!=null && Math.abs(reported-lhv)>1e-9)throw new RangeError('Для одного внешнего топлива заданы две разные НТС');
  return lhv;
}

function externalCombustion(mw,options,lhv){
  const spec=fuelSpecification(options.fuel),fuelTph=mw*3.6/lhv;
  if(!spec)return {fuelTph,lhvMJkg:lhv,compositionSpecified:false,products:null};
  const excessAirRatio=numeric(options.excessAirRatio??spec.excessAirRatio??1.15,'коэффициент избытка воздуха',1,5);
  const airOxygen=numeric(options.airOxygenWtFraction??.232,'кислород в сухом воздухе',.01,1);
  const carbon=fuelTph*spec.carbonWtFraction,hydrogen=fuelTph*spec.hydrogenWtFraction;
  const oxygen=carbon*32/12+hydrogen*8,airTph=oxygen*excessAirRatio/airOxygen;
  const products={co2Tph:carbon*44/12,waterVaporTph:hydrogen*9,
    oxygenTph:oxygen*(excessAirRatio-1),inertGasTph:airTph*(1-airOxygen)+fuelTph*spec.inertWtFraction};
  const dryFlueTph=products.co2Tph+products.oxygenTph+products.inertGasTph;
  const wetFlueTph=dryFlueTph+products.waterVaporTph;
  return {fuelTph,lhvMJkg:lhv,compositionSpecified:true,name:spec.name??'Заданный состав',
    excessAirRatio,airTph,stoichiometricOxygenTph:oxygen,products,dryFlueTph,wetFlueTph,
    massResidualTph:fuelTph+airTph-wetFlueTph,carbonResidualTph:carbon-products.co2Tph*12/44};
}

function coolingTower(availableMW,options,riseC,density){
  if(options==null||options===false)return null;
  const settings=options===true?{}:options;
  if(typeof settings!=='object'||Array.isArray(settings))throw new TypeError('Нужны параметры водооборотного контура');
  const dutyMW=availableMW*numeric(settings.dutyFraction??1,'доля градирни',0,1);
  const temperatureRiseC=numeric(settings.temperatureRiseC??riseC,'подогрев оборотной воды',.000001,80);
  const cycles=numeric(settings.concentrationCycles??4,'кратность концентрирования',1.000001);
  const evaporativeShare=numeric(settings.evaporativeHeatFraction??.8,'доля испарительного тепла',0,1);
  const latent=numeric(settings.latentKJkg??2430,'теплота испарения воды',.000001);
  const drift=numeric(settings.driftFraction??.00005,'доля капельного уноса',0,1);
  const circulatingTph=dutyMW*3600/(waterCp*temperatureRiseC);
  const evaporationTph=dutyMW*evaporativeShare*3600/latent;
  const driftTph=drift*circulatingTph;
  const blowdownTph=Math.max(0,evaporationTph/(cycles-1)-driftTph);
  const bleedTph=blowdownTph+driftTph,makeupTph=evaporationTph+bleedTph;
  // With no purge or evaporation there is no measurable concentration ratio.
  const actualCycles=bleedTph>0?makeupTph/bleedTph:null;
  return {dutyMW,evaporativeDutyMW:dutyMW*evaporativeShare,sensibleDutyMW:dutyMW*(1-evaporativeShare),
    circulatingTph,circulatingM3h:circulatingTph*1000/density,temperatureRiseC,evaporationTph,driftTph,
    blowdownTph,makeupTph,makeupM3h:makeupTph*1000/density,requestedCycles:cycles,actualCycles,
    massResidualTph:makeupTph-evaporationTph-driftTph-blowdownTph};
}

export function utilityBoundary(energy,options={}){
  const fuelMW=numeric(energy.fuelMW,'нагрузка внешнего топлива',0);
  const coolingMW=numeric(energy.coolingMW,'внешнее охлаждение',0);
  const waterShare=numeric(options.coolingWaterFraction??1,'доля водяного охлаждения',0,1);
  const waterMW=numeric(options.coolingWaterFraction!=null?coolingMW*waterShare:energy.utilityFlows?.coolingWaterMW??coolingMW,
    'нагрузка водяного контура',0,coolingMW+1e-10);
  const riseC=numeric(options.coolingWaterRiseC??10,'нагрев охлаждающей воды',.000001,80);
  const density=numeric(options.coolingWaterDensityKgM3??998,'плотность охлаждающей воды',1);
  const lhv=supplementalFuelLHV(options.fuel,options.externalFuelLHVMJkg);
  return {combustion:externalCombustion(fuelMW,options,lhv),wetCooling:coolingTower(waterMW,options.wetCooling,riseC,density)};
}

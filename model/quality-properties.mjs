import {URALS_ASSAY,URALS_QUALITY_REFERENCE} from '../urals-assay.mjs';

// Reference density (15 °C, 1.01325 bar for gases), sulfur mass percent and
// illustrative research octane and cetane numbers. Crude assay overrides
// and their published sources are supplied separately in assays.mjs.
export const URALS_TBP=Object.freeze(Object.values(URALS_ASSAY.tbpWtPct).map(x=>x/100));
const normalise=values=>values.map(v=>v/values.reduce((sum,n)=>sum+n,0));
const bins={
  crude:URALS_TBP, naphtha:normalise([8.2,11,0,0,0,0]), light:[1,0,0,0,0,0],
  heavyNaphtha:[0,1,0,0,0,0], kerosene:[0,0,1,0,0,0], diesel:[0,0,0,1,0,0],
  ts1:[0,.30,.70,0,0,0], jetA1:[0,0,.81,.19,0,0],
  vgo:[0,0,0,0,1,0], residue:[0,0,0,0,0,1], bottom:normalise([0,0,0,0,28.3,22.4])
};
const properties=new Map();
function group(names,density,sulfur=0,bin=null,ron=null,cetane=null) {
  for(const name of names.split(' '))properties.set(name,{densityKgM3:density,sulfurWtPct:sulfur,ron,cetane,tbpFractions:bin?bins[bin]:null});
}
group('crude desalted',URALS_ASSAY.densityAt15C_kgM3,URALS_QUALITY_REFERENCE.sulfurWtPct,'crude');
group('naphtha unstableNaphtha',731,.085,'naphtha',63);
group('sweetNaphtha',728,.001,'naphtha',64);
group('lightNaphtha naturalGasoline',676,.001,'light',71);
group('heavyNaphtha',775,.001,'heavyNaphtha',59);
group('isomerate',686,.001,'light',86);
group('reformate',798,.001,'naphtha',100);
group('alkylate',701,.0005,'naphtha',96);
group('fccNaphtha',754,.22,'naphtha',93);
group('sweetFccNaphtha',751,.003,'naphtha',91);
group('gasoline oligomerGasoline',738,.001,'naphtha',95);
group('kerosene',800,.20,'kerosene',null,42);
group('sweetKerosene',796,.005,'kerosene',null,45);
// Finished aviation grades have their own estimated TBP and density.
// The process assays carry the actual measured sulfur to the sales meter.
group('ts1',793,.005,'ts1');
group('jetA1',805,.005,'jetA1');
group('hefaJet atjJet ftKerosene',764,.0001,'kerosene',null,60);
group('distillate',840,.86,'diesel',null,47);
group('sweetDiesel diesel finishedDiesel',833,.001,'diesel',null,51);
group('hydroDiesel',818,.002,'diesel',null,56);
group('syntheticGasOil paraffinicDiesel',781,.0001,'diesel',null,72);
group('lightGasOil',865,1.1,'diesel',null,36);
group('sweetGasOil',850,.03,'diesel',null,42);
group('vgo',923,1.7,'vgo');
group('fccFeed',917,.18,'vgo');
group('atmosphericResidue',968,2.4,'bottom');
group('vacuumResidue',1015,3.3,'residue');
group('visResidue bunkerFuel sdaPitch bitumen',1002,2.85,'residue');
group('deSulfurResidue',967,.75,'bottom');
group('cokerHeavy fccHeavyOil fccSlurry',970,2.1,'vgo');
group('deasphaltedOil oilDistillate baseOil aromaticExtract slackWax',897,.43,'vgo');
group('hydrogen',.0852);
group('air airBallast',1.225);group('nitrogen',1.185);group('oxygen',1.354);
group('co2 capturedCO2',1.862);group('methane',.679);group('acidGas',1.44,3200/34);
group('fuelGas',.83,.002);group('richGas syngas',.62,.001);group('sourGas',1.05,4.7);
group('offGas flueGas',1.25,.04);group('steam hpSteam',.762); // ideal-vapour reference
group('sulfur',2070,100);group('stripperAcidGas',1.23,31);
group('lpg c3OlefinCut c4OlefinCut c4Raffinate',540,.002);group('nButane iButane propane',555);
group('water deminWater steamCondensate reactionWater',999);group('sourWater',1001,.25);
group('brine saltConcentrate chlorideWastewater',1030);group('sludge sootSlurry',1080,.9);
group('acidMakeup spentAcid',1800,31.0);group('caustic spentElectrolyte',1200);
group('leanAmine',1020,.02);group('richAmine',1040,3.1);group('spentAmine',1045,.2);
group('loss',880,.35);group('coke',1320,4.1);group('wetCoke',1300,3.3);
group('coal',1410,1);group('ashSlag',2050,.22);group('coalCatalyst catalystMakeup spentCatalyst',2200);
group('syncrude',840,.15,'crude');group('lipidFeed',916,.003);
group('methanol',795);group('ethanol',794,0,null,108);
group('mtbe',745,0,'light',116);group('benzene',884,0,'light',101);
group('toluene xylenes',868,0,'heavyNaphtha',113);group('aromaticRaffinate',745,.002,'naphtha',74);
group('heavyOligomers heavyAromatics',897,.05,'diesel');
group('demulsifier dieselAdditive',928);group('sortingReject filterDust',1550,.03);
group('polyolefinWaste',920,.003);group('polymerChar',1300,.06);group('heavyWax polymerPitch',932,.035,'vgo');
group('pyroOil',801,.018,'naphtha');group('treatedPyroOil',780,.001,'naphtha');

// Industrial grades. True material densities for solids, vapour density
// for pipeline ethylene and liquid density for pressurised propylene.
group('calcinedCoke',2070,.55);group('needleCoke',1430,.35);
group('electrode',1640,.45);group('electrodePitch',1280,.65,'residue');
group('lubeOil',878,.15,'vgo');group('oilAdditive',975,1.5);
group('ethylene',1.186,.0001);group('propylene',519,.0001);
group('polyethylene',948);group('polypropylene',905);

// Scenario olefin fractions for gasoline feedstocks, % by reference volume.
// Leave an externally supplied finished blend uncharacterised until analysed.
for(const name of ['isomerate','reformate','alkylate','lightNaphtha','naturalGasoline','sweetNaphtha',
  'aromaticRaffinate','toluene','xylenes','mtbe','ethanol'])properties.get(name).olefinsVolPct=0;
properties.get('fccNaphtha').olefinsVolPct=30;
properties.get('sweetFccNaphtha').olefinsVolPct=20;
properties.get('oligomerGasoline').olefinsVolPct=85;

export function materialQuality(material,phase) {
  const values=properties.get(material);
  if(!values)throw new RangeError('Отсутствует паспорт качества сорта '+material+' ('+phase+')');
  return {...values,tbpFractions:values.tbpFractions?.slice()??null};
}

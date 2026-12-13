import { M } from './scenario-data.mjs';
import { URALS_CUTS, URALS_ASSAY } from './urals-assay.mjs';

// Each input/output coefficient is tonnes per tonne of the primary feed.
// Gas balances and yields use the documented example named in each recipe.
// Site-independent nameplate capacities, splits, costs and the treatment of
// wash water, blending and dewaxing are declared game scenario assumptions.
const feed = (key, mass = 1) => [M[key], mass];
function recipe(inputs, outputs, source, cost, distillation = false) {
  return { inputs, outputs, source, cost, distillation };
}

// Metering is specified as mass fraction of the final gasoline, not as
// additive per tonne of base. The ceiling is a scenario limit on this skid.
export const validEtherShare=x=>Number.isFinite(x)&&x>0&&x<=.10;
export function etherPerBase(share=.05){
  if(!validEtherShare(share))throw new RangeError('Массовая доля МТБЭ должна быть больше нуля и не выше 10 %.');
  return share/(1-share);
}
const c = URALS_CUTS;
const bottom = c.vgo + c.residue;
export const lightNaphthaShare = 0.42;
const iso = lightNaphthaShare * 0.961;
const reformate = (1 - lightNaphthaShare) * 0.851;
export const RECIPES = {
  desalt: recipe([feed('crude'),feed('water',0.05)], [feed('desalted'),feed('brine',0.05)],
    'ЭЛОУ · упрощённый баланс промывки: 5 т воды на 100 т нефти. Соли включены в дренаж; солесодержание отдельно не рассчитывается.',80),
  cdu: recipe([feed('desalted')], [feed('naphtha',c.naphtha + c.lightEnds),feed('distillate',URALS_ASSAY.tbpWtPct.from240To360/100),feed('atmosphericResidue',bottom),feed('kerosene',URALS_ASSAY.tbpWtPct.from180To240/100)],
    'Urals · лабораторная TBP, Stratiev et al., 2023, табл. 1. Керосин 180–240 °C и дизельный погон 240–360 °C отбираются раздельно. Лёгкие концы входят в нафту.',1250,true),
  vdu: recipe([feed('atmosphericResidue')], [feed('vgo',c.vgo / bottom),feed('vacuumResidue',c.residue / bottom)],
    'Urals · вакуумное разделение остатка 360+ по границе 540 °C, доли пересчитаны на массу питания ВТ.',700),
  coke: recipe([feed('vacuumResidue')], [feed('fuelGas',0.107),feed('lpg',0.0494),feed('naphtha',0.0784),
    feed('distillate',0.0947 + 0.1),feed('cokerHeavy',0.1173 + 0.1732),feed('coke',0.28)],
    'R03 · пример коксования гудрона Assam. Перенос выходов на остаток Urals — допущение сценария. Газойли 320+ объединены отдельно от фракций 140–320 °C.',2700),
  naphthaHDS: recipe([feed('naphtha'),feed('hydrogen',0.0015)], [feed('sweetNaphtha',0.997),feed('acidGas',0.001),feed('fuelGas',0.003),feed('loss',0.0005)],
    'R12 · сценарный баланс гидроочистки нафты с явной подпиткой водородом. Прямогонная и коксовая нафта входят в общий пул гидроочистки.',1400),
  split: recipe([feed('sweetNaphtha')], [feed('lightNaphtha',lightNaphthaShare),feed('heavyNaphtha',1-lightNaphthaShare)],
    'Сплиттер очищенной нафты · 42 % лёгкой и 58 % тяжёлой нафты по массе — допущение для выбранной границы разделения.',200),
  iso: recipe([feed('lightNaphtha')], [feed('isomerate',0.961),feed('lpg',0.034),feed('fuelGas',0.005)],
    'R07 · изомеризация. Объединённые 0,5 % газа и потерь отнесены к топливному газу; чистый расход H₂ в примере не раскрыт.',1500),
  reform: recipe([feed('heavyNaphtha')], [feed('reformate',0.851),feed('richGas',0.0584),feed('lpg',0.0657),feed('fuelGas',0.0032),feed('loss',0.0217)],
    'R06 · риформинг. Потери выделены как отдельный учитываемый поток; водород выделяется из газа на PSA.',2000),
  psa: recipe([feed('richGas')], [feed('hydrogen',2.5/5.84),feed('fuelGas',3.34/5.84)],
    'R18 · пример выделения из 5,84 т водородсодержащего газа 2,50 т H₂ и 3,34 т хвостового газа.',500),
  // Both ingredients from the starter train are available in these proportions.
  blend: recipe([feed('reformate'),feed('isomerate',iso/reformate)], [feed('gasoline',1+iso/reformate)],
    'Двухкомпонентная рецептура по массовому отношению выхода изомеризации и риформинга. Паспорт качества бензина требует отдельной модели.',200),
  etherDosing: recipe([feed('gasoline'),feed('mtbe',etherPerBase())],[feed('gasoline',1+etherPerBase())],
    'Дозирование МТБЭ по массовой доле в готовой партии. По умолчанию 5 %, до 10 % на этой ступени. Октановые числа смешиваются линейно по объёму. Для подтверждения марки нужен лабораторный анализ.',100),
  dieselHDS: recipe([feed('distillate'),feed('hydrogen',0.005)], [feed('sweetDiesel',0.991),feed('acidGas',0.0085),
    feed('naphtha',0.003),feed('fuelGas',0.002),feed('loss',0.0005)],
    'R14 · гидроочистка дизельного пула с расчётным расходом 0,5 т водорода на 100 т питания.',1450),
  dewax: recipe([feed('sweetDiesel'),feed('hydrogen',0.001)], [feed('diesel',0.965),feed('naphtha',0.025),feed('lpg',0.006),feed('fuelGas',0.005)],
    'Сценарная каталитическая депарафинизация: изомеризация и частичный крекинг парафинов. Выходы и расход H₂ оценочные; температура фильтруемости не рассчитывается.',1050),
};

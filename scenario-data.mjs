import { PROCESS_MATERIALS, TAIL_GAS_MATERIALS } from './process-materials.mjs';
import { HEAVY_MATERIALS, HEAVY_PROCESS_GRADES } from './process-heavy-materials.mjs';

// Stable indices 0–6 also serve the stand-alone CDU and visbreaker reference blocks.
const materials = [
  ['crude','Нефть сырая','liquid','#ffab55',28000],
  ['fuelGas','Топливный газ','gas','#36e8ac',0],
  ['naphtha','Нафта на гидроочистку','liquid','#b5ef50',43500],
  ['distillate','Дистилляты на гидроочистку','liquid','#32d9ec',47000],
  ['atmosphericResidue','Атмосферный остаток','heavy','#db89fa',18000],
  ['visResidue','Остаток висбрекинга','heavy','#ff91b4',19500],
  ['lpg','СУГ','liquid','#8da2ff',35000],
  ['desalted','Обессоленная нефть','liquid','#ffd16b',28200],
  ['vgo','Вакуумный газойль','heavy','#ad84ff',37600],
  ['vacuumResidue','Гудрон','heavy','#ff72bc',16000],
  ['sweetNaphtha','Гидроочищенная нафта','liquid','#d1ed77',45000],
  ['lightNaphtha','Лёгкая нафта','liquid','#8ffa71',46000],
  ['heavyNaphtha','Тяжёлая нафта','liquid','#dec661',46000],
  ['isomerate','Изомеризат','liquid','#96ed39',54500],
  ['reformate','Риформат','liquid','#ffbd48',56000],
  ['gasoline','Бензиновая смесь','liquid','#ffe75a',65500],
  ['sweetDiesel','Гидроочищенный дизельный компонент','liquid','#85eed6',53500],
  ['diesel','Депарафинизированное ДТ','liquid','#56c0ff',64500],
  ['coke','Нефтяной кокс','solid','#aab6cd',13000],
  ['cokerHeavy','Тяжёлый газойль коксования','heavy','#ce79de',32000],
  ['hydrogen','Водород','gas','#f6a0fa',175000],
  ['richGas','Водородсодержащий газ','gas','#c4adff',0],
  ['acidGas','Сероводород на очистку','gas','#d0e879',0],
  ['loss','Учитываемые потери','liquid','#8a9ab1',0],
  ['water','Промывная вода','liquid','#4f97ff',70],
  ['brine','Дренаж ЭЛОУ','liquid','#7fa7cd',0],
  ...PROCESS_MATERIALS,
  ...HEAVY_MATERIALS,
  ...TAIL_GAS_MATERIALS,
  ...HEAVY_PROCESS_GRADES,
  // Version 8. Indicative ex-works prices in scenario RUB/t.
  ['calcinedCoke','Прокалённый электродный кокс','solid','#b5c6de',44000],
  ['electrode','Углеродные электроды','solid','#96baef',190000],
  ['lubeOil','Товарное смазочное масло','liquid','#b897fa',126000],
  ['ethylene','Этилен','gas','#49d9cd',73500],
  ['polyethylene','Полиэтилен','solid','#97ebe1',109000],
  ['propylene','Пропилен','liquid','#31e8b5',77900],
  ['polypropylene','Полипропилен','solid','#6eeaa9',113000],
  ['needleCoke','Игольчатый кокс','solid','#92a6d8',48500],
  ['electrodePitch','Электродный пек','heavy','#c993ca',41000],
  ['oilAdditive','Пакет присадок для масел','liquid','#bb97da',239000],
  // Version 9. Independent delivery contracts at the same scenario price.
  ['ts1','Топливо ТС-1','liquid','#52defc',65000],
  ['jetA1','Топливо Jet A-1','liquid','#65a8ff',65000],
  // Append subsequent additions here to preserve all indices in saved worlds.
];

const pressurized=new Set(['lpg','propane','propylene','iButane','nButane','c3OlefinCut','c4OlefinCut','c4Raffinate']);
export const isPressurizedLiquid = key => pressurized.has(key);

export const M = Object.fromEntries(materials.map(([key], i) => [key, i]));
export const MATERIALS = materials.map(row => row[1]);
export const MATERIAL_PHASES = materials.map(row => row[2]);
export const COLORS = materials.map(row => row[3]);
export const PRICES = materials.map(row => row[4]);
export const OPERATING_HOURS = 8000;
export const CRUDE_TPH = 5e6 / OPERATING_HOURS;

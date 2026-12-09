// Stable indices 0–6 also serve the stand-alone CDU and visbreaker reference blocks.
const materials = [
  ['crude','Нефть Urals','liquid','#ba905f',28000],
  ['fuelGas','Топливный газ','gas','#70bea5',0],
  ['naphtha','Нафта на гидроочистку','liquid','#ddb96e',43500],
  ['distillate','Дистилляты на гидроочистку','liquid','#80afd1',47000],
  ['atmosphericResidue','Атмосферный остаток','heavy','#b590b4',18000],
  ['visResidue','Остаток висбрекинга','heavy','#ca806d',19500],
  ['lpg','СУГ','liquid','#92c4e7',35000],
  ['desalted','Обессоленная нефть','liquid','#c49b71',28200],
  ['vgo','Вакуумный газойль','heavy','#b09e73',37600],
  ['vacuumResidue','Гудрон','heavy','#947587',16000],
  ['sweetNaphtha','Гидроочищенная нафта','liquid','#dec38a',45000],
  ['lightNaphtha','Лёгкая нафта','liquid','#dbd58b',46000],
  ['heavyNaphtha','Тяжёлая нафта','liquid','#ccab68',46000],
  ['isomerate','Изомеризат','liquid','#c5cc71',54500],
  ['reformate','Риформат','liquid','#e0a75c',56000],
  ['gasoline','Бензиновая смесь','liquid','#f0c574',65500],
  ['sweetDiesel','Гидроочищенный дизельный компонент','liquid','#a6cdd9',53500],
  ['diesel','Депарафинизированное ДТ','liquid','#80bcd9',64500],
  ['coke','Нефтяной кокс','solid','#8e8d92',13000],
  ['cokerHeavy','Тяжёлый газойль коксования','heavy','#b79278',32000],
  ['hydrogen','Водород','gas','#c4acf0',175000],
  ['richGas','Водородсодержащий газ','gas','#b2a1d9',0],
  ['acidGas','Сероводород на очистку','gas','#c3ce80',0],
  ['loss','Учитываемые потери','liquid','#a7a5a2',0],
  ['water','Промывная вода','liquid','#73b6de',70],
  ['brine','Дренаж ЭЛОУ','liquid','#849fb8',0],
];

export const M = Object.fromEntries(materials.map(([key], i) => [key, i]));
export const MATERIALS = materials.map(row => row[1]);
export const MATERIAL_PHASES = materials.map(row => row[2]);
export const COLORS = materials.map(row => row[3]);
export const PRICES = materials.map(row => row[4]);
export const OPERATING_HOURS = 8000;
export const CRUDE_TPH = 5e6 / OPERATING_HOURS;

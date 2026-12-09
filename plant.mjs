// Working block templates. Each entry is instantiated as an independent
// inventory, with an inlet material mask, a rate limit and outgoing pipes.
// Coordinates are schematic. Inventories and transport times are game scales.
const crude = [0];
const gas = [1];
const naphtha = [2];
const distillates = [3];
const fuelOil = [4];
const brokenResidue = [5];
const lpg = [6];
const top = [1, 2, 6];
const cracked = [1, 2, 3, 5];
const cduRate = 6e6 / (8000 * 3600);
// Scenario residence times in simulated seconds. Partly filled vessels retain
// inventory at low flow, even where spare nameplate throughput is available.
const residence = {crudeTank:40, productTank:80, heatedTank:95, sphere:65,
  pump:2, meter:2, exchanger:5, heater:8, column:8, separator:7,
  reactor:10, cooler:4, vessel:6, rackLight:5, rackLpg:6, rackHot:8};
const visRate = 1.20534375e6 / (8000 * 3600);

// Functional descriptions follow cards 1.02 and 4.10 and the P/L offsite
// register. Thermal effects describe the equipment; the solver tracks mass.
const operations = {
  source: {
    inlet:'Узел измеряет поступившую извне нефть. Принятая масса добавляется к закупкам и распределяется между резервуарами.',
    out:'Насос забирает нефть из сырьевых резервуаров и подаёт её в теплообменник атмосферной установки.',
  },
  column: {
    feed:'В секции подогрева нефть получает тепло от горячих потоков через стенку теплообменника. Состав сырья сохраняется.',
    heater:'В трубах печи нефть нагревается и частично испаряется. Смесь пара и жидкости поступает в зону питания колонны.',
    tower:'Пар поднимается, жидкость стекает вниз. Ректификация разделяет нефть по летучести. В расчёте выходы R01 применяются к свежей нефти. Возвратная нафта участвует в циркуляции.',
    cond:'Верхний поток отдаёт тепло. Конденсат и оставшийся газ поступают в рефлюксную ёмкость.',
    drum:'Сепаратор принимает верхний поток. В этой компоновке он направляет газ, СУГ и жидкую нафту в соответствующие линии, включая отбор нафты на орошение.',
    reflux:'Часть нафты из верхнего сепаратора насос возвращает в колонну. Остальная нафта поступает в товарный парк.',
    strip:'Боковой погон проходит отпарку лёгких компонентов. В материальном балансе игры дистилляты объединены в одну группу.',
    cool:'Дистилляты после отпарки отдают тепло и поступают в свой товарный резервуар.',
    bottom:'Насос отводит тяжёлую фракцию из куба колонны. Доступные маршруты ведут на висбрекинг и в подогреваемый резервуар мазута.',
  },
  cracker: {
    feed:'Мазут поступает на подогрев. В технологической схеме горячий продукт передаёт свежему сырью тепло через стенку рекуператора.',
    heater:'В змеевике мазут нагревается, начинается тепловое расщепление тяжёлых молекул. В модели суммарный выход продуктов R11 учитывается в следующей камере.',
    soaker:'В камере выдержки продолжается термическое расщепление тяжёлых углеводородов. Газ, нафта, газойль и остаток образуются в пропорциях баланса R11.',
    quench:'В горячий продукт вводится возвратный охлаждённый газойль. Быстрое охлаждение ограничивает дальнейшее расщепление. Масса возврата учитывается в потоке на фракционирование.',
    split:'Фракционирование разделяет продукты реакции по летучести. Верхний отбор направляется в сепаратор, газойль — в холодильник, тяжёлый остаток — на охлаждение.',
    over:'Газ и нафта разделяются и поступают в разные линии: газовый коллектор и товарный резервуар нафты.',
    side:'Боковой газойль охлаждается. Часть поступает в парк дистиллятов, часть возвращается через насос квенча.',
    recycle:'Насос возвращает часть охлаждённого газойля в узел быстрого охлаждения. На круге возврата сохраняется масса продукта.',
    bottom:'Тяжёлый остаток висбрекинга отдаёт тепло и поступает в собственный обогреваемый резервуар.',
  },
};
const equipmentOperations = {
  crudeTank:'Резервуар хранит сырую нефть до подачи на переработку. Свободный объём ограничивает приём, запас обеспечивает работу сырьевого насоса.',
  productTank:'Резервуар принимает один продукт. Раздельное хранение сохраняет идентичность потока до передачи на отгрузку.',
  sphere:'В сферическом резервуаре под давлением накапливаются сжиженные углеводородные газы. Отсюда СУГ поступают через насос на герметичный налив.',
  heatedTank:'Обогрев помогает сохранить текучесть вязкого продукта. Каждая марка учитывается в собственном резервуаре до насосной и горячего налива.',
  pump:'Насос подаёт закреплённый за ним продукт в следующую линию. Доступный запас, настройка насоса и заполнение приёмника ограничивают расход.',
  meter:'Узел измеряет массу продукта, пересекающего точку учёта. Отгрузка оплачивается при сдаче за границу завода.',
  rackLpg:'Герметичный пост налива принимает СУГ под давлением. Сданная партия списывается из запасов завода и учитывается как продажа СУГ.',
  rackLight:'Эстакада принимает светлый продукт из закреплённой за ним линии товарного парка. Учтённая масса налива поступает в отгрузку этой марки.',
  rackHot:'Линия обогреваемого налива принимает вязкий продукт из соответствующего резервуара. Масса и выручка учитываются при сдаче партии.',
  vessel:'В коллекторе собирается топливный газ с установок. Газовая линия передаёт его на узел сдачи по трубопроводу.',
};

export function apparatusDescription(node) {
  return operations[node.type]?.[node.key] || equipmentOperations[node.equipmentType];
}

function unit(key, label, equipmentType, x, y, inputs, outputs = inputs, process = 'transfer', capacity = 6, nominalRate) {
  return {key, label, equipmentType, x, y, inputs, outputs, process, capacity, nominalRate, residence:residence[equipmentType] ?? 2};
}
function link(from, to, kind = 'liquid', throughput, label) { return {from, to, kind, throughput, label}; }

const grades = [
  {key:'lpg', short:'СУГ', mat:lpg, asset:'sphere', vessel:'Сфера СУГ', pump:'Насос СУГ', rack:'Герметичный налив СУГ', post:'rackLpg', ref:'P05/L07'},
  {key:'nap', short:'Нафта', mat:naphtha, asset:'productTank', vessel:'Резервуар нафты', pump:'Насос нафты', rack:'Эстакада налива нафты', post:'rackLight', ref:'P06/L05'},
  {key:'dist', short:'Дистилляты', mat:distillates, asset:'productTank', vessel:'Резервуар дистиллятов', pump:'Насос дистиллятов', rack:'Эстакада дистиллятов', post:'rackLight', ref:'P06/L05'},
  {key:'heavy', short:'Мазут', mat:fuelOil, asset:'heatedTank', vessel:'Подогреваемый РВС мазута', pump:'Насос мазута', rack:'Обогреваемый налив мазута', post:'rackHot', ref:'P08/L05'},
  {key:'residue', short:'Остаток', mat:brokenResidue, asset:'heatedTank', vessel:'РВС остатка висбрекинга', pump:'Насос остатка', rack:'Обогреваемый налив остатка', post:'rackHot', ref:'P08/L05'}
];

const storageUnits = [], storageLinks = [], salesUnits = [], salesLinks = [];
for (const [i, grade] of grades.entries()) {
  const {key, mat} = grade;
  const y = (i - 2) * 124;
  storageUnits.push(unit(key, grade.vessel, grade.asset, -88, y, mat, mat, 'transfer', key === 'lpg' ? 45 : 140),
    unit(key + 'Out', grade.pump, 'pump', 92, y, mat));
  storageLinks.push(link(key, key + 'Out'));
  const loadY = (i - 1.5) * 120;
  salesUnits.push(unit(key + 'In', 'Учёт · ' + grade.short, 'meter', -105, loadY, mat),
    unit(key, grade.rack, grade.post, 105, loadY, mat, [], 'sale', 16));
  salesLinks.push(link(key + 'In', key));
}
salesUnits.push(unit('gasIn','Газовый коллектор','vessel',-105,-300,gas),
  unit('gas','Сдача топливного газа','meter',105,-300,gas,[],'sale',14));
salesLinks.push(link('gasIn','gas','gas'));

// Sources: NPZ_engineering.json cards 1.02 (CDU), 4.10 (soaker
// visbreaker), offsites P01–03/05/06/08, L02/03/05/07. CDU R01 and
// visbreaker R11 yields are applied only in their specific apparatus.
export const GROUP_TYPES = {
  source: {label:'Сырьевой парк', cost:400000, width:530,height:390, nominalRate:cduRate, reference:'P01 / P02',
    units:[
      unit('inlet','Узел приёма нефти','meter',-160,0,[],crude,'source',25),
      unit('north','Сырьевой резервуар А','crudeTank',0,-70,crude,crude,'transfer',120),
      unit('south','Сырьевой резервуар Б','crudeTank',0,70,crude,crude,'transfer',120),
      unit('out','Сырьевой насос','pump',160,0,crude)
    ], links:[link('inlet','north'),link('inlet','south'),link('north','out'),link('south','out')]},
  column: {label:'Атмосферная перегонка',cost:1400000,width:1040,height:500,nominalRate:cduRate,reference:'1.02 · R01',
    units:[
      unit('feed','Сырьевой теплообменник','exchanger',-400,0,crude),
      unit('heater','Трубчатая печь','heater',-245,0,crude),
      unit('tower','Атмосферная колонна','column',-75,0,[0,2],[1,2,3,4,6],'column',35),
      unit('cond','Конденсатор верха','cooler',105,-135,top),
      unit('drum','Верхний сепаратор','separator',320,-135,top),
      unit('reflux','Насос орошения','pump',-75,-135,naphtha),
      unit('strip','Боковая отпарная колонна','column',105,0,distillates),
      unit('cool','Холодильник дистиллятов','cooler',320,0,distillates),
      unit('bottom','Насос мазута','pump',320,135,fuelOil)
    ], links:[link('feed','heater'),link('heater','tower'),link('tower','cond','all'),link('cond','drum','all'),
      link('drum','reflux','liquid',0.08,'Нафта на орошение'),link('reflux','tower','liquid',0.08,'Возврат орошения'),
      link('tower','strip'),link('strip','cool'),link('tower','bottom')]},
  cracker: {label:'Висбрекинг мазута',cost:1900000,width:1060,height:460,nominalRate:visRate,reference:'4.10 · R11',
    units:[
      unit('feed','Рекуператор сырья','exchanger',-425,0,fuelOil),
      unit('heater','Печь висбрекинга','heater',-275,0,fuelOil),
      unit('soaker','Камера выдержки','reactor',-120,0,fuelOil,cracked,'visbreak',25),
      unit('quench','Узел охлаждения','cooler',45,0,cracked),
      unit('split','Фракционирующая колонна','column',210,0,cracked),
      unit('over','Верхний сепаратор','separator',395,-128,[1,2]),
      unit('side','Холодильник газойля','cooler',395,0,distillates),
      unit('recycle','Насос квенча','pump',45,128,distillates),
      unit('bottom','Охладитель остатка','exchanger',395,128,brokenResidue)
    ], links:[link('feed','heater'),link('heater','soaker'),link('soaker','quench','all'),link('quench','split','all'),
      link('split','over','all'),link('split','side'),link('split','bottom'),
      link('side','recycle','liquid',0.06,'Газойль квенча'),link('recycle','quench','liquid',0.06,'Возврат на охлаждение')]},
  tank: {label:'Товарный парк',cost:230000,width:420,height:750,nominalRate:0.3,reference:'P03 / P05 / P06 / P08',
    units:storageUnits, links:storageLinks},
  market: {label:'Узел отгрузки',cost:300000,width:480,height:880,nominalRate:0.4,reference:'L03 / L05 / L07',
    units:salesUnits, links:salesLinks}
};

export const INITIAL_GROUPS = [
  ['source',-1140,-170], ['column',-300,-170], ['cracker',-240,400], ['tank',600,180], ['market',1130,180]
];

export const INITIAL_LINKS = [
  ['source','out','column','feed','liquid'],
  ['column','drum','market','gasIn','gas'],
  ['column','drum','tank','lpg','liquid'],
  ['column','drum','tank','nap','liquid'],
  ['column','cool','tank','dist','liquid'],
  ['column','bottom','cracker','feed','liquid'],
  ['column','bottom','tank','heavy','liquid'],
  ['cracker','over','market','gasIn','gas'],
  ['cracker','over','tank','nap','liquid'],
  ['cracker','side','tank','dist','liquid'],
  ['cracker','bottom','tank','residue','liquid'],
  ...grades.map(({key}) => ['tank',key+'Out','market',key+'In','liquid'])
];

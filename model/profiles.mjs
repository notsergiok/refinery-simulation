// Operating points are representative assumptions for the named part of the unit.
// Pressures are absolute bar. One temperature cannot describe an entire refinery train.
const families = {
  wash:      {label:'Обессоливание нефти',       loads:[.55,1.10], recovery:.62, efficiency:.85, loss:.035, severitySpan:0},
  distil:    {label:'Перегонка и ректификация',   loads:[.60,1.08], recovery:.62, efficiency:.86, loss:.04,  severitySpan:0},
  gasSplit:  {label:'Газофракционирование',       loads:[.55,1.08], recovery:.50, efficiency:.85, loss:.04,  severitySpan:0},
  blend:     {label:'Товарное смешение',         loads:[.20,1.10], recovery:0,   efficiency:.90, loss:.02,  severitySpan:0},
  hydro:     {label:'Гидрообработка',            loads:[.60,1.08], recovery:.72, efficiency:.88, loss:.04,  severitySpan:.06},
  reform:    {label:'Каталитический риформинг',   loads:[.65,1.05], recovery:.68, efficiency:.87, loss:.045, severitySpan:.06},
  rearrange: {label:'Каталитическое превращение', loads:[.55,1.08], recovery:.55, efficiency:.86, loss:.04,  severitySpan:.05},
  fcc:       {label:'Каталитический крекинг',     loads:[.65,1.07], recovery:.55, efficiency:.87, loss:.045, severitySpan:.06},
  therm:     {label:'Термическая конверсия',     loads:[.60,1.06], recovery:.57, efficiency:.86, loss:.05,  severitySpan:.07},
  extract:   {label:'Экстракция и очистка',       loads:[.50,1.08], recovery:.55, efficiency:.85, loss:.04,  severitySpan:0},
  sulfur:    {label:'Обработка серы и газов',    loads:[.50,1.07], recovery:.47, efficiency:.85, loss:.045, severitySpan:.04},
  oxidation: {label:'Окисление остатков',        loads:[.55,1.06], recovery:.38, efficiency:.84, loss:.05,  severitySpan:.05},
  syngas:    {label:'Синтез-газ и конверсия',     loads:[.65,1.06], recovery:.62, efficiency:.88, loss:.05,  severitySpan:.05},
  energy:    {label:'Тепло- и электроэнергия',   loads:[.45,1.05], recovery:.60, efficiency:.89, loss:.04,  severitySpan:0},
  electro:   {label:'Электрохимия',              loads:[.18,1.05], recovery:.15, efficiency:.90, loss:.03,  severitySpan:0},
};

const assumed='Сценарные точки технологического режима для стационарного сравнения. Давление абсолютное.';
const heatNote='Удельный нетто-эффект превращения, рекуперация, потери и КПД приняты для оценки. Тепло изменения температуры и фаз считает отдельный энергетический баланс.';
const reactionRef='Оценка стандартного теплового эффекта идеальной суммарной реакции при 25 °C. Реальные состав, селективность и температура меняют эффект.';

function operating(family,location,temperatures,pressures,electricity,reaction,overrides={}) {
  const shape=families[family];
  const [lo,hi]=shape.loads;
  const modes=Object.fromEntries(['low','normal','high'].map((key,i)=>[key,{
    temperatureC:temperatures[i], pressureBar:pressures[i],
    minLoad:lo, maxLoad:hi, severity:1+(i-1)*shape.severitySpan,
    source:assumed, location,
  }]));
  const utilities={
    electricityKWhPerT:electricity, generatedKWhPerT:0, reactionKJPerKg:reaction,
    heatRecoveryFraction:shape.recovery, heaterEfficiency:shape.efficiency, heatLossFraction:shape.loss,
    explicitFuel:{}, electricWorkFraction:0, source:heatNote,
    electricitySource:'Сценарная оценка электрического потребления на тонну основного входа.',
    ...overrides,
  };
  utilities.netElectricityKWhPerT=utilities.electricityKWhPerT-utilities.generatedKWhPerT;
  return {family,label:shape.label,location,modes,utilities};
}

const recap='ReCAP, удельная величина из NPZ_I_data.json, карточка ';
const mixer='NPZ_I_data.json, карточка смесителя: 0,5 кВт·ч/м³ смеси, пересчёт по плотности и рецептуре.';
const generation='Нетто-отпуск из принятого в PROCESS_TYPES баланса. Собственное потребление уже вычтено из выработки.';
const carbonCombustion=32700; // kJ/kg of labelled coke, taken as carbon for this energy estimate

// Absolute T and P setpoints are specified independently by process, including
// the decreasing vacuum pressure at the higher separation severity.
export const profiles = {
  '1.01':operating('wash','Нефть в электродегидраторе',[110,125,140],[10,13,16],.11,0,{
    electricitySource:'NPZ_I_data.json 1.01 приводит 0,075–0,15 кВт·ч/т. Для отдельной установки взято 0,11.',
  }),
  '1.02':operating('distil','Зона ввода атмосферной колонны',[345,355,365],[1.7,1.8,1.9],5.8,0,{
    electricitySource:recap+'1.02. Граница исходной цифры включает простую ГФУ.',
    referenceFuelMJPerT:535.9,referenceSteamKgPerT:87,referenceCoolingM3PerT:1.2,
  }),
  '1.03':operating('distil','Зона испарения вакуумной колонны',[375,390,405],[.090,.065,.045],4.7,0,{
    electricitySource:recap+'1.03, на тонну атмосферного остатка.',
    referenceFuelMJPerT:247,referenceSteamKgPerT:79,referenceCoolingM3PerT:10.9,
  }),
  '1.04':operating('distil','Куб сплиттера гидроочищенной нафты',[135,150,165],[2.5,3.0,3.5],2.7,0,{
    electricitySource:recap+'1.04, на тонну нафты.',referenceFuelMJPerT:167.5,referenceCoolingM3PerT:.2,
  }),
  '1.05':operating('gasSplit','Деэтанизатор газофракционирования',[58,68,78],[17,20,22],14,0),
  '1.06':operating('blend','Напорный коллектор смесителя бензина',[18,25,32],[3,4,5],.5/.75*2.5,0,{electricitySource:mixer}),
  '1.07':operating('blend','Напорный коллектор смесителя дистиллятов',[22,30,38],[3,4,5],.5/.84*(100/79.95),0,{electricitySource:mixer}),
  '1.08':operating('blend','Подогретый коллектор смешения остатков',[70,85,100],[4,5,6],.5/.98*(100/55),0,{electricitySource:mixer}),
  '2.01':operating('hydro','Реактор гидроочистки нафты',[295,315,335],[22,28,34],17,-70),
  '2.02':operating('hydro','Селективная гидроочистка тяжёлой бензиновой фракции',[240,265,290],[17,22,27],16,-110),
  '2.03':operating('hydro','Реактор гидроочистки керосина',[290,315,340],[27,35,43],18,-95),
  '2.04':operating('hydro','Слой катализатора гидроочистки дизельной фракции',[325,345,365],[38,50,62],24,-190),
  '2.05':operating('hydro','Реактор совместной гидроочистки средних дистиллятов',[315,337,355],[36,47,58],26,-180),
  '2.06':operating('hydro','Реактор очистки лёгкого газойля',[330,350,370],[45,60,75],29,-260),
  '2.07':operating('hydro','Слой гидроочистки вакуумного газойля',[345,365,385],[67,80,96],34,-340),
  '2.07:cokerGasOil':operating('hydro','Слой подготовки смешанного газойлевого сырья для FCC',[350,370,389],[72,90,104],46,-460),
  '2.08':operating('hydro','Реактор гидрообессеривания остатка',[360,380,397],[115,140,165],49,-520),
  '2.09':operating('syngas','Выход труб первичного риформера',[790,840,875],[22,26,30],110,15800,{
    explicitFuel:{fuelGas:1},source:reactionRef+' CH₄ + 2H₂O(жидк.) → CO₂ + 4H₂. При базе жидкой воды это около +253 кДж/моль метана. Горелочное топливо учитывается отдельно.',
  }),
  '2.10':operating('extract','Абсорбция в контуре аминовой очистки',[32,40,48],[9,13,17],6,-40),
  '2.11':operating('distil','Куб колонны отпарки кислой воды',[107,119,130],[1.5,2.1,2.7],13,0,{
    electricitySource:'NPZ_I_data.json, параметр D03 задаёт 13 210 Вт·ч/м³ кислой воды. В расчёте принято 13 кВт·ч/т при плотности около 1 т/м³.',
  }),
  '2.12':operating('sulfur','Каталитическая ступень Клауса после термической печи',[225,245,265],[1.3,1.5,1.7],7.5,-7800,{
    source:reactionRef+' H₂S + ½O₂ → S + H₂O(жидк.), около −265 кДж/моль H₂S.',
    electricitySource:'NPZ_I_data.json, ориентир S01 7,458 кВт·ч/т H₂S, округлено для сопоставления.',
  }),
  '3.01':operating('reform','Вход каталитических слоёв полурегенеративного риформинга',[485,505,520],[20,18,16],32,680),
  '3.02':operating('reform','Реактор с движущимся катализатором',[495,515,530],[9,7,5.5],37,740-.0011*carbonCombustion),
  '3.03':operating('rearrange','Реактор изомеризации C₅–C₆',[145,160,175],[23,28,32],15,-70),
  '3.04':operating('rearrange','Реактор изомеризации н-бутана',[155,178,200],[16,21,25],18,-130),
  '3.05':operating('rearrange','Охлаждаемый сернокислотный контактор',[6,9,13],[5,7,9],88,-1250),
  '3.06':operating('rearrange','Реактор синтеза МТБЭ',[45,58,68],[8,11,14],14,-90),
  '3.07':operating('rearrange','Каталитическая олигомеризация',[170,190,210],[31,40,49],22,-660),
  '3.08':operating('extract','Экстрактор с селективным растворителем',[85,105,125],[5,7,9],31,0),
  '4.01':operating('fcc','Выход лифт-реактора FCC',[495,515,535],[2.2,2.5,2.9],49,550-.044*carbonCombustion),
  '4.02':operating('fcc','Выход лифт-реактора остаточного FCC',[493,510,528],[2.3,2.7,3.1],72,700-(8/75)*carbonCombustion),
  '4.03':operating('fcc','Реактор глубокого каталитического крекинга',[525,550,575],[2.0,2.4,2.8],59,680-.043*carbonCombustion),
  '4.04':operating('hydro','Слой гидрокрекинга дистиллятного питания',[365,387,408],[105,135,162],63,-670),
  '4.05':operating('hydro','Реактор мягкого гидрокрекинга ВГО',[350,373,394],[65,83,100],46,-430),
  '4.06':operating('hydro','Гидрокрекинг в кипящем слое',[407,423,439],[142,166,190],76,-630),
  '4.07':operating('therm','Коксовая камера в фазе заполнения',[438,455,470],[2.8,3.6,4.4],32,350),
  '4.08':operating('therm','Кипящий слой непрерывного коксования',[492,520,548],[1.9,2.5,3.1],47,410-.026*carbonCombustion),
  '4.09':operating('therm','Реакционная зона термического крекинга',[445,470,493],[13,18,23],25,310),
  '4.10':operating('therm','Сокинг-секция висбрекинга',[420,442,460],[9,12,15],18,155),
  '5.01':operating('extract','Контактор пропановой деасфальтизации',[55,68,81],[35,41,47],28,0),
  '5.02':operating('oxidation','Окислительная колонна битума',[220,245,265],[1.3,1.6,1.9],22,-240),
  '5.03':operating('extract','Секция растворительной экстракции масел',[75,93,110],[3,5,7],74,-35),
  '5.04':operating('syngas','Кислородно-паровой газификатор',[1210,1320,1420],[27,35,43],145,-2800),
  '5.05':operating('energy','Свежий пар перед паровой турбиной',[430,490,535],[54,79,100],0,0,{
    explicitFuel:{fuelGas:1},generatedKWhPerT:4600,electricitySource:generation,
    source:'Окисление топливного газа входит через его низшую теплоту сгорания; отдельно в реакции теплоту горения не прибавляют.',
  }),
  '5.06':operating('energy','Кислородная газификация в составе парогазового блока',[1200,1310,1420],[25,32,39],0,0,{
    explicitFuel:{vacuumResidue:1},generatedKWhPerT:3500,electricitySource:generation,
    source:'Энергетическая граница охватывает газификацию и сжигание внутреннего синтез-газа. Энергетический вклад учтён один раз по низшей теплоте сгорания гудрона.',
  }),
  '5.07':operating('syngas','Реактор Фишера–Тропша в углехимическом комплексе',[210,230,250],[18,24,30],470,-640),
  '5.08':operating('hydro','Реактор гидрогенизации угольной пасты',[421,445,466],[135,170,205],180,-500),
  '5.09':operating('syngas','Низкотемпературный синтез Фишера–Тропша',[205,225,245],[19,24,30],42,-4400),
  '5.10':operating('syngas','Газификатор угля для получения водорода',[1200,1310,1420],[30,40,50],280,-2300),
  '6.01':operating('hydro','Гидродеоксигенация липидного сырья',[305,337,365],[45,61,78],56,-1050),
  '6.02':operating('hydro','Совместная гидрообработка дистиллята и липидов',[316,343,365],[48,64,80],45,-520),
  '6.03':operating('rearrange','Олигомеризация олефина после дегидратации этанола',[160,191,218],[26,36,45],83,360),
  '6.04':operating('hydro','Секция изомеризации и гидрокрекинга HEFA',[320,350,375],[48,65,84],69,-920),
  '6.05':operating('therm','Бескислородный пиролиз полиолефинов',[440,475,510],[1.05,1.2,1.4],78,830),
  '6.06':operating('hydro','Гидрооблагораживание пиролизного масла',[307,339,365],[61,83,103],65,-720),
  '6.07':operating('electro','Щелочной электролизёр',[62,76,88],[12,18,23],5050,14180,{
    electricWorkFraction:1,electricitySource:'Сценарий 6.07. 50 500 кВт·ч/т H₂ × 0,1 т H₂/т воды.',
    source:reactionRef+' При выходе водорода 0,1 кг на 1 кг поданной воды требуется около 14 180 кДж/кг сырья. Электрическая работа передаётся электролизёру.',
  }),
  '6.08':operating('extract','Регенератор растворителя установки улавливания CO₂',[105,120,130],[1.5,1.9,2.4],15,210,{
    electricitySource:'Сценарная величина из материально-энергетического паспорта 6.08, на тонну входящих дымовых газов.',
    source:'Оценочная потребность регенерации растворителя, исключая явное чувствительное тепло. Подводимый пар учитывается энергетическим балансом по входу и конденсату.',
  }),
};

// Utilities of these three trains are quoted per tonne of hydrocarbon
// charge. The solver advances one tonne of primary feed at a time.
for(const id of ['4.01','4.04','4.05']){
  const base=profiles[id],utilities={...base.utilities};
  for(const key of ['electricityKWhPerT','netElectricityKWhPerT','reactionKJPerKg'])
    utilities[key]/=.8;
  utilities.source+=' Для шихты 80/20 нормы пересчитаны на 1 т основного сырья и 0,25 т добавки.';
  profiles[id+':cokerGasOil']={...base,utilities};
}

profiles['1.05:lpg']={...profiles['1.05']};

// At unchanged isobutane throughput the same mass of butenes reacts.
profiles['3.05:raffinate']={...profiles['3.05'],location:'Сернокислотный контактор алкилирования рафината МТБЭ'};

profiles['2.10:amine']=operating('extract','Куб регенератора насыщенного амина',[110,120,125],[1.6,1.9,2.2],3,75,{
  source:'Сценарий по секции регенерации 2.10. Тепло десорбции 75 кДж/кг раствора при 3,1 % серы и извлечении 99 %, пересчёт по фактическому H₂S. Пар и конденсат учтены отдельно.',
});

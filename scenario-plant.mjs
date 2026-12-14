import { M, MATERIALS, CRUDE_TPH } from './scenario-data.mjs';
import { RECIPES as R } from './scenario-recipes.mjs';

const perSecond = tonnesPerHour => tonnesPerHour / 3600;
const materials = keys => keys.map(k => M[k]);
const residence = {crudeTank:140,productTank:120,heatedTank:115,sphere:110,cokeSilo:95,reactor:14,
  column:10,drum:24,desalter:10,heater:7,exchanger:6,separator:6,mixer:4,pump:2,meter:2};
function apparatus(key,label,equipmentType,x,y,inKeys,outKeys=inKeys,options={}) {
  return {key,label,equipmentType,x,y,inputs:materials(inKeys),outputs:materials(outKeys),process:'transfer',
    capacity:12,residence:residence[equipmentType] ?? 4,...options};
}
function conversion(key,label,shape,x,y,recipe,description=recipe.source,options={}) {
  return {key,label,equipmentType:shape,x,y,recipe,description,process:'reaction',capacity:18,
    residence:residence[shape] ?? 6,inputs:recipe.inputs.map(([i])=>i),outputs:recipe.outputs.map(([i])=>i),...options};
}
function pipe(from,to,kind='liquid',keys,label) {
  return {from,to,kind,materials:keys ? materials(keys) : undefined,label};
}
function block(label,reference,cost,tph,width,height,units,links,inputs,outputs) {
  return {label,reference,cost,nominalRate:perSecond(tph),width,height,units,links,ports:{inputs,outputs}};
}
function tank(key,label,shape,x,y,keys,capacity) {
  return apparatus(key,label,shape,x,y,keys,keys,{capacity});
}
const crude = ['crude'], water = ['water'], hydrogen = ['hydrogen'];
const naphtha = ['naphtha'], dieselFeed = ['distillate'], residue = ['vacuumResidue'];
const cokerFluids = ['fuelGas','lpg','naphtha','distillate','cokerHeavy'];

const receipt = block('Приём нефти и сырьевой парк','P01 · P02 · трубопровод',580000,CRUDE_TPH,520,380,[
  apparatus('inlet','Приём нефти · коммерческий учёт','meter',-160,0,[],crude,{process:'source',capacity:40}),
  tank('north','Резервуар нефти А','crudeTank',0,-70,crude,350),
  tank('south','Резервуар нефти Б','crudeTank',0,70,crude,350),
  apparatus('out','Насосная подачи нефти','pump',160,0,crude),
],[pipe('inlet','north'),pipe('inlet','south'),pipe('north','out'),pipe('south','out')],[],['out']);

const avt = block('ЭЛОУ-АВТ','1.01 · 1.02 · 1.03 · TBP',2100000,CRUDE_TPH/2,1120,440,[
  apparatus('feed','Подогрев нефти','exchanger',-440,-45,crude),
  apparatus('water','Ввод промывной воды','meter',-440,110,water),
  conversion('desalter','Электродегидратор','desalter',-275,-45,R.desalt),
  apparatus('heater','Печь атмосферной перегонки','heater',-115,-45,['desalted']),
  conversion('tower','Атмосферная колонна','column',45,-45,R.cdu),
  apparatus('over','Конденсация головной фракции','cooler',250,-110,naphtha),
  apparatus('strip','Боковая отпарная секция','stripper',440,-40,dieselFeed),
  apparatus('vacHeater','Печь вакуумного блока','heater',200,105,['atmosphericResidue']),
  conversion('vac','Вакуумная колонна','column',435,110,R.vdu),
],[pipe('feed','desalter'),pipe('water','desalter'),pipe('desalter','heater'),pipe('heater','tower'),
  pipe('tower','over'),pipe('tower','strip'),pipe('tower','vacHeater','heavy'),pipe('vacHeater','vac','heavy')],
['feed','water'],['over','strip','vac','desalter']);

// An individual tank and discharge pump for each compatible interstage pool.
function tankPark(label,cost,grades,tph) {
  const units=[],links=[];
  for(const [i,[key,name,shape,capacity]] of grades.entries()) {
    const y=(i-(grades.length-1)/2)*112;
    const take=key==='coke'?'Конвейер':'Насос';
    units.push(tank(key,name,shape,-98,y,[key],capacity),
      apparatus(key+'Out',take+' · '+MATERIALS[M[key]], key==='coke'?'conveyor':'pump',98,y,[key]));
    links.push(pipe(key,key+'Out',key==='coke'?'solid':'liquid'));
  }
  return block(label,'P03 · P05 · P06 · P08 · раздельное хранение',cost,tph,480,grades.length*112+74,units,links,
    grades.map(([key])=>key),grades.map(([key])=>key+'Out'));
}
const intermediate = tankPark('Промежуточный парк',440000,[
  ['naphtha','Питание ГО нафты','productTank',95],['distillate','Питание ГО ДТ','productTank',120],
  ['vacuumResidue','Буфер гудрона','heatedTank',115]],510);

const coker=block('Замедленное коксование','4.07 · R03',2300000,155,1000,430,[
  apparatus('feed','Подогрев гудрона','exchanger',-390,0,residue),
  apparatus('heater','Печь коксования','heater',-220,0,residue),
  conversion('drumA','Коксовая камера А','drum',-10,-95,R.coke,R.coke.source,{nominalRate:perSecond(155),drumSlot:0}),
  conversion('drumB','Коксовая камера Б','drum',-10,80,R.coke,R.coke.source,{nominalRate:perSecond(155),drumSlot:1}),
  apparatus('fractionator','Колонна продуктов коксования','column',190,-70,cokerFluids),
  apparatus('silo','Приёмник и обезвоживание кокса','cokeSilo',225,85,['coke']),
  apparatus('over','Сепаратор газов и нафты','separator',395,-70,['fuelGas','lpg','naphtha']),
],[pipe('feed','heater','heavy'),pipe('heater','drumA','heavy'),pipe('heater','drumB','heavy'),
  ...['drumA','drumB'].flatMap(k=>[pipe(k,'fractionator','all',cokerFluids),pipe(k,'silo','solid',['coke'])]),
  pipe('fractionator','over','all',['fuelGas','lpg','naphtha'])],
['feed'],['over','fractionator','silo']);

const gasoline=block('Комбинированная бензиновая установка','2.01 · 1.04 · 3.03 · 3.01 · R12/R07/R06',3100000,155,1220,475,[
  apparatus('feed','Насос смешанной нафты','pump',-490,0,naphtha),
  apparatus('heater','Подогрев нафты','exchanger',-350,0,naphtha),
  conversion('hds','Реактор гидроочистки нафты','reactor',-175,0,R.naphthaHDS),
  apparatus('strip','Стабилизация гидрогенизата','stripper',0,0,['sweetNaphtha','fuelGas','acidGas','loss']),
  conversion('split','Сплиттер очищенной нафты','column',180,0,R.split),
  conversion('iso','Реактор изомеризации C₅–C₆','reactor',345,-105,R.iso,R.iso.source,{nominalRate:perSecond(70)}),
  conversion('reform','Реакторный блок риформинга','reactor',345,90,R.reform,R.reform.source,{nominalRate:perSecond(98)}),
  apparatus('isoSep','Стабилизатор изомеризата','separator',505,-105,['isomerate','fuelGas','lpg']),
  apparatus('refSep','Сепаратор риформинга','separator',505,90,['reformate','richGas','lpg','fuelGas','loss']),
],[pipe('feed','heater'),pipe('heater','hds'),pipe('hds','strip','all'),pipe('strip','split'),
  pipe('split','iso'),pipe('split','reform'),pipe('iso','isoSep','all'),pipe('reform','refSep','all')],
['feed','hds'],['strip','isoSep','refSep']);

const blending=block('Комплекс смешения бензинов','1.06 · компонентный парк',720000,165,590,395,[
  tank('iso','Ёмкость изомеризата','productTank',-175,-75,['isomerate'],80),
  tank('ref','Ёмкость риформата','productTank',-175,65,['reformate'],100),
  conversion('mixer','Дозаторы и смеситель бензина','mixer',25,0,R.blend,R.blend.source,{process:'blend'}),
  // The blender nameplate is the reformate feed. Its custody meter must
  // pass both that feed and the co-fed isomerate in the design recipe.
  apparatus('meter','Учёт бензиновой смеси','meter',185,0,['gasoline'],['gasoline'],
    {nominalRate:perSecond(165*R.blend.outputs[0][1])}),
],[pipe('iso','mixer'),pipe('ref','mixer'),pipe('mixer','meter')],['iso','ref'],['meter']);

const etherDosing=block('Дозирование МТБЭ в бензин','1.06 · двухпоточное дозирование',540000,500,590,395,[
  tank('base','Базовый бензин','productTank',-175,-75,['gasoline'],100),
  tank('ether','Ёмкость МТБЭ','productTank',-175,65,['mtbe'],20),
  conversion('mixer','Смеситель бензина и МТБЭ','mixer',25,0,R.etherDosing,R.etherDosing.source,{process:'blend'}),
  apparatus('meter','Учёт смеси после дозирования','meter',185,0,['gasoline'],['gasoline'],{nominalRate:perSecond(500/.9)}),
],[pipe('base','mixer'),pipe('ether','mixer'),pipe('mixer','meter')],['base','ether'],['meter']);

const diesel=block('Гидроочистка и депарафинизация ДТ','2.04 · R14 · сценарная депарафинизация',2050000,250,850,420,[
  apparatus('feed','Печь сырья ГО ДТ','heater',-305,0,dieselFeed),
  conversion('hds','Реактор гидроочистки ДТ','reactor',-145,0,R.dieselHDS),
  apparatus('strip','Отпарная колонна гидроочистки','stripper',30,-70,['sweetDiesel','acidGas','naphtha','fuelGas','loss']),
  conversion('dewax','Реактор депарафинизации','reactor',180,50,R.dewax),
  apparatus('finish','Стабилизатор и охлаждение ДТ','separator',320,-40,['diesel','naphtha','lpg','fuelGas']),
],[pipe('feed','hds'),pipe('hds','strip','all'),pipe('strip','dewax'),pipe('dewax','finish','all')],
['feed','hds','dewax'],['strip','finish']);

// Standalone recovery without either of the utility block's external sources.
// The rich-gas basis is the same as the PSA in the starter plant.
const psa=block('Выделение водорода из ВСГ · КЦА','2.09 · R18 · сценарное разделение ВСГ',290000,8,570,290,[
  conversion('psa','Адсорбция водорода PSA','psa',-125,0,R.psa),
  tank('header','Буфер очищенного водорода','vessel',125,0,hydrogen,1),
],[pipe('psa','header','gas',hydrogen)],['psa'],['header','psa']);

const utilities=block('Водород и промывная вода','P03 · W02 · 2.09 · R18',540000,120,725,400,[
  apparatus('water','Узел внешней воды','meter',-240,-90,[],water,{process:'source',nominalRate:perSecond(35),setting:CRUDE_TPH*0.05/35}),
  apparatus('h2in','Подпитка H₂ из внешней сети','compressor',-240,60,[],hydrogen,{process:'source',nominalRate:perSecond(2),control:{target:'header',low:.15,high:.4}}),
  conversion('psa','Адсорбция водорода PSA','psa',-25,-35,R.psa,R.psa.source,{nominalRate:perSecond(8)}),
  tank('header','Буфер водородной сети','vessel',210,40,hydrogen,1),
],[pipe('psa','header','gas',hydrogen),pipe('h2in','header','gas',hydrogen)],['psa'],['header','water','psa']);

const offsiteRows=[
  ['fuelGas','Топливный газ · заводская сеть','meter'],
  ['acidGas','Кислый газ · приём на очистку','absorber'],
  ['brine','Дренаж ЭЛОУ · водоочистка','vessel'],
  ['loss','Учитываемые потери переработки','meter'],
  ['hydrogen','Отбор избытка H₂ в топливную сеть','meter'],
];
const offsites=block('Заводское потребление и очистка','D02 · S01 · топливная сеть',360000,420,1030,280,
  offsiteRows.map(([key,name,type],i)=>apparatus(key,name,type,(i-2)*195,0,[key],[],{process:'sink'})),
  [],offsiteRows.map(([key])=>key),[]);

const outgoing=[
  ['gasoline','Резервуар бензиновой смеси','productTank',145,'rackLight','Налив бензина в цистерны'],
  ['diesel','Резервуар дизельного топлива','productTank',180,'rackLight','Налив ДТ в цистерны'],
  ['lpg','Сфера СУГ','sphere',60,'rackLpg','Герметичный налив СУГ'],
  ['vgo','РВС вакуумного газойля','heatedTank',155,'rackHot','Подогреваемый налив ВГО'],
  ['cokerHeavy','РВС газойля коксования','heatedTank',115,'rackHot','Налив газойля коксования'],
  ['coke','Крытый склад кокса','cokeSilo',150,'rackSolid','Погрузка кокса в полувагоны'],
];
function dieselSections(grade,y) {
  const keys=[grade],description='Проба каждой партии определяет приём в отдельный РВС. Для летнего дорожного ДТ в модели проверяются сера до 10 мг/кг, ЦЧ от 51 и плотность 820–845 кг/м³.';
  const equipment=[
    apparatus('diesel','Анализатор и распределитель ДТ','meter',-280,y,keys,keys,{capacity:180,residence:1,description}),
    tank('dieselA','РВС-А · дорожный компонент','productTank',-102,y-68,keys,180),
    tank('dieselB','РВС-Б · промышленная партия','productTank',-102,y+68,keys,180),
    apparatus('dieselMix','Дозаторы и смеситель партий ДТ','mixer',65,y,keys,keys,{residence:3}),
    apparatus('dieselOut','Насос дорожного ДТ / смеси','pump',249,y-68,keys),
    apparatus('dieselIndustrialOut','Насос промышленного дистиллята','pump',249,y+68,keys)
  ];
  const paths=[
    ['diesel','dieselA','По анализу · дорожное'],['diesel','dieselB','По анализу · промышленное'],
    ['dieselA','dieselMix','Доза компонента А'],['dieselB','dieselMix','Доза компонента Б'],
    ['dieselA','dieselOut','Раздельная отгрузка А'],['dieselB','dieselIndustrialOut','Раздельная отгрузка Б'],
    ['dieselMix','dieselOut','Смесь после дозаторов']
  ];
  return {units:equipment,links:paths.map(([a,b,label])=>pipe(a,b,'liquid',keys,label))};
}
const products=tankPark('Товарный парк и склад кокса',650000,outgoing,420);
const dieselPark=dieselSections('diesel',-172);
products.width=700;products.height=855;
products.units=products.units.filter(n=>!['diesel','dieselOut'].includes(n.key));
for(const n of products.units){if(n.key.startsWith('gasoline'))n.y-=95;else n.y+=40;}
products.units.push(...dieselPark.units);
products.links=products.links.filter(l=>l.from!=='diesel').concat(dieselPark.links);
products.ports.outputs.push('dieselIndustrialOut');

const finishedSections=dieselSections('finishedDiesel',0);
const finishedDieselPark=block('Товарный парк смесевого ДТ с ж/д наливом','1.07 · лабораторный контроль и партионная отгрузка',650000,280,860,340,[
  ...finishedSections.units,
  apparatus('roadRail','Ж/д налив · дорожный канал','rackLight',370,-68,['finishedDiesel'],[],{process:'sale'}),
  apparatus('industrialRail','Ж/д налив · промышленный канал','rackLight',370,68,['finishedDiesel'],[],{process:'sale'})
],[...finishedSections.links,pipe('dieselOut','roadRail','liquid',['finishedDiesel']),pipe('dieselIndustrialOut','industrialRail','liquid',['finishedDiesel'])],
['diesel'],['dieselOut','dieselIndustrialOut']);
function railTerminal(label, cost, grades, tph) {
  return block(label,'L05 · L07 · железнодорожная отгрузка',cost,tph,475,grades.length*112+74,
    grades.flatMap(([key,,,,shape,rack],i)=>{
      const y=(i-(grades.length-1)/2)*112;
      return [apparatus(key+'In',key==='coke'?'Весы кокса':'Расходомер · '+MATERIALS[M[key]],'meter',-100,y,[key]),
        apparatus(key,rack,shape,100,y,[key],[],{process:'sale',capacity:20})];
    }),grades.map(([key])=>pipe(key+'In',key,key==='coke'?'solid':'liquid')),
    grades.map(([key])=>key+'In'),[]);
}
const rail=railTerminal('Железнодорожная отгрузка',650000,outgoing,400);
const secondRailY=outgoing.length*56+55;
rail.units.push(apparatus('dieselIndustrialIn','Расходомер · отдельная партия ДТ','meter',-100,secondRailY,['diesel']),
  apparatus('dieselIndustrial','Налив промышленного дистиллята','rackLight',100,secondRailY,['diesel'],[],{process:'sale',capacity:20}));
rail.links.push(pipe('dieselIndustrialIn','dieselIndustrial','liquid',['diesel'],'ДТ · отдельная эстакада'));
rail.ports.inputs.push('dieselIndustrialIn');
rail.height=2*(secondRailY+68);

// Primary products can be shipped even before investment in secondary processing.
// A separate heated oil residue route serves an atmospheric-only train.
const primaryGrades = [
  ['naphtha','Резервуар прямогонной нафты','productTank',95,'rackLight','Отгрузка нафты'],
  ['distillate','Резервуар прямогонных дистиллятов','productTank',120,'rackLight','Отгрузка дистиллятов'],
  ['atmosphericResidue','Обогреваемый РВС мазута','heatedTank',155,'rackHot','Налив мазута в цистерны'],
  ['vgo','Обогреваемый РВС вакуумного газойля','heatedTank',155,'rackHot','Налив ВГО в цистерны'],
  ['vacuumResidue','Обогреваемая ёмкость гудрона','heatedTank',115,'rackHot','Горячий налив гудрона'],
];
const primaryStorage=tankPark('Парк первичных фракций',520000,primaryGrades,420);
const primaryRail=railTerminal('Ж/д отгрузка первичных фракций',485000,primaryGrades,400);

function atmosphericTrain(wash) {
  const oil=wash?['desalted']:crude;
  const recipe=wash?R.cdu:{...R.cdu,inputs:[[M.crude,1]],
    source:R.cdu.source+' Вариант АТ принимает подготовленную нефть; разделение солей и воды вынесено за границы установки.'};
  const units=[
    apparatus('feed','Подогрев нефти','exchanger',-320,-65,crude),
    ...(wash ? [apparatus('water','Ввод промывной воды','meter',-320,75,water),
      conversion('desalter','Электродегидратор','desalter',-155,65,R.desalt)] : []),
    apparatus('heater','Трубчатая печь','heater',-145,-65,oil),
    conversion('tower','Атмосферная колонна','column',10,-65,recipe),
    apparatus('over','Конденсация головной фракции','cooler',185,-95,naphtha),
    apparatus('strip','Боковая отпарная секция','stripper',335,-15,dieselFeed),
    apparatus('bottom','Насос атмосферного остатка','pump',170,85,['atmosphericResidue']),
  ];
  const feeds=wash?[pipe('feed','desalter'),pipe('water','desalter'),pipe('desalter','heater')]:[pipe('feed','heater')];
  return block(wash?'ЭЛОУ-АТ':'АТ на подготовленной нефти',wash?'1.01 · 1.02 · TBP':'1.02 · TBP',
    wash?1520000:1160000,CRUDE_TPH/2,865,410,units,
    [...feeds,pipe('heater','tower'),pipe('tower','over'),pipe('tower','strip'),pipe('tower','bottom','heavy')],
    wash?['feed','water']:['feed'],wash?['over','strip','bottom','desalter']:['over','strip','bottom']);
}

const waterSupply=block('Источник промывной воды','W02 · техническая вода',90000,35,350,240,[
  apparatus('water','Ввод и учёт промывной воды','meter',0,0,[],water,
    {process:'source',capacity:0.6,description:'Покупает промывную воду из внешней сети для электродегидратора. При заполнении буфера приём ограничивается.'}),
],[],[],['water']);
const wastewater=block('Водоочистка дренажа ЭЛОУ','D02 · отвод солёной воды',115000,40,360,240,[
  apparatus('brine','Приём засолённого стока','vessel',0,0,['brine'],[],
    {process:'sink',description:'Принимает водный дренаж электродегидратора на очистку. Масса учитывается в отводах завода.'}),
],[],['brine'],[]);
const hydrogenSupply=block('Закупка водорода','P03 · внешний водород',165000,4,540,240,[
  apparatus('h2in','Ввод водорода из сети','compressor',-110,0,[],hydrogen,
    {process:'source',capacity:0.1,control:{target:'header',low:.15,high:.4}}),
  tank('header','Буфер покупного водорода','vessel',110,0,hydrogen,0.6),
],[pipe('h2in','header','gas',hydrogen)],[],['header']);

export const SCENARIO_GROUPS = {source:receipt,at:atmosphericTrain(false),elouAt:atmosphericTrain(true),avt,
  primaryStorage,primaryRail,finishedDieselPark,waterSupply,wastewater,hydrogenSupply,
  intermediate,gasoline,psa,blend:blending,etherDosing,coker,diesel,utility:utilities,offsites,tank:products,market:rail};
// A kerosene side stripper has first call on the 180–240 °C draw.
// Only the unclaimed part can join the wider middle-distillate pool.
// The return is a real, metered pipe, including its retained inventory.
export function addKeroseneDraw(block,x,y){
  const tower=block.units.find(u=>u.key==='tower'),strip=block.units.find(u=>u.key==='strip');
  if(!tower.outputs.includes(M.kerosene))tower.outputs.push(M.kerosene);
  strip.inputs=[M.distillate,M.kerosene];
  strip.label='Дизельная отпарная секция';
  strip.description='Погон 240–360 °C и неотобранная часть керосина поступают в общий поток дистиллятов с сохранением свойств смеси.';
  block.units.push(apparatus('kero','Отпарка керосина · 180–240 °C','stripper',x,y,['kerosene'],['kerosene'],{
    description:'Прямогонный керосин для гидроочистки 2.03 и совместной очистки 2.05. Остаток автоматически поступает в дизельный поток.'}));
  block.ports.outputs.push('kero');
  const dieselLine=block.links.find(l=>l.from==='tower'&&l.to==='strip');
  dieselLine.materials=[M.distillate];
  block.links.push(pipe('tower','kero','liquid',['kerosene'],'Керосин 180–240 °C'),
    {...pipe('kero','strip','liquid',['kerosene'],'Остаток керосина в дизельный поток'),
      receivedAs:{[M.kerosene]:M.distillate},priority:'surplus'});
}
addKeroseneDraw(avt,245,-2);
for(const train of [SCENARIO_GROUPS.at,SCENARIO_GROUPS.elouAt])addKeroseneDraw(train,335,108);

export const START_GROUPS=[
  ['source',-2300,-40], ['avt',-1370,-285,'avt1','ЭЛОУ-АВТ № 1'],['avt',-1370,255,'avt2','ЭЛОУ-АВТ № 2'],
  ['intermediate',-490,-135],['coker',-215,620],['gasoline',535,-520],['diesel',650,125],['blend',1535,-490],
  ['utility',-1200,-890],['offsites',1040,750],['tank',2320,10],['market',3120,10]
];

export const START_LINKS=[];
function route(from,node,to,port,kind,keys) {
  START_LINKS.push([from,node,to,port,kind,materials(keys)]);
}
for(const train of ['avt1','avt2']) {
  route('source','out',train,'feed','liquid',crude);
  route('utility','water',train,'water','liquid',water);
  route(train,'desalter','offsites','brine','liquid',['brine']);
  route(train,'over','intermediate','naphtha','liquid',naphtha);
  route(train,'strip','intermediate','distillate','liquid',dieselFeed);
  route(train,'vac','intermediate','vacuumResidue','heavy',residue);
  route(train,'vac','tank','vgo','heavy',['vgo']);
}
route('intermediate','vacuumResidueOut','coker','feed','heavy',residue);
route('coker','over','intermediate','naphtha','liquid',naphtha);
route('coker','over','tank','lpg','liquid',['lpg']);
route('coker','over','offsites','fuelGas','gas',['fuelGas']);
route('coker','fractionator','intermediate','distillate','liquid',dieselFeed);
route('coker','fractionator','tank','cokerHeavy','heavy',['cokerHeavy']);
route('coker','silo','tank','coke','solid',['coke']);
route('intermediate','naphthaOut','gasoline','feed','liquid',naphtha);
route('intermediate','distillateOut','diesel','feed','liquid',dieselFeed);
for(const [unit,node] of [['gasoline','hds'],['diesel','hds'],['diesel','dewax']]) {
  route('utility','header',unit,node,'gas',hydrogen);
}
route('gasoline','refSep','utility','psa','gas',['richGas']);
route('utility','psa','offsites','fuelGas','gas',['fuelGas']);
START_LINKS.push(['utility','header','offsites','hydrogen','gas',[M.hydrogen],{spillAbove:.65}]);
route('gasoline','isoSep','blend','iso','liquid',['isomerate']);
route('gasoline','refSep','blend','ref','liquid',['reformate']);
route('blend','meter','tank','gasoline','liquid',['gasoline']);
route('diesel','finish','tank','diesel','liquid',['diesel']);
for(const node of ['strip','finish']) route('diesel',node,'intermediate','naphtha','liquid',naphtha);
for(const [unit,node] of [['gasoline','isoSep'],['gasoline','refSep'],['diesel','finish']]) {
  route(unit,node,'tank','lpg','liquid',['lpg']);
}
for(const [unit,node] of [['gasoline','strip'],['gasoline','isoSep'],['gasoline','refSep'],['diesel','strip'],['diesel','finish']]) {
  route(unit,node,'offsites','fuelGas','gas',['fuelGas']);
}
for(const unit of ['diesel','gasoline']) route(unit,'strip','offsites','acidGas','gas',['acidGas']);
for(const [unit,node] of [['diesel','strip'],['gasoline','strip'],['gasoline','refSep']]) route(unit,node,'offsites','loss','liquid',['loss']);
route('tank','dieselIndustrialOut','market','dieselIndustrialIn','liquid',['diesel']);
for(const [key] of outgoing) route('tank',key+'Out','market',key+'In',key==='coke'?'solid':'liquid',[key]);

// Limit public connections at mixed vessels to the media that actually leave
// or enter the block at that point. The other branches are internal piping.
const publicLimits = {
  avt: {outputs:{desalter:['brine']}},
  elouAt: {outputs:{desalter:['brine']}},
  coker: {outputs:{fractionator:['distillate','cokerHeavy']}},
  gasoline: {inputs:{hds:hydrogen},outputs:{strip:['fuelGas','acidGas','loss']}},
  diesel: {inputs:{hds:hydrogen,dewax:hydrogen},outputs:{strip:['naphtha','fuelGas','acidGas','loss']}},
  utility: {outputs:{psa:['fuelGas']}},
  psa: {outputs:{psa:['fuelGas']}},
};
for(const [type, directions] of Object.entries(publicLimits)) {
  SCENARIO_GROUPS[type].externalMedia = Object.fromEntries(Object.entries(directions).map(([direction,ports])=>
    [direction,Object.fromEntries(Object.entries(ports).map(([key,media])=>[key,materials(media)]))]));
}

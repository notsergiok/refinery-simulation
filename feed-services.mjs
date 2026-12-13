// An alternative designates what an incoming, unchanged parcel is used for at
// a particular process inlet. It does not grant a new assay or product grade.
import {M,MATERIAL_PHASES} from './scenario-data.mjs';

const alternatives=new Map();
const physicalPhase=i=>MATERIAL_PHASES[i]==='heavy'?'liquid':MATERIAL_PHASES[i];
function service(types,required,offered,reason){
  for(const type of types.split(' ')){
    if(!alternatives.has(type))alternatives.set(type,new Map());
    const inputs=alternatives.get(type),target=M[required];
    if(!inputs.has(target))inputs.set(target,new Map());
    for(const key of offered.split(' ')){
      const id=M[key];
      if(id==null || target==null || physicalPhase(id)!==physicalPhase(target))throw new Error('Некорректная среда назначения '+key+' / '+required);
      inputs.get(target).set(id,reason);
    }
  }
}

service('card:1.01 at elouAt avt column','crude','syncrude',
  'Синтетическая нефть поступает как широкая углеводородная смесь. Перегонка использует кривую выкипания фактической партии.');
service('card:1.01 card:4.04 card:4.05 card:4.06 card:4.07 card:5.04 card:5.07 card:5.10 card:6.06 card:6.07 elouAt avt','water','deminWater',
  'Деминерализованная вода может использоваться на технологическую подпитку или промывку.');
service('card:2.09 card:5.05','fuelGas','methane',
  'Метановый природный газ подаётся на топливную сеть горелок. Линия технологического сырья учитывается отдельно.');
service('card:2.04 card:2.05 diesel','distillate','lightGasOil',
  'Лёгкий газойль входит в дизельный интервал выкипания. На гидроочистку поступает его фактическая сера и цетановое число.');
service('card:2.06','lightGasOil','distillate',
  'Средний газойлевый погон идёт на гидроочистку газойля. Применяется паспорт фактического сырья.');
service('card:1.07','sweetDiesel','diesel sweetGasOil',
  'Обработанный средний дистиллят дозируется как компонент. Свойства товарной смеси определяет состав партий.');
service('card:1.07','hydroDiesel','paraffinicDiesel syntheticGasOil',
  'Парафиновый компонент замещает часть компаунда среднего дистиллята. Его плотность и цетановое число сохраняются.');
service('card:1.07','sweetKerosene','ftKerosene hefaJet atjJet',
  'Керосиновый парафиновый погон используется как лёгкий компонент дизельной смеси.');
service('card:1.06','sweetFccNaphtha','oligomerGasoline',
  'Олигомерный автокомпонент идёт в компаундирование на позиции олефинового бензинового компонента.');
service('blend','isomerate','alkylate',
  'Алкилат используется как высокооктановый изопарафиновый компонент бензина.');
service('blend','reformate','sweetFccNaphtha oligomerGasoline',
  'Высокооктановый бензиновый компонент дозируется в смеситель с собственным октановым числом.');
service('card:4.02 card:4.03 card:4.04 card:4.05 card:1.08','vgo','fccFeed',
  'Предварительно гидроочищенный тяжёлый газойль принимается на газойлевую позицию сырьевой шихты.');
service('card:4.01','fccFeed','vgo',
  'Карта 4.01 допускает прямогонный ВГО в газойлевую шихту FCC. Номинальный расчёт задан на подготовленном газойле. ВГО сохраняет исходную серу и поступает без дополнительной гидроочистки.');
service('card:4.04','vgo','deasphaltedOil',
  'По карте 4.04 деасфальтизат подходит на газойлевую позицию гидрокрекинга. Расчёт использует свойства поступившего масла.');
service('card:5.03','oilDistillate','deasphaltedOil',
  'Карта 5.03 предусматривает деасфальтизат как альтернативное сырьё масляного производства.');
service('card:1.08','vgo','lightGasOil sweetGasOil',
  'Газойль выступает жидким разбавителем вязкого остатка. Пригодность конкретной смеси требует контроля вязкости, серы и стабильности.');
service('card:4.07 card:4.08 card:5.04 card:5.06 coker','vacuumResidue','sdaPitch visResidue',
  'Тяжёлый остаток деасфальтизации или висбрекинга поступает на термическую конверсию остаточного сырья.');
service('card:1.08','vacuumResidue','visResidue',
  'Тяжёлый остаток висбрекинга используется в остаточном топливе. Пригодность смеси зависит от фактических свойств.');
service('card:1.08 card:4.02 card:4.09','atmosphericResidue','deSulfurResidue',
  'Обессеренный нефтяной остаток используется на позиции остаточного сырья со своей плотностью и серой.');

// Source cards and BREF REF 2015 §§2.5, 2.7, 2.11, 2.13, 2.16, 2.22.
// Acceptability depends on both the receiving train AND the metered slot.
// In particular these options never widen the 80 % position to heavy cycle
// oils. Co-processing requires a genuine second inlet, not a new grade name.
service('at column','crude','desalted',
  'Обессоленная нефть уже прошла подготовку. Атмосферная колонна разделяет её по фактической разгонке.');
service('card:2.01 gasoline','naphtha','naturalGasoline aromaticRaffinate',
  'Стабильный бензиновый погон очищается перед разделением. Для изомеризации отбирают только лёгкую часть, для риформинга тяжёлую. Проверить конец кипения.');
service('card:1.06','alkylate','mtbe',
  'На позиции 10 % бензинового пула вместо алкилата дозируется МТБЭ. Для готовой смеси требуется проверить кислород, давление насыщенных паров и разрешение на применение эфира.');
service('card:2.04 card:2.05 diesel','distillate','sweetGasOil hydroDiesel',
  'Дизельный газойль после гидропроцесса можно доочистить при избытке серы. Учитываются фактические сера, плотность и цетановое число партии.');
service('card:6.02','distillate','hydroDiesel',
  'Дизельная фракция гидрокрекинга служит нефтяной основой совместной гидрообработки. Подача липидов остаётся отдельной.');
service('card:2.07:cokerGasOil card:4.04:cokerGasOil card:4.05:cokerGasOil','cokerHeavy','fccHeavyOil',
  'Тяжёлый каталитический газойль дозируется на вторичный ввод, 20 % шихты совместно с основным газойлем. Необходим контроль азота, ароматических соединений и катализаторной пыли.');
service('card:4.01:cokerGasOil card:4.04:cokerGasOil card:4.05:cokerGasOil','cokerHeavy','aromaticExtract',
  'Тяжёлый экстракт масляного производства подмешивается к основному газойлю. Сценарная доля 20 %. Проверить азот, полиароматику и коксуемость.');
service('card:4.01:cokerGasOil','cokerHeavy','deasphaltedOil',
  'Деасфальтизат занимает дозируемую часть шихты крекинга, 20 %. Требуется контроль металлов и коксуемости.');
service('card:4.01:cokerGasOil','fccFeed','vgo',
  'Прямогонный ВГО составляет основную долю 80 % в смешанном питании FCC. Подача без гидроочистки повышает серу продуктов.');
service('card:4.04:cokerGasOil card:4.05:cokerGasOil','vgo','fccFeed',
  'Подготовленный газойль составляет основные 80 % шихты гидрокрекинга. Добавка вторичного газойля поступает на отдельный ввод.');
service('card:4.04:cokerGasOil card:4.05:cokerGasOil','water','deminWater',
  'Деминерализованная вода может использоваться для промывки выходящего потока гидрокрекинга.');
service('card:4.02','vgo','deasphaltedOil aromaticExtract',
  'Остаточный крекинг сохраняет основную подачу мазута. На 25 % газойлевой позиции допускается совместимый тяжёлый масляный компонент после проверки металлов и коксуемости.');
service('card:4.06','vacuumResidue','atmosphericResidue deSulfurResidue',
  'Тяжёлый мазут поступает на гидрокрекинг в кипящем слое. Важны разгонка, содержание металлов и асфальтенов.');
service('card:4.07 coker','vacuumResidue','atmosphericResidue deSulfurResidue',
  'Тяжёлый атмосферный остаток можно коксовать без предварительной вакуумной перегонки. Выход кокса зависит от коксуемости сырья.');
service('card:4.07 coker','vacuumResidue','fccHeavyOil',
  'Ароматический тяжёлый газойль крекинга пригоден для замедленного коксования после контроля примесей. Марка полученного кокса не гарантируется.');
service('card:4.09','atmosphericResidue','cokerHeavy fccHeavyOil vgo vacuumResidue',
  'Термический крекинг принимает тяжёлые газойли и остатки. На конверсию влияют плотность и тяжёлая часть разгонки, на стабильность продукта состав остатка.');
service('card:4.10','vacuumResidue','atmosphericResidue deSulfurResidue',
  'Мазут можно подвергать мягкому термическому разложению для снижения вязкости. Разбавитель требуется на отдельном вводе.');
service('cracker','atmosphericResidue','vacuumResidue deSulfurResidue',
  'Висбрекинг допускает тяжёлый нефтяной остаток. Требуется контроль стабильности продукта и коксуемости сырья.');
service('card:1.08','vgo','distillate',
  'Средний дистиллят используется как жидкий разбавитель остатка. Требуется проверить вязкость, температуру вспышки и совместимость асфальтенов.');
service('card:5.02','visResidue','sdaPitch',
  'Асфальт деасфальтизации занимает только долю модификатора остатка. Пенетрация и температура размягчения требуют испытаний.');

// The stock blender accepts qualified products by default. A documented
// component pool may also meter straight-run fractions and untreated FCC.
// Preserve their real assay, including any sulfur that disqualifies the lot.
const extraBlendFeeds=new Map([
  [M.isomerate,[M.naturalGasoline,M.lightNaphtha,M.sweetNaphtha,M.aromaticRaffinate]],
  [M.reformate,[M.fccNaphtha,M.toluene]]
]);
function additionalFeeds(node,target){
  if(node?.type==='etherDosing'&&node.key==='base'&&target===M.gasoline&&node.fccBase===true)
    return [M.sweetFccNaphtha];
  if(node?.type!=='blend'||!Array.isArray(node.poolFeeds))return [];
  return (extraBlendFeeds.get(target)??[]).filter(m=>node.poolFeeds.includes(m));
}
// Only an explicitly configured stabilizer at a combined CDU / gas plant
// may receive the wide, unsplit overhead cut. Never widen other inlets.
service('card:1.05:stabilizer','unstableNaphtha','naphtha',
  'Часть широкой прямогонной нафты поступает на стабилизацию с сохранением свойств сырья. Наличие лёгких концов принято расчётно.');
function feedOptions(node){
  return alternatives.get(node?.type==='card:1.05' && node.key==='in:0' && node.stabilizerFeed===true
    ?'card:1.05:stabilizer':node?.type);
}
export function substituteFeeds(node,inputMaterial){
  const additional=additionalFeeds(node,inputMaterial);
  const standard=feedOptions(node)?.get(inputMaterial)?.keys()??[];
  return additional.length?[...standard,...additional]:standard;
}
export function feedServiceReason(node,carried,accepted){
  if(additionalFeeds(node,accepted).includes(carried))
    return 'Компонент по рецептуре площадки. Рассчитываются фактические свойства, соответствие товарной марке проверяется отдельно.';
  return feedOptions(node)?.get(accepted)?.get(carried)??null;
}
export function acceptsFeed(node,carried,accepted){
  return carried===accepted || feedServiceReason(node,carried,accepted)!==null;
}
export function intakeMaterial(node,carried,inputCandidates=node.inputs){
  if(inputCandidates.includes(carried))return carried;
  return inputCandidates.find(m=>acceptsFeed(node,carried,m))??null;
}
export function receivedMaterial(edge,carried){return edge.receivedAs?.[carried]??carried;}

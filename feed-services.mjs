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
service('card:1.01 card:4.04 card:4.05 card:4.06 card:4.07 card:5.04 card:5.07 card:5.08 card:5.10 card:6.06 card:6.07 elouAt avt','water','deminWater',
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

export function substituteFeeds(node,inputMaterial){
  return alternatives.get(node?.type)?.get(inputMaterial)?.keys()??[];
}
export function feedServiceReason(node,carried,accepted){
  return alternatives.get(node?.type)?.get(accepted)?.get(carried)??null;
}
export function acceptsFeed(node,carried,accepted){
  return carried===accepted || feedServiceReason(node,carried,accepted)!==null;
}
export function intakeMaterial(node,carried,inputCandidates=node.inputs){
  if(inputCandidates.includes(carried))return carried;
  return inputCandidates.find(m=>acceptsFeed(node,carried,m))??null;
}
export function receivedMaterial(edge,carried){return edge.receivedAs?.[carried]??carried;}

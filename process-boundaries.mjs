// Buildable external terminals. Each placed terminal is permanently assigned
// to one material and one handling service. It has its own stock and meter.
import { M,MATERIALS,MATERIAL_PHASES,isPressurizedLiquid,PRICES } from './scenario-data.mjs';

const waters=new Set(['water','deminWater','steamCondensate','sourWater','brine','saltConcentrate','chlorideWastewater','reactionWater']);
const rejects=new Set(['loss','sludge','ashSlag','spentCatalyst','saltConcentrate','brine','offGas','airBallast','spentAcid','stripperAcidGas','sortingReject','filterDust','capturedCO2','sootSlurry','chlorideWastewater','spentAmine','spentElectrolyte','reactionWater']);
const processWaste=new Set([...rejects,'sourWater','flueGas','acidGas','richAmine']);
const capacityTph={crude:625,water:400,deminWater:800,steamCondensate:800,steam:750,air:2400,oxygen:400,hydrogen:40,flueGas:1600};
// Import uses delivered cost. Zero-revenue internal fuels still incur an
// external procurement cost. Numbers are illustrative scenario assumptions.
const deliveredCost={fuelGas:9000,richGas:12500,sourGas:7500,flueGas:120,acidGas:160,steam:1700,air:45,water:75};

function handling(key,phase) {
  if(key==='ts1'||key==='jetA1')return {id:'liquid',intake:'Выделенный приём авиакеросина',dispatch:'Фильтрация и налив в выделенные железнодорожные цистерны',
    buffer:'productTank',load:'rackLight',storage:'Резервуар авиакеросина · '+(key==='ts1'?'ТС-1':'Jet A-1')};
  if(key==='ethylene')return {id:'gas',intake:'Этиленопровод · приём мономера',dispatch:'Этиленопровод · узел сдачи мономера',buffer:'vessel',load:'meter'};
  if(key==='polyethylene'||key==='polypropylene')return {id:'solid',intake:'Приём гранул в силос',dispatch:'Фасовка гранул · контейнерная отгрузка',buffer:'cokeSilo',load:'rackSolid',storage:'Силос гранул'};
  if(key==='electrode')return {id:'solid',intake:'Разгрузка электродов',dispatch:'Крытый склад · погрузка электродов',buffer:'cokeSilo',load:'rackSolid',storage:'Склад электродов'};
  if(key==='lubeOil'||key==='oilAdditive')return {id:'liquid',intake:'Приём в выделенный масляный резервуар',dispatch:'Фасовка и налив в тару',buffer:'productTank',load:'rackLight'};
  if(key==='sootSlurry')return {id:'liquid',intake:'Приём водной сажеcодержащей суспензии',dispatch:'Шламопровод · обезвоживание суспензии',buffer:'tank',load:'meter'};
  if(key==='spentAmine'||key==='spentElectrolyte')return {id:'liquid',intake:'Закрытый приём отработанного раствора',dispatch:'Закрытый сбор · специализированная обработка',buffer:'tank',load:'meter'};
  if(key==='capturedCO2')return {id:'gas',intake:'Приём сжатого CO₂',dispatch:'Компрессорный коллектор CO₂ · внешнее хранение',buffer:'vessel',load:'meter'};
  if(key==='steam'||key==='hpSteam')return {id:'gas',intake:key==='hpSteam'?'Паропровод высокого давления · приём':'Паропровод · внешний приём',dispatch:key==='hpSteam'?'Сеть пара высокого давления · сдача':'Заводская паровая сеть · внешняя сдача',buffer:'vessel',load:'meter'};
  if(key==='acidGas'||key==='stripperAcidGas')return {id:'gas',intake:'Закрытый узел приёма кислого газа',dispatch:'Закрытый коллектор кислого газа · передача на обработку',buffer:'vessel',load:'meter'};
  if(['leanAmine','richAmine','caustic','acidMakeup','spentAcid'].includes(key))return {id:'liquid',intake:'Закрытая разгрузка химического реагента',dispatch:key==='richAmine'||key==='spentAcid'?'Закрытый налив · внешняя регенерация':'Закрытый налив химического реагента',buffer:'tank',load:'meter'};
  if(key==='crude')return {id:'liquid',intake:'Нефтепровод · приёмный учёт',dispatch:'Нефтепровод · узел сдачи',buffer:'crudeTank',load:'meter'};
  if(waters.has(key))return {id:'liquid',intake:'Жидкостный коллектор · подача',dispatch:processWaste.has(key)?'Дренажный коллектор · передача на очистку':'Водяной коллектор · сдача',buffer:'tank',load:'meter'};
  if(isPressurizedLiquid(key))return {id:'liquid',intake:'Герметичная разгрузка СУГ',dispatch:'Герметичная эстакада СУГ',buffer:'sphere',load:'rackLpg'};
  if(phase==='solid')return {id:'solid',intake:'Вагонная разгрузка · весы',dispatch:processWaste.has(key)?'Контейнерная передача на утилизацию':'Железнодорожная погрузка в бункерные вагоны',buffer:'cokeSilo',load:'rackSolid'};
  if(phase==='gas')return {id:'gas',intake:'Газовый коллектор · подача',dispatch:processWaste.has(key)?'Закрытый газоотвод · передача на обработку':'Газовый коллектор · узел сдачи',buffer:'vessel',load:'meter'};
  if(phase==='heavy')return {id:'heavy',intake:'Обогреваемая железнодорожная разгрузка',dispatch:'Обогреваемая эстакада горячего налива',buffer:'heatedTank',load:'rackHot'};
  return {id:'liquid',intake:'Железнодорожная разгрузка цистерн',dispatch:'Эстакада налива в цистерны',buffer:'productTank',load:'rackLight'};
}
function makeTerminal(mode,key,material) {
  const intake=mode==='import', phase=MATERIAL_PHASES[material], service=handling(key,phase);
  const rate=(capacityTph[key] ?? (phase==='gas'?160:phase==='solid'?140:250))/3600;
  const sale=!processWaste.has(key) && PRICES[material]>0;
  const price=PRICES[material];
  const delivered=Math.max(Math.ceil(price*1.03),deliveredCost[key] ?? Math.max(100,Math.ceil(price*1.12)));
  const unitPrice=intake ? delivered : sale ? price : 0;
  const infrastructure=intake?service.intake:service.dispatch;
  const cost=(phase==='heavy'?290000:phase==='solid'?265000:isPressurizedLiquid(key)?340000:215000);
  const base={nominalRate:rate,description:infrastructure+' · '+MATERIALS[material],inputs:[material],outputs:[material],y:0};
  const buffer={...base,key:'buffer',label:service.storage??(phase==='gas'?'Газовый ресивер':phase==='solid'?'Приёмный бункер':'Буфер среды'),
    equipmentType:service.buffer,process:'transfer',residence:8,capacity:Math.max(4,rate*180),x:intake?78:-78};
  const meter={...base,key:'account',label:infrastructure,equipmentType:intake&&phase==='solid'?'conveyor':intake?'meter':service.load,
    process:intake?'source':sale?'sale':'sink',inputs:intake?[]:[material],outputs:intake?[material]:[],
    price:unitPrice,residence:2,capacity:Math.max(3,rate*60),x:intake?-78:78};
  const type=mode+':'+key;
  const spec={label:(intake?'Поставка · ':'Сдача · ')+MATERIALS[material],reference:infrastructure,cost,nominalRate:rate,width:370,height:176,
    boundary:true,boundaryMode:mode,boundaryMaterial:material,units:[buffer,meter],
    links:[{from:intake?'account':'buffer',to:intake?'buffer':'account',kind:service.id,throughput:rate*1.35,materials:[material]}],
    ports:{inputs:intake?[]:['buffer'],outputs:intake?['buffer']:[]}};
  return {spec,option:{type,material,label:MATERIALS[material],infrastructure,cost,unitPrice}};
}
export const boundaryOptions={import:[],dispatch:[]};
export const processBoundaries={};
for(const [key,material] of Object.entries(M)) {
  for(const mode of ['import','dispatch']) {
    if(mode==='import'&&rejects.has(key)) continue;
    const {spec,option}=makeTerminal(mode,key,material);
    processBoundaries[option.type]=spec;boundaryOptions[mode].push(option);
  }
}
for(const list of Object.values(boundaryOptions))list.sort((a,b)=>a.label.localeCompare(b.label,'ru'));

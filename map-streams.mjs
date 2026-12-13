import {M} from './scenario-data.mjs';

// Classify the service of a physical line from its permitted materials,
// not from the instantaneous contents of a particular transport cell.
// Keep feed gases, chemical feedstocks, blending components and saleable
// byproducts such as sulphur, even though they need not be petroleum.
const utilities=new Set([
  M.water,M.deminWater,M.steam,M.hpSteam,M.steamCondensate,M.brine,M.sourWater,M.reactionWater,
  M.air,M.airBallast,M.oxygen,M.nitrogen,M.hydrogen,
  M.demulsifier,M.acidMakeup,M.caustic,M.leanAmine,M.richAmine,M.catalystMakeup,M.coalCatalyst,
  M.flueGas,M.offGas,M.loss,M.sludge,M.ashSlag,M.spentAcid,M.spentCatalyst,M.saltConcentrate,
  M.sortingReject,M.filterDust,M.sootSlurry,M.chlorideWastewater,M.spentAmine,M.spentElectrolyte,
  M.stripperAcidGas,M.capturedCO2
]);

// Unmetered explanatory links have no material IDs. Some reference cards
// use the visual class of the carrier even for product-bearing mixtures.
const serviceTypes=new Set(['water','steam','power','h2','chem']);
const processExceptions=new Set(['Расплав серы','Возврат метанола','Этилен и водяной пар',
  'CO₂ и водяной пар','Пары отпарки','Верхние пары']);
const serviceExceptions=new Set(['Воздух для горения','Кислород','Азот-разбавитель','Горячий тощий амин',
  'Горячий бедный амин','Замена катализатора','Горячий катализатор','Чистые гранулы',
  'Гранулы с коксом','Частицы с коксом','Охлаждённые частицы','Часть горячего слоя',
  'Осадок на обработку','Пары экстрагента','Растворитель']);

export function isUtilityStream(edge){
  if(edge.materials?.length)return edge.materials.every(m=>utilities.has(m));
  if(!edge.schematic)return false;
  return serviceTypes.has(edge.streamType)?!processExceptions.has(edge.label):serviceExceptions.has(edge.label);
}

export function hiddenUtilities(world){
  const hidden=new Set(),hiddenEnds=new Set(),shownEnds=new Set();
  for(const edge of world.edges){
    const utility=isUtilityStream(edge);
    if(utility)hidden.add(edge.id);
    const ends=utility?hiddenEnds:shownEnds;
    ends.add(edge.from);ends.add(edge.to);
  }
  // A dedicated inlet/outlet icon represents its stream. Real equipment
  // remains on the site and accessible for inspection, including utilities.
  for(const n of world.nodes){
    if((n.equipmentType==='inlet'||n.equipmentType==='outlet')&&hiddenEnds.has(n.id)&&!shownEnds.has(n.id))
      hidden.add(n.id);
  }
  return hidden;
}

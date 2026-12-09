// Static data and model coefficients only. Importing the catalogue never starts
// a simulation, loads a saved world, reads the DOM or creates a process plant.
import {PROCESS_TYPES} from '../process-catalog.mjs';
import {M,MATERIALS,MATERIAL_PHASES,PRICES} from '../scenario-data.mjs';
import {cards,offsites as siteServices} from '../catalog.mjs';
import initial from '../docs/sources/NPZ_I_data.json' with {type:'json'};
import survey from '../docs/sources/NPZ_data.json' with {type:'json'};
import {profiles} from './profiles.mjs';
import {sizeTrain,lineMaintenance} from './equipment.mjs';

export {profiles};
const materialKeys=Object.entries(M).sort((a,b)=>a[1]-b[1]).map(([key])=>key);
export const materials=Object.fromEntries(materialKeys.map((id,i)=>[id,{
  id,label:MATERIALS[i],phase:MATERIAL_PHASES[i],physicalPhase:MATERIAL_PHASES[i]==='heavy'?'liquid':MATERIAL_PHASES[i],
  priceRubPerT:PRICES[i],priceBasis:'Сценарная оценка на границе площадки; нулевая цена допускает бездоходную передачу или утилизацию.',
}]));
const serviceRecords=siteServices.map(s=>[s.id,{id:s.id,label:s.name,family:s.groupId,familyLabel:s.group,
  role:s.service,description:s.equipment,equipmentText:s.equipment,capacityMetric:s.metric,sources:s.sources,
  reference:initial.cards[s.id]??null}]);
export const offsites=Object.fromEntries(serviceRecords);
const cardsById=new Map(cards.map(c=>[c.id,c]));
const unitBenchmarks=new Map(survey.units.map(row=>[row.key,row.capacity]));

function massMap(entries){
  return Object.fromEntries(entries.map(([index,q])=>[materialKeys[index],q]));
}
function benchmarks(codes){
  return codes.flatMap(code=>{
    const cap=unitBenchmarks.get(code);
    if(!cap)return [];
    return [{code,unit:cap.unit,sheet:cap.sheet,samples:cap.count,quantiles:Object.fromEntries(survey.meta.quantiles.map((k,i)=>[k,cap.quantiles[i]])),
      date:survey.meta.capacity_date,level:'site',comparable:!cap.unit.includes('*'),
      source:'NPZ_data.json, units.capacity. Распределение положительных установленных мощностей действующих площадок.'}];
  });
}
function makeProcess(id,model) {
  const card=cardsById.get(model.id), p=profiles[id.slice(5)];
  if(!card||!p)throw new Error('Для процесса отсутствует паспорт: '+id);
  const inputs=massMap(model.inputs), outputs=massMap(model.outputs), primary=materialKeys[model.primaryMaterial];
  const totalFeedTph=model.nominalRate*Object.values(inputs).reduce((a,b)=>a+b,0);
  const record={id,cardId:card.id,label:model.label,primary,inputs,outputs,nominalTph:model.nominalRate,totalFeedTph,
    family:p.family,familyLabel:p.label,section:model.section,feedClass:model.feedClass,
    source:model.source,provenance:model.provenance,primaryEquipmentKey:model.equipmentKey,pressureBasis:'absolute',
    principle:card.principle,operatingLocation:p.location,modes:p.modes,utilities:p.utilities,
    stages:card.stages.map(s=>({...s})),interfaces:[...card.interfaces],
    streams:card.streams.map(s=>({...s})),sources:card.sources.map(s=>({...s})),
    capacityBenchmarks:benchmarks(card.codes),sizingReference:initial.cards[card.id]??null,
    feedMix:model.feedMix?.map(v=>({material:materialKeys[v.material],fraction:v.fraction}))??null,
    maintenance:lineMaintenance(card.apparatus.find(a=>a.id===model.equipmentKey)?.type),
  };
  const sizing=sizeTrain(card,record,record.nominalTph);
  return {...record,equipment:sizing.equipment,trainCount:sizing.trainCount,
    installedTph:sizing.installedTph,sizingMethod:sizing.method};
}
export const processes=Object.fromEntries(Object.entries(PROCESS_TYPES).map(([id,model])=>[id,makeProcess(id,model)]));

export function sizeEquipment(processId,primaryTph,options={}) {
  const process=processes[processId];
  if(!process)throw new RangeError('Неизвестный технологический паспорт: '+processId);
  return sizeTrain(cardsById.get(process.cardId),process,primaryTph,options);
}

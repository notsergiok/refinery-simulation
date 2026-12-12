import {substituteFeeds} from './feed-services.mjs';
import {GROUP_TYPES, portMaterials} from './engine.mjs';
import {M, MATERIALS} from './scenario-data.mjs';
import {BUILTIN_BUILD_CLASSES, PROCESS_TYPES} from './process-catalog.mjs';
import {escapeText} from './inspector-notes.mjs';

// Index each buildable receiving service, including operation-specific feeds.
const consumers=new Map();
const append=(type,label,material,role)=>{
  if(!consumers.has(material))consumers.set(material,[]);
  consumers.get(material).push({type,label,role});
  for(const carried of substituteFeeds({type},material)){
    if(!consumers.has(carried))consumers.set(carried,[]);
    consumers.get(carried).push({type,label,role:'Приём как «'+MATERIALS[material]+'»',alternative:true});
  }
};
for(const [type,model] of Object.entries(PROCESS_TYPES)){
  for(const [material] of model.inputs){
    const component=model.feedMix?.find(part=>part.material===material);
    const role=component?Math.round(component.fraction*100)+' % шихты':
      material===model.primaryMaterial?'Основное сырьё':'Компонент подачи';
    append(type,model.label,material,role);
  }
}
for(const [type,category] of Object.entries(BUILTIN_BUILD_CLASSES)){
  const spec=GROUP_TYPES[type], accepted=new Set();
  const service=category.section==='offsite' && spec.units.some(n=>n.recipe || n.process==='sink');
  if(!service && !['primary','secondary','blending'].includes(category.section))continue;
  for(const key of spec.ports?.inputs ?? []){
    const unit=spec.units.find(s=>s.key===key);
    for(const id of spec.externalMedia?.inputs?.[key] ?? unit.inputs)accepted.add(id);
  }
  for(const material of accepted)append(type,spec.label,material,service?'Заводская служба':'Вход установки');
}
const terminalByMaterial=new Map(Object.entries(M).map(([key,id])=>[id,'dispatch:'+key]));

export function processUses(material,originType){
  const choices=new Map();
  for(const c of consumers.get(material)??[])if(c.type!==originType && (!choices.has(c.type)||!c.alternative))choices.set(c.type,c);
  return [...choices.values()];
}
function choiceButton(type,label,role){
  return '<button data-build-process="'+escapeText(type)+'" title="Выбрать для строительства"><span>'+escapeText(label)+'</span><small>'+escapeText(role)+'</small></button>';
}

export function renderProcessUses(group,nodes){
  if(group.qualitative)return '';
  const materials=new Set(nodes.flatMap(n=>portMaterials(n,'outputs')));
  if(!materials.size)return '';
  const rows=[];
  for(const id of materials){
    const choices=processUses(id,group.type);
    const buttons=choices.map(c=>choiceButton(c.type,c.label,c.role));
    const terminal=terminalByMaterial.get(id),spec=GROUP_TYPES[terminal];
    if(spec)buttons.push(choiceButton(terminal,spec.reference,'Сдача за пределы НПЗ'));
    if(buttons.length)rows.push('<details class="recipe"><summary>'+escapeText(MATERIALS[id])+'</summary><div class="apparatus-list">'+buttons.join('')+'</div></details>');
  }
  return rows.length?'<details class="recipe"><summary>Куда направить продукцию</summary><p class="quiet">Выберите получателя для строительства. Действующие установки можно связать автоподключением.</p>'+rows.join('')+'</details>':'';
}

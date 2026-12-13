import {substituteFeeds} from './feed-services.mjs';
import {GROUP_TYPES, effectiveGroupOnline} from './engine.mjs';
import {planProcessRoutes} from './process-routing.mjs';
import {constructionDuties,immediateRoute,newProcesses} from './game-advisor-design.mjs';
import {formatAnnual} from './capacity-units.mjs';
import {MATERIALS} from './scenario-data.mjs';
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

export function processUses(material,originType){
  const choices=new Map();
  for(const c of consumers.get(material)??[])if(c.type!==originType && (!choices.has(c.type)||!c.alternative))choices.set(c.type,c);
  return [...choices.values()];
}

function button(target,label,role){
  return '<button '+target+'><span>'+escapeText(label)+'</span><small>'+escapeText(role)+'</small></button>';
}

export function renderProcessUses(group,nodes,world){
  if(!world||group.qualitative||!effectiveGroupOnline(world,group))return '';
  const outlets=new Set(nodes.filter(n=>n.outputs.length&&n.online!==false&&n.setting>0).map(n=>n.id));
  if(!outlets.size)return '';
  const owners=new Map(world.groups.map(g=>[g.id,g]));
  const byNode=new Map(world.nodes.map(n=>[n.id,n]));
  const byMaterial=new Map();
  function append(m,key,content){
    if(!byMaterial.has(m))byMaterial.set(m,new Map());
    const choices=byMaterial.get(m);
    if(!choices.has(key))choices.set(key,content);
  }
  function recipient(material,to,status){
    const unit=owners.get(to?.groupId);
    if(!unit||to.online===false||!to.setting||!effectiveGroupOnline(world,unit))return;
    append(material,unit.id,button('data-object="'+escapeText(unit.id)+'"',unit.label,status+' · '+unit.id));
  }
  for(const edge of world.edges)if(!edge.groupId&&outlets.has(edge.from)){
    for(const m of edge.materials??[])recipient(m,byNode.get(edge.to),'Подключено');
  }
  const plan=planProcessRoutes(world,group),duties=constructionDuties(world,plan);
  for(const route of plan.routes)if(outlets.has(route.from.id)&&immediateRoute(duties,route))
    recipient(route.material,route.to,'Можно подключить');
  for(const proposal of newProcesses(world,group,duties)){
    const {type,capacityTph}=proposal.action;
    const target='data-build-process="'+escapeText(type)+'" data-capacity-tph="'+capacityTph+'" title="'+escapeText(proposal.reason)+'"';
    const extra=proposal.missing?' · нужны дополнительные поставки':'';
    append(proposal.sourceMaterial,type,button(target,proposal.title,'Построить · '+formatAnnual(capacityTph)+extra));
  }
  const rows=[...byMaterial].map(([m,choices])=>'<details class="recipe"><summary>'+escapeText(MATERIALS[m])+
    '</summary><div class="apparatus-list">'+[...choices.values()].join('')+'</div></details>');
  return rows.length?'<details class="recipe"><summary>Куда направить продукцию</summary><p class="quiet">Откройте получателя на площадке или выберите новый процесс. Условия подачи приведены в рекомендациях.</p>'+rows.join('')+'</details>':'';
}

import {GROUP_TYPES,resizeCrudeIntake} from './engine.mjs';
import {sizingOptions} from './game-sizing.mjs';
import {M} from './scenario-data.mjs';
import {bindCapacityFields,formatAnnual,nameplateYear} from './capacity-units.mjs';

export function crudeSources(world) {
  return world.nodes.filter(n=>n.process==='source' && n.outputs[0]===M.crude);
}

export function prepareDesign(world) {
  world.engineeringMode=true;
  // Replace only the old catalogue's default captions. An assay name can
  // also be a deliberate part of the project-specific line identifier.
  const legacyUnits=new Set(['Трубопровод Urals · коммерческий учёт','Резервуар Urals А','Резервуар Urals Б']);
  for(const group of world.groups) {
    if(!['source','import:crude','dispatch:crude','header:crude','avt','elouAt','at'].includes(group.type))continue;
    const template=GROUP_TYPES[group.type];
    if(!template)continue;
    if(group.label==='Приём Urals и сырьевой парк'||group.label===template.label.replace('Нефть сырая','Нефть Urals'))
      group.label=template.label;
    if(group.reference?.includes('Urals TBP'))group.reference=template.reference;
    for(const node of world.nodes)if(node.groupId===group.id && legacyUnits.has(node.label)) {
      node.label=template.units.find(u=>u.key===node.key)?.label??node.label;
    }
  }
  return world;
}

export function intakeForm(group,nodes) {
  const meter=nodes.find(n=>n.process==='source' && n.outputs[0]===M.crude);
  if(!meter||!sizingOptions(group?.type??meter.type))return '';
  return '<form class="intake-form" id="intake-form" data-meter="'+meter.id+'"><h3>Мощность приёма нефти</h3><div>'+
    '<label>Мощность, ттг<input id="intake-year" inputmode="decimal" autocomplete="off" required></label>'+
    '<label class="daily-field">Подача, т/сут<input id="intake-day" inputmode="decimal" autocomplete="off" required></label></div>'+
    '<small role="status" hidden></small><small>ттг — тыс. тонн в год. По проекту · '+nameplateYear+'. Непрерывная работа за 360 суток · 8 640 ч. Фактический приём зависит от свободных ёмкостей и отбора нефти.</small>'+
    '<button class="action">Применить мощность</button></form>';
}

export function bindIntake(panel,world,group,change,select) {
  const form=panel.querySelector('#intake-form');
  if(!form)return;
  const id=group?.id??form.dataset.meter;
  const sources=crudeSources(world);
  const meter=sources.find(n=>n.id===form.dataset.meter);
  if(sources.length>1){
    const label=document.createElement('label'),picker=document.createElement('select');
    label.textContent='Узел приёма';
    for(const n of sources)picker.add(new Option((n.groupId??n.id)+' · '+formatAnnual(n.nominalRate*n.setting*3600),n.groupId??n.id));
    picker.value=id;
    picker.onchange=()=>select(picker.value);
    label.append(picker);
    form.querySelector('h3').after(label);
  }
  const status=form.querySelector('[role="status"]');
  let capacity;
  const setCapacity=bindCapacityFields(form.querySelector('#intake-day'),form.querySelector('#intake-year'),(tph,error)=>{
    capacity=tph;
    status.textContent=error;status.hidden=!error;
    form.querySelector('button').disabled=!!error;
  });
  setCapacity(meter.nominalRate*meter.setting*3600,sizingOptions(group?.type??meter.type));
  form.onsubmit=event=>{
    event.preventDefault();
    if(capacity!==null)change(()=>resizeCrudeIntake(world,id,capacity));
  };
}

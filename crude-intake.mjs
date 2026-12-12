import {GROUP_TYPES,resizeCrudeIntake} from './engine.mjs';
import {sizingOptions} from './game-sizing.mjs';
import {M,OPERATING_HOURS} from './scenario-data.mjs';

const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});
const nameplateHours=OPERATING_HOURS;
const byYear=nameplateHours/1e6;

export function crudeSources(world) {
  return world.nodes.filter(n=>n.process==='source' && n.outputs[0]===M.crude);
}

export function prepareDesign(world) {
  world.engineeringMode=true;
  // Upgrade captions of existing sites, preserving the selected feed assay.
  for(const group of world.groups) {
    if(!['source','import:crude','dispatch:crude','header:crude','avt','elouAt','at'].includes(group.type))continue;
    const template=GROUP_TYPES[group.type];
    if(!template)continue;
    if(group.label.includes('Urals'))group.label=template.label;
    group.reference=template.reference;
    for(const node of world.nodes)if(node.groupId===group.id && node.label.includes('Urals')) {
      node.label=template.units.find(u=>u.key===node.key)?.label??node.label;
    }
  }
  return world;
}

export function intakeForm(group,nodes) {
  const meter=nodes.find(n=>n.process==='source' && n.outputs[0]===M.crude);
  if(!meter||!sizingOptions(group?.type??meter.type))return '';
  const q=meter.nominalRate*meter.setting*3600;
  const field=(id,label,value,factor)=>'<label>'+label+'<input id="'+id+'" type="number" min="'+.001*factor+
    '" max="'+1e6*factor+'" step="any" required value="'+Number(value.toPrecision(10))+'"></label>';
  return '<form class="intake-form" id="intake-form" data-meter="'+meter.id+'"><h3>Мощность приёма нефти</h3><div>'+
    field('intake-tph','т/ч',q,1)+field('intake-mt','млн т/год',q*byYear,byYear)+'</div>'+
    '<small>Проектный год · '+number.format(nameplateHours)+' ч. Непрерывная работа за 360 суток · 8 640 ч. Фактический приём зависит от свободных ёмкостей и отбора нефти.</small>'+
    '<button class="action">Применить мощность</button></form>';
}

export function bindIntake(panel,world,group,change,select) {
  const form=panel.querySelector('#intake-form');
  if(!form)return;
  const id=group?.id??form.dataset.meter;
  const sources=crudeSources(world);
  if(sources.length>1){
    const label=document.createElement('label'),picker=document.createElement('select');
    label.textContent='Узел приёма';
    for(const n of sources)picker.add(new Option((n.groupId??n.id)+' · '+number.format(n.nominalRate*n.setting*3600)+' т/ч',n.groupId??n.id));
    picker.value=id;
    picker.onchange=()=>select(picker.value);
    label.append(picker);
    form.querySelector('h3').after(label);
  }
  const hourly=form.querySelector('#intake-tph'),annual=form.querySelector('#intake-mt');
  function convert(from,to,factor){
    to.value=Number.isFinite(from.valueAsNumber)?Number((from.valueAsNumber*factor).toPrecision(12)):'';
  }
  hourly.oninput=()=>convert(hourly,annual,byYear);
  annual.oninput=()=>convert(annual,hourly,1/byYear);
  form.onsubmit=event=>{
    event.preventDefault();
    change(()=>resizeCrudeIntake(world,id,hourly.valueAsNumber));
  };
}

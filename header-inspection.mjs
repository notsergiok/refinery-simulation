import {displayNumber} from './display-number.mjs';
import { inspectHeader } from './plant-headers.mjs';
import { MATERIALS } from './scenario-data.mjs';
import { escapeText } from './inspector-notes.mjs';
const number=displayNumber({maximumFractionDigits:3});
export function headerPanel(group){
  if(!group.type?.startsWith('header:'))return '';
  return '<section class="model-section"><h3>Коллектор</h3><div id="header-meters"></div><div id="header-branches"></div></section>';
}
export function bindHeader(panel,world,group,onPriority){
  if(!group||!panel.querySelector('#header-branches'))return;
  const state=inspectHeader(world,group.id);
  if(!state)return;
  const rows=(side,lines)=>lines.length?'<h4>'+side+'</h4>'+lines.map(l=>'<label class="header-branch"><span>'+escapeText(l.label)+' · '+escapeText(l.id)+'</span>'+
    '<select data-header-priority="'+escapeText(l.id)+'" aria-label="Приоритет '+escapeText(l.label)+'">'+
    '<option value="normal">Основной</option><option value="surplus" '+(l.priority==='surplus'?'selected':'')+'>Вторая очередь</option></select></label>').join(''):'';
  const holder=panel.querySelector('#header-branches');
  holder.innerHTML=rows('Подводящие ветви',state.inputs)+rows('Отводящие ветви',state.outputs);
  holder.onchange=e=>{if(e.target.dataset.headerPriority)onPriority(e.target.dataset.headerPriority,e.target.value);};
}
export function headerReadout(world,group){
  const s=inspectHeader(world,group.id);
  if(!s)return '';
  const row=(name,value)=>'<div class="kv"><span>'+escapeText(name)+'</span><strong>'+escapeText(value)+'</strong></div>';
  const branch=l=>row(l.id+' · '+l.label,number.format(l.rateTph)+' т/ч');
  return row(MATERIALS[s.material],number.format(s.stockTonnes)+' / '+number.format(s.capacityTonnes)+' т')+
    row('Подача / отбор',number.format(s.inletTph)+' / '+number.format(s.outletTph)+' т/ч')+
    (s.quality?row('Сера в коллекторе',number.format(s.quality.sulfurWtPct*10000)+' мг/кг'):'')+
    [...s.inputs,...s.outputs].map(branch).join('');
}

import { sizingOptions,quoteProcessSize,installedProcessSize } from './game-sizing.mjs';
import { escapeText } from './inspector-notes.mjs';
import { bindCapacityFields,formatAnnual,formatCapacity,formatDaily,nameplateYear } from './capacity-units.mjs';
const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const money=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0});
const fmt=q=>number.format(q);
function equipmentTable(quote){
  const rows=quote.equipment.map(e=>{
    const d=e.dimension??{};
    const details=[e.role];
    if(d.diameterM)details.push('Ø '+fmt(d.diameterM)+' м');
    if(d.heightM)details.push('H '+fmt(d.heightM)+' м');
    if(d.volumeM3)details.push(fmt(d.volumeM3)+' м³');
    if(d.ratedVolumeFlowM3h)details.push(fmt(d.ratedVolumeFlowM3h)+' м³/ч');
    return '<tr><th scope="row">'+escapeText(e.label)+'<small>'+escapeText(details.filter(Boolean).join(' · '))+'</small></th><td>'+fmt(e.count)+'</td><td>'+
      (Number.isFinite(e.capacityPerUnitTph)?formatDaily(e.capacityPerUnitTph)+'<br><small>'+formatAnnual(e.capacityPerUnitTph)+'</small>':'—')+'</td></tr>';
  });
  return '<div class="equipment-scroll"><table class="equipment-ratings"><thead><tr><th>Оборудование</th><th>шт.</th><th>На аппарат</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
}
export function equipmentPassport(group){
  const q=installedProcessSize(group);
  if(!q)return '';
  return '<details class="recipe size-passport"><summary>Мощность и комплектация · '+formatCapacity(q.capacityTph)+'</summary>'+
    '<p class="quiet">'+escapeText(q.basisLabel)+' · '+nameplateYear+'<br>По проекту · '+formatCapacity(q.capacityTph)+
    '<br>Установлено · '+formatCapacity(q.installedTph)+'</p>'+
    equipmentTable(q)+'</details>';
}
export function configureSizeDialog(dialog,openDialog,changed){
  const day=dialog.querySelector('#capacity-value'),year=dialog.querySelector('#capacity-year'),
    preset=dialog.querySelector('#capacity-preset'),summary=dialog.querySelector('#capacity-summary'),
    preview=dialog.querySelector('#capacity-equipment'),confirm=dialog.querySelector('#capacity-confirm');
  let type,quote,available=0;
  const setCapacity=bindCapacityFields(day,year,(tph,error)=>{
    preset.value=[...preset.options].some(o=>o.value===String(tph))?String(tph):'custom';
    try{
      if(error)throw new RangeError(error);
      quote=quoteProcessSize(type,tph);
      const affordable=quote.cost<=available;
      summary.textContent='Установлено · '+formatCapacity(quote.installedTph)+
        '. Строительство · '+money.format(quote.cost)+' ₽'+(affordable?'':' · средств недостаточно');
      preview.innerHTML=equipmentTable(quote);
      confirm.disabled=!affordable;
    }catch(error){quote=null;summary.textContent=error.message;preview.replaceChildren();confirm.disabled=true;}
  });
  preset.addEventListener('change',()=>{
    if(preset.value==='custom'){day.focus();day.select();return;}
    setCapacity(Number(preset.value));
  });
  dialog.addEventListener('close',()=>{if(dialog.returnValue==='apply'&&quote&&!confirm.disabled)changed(type,quote.capacityTph);});
  return (selected,current,cash,label)=>{
    type=selected;available=cash;
    const options=sizingOptions(selected);
    if(!options)return;
    dialog.querySelector('#capacity-title').textContent=label;
    dialog.querySelector('#capacity-basis').textContent=options.basisLabel+' · '+nameplateYear;
    preset.replaceChildren(...options.presets.map(q=>new Option(formatCapacity(q),String(q))),new Option('Своя мощность','custom'));
    setCapacity(current??options.defaultTph,options);dialog.returnValue='cancel';openDialog(dialog);
  };
}

import { sizingOptions,quoteProcessSize,installedProcessSize } from './game-sizing.mjs';
import { escapeText } from './inspector-notes.mjs';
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
      (Number.isFinite(e.capacityPerUnitTph)?fmt(e.capacityPerUnitTph):'—')+'</td></tr>';
  });
  return '<div class="equipment-scroll"><table class="equipment-ratings"><thead><tr><th>Оборудование</th><th>шт.</th><th>т/ч на аппарат</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
}
export function equipmentPassport(group){
  const q=installedProcessSize(group);
  if(!q)return '';
  return '<details class="recipe size-passport"><summary>Мощность и комплектация · '+fmt(q.capacityTph)+' т/ч</summary>'+
    '<p class="quiet">'+escapeText(q.basisLabel)+' · '+fmt(q.capacityTph)+' т/ч по проекту · '+fmt(q.installedTph)+' т/ч установлено</p>'+
    equipmentTable(q)+'</details>';
}
export function configureSizeDialog(dialog,openDialog,changed){
  const custom=dialog.querySelector('#capacity-value'),preset=dialog.querySelector('#capacity-preset'),summary=dialog.querySelector('#capacity-summary'),
    preview=dialog.querySelector('#capacity-equipment'),confirm=dialog.querySelector('#capacity-confirm');
  let type,quote,available=0;
  function show(){
    preset.value=[...preset.options].some(o=>o.value===String(custom.valueAsNumber))?String(custom.valueAsNumber):'custom';
    try{
      quote=quoteProcessSize(type,custom.valueAsNumber);
      const affordable=quote.cost<=available;
      summary.textContent='Установлено '+fmt(quote.installedTph)+' т/ч · '+fmt(quote.capacityTph*8000/1e6)+
        ' млн т за 8 000 ч · строительство '+money.format(quote.cost)+' ₽'+(affordable?'':' · средств недостаточно');
      preview.innerHTML=equipmentTable(quote);
      confirm.disabled=!affordable;
    }catch(error){quote=null;summary.textContent=error.message;preview.replaceChildren();confirm.disabled=true;}
  }
  custom.addEventListener('input',show);
  preset.addEventListener('change',()=>{
    if(preset.value==='custom'){custom.focus();custom.select();return;}
    custom.value=preset.value;show();
  });
  dialog.addEventListener('close',()=>{if(dialog.returnValue==='apply'&&quote&&!confirm.disabled)changed(type,quote.capacityTph);});
  return (selected,current,cash,label)=>{
    type=selected;available=cash;
    const options=sizingOptions(selected);
    if(!options)return;
    dialog.querySelector('#capacity-title').textContent=label;
    dialog.querySelector('#capacity-basis').textContent=options.basisLabel+' · '+fmt(options.minTph)+'–'+fmt(options.maxTph)+' т/ч';
    preset.replaceChildren(...options.presets.map(q=>new Option(fmt(q)+' т/ч',String(q))),new Option('Свой расход','custom'));
    custom.min=options.minTph;custom.max=options.maxTph;custom.value=current??options.defaultTph;
    show();dialog.returnValue='cancel';openDialog(dialog);
  };
}

import {displayNumber} from './display-number.mjs';
import {constructionQuote,formatUsdMillion} from './construction.mjs';
import { sizingOptions,quoteProcessSize,installedProcessSize } from './game-sizing.mjs';
import { escapeText } from './inspector-notes.mjs';
import { bindCapacityFields,formatAnnual,capacityMarkup,nameplateYear } from './capacity-units.mjs';
const number=displayNumber({maximumFractionDigits:2});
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
      (Number.isFinite(e.capacityPerUnitTph)?capacityMarkup(e.capacityPerUnitTph):'—')+'</td></tr>';
  });
  return '<div class="equipment-scroll"><table class="equipment-ratings"><thead><tr><th>Оборудование</th><th>шт.</th><th>На аппарат</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
}
export function equipmentPassport(group,members=[]){
  const q=installedProcessSize(group);
  if(!q)return '';
  // Saved equipment retains its original geometry. Quote like-for-like
  // replacement at the saved nameplate, using the current cost catalogue.
  const estimate=constructionQuote(group.type,q.capacityTph,'SIM',members.find(n=>n.recipe?.train)?.recipe);
  return '<details class="recipe size-passport"><summary>Мощность и комплектация · '+capacityMarkup(q.capacityTph)+'</summary>'+
    '<p class="quiet">'+escapeText(q.basisLabel)+' · '+nameplateYear+'<br>По проекту · '+capacityMarkup(q.capacityTph)+
    '<br>Установлено · '+capacityMarkup(q.installedTph)+'</p>'+
    (estimate?'<p class="quiet">Строительство в ценах 2026 года · '+formatUsdMillion(estimate.usdMillion,{unit:true})+'</p>':'')+
    equipmentTable(q)+'</details>';
}
export function configureSizeDialog(dialog,openDialog,changed){
  const day=dialog.querySelector('#capacity-value'),year=dialog.querySelector('#capacity-year'),
    preset=dialog.querySelector('#capacity-preset'),summary=dialog.querySelector('#capacity-summary'),
    preview=dialog.querySelector('#capacity-equipment'),confirm=dialog.querySelector('#capacity-confirm');
  let type,quote,world,available=0;
  const setCapacity=bindCapacityFields(day,year,(tph,error)=>{
    preset.value=[...preset.options].some(o=>o.value===String(tph))?String(tph):'custom';
    try{
      if(error)throw new RangeError(error);
      quote=quoteProcessSize(type,tph,world);
      const affordable=quote.cost<=available;
      summary.innerHTML='Установлено · '+capacityMarkup(quote.installedTph)+
        '<br>Строительство · '+formatUsdMillion(quote.usdMillion,{unit:true})+
        (affordable?'':' · средств недостаточно');
      preview.innerHTML=equipmentTable(quote);
      confirm.disabled=!affordable;
    }catch(error){quote=null;summary.textContent=error.message;preview.replaceChildren();confirm.disabled=true;}
  });
  preset.addEventListener('change',()=>{
    if(preset.value==='custom'){year.focus();year.select();return;}
    setCapacity(Number(preset.value));
  });
  dialog.addEventListener('close',()=>{if(dialog.returnValue==='apply'&&quote&&!confirm.disabled)changed(type,quote.capacityTph);});
  return (selected,current,cash,label,site)=>{
    type=selected;available=cash;world=site;
    const options=sizingOptions(selected);
    if(!options)return;
    dialog.querySelector('#capacity-title').textContent=label;
    dialog.querySelector('#capacity-basis').textContent=options.basisLabel+' · '+nameplateYear+'. Мощность в ттг (тыс. тонн в год).';
    preset.replaceChildren(...options.presets.map(q=>new Option(formatAnnual(q),String(q))),new Option('Своя мощность','custom'));
    setCapacity(current??options.defaultTph,options);dialog.returnValue='cancel';openDialog(dialog);
  };
}

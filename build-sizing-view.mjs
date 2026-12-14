import {horizons} from './annual-study.mjs';
import {displayNumber} from './display-number.mjs';
import {constructionQuote,formatUsdMillion} from './construction.mjs';
import { sizingOptions,quoteProcessSize,installedProcessSize } from './game-sizing.mjs';
import { escapeText } from './inspector-notes.mjs';
import { ratedProduct,plantCapacityMarkup } from './gas-capacity.mjs';
import { bindCapacityFields,formatAnnual,capacityMarkup,nameplateYear,formatHydrogenFlow } from './capacity-units.mjs';
const number=displayNumber({maximumFractionDigits:2});
const fmt=q=>number.format(q);
function equipmentTable(quote,product){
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
  return '<div class="equipment-scroll"><table class="equipment-ratings"><thead><tr><th>Оборудование</th><th>шт.</th><th>'+(product?'Сырьё на аппарат':'На аппарат')+'</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
}
export function equipmentPassport(group,members=[]){
  const q=installedProcessSize(group);
  if(!q)return '';
  // Saved equipment retains its original geometry. Quote like-for-like
  // replacement at the saved nameplate, using the current cost catalogue.
  const estimate=constructionQuote(group.type,q.capacityTph,'SIM',members.find(n=>n.recipe?.train)?.recipe);
  const product=ratedProduct(group.type);
  return '<details class="recipe size-passport"><summary>Мощность и комплектация · '+plantCapacityMarkup(group.type,q.capacityTph)+'</summary>'+
    (product?'<p class="quiet">Проектный выпуск · '+plantCapacityMarkup(group.type,q.capacityTph)+
      (product.material==='hydrogen'?' · '+formatHydrogenFlow(q.capacityTph*product.yieldPerT):'')+'</p>':'')+
    '<p class="quiet">'+escapeText(q.basisLabel)+' · '+nameplateYear+'<br>По проекту · '+capacityMarkup(q.capacityTph)+
    '<br>Установлено · '+capacityMarkup(q.installedTph)+'</p>'+
    (estimate?'<p class="quiet">Строительство в ценах 2026 года · '+formatUsdMillion(estimate.usdMillion,{unit:true})+'</p>':'')+
    equipmentTable(q,product)+'</details>';
}
export function configureSizeDialog(dialog,openDialog,changed){
  const day=dialog.querySelector('#capacity-value'),year=dialog.querySelector('#capacity-year'),
    preset=dialog.querySelector('#capacity-preset'),summary=dialog.querySelector('#capacity-summary'),
    preview=dialog.querySelector('#capacity-equipment'),confirm=dialog.querySelector('#capacity-confirm');
  const volume=dialog.querySelector('#capacity-volume'),feed=dialog.querySelector('#capacity-feed'),
    note=dialog.querySelector('#capacity-note');
  let type,quote,world,available=0,product,apply;
  const setCapacity=bindCapacityFields(day,year,(tph,error)=>{
    const selected=[...preset.options].find(o=>o.value!=='custom'&&Math.abs(Number(o.value)-tph)<1e-10);
    preset.value=selected?.value??'custom';
    try{
      if(error)throw new RangeError(error);
      quote=quoteProcessSize(type,tph,world);
      const affordable=quote.cost<=available;
      summary.innerHTML=(product?'Проектный выпуск · '+plantCapacityMarkup(type,tph)+
        '<br>За '+horizons.year+' суток при полной загрузке · '+fmt(tph*product.yieldPerT*24*horizons.year)+' т'+
        '<br>Типоразмер по сырью · ':'Установлено · ')+capacityMarkup(quote.installedTph)+
        '<br>Строительство · '+formatUsdMillion(quote.usdMillion,{unit:true})+
        (affordable?'':' · средств недостаточно');
      preview.innerHTML=equipmentTable(quote,product);
      confirm.disabled=!affordable;
    }catch(error){quote=null;summary.textContent=error.message;preview.replaceChildren();confirm.disabled=true;}
  },{volume,feed});
  preset.addEventListener('change',()=>{
    if(preset.value==='custom'){year.focus();year.select();return;}
    setCapacity(Number(preset.value));
  });
  dialog.addEventListener('close',()=>{
    if(dialog.returnValue==='apply'&&quote&&!confirm.disabled)apply(type,quote.capacityTph);
  });
  return (selected,current,cash,label,site,callback=changed,action='Применить')=>{
    type=selected;available=cash;world=site;
    const options=sizingOptions(selected);
    if(!options)return;
    product=ratedProduct(type);apply=callback;
    const hydrogen=product?.material==='hydrogen';
    confirm.textContent=action;
    dialog.querySelector('#capacity-title').textContent=label;
    dialog.querySelector('#capacity-preset-label').textContent=product?'Типовой выпуск · '+product.label:'Типовая мощность';
    dialog.querySelector('#capacity-year-label').textContent=product?'Выпуск, ттг':'Мощность, ттг';
    dialog.querySelector('#capacity-day-label').textContent=product?'Выпуск, т/сут':'Подача, т/сут';
    volume.parentElement.hidden=!hydrogen;
    feed.parentElement.hidden=!product;
    note.hidden=!product;
    if(product){
      dialog.querySelector('#capacity-feed-label').textContent=product.feed+', ттг';
      note.textContent=(hydrogen?'Объём чистого H₂ при 0 °C и 101 325 Па. ':'')+
        'Поля связаны. Фактический выпуск зависит от подачи сырья и отбора продукта.';
    }
    dialog.querySelector('#capacity-basis').textContent=(product?'По выпуску '+(hydrogen?'водорода':'элементарной серы'):options.basisLabel)+
      ' · '+nameplateYear+'. Единица ттг — тыс. тонн в год.';
    preset.replaceChildren(...options.presets.map(q=>new Option(formatAnnual(q*(product?.yieldPerT??1)),String(q))),new Option('Своя мощность','custom'));
    setCapacity(current??options.defaultTph,{...options,product});dialog.returnValue='cancel';openDialog(dialog);dialog.scrollTop=0;
  };
}

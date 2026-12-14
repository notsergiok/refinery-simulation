import {displayNumber} from './display-number.mjs';
import {crudeAssays,crudeCatalog} from './model/assays.mjs';
import {crudeRegister} from './model/crude-register.mjs';
import {makeStream,densityProfile} from './model/quality.mjs';
import {escapeText as esc} from './inspector-notes.mjs';

const number=displayNumber({maximumFractionDigits:2});
const significant=displayNumber({maximumSignificantDigits:4});
const value=n=>Number.isFinite(n)?number.format(n):'—';
const samples=Object.entries(crudeCatalog).filter(([,q])=>q.measured).sort((a,b)=>a[1].label.localeCompare(b[1].label));
const scenarios=Object.entries(crudeCatalog).filter(([,q])=>!q.measured);
const bins=['< 100','100–180','180–240','240–360','360–540','≥ 540'];
const colors=['#54eaff','#52ecc0','#b4e676','#ffca67','#fb957f','#b69bff'];
const optional=[['tan','TAN, мг KOH/г'],['viscosity40C','Вязкость при 40 °C, мм²/с'],['pourPointC','Застывание, °C'],
  ['nitrogenPpm','Азот, мг/кг'],['nickelPpm','Никель, мг/кг'],['vanadiumPpm','Ванадий, мг/кг'],
  ['waxWtPct','Парафины, %'],['asphaltenesWtPct','Асфальтены, %'],['carbonResidueWtPct','Коксуемость, %']];
function strip(q){
  return '<div class="tbp-strip" aria-hidden="true">'+q.tbpFractions.map((f,i)=>
    '<span style="background:'+colors[i]+';width:'+(100*f)+'%"></span>').join('')+'</div>';
}
export function cutTable(q){
  if(!q.tbpFractions)return '';
  const density=densityProfile(q);
  return strip(q)+'<table class="tbp-table" aria-label="Фракционный состав по температуре кипения"><thead><tr>'+
    '<th>TBP, °C</th><th>Мас. %</th><th>кг/м³</th><th>S, мг/кг</th></tr></thead><tbody>'+
    bins.map((label,i)=>'<tr><td><i style="background:'+colors[i]+'"></i>'+esc(label)+'</td><td>'+value(100*q.tbpFractions[i])+
      '</td><td>'+(q.tbpFractions[i]?value(density[i]):'—')+'</td><td>'+(q.tbpFractions[i]&&q.tbpSulfurWtPct?
        significant.format(q.tbpSulfurWtPct[i]*10000):'—')+'</td></tr>').join('')+'</tbody></table>';
}
export function assaySelector(name,q){
  const selected=Object.hasOwn(crudeCatalog,name)?name:'custom';
  const options=rows=>rows.map(([id,a])=>'<option value="'+esc(id)+'" '+(id===selected?'selected':'')+'>'+esc(a.label)+'</option>').join('');
  return '<label class="model-field" for="feed-assay">Нефть на входе<select id="feed-assay">'+
    '<optgroup label="Опубликованные анализы">'+options(samples)+'</optgroup><optgroup label="Сценарии">'+options(scenarios)+
    '</optgroup>'+options([['custom',{label:'Свой анализ'}]])+'</select></label>'+
    '<button type="button" id="browse-crudes">Библиотека нефти · '+samples.length+' анализов</button>'+
    '<div class="feed-summary"><span>'+value(q.densityKgM3)+' кг/м³</span><span>Сера '+value(q.sulfurWtPct)+' %</span></div>'+cutTable(q);
}

const link=(url,title)=>/^https:\/\//i.test(url)?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(title)+'</a>':esc(title);
function preview(id,record){
  const registry=record?'<div class="mr-entry"><b>'+esc(record.label)+'</b> · '+esc(record.origin)+' · MR Crude Input<br>'+
    value(record.apiGravity)+' °API · S '+value(record.sulfurWtPct)+' % · TAN '+value(record.tan)+' мг KOH/г</div>':'';
  if(!id)return registry+'<h3>Нет разгонки</h3><p>Для расчёта выходов нужны массовые доли шести фракций. Если есть паспорт поставщика, внесите данные через «Свой анализ».</p>';
  const a=crudeCatalog[id],q=makeStream('crude',1,crudeAssays[id]);
  const parameters=[['Плотность при 15 °C, кг/м³',q.densityKgM3],['Сера, мас. %',q.sulfurWtPct],['Плотность, °API',a.apiGravity],
    ...optional.map(([key,label])=>[label,a[key]])].filter(([,n])=>Number.isFinite(n));
  return registry+(record?'<p>Ниже приведена опубликованная проба того же сорта. При выборе применятся её показатели.</p>':'')+
    '<h3>'+esc(a.label)+'</h3><p>'+esc(a.origin)+' · '+esc(a.method)+'</p><div class="assay-parameters">'+
    parameters.map(([title,n])=>'<span>'+title+'<b>'+significant.format(n)+'</b></span>').join('')+'</div>'+
    cutTable(q)+'<p>'+esc(a.notes)+'</p><p>'+link(a.source,a.reference)+(a.qualitySource?' · '+link(a.qualitySource,'Свойства и сера'):'')+'</p>';
}

export function browseCrudes(dialog,active,openDialog,choose){
  dialog.innerHTML='<h2 id="assay-title">Библиотека нефти</h2>'+
    '<p>Разгонка определяет выход фракций. Их плотность и содержание серы переходят в следующие процессы и влияют на потребность в водороде. Остальные показатели даны для справки.</p>'+
    '<div class="assay-browser"><section><select id="assay-list" aria-label="Источник данных"><option value="samples">Анализы · '+samples.length+'</option>'+
    '<option value="register">Реестр MR · '+crudeRegister.length+'</option></select>'+
    '<input type="search" id="assay-search" placeholder="Сорт или страна" aria-label="Поиск нефти" autocomplete="off">'+
    '<div id="assay-hits" aria-label="Результаты поиска"></div></section><article id="assay-preview" aria-live="polite"></article></div>'+
    '<form method="dialog"><button value="cancel">Закрыть</button><button id="use-assay" class="action" value="apply">Выбрать для поставки</button></form>';
  const find=selector=>dialog.querySelector(selector);
  const list=find('#assay-list'),search=find('#assay-search'),results=find('#assay-hits'),confirm=find('#use-assay');
  let selected=active;
  function render(){
    const reg=list.value==='register',query=search.value.toLowerCase().trim();
    const rows=(reg?crudeRegister.map(r=>[r.assayId,r]):samples).filter(([,r])=>
      (r.label+' '+r.origin).toLowerCase().includes(query));
    results.innerHTML=rows.map(([id,r],i)=>'<button type="button" data-sample="'+i+'"><b>'+esc(r.label)+'</b><small>'+
      esc(r.origin)+' · '+(id?value(r.apiGravity)+' °API':'без разгонки')+'</small></button>').join('')||'<p>Совпадений нет</p>';
    function show(i){
      const row=rows[i];
      selected=row?.[0]??null;
      confirm.disabled=!selected;
      const article=find('#assay-preview');
      article.innerHTML=row?preview(selected,reg?row[1]:null):'';
      article.scrollTop=0;
      results.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
      const hit=results.querySelector('[data-sample="'+i+'"]');
      if(hit){
        hit.setAttribute('aria-pressed','true');
        if(hit.offsetTop<results.scrollTop||hit.offsetTop+hit.offsetHeight>results.scrollTop+results.clientHeight)
          results.scrollTop=hit.offsetTop;
      }
    }
    results.onclick=e=>{const b=e.target.closest('button');if(b)show(Number(b.dataset.sample));};
    show(Math.max(0,rows.findIndex(([id])=>id&&id===selected)));
  }
  list.onchange=render;search.oninput=render;
  dialog.returnValue='cancel';
  dialog.addEventListener('close',()=>{
    if(dialog.returnValue==='apply'&&selected)choose(selected);
    dialog.replaceChildren();
  },{once:true});
  openDialog(dialog);render();
}

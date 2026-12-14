import {displayNumber} from './display-number.mjs';
import {renderCapital} from './capital-view.mjs';
// A draft belongs to one editable design. Changing tabs and receiving a completed
// forecast must not erase a pending edit or apply it to another project.
import {normalizePrices,priceRows,repriceReport} from './project-prices.mjs';
import {periodReport} from './game-ledger.mjs';
import {investmentBaseYear,investmentMacro} from './investment.mjs';
import {commodityBenchmarks} from './model/commodity-benchmarks.mjs';
import {escapeText as esc} from './inspector-notes.mjs';

const states=new WeakMap();
const kinds={all:'Все',buy:'Закупки',sell:'Продажи',utility:'Энергия',discount:'Скидки'};
const directions={buy:'Закупка',sell:'Продажа',utility:'Тариф',discount:'Скидка'};
const rates=displayNumber({maximumFractionDigits:6});
const number=displayNumber({minimumFractionDigits:2,maximumFractionDigits:2});
const whole=displayNumber({maximumFractionDigits:0});
const sign=n=>n>0?'+':'';
const percent=n=>sign(n)+number.format(n)+' %';
const money=n=>{
  const a=Math.abs(n);
  if(a>=1e9)return number.format(n/1e9)+' млрд ₽';
  if(a>=1e6)return number.format(n/1e6)+' млн ₽';
  return rates.format(Math.round(n*100)/100)+' ₽';
};
const tidy=s=>s.trim().toLowerCase().replace(/ё/g,'е').replace(/₂/g,'2');
const rawNumber=n=>String(n).replace('.',',');
function rawInput(r,saved,edits){
  if(edits.has(r.id)&&edits.get(r.id)!==null)return edits.get(r.id);
  if(!edits.has(r.id)&&Object.hasOwn(saved,r.id))return rawNumber(saved[r.id]);
  return r.mixed?'':rawNumber(r.base);
}
function parse(raw,row){
  const v=raw.trim();
  if(!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d+)?$/.test(v))return null;
  const n=Number(v.replace(/\s/g,'').replace(',','.'));
  return Number.isFinite(n)&&n>=row.min&&n<=row.max?n:null;
}

function annualVolumes(report){
  const totals={};
  if(!report)return totals;
  for(const {material,sold,received} of report.materials){
    totals['sell:'+material]=sold;
    totals['buy:'+material]=received;
  }
  for(const sale of report.sales){
    const id='discount:'+sale.marketId;
    totals[id]=(totals[id]??0)+sale.tonnes;
  }
  for(const k of ['electricity','fuel','cooling'])totals['utility:'+k]=(report.energy?.[k+'KWh']??0)/1000;
  return totals;
}
function annualAmounts(report){
  const result={};
  for(const r of report?.materials??[])if(r.received>0)result['buy:'+r.material]=-r.purchaseRubles;
  for(const r of report?.sales??[]){
    const key='sell:'+r.material;
    result[key]=(result[key]??0)+r.revenue;
  }
  return result;
}
function volume(row,totals){
  const q=totals[row.id]??totals[row.kind+':'+row.material];
  if(!(q>0))return '—';
  return (q>=1?whole:rates).format(q)+(row.kind==='utility'?' МВт·ч':' т');
}

function impact(result,changed,approx){
  const max=Math.max(1,result.revenue,result.purchases,result.operating);
  const metrics=[['Выручка','revenue','var(--good)'],['Закупки','purchases','var(--accent)'],['Эксплуатация','operating','var(--violet)']];
  return '<div class="pr-output"><strong id="price-result" class="'+(result.operatingResult<0?'pr-loss':'')+'">'+
    money(result.operatingResult)+'</strong>'+(changed?'<span id="price-effect" class="'+(result.delta<0?'pr-loss':'pr-up')+
    '">'+sign(result.delta)+money(result.delta)+'</span>':'')+'</div>'+
    metrics.map(([label,key,color])=>'<div class="pr-bar-label">'+label+'<b>'+money(result[key])+'</b></div>'+
      '<div class="pr-bar"><i style="width:'+Math.max(0,100*result[key]/max)+'%;background:'+color+'"></i></div>').join('')+
    '<p>'+(changed?'Изменение к текущему плану при тех же объёмах и качестве.':'По балансу НПЗ за 360 суток.')+
    (approx?' Режим не стабилизировался, оценка приближённая.':'')+'</p>';
}

const series=[
  ['brent','Brent','$/барр.','#ffb46c'],
  ['diesel','ДТ','$/галлон','#45e1f0'],
  ['gasoline','Бензин','$/галлон','#af97ff']
];
const base=investmentMacro.find(r=>r.year===investmentBaseYear);
const years=investmentMacro.filter(r=>r.year>=investmentBaseYear);
function chart(year){
  const chosen=years.find(r=>r.year===year);
  const x=r=>31+(r.year-base.year)*275/(years.at(-1).year-base.year);
  const y=index=>10+(170-index)*82/100;
  const index=(r,k)=>r[k]*100/base[k];
  const traces=series.map(([k,,,color])=>'<polyline points="'+years.map(r=>x(r)+','+y(index(r,k))).join(' ')+
    '" fill="none" stroke="'+color+'" stroke-width="1.8"/><circle cx="'+x(chosen)+'" cy="'+y(index(chosen,k))+'" r="3" fill="'+color+'"/>');
  return '<svg viewBox="0 0 318 116" role="img" aria-label="Индексы цен EIA относительно '+base.year+' года">'+
    [70,100,130,160].map(i=>'<path d="M31 '+y(i)+'H306" stroke="'+(i===100?'#486382':'#253752')+'" stroke-dasharray="3 3"/>'+
      '<text x="24" y="'+(y(i)+3)+'" text-anchor="end">'+i+'</text>').join('')+
    [2026,2032,2038,2044,2050].map(i=>'<text x="'+x({year:i})+'" y="110" text-anchor="middle">'+i+'</text>').join('')+
    '<path d="M'+x(chosen)+' 8V96" stroke="#8a9cb6"/>'+traces.join('')+'</svg>'+
    series.map(([k,label,unit,color])=>'<div class="pr-series"><span><i style="background:'+color+'"></i>'+label+
      '</span><b>'+number.format(chosen[k])+' '+unit+'</b><b>'+percent(index(chosen,k)-100)+'</b></div>').join('')+
    '<div class="pr-economy">'+[['ВВП США','gdpGrowth'],['Инфляция','inflation'],['UST 10 лет','treasury']].map(([label,key])=>
      '<div>'+label+'<b>'+number.format(chosen[key])+' %</b></div>').join('')+'</div>';
}
function sidebar(){
  return '<section class="pr-card"><h3>Операционный результат</h3><div id="price-impact"></div></section>'+
    '<section class="pr-card" id="capital-panel"></section>'+
    '<section class="pr-card"><div class="pr-outlook"><h3>Прогноз EIA</h3>'+
      '<select aria-label="Год прогноза EIA" id="price-year">'+years.map(r=>'<option>'+r.year+'</option>').join('')+'</select></div>'+
      '<p>Индексы цен · 2026 = 100</p><div id="price-chart"></div>'+
      '<p>Цены в долларах 2025 года. Для топлива указан опт США за американский галлон. ВВП и CPI-U отражают годовое изменение. Выбор года меняет только график и показатели.</p>'+
      '<p><a href="https://www.eia.gov/outlooks/aeo/tables_ref.php" target="_blank" rel="noopener noreferrer">EIA · AEO 2026</a> · 08.04.2026 · Counterfactual Baseline</p></section>'+
    '<details class="pr-card"><summary>Рыночные ориентиры · USD</summary>'+
      '<p>Исторические котировки для сравнения. В проект не переносятся.</p>'+
      commodityBenchmarks.map(q=>'<div class="pr-benchmark"><a href="'+esc(q.url)+'" target="_blank" rel="noopener noreferrer">'+
        esc(q.name)+'</a><b>'+rates.format(q.price)+(q.high?'–'+rates.format(q.high):'')+' $/'+esc(q.unit)+'</b>'+
        '<small>'+esc([q.source,q.period,q.basis].join(' · '))+'</small></div>').join('')+'</details>';
}
function content(){
  return `<div class="pr-page">
    <header class="pr-title">
      <div><h2>Макропараметры</h2><p>Расчётные цены проекта на границе НПЗ. Базовые значения заданы в модели.</p></div>
      <button id="price-investment" title="Открыть инвестиционный сценарий с применёнными ценами">Инвестиции <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M3 13L13 3M4 3h9v9" stroke="currentColor" fill="none" stroke-width="1.5"/></svg></button>
    </header>
    <div class="pr-panes">
      <section class="pr-editor">
        <div class="pr-controls">
          <div class="pr-categories" aria-label="Категории цен" role="group">
            ${Object.entries(kinds).map(([id,label])=>'<button data-price-kind="'+id+'">'+label+'</button>').join('')}
          </div>
          <div class="pr-filters">
            <label><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12 12l5 5"/></svg>
              <input type="search" id="price-search" aria-label="Найти материал или тариф" placeholder="Найти материал или тариф"></label>
            <select id="price-scope" aria-label="Отбор цен"><option value="all">Весь каталог</option>
              <option value="active">На площадке</option><option value="changed">Изменённые</option></select>
          </div>
          <p id="price-hint" hidden></p>
        </div>
        <div class="pr-scroll">
          <table aria-label="Цены и тарифы проекта">
            <thead><tr><th scope="col" id="price-count">Позиция</th><th scope="col" class="pr-volume">За год</th>
            <th scope="col" class="pr-base">База</th><th scope="col" class="pr-value">Цена проекта</th>
            <th scope="col" id="price-column" class="pr-effect"></th><th scope="col" aria-label="Сброс" class="pr-reset"></th></tr></thead>
            <tbody></tbody>
          </table>
          <p id="price-empty" hidden>Совпадений нет. <button>Сбросить фильтры</button></p>
        </div>
        <footer class="pr-actions">
          <div><span id="price-status" role="status"></span><button id="price-errors" hidden>Показать</button></div>
          <button id="price-reset">К базовым</button><button id="price-cancel">Отменить</button>
          <button id="price-apply" class="action">Применить</button>
        </footer>
      </section>
      <aside class="pr-analysis">${sidebar()}</aside>
    </div>
  </div>`;
}

function rowHTML(row,raw,qty){
  const id=esc(row.id),name=esc(row.label),direction=directions[row.kind];
  const base=row.mixed?'По договорам':rates.format(row.base);
  const terms=row.mixed?'<small class="pr-contracts">'+esc(row.note)+'</small>':'';
  return '<tr data-price-row="'+id+'" data-kind="'+row.kind+'">'+
    '<th scope="row"><div title="'+esc(row.note)+'">'+name+'</div><small><span>'+direction+'</span>'+
      (row.active?' · На площадке':'')+'<i> · База '+base+'</i></small>'+
      terms+'<small class="pr-problem" hidden>От '+rates.format(row.min)+' до '+rates.format(row.max)+'</small></th>'+
    '<td class="pr-volume">'+qty+'</td><td class="pr-base">'+base+'</td>'+
    '<td class="pr-value"><label><input data-price="'+id+'" aria-label="'+direction+' · '+name+', '+row.unit+
      '" placeholder="'+(row.mixed?'Разные':'')+'" inputmode="decimal" type="text" autocomplete="off" spellcheck="false" value="'+esc(raw)+'"><span>'+row.unit+'</span></label></td>'+
    '<td class="pr-effect">—</td><td class="pr-reset"><button data-reset-price="'+id+'" aria-label="Базовая цена · '+name+
      '" title="Вернуть базовое значение"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4v5h5M3 9a7 7 0 1 1 1 5"/></svg></button></td></tr>';
}

export function renderPrices(host,world,forecast,{onApply,onInvestment,onCapital}){
  let state=states.get(world);
  if(!state){
    state={kind:'all',scope:'all',query:'',year:2035,edits:new Map(),scroll:0,sideScroll:0};
    states.set(world,state);
  }
  const selected=document.activeElement;
  const restore=host.contains(selected)?selected.dataset.price||selected.id:null;
  const caret=restore&&selected.tagName==='INPUT'?selected.selectionStart:null;
  const saved=normalizePrices(world.prices);
  const report=forecast?periodReport(forecast,'year',0):null;
  const totals=annualVolumes(report),amounts=annualAmounts(report);
  const amountFor=r=>amounts[r.kind+':'+r.material]??0;
  const rows=priceRows(world,report).sort((a,b)=>Number(b.active)-Number(a.active)||
    (a.kind===b.kind?Math.abs(amountFor(b))-Math.abs(amountFor(a)):0));
  const items=new Map(rows.map(row=>[row.id,row]));
  const draft={...saved},errors=new Set(),fields=new Map();
  const searchTerms=new Map(rows.map(r=>[r.id,tidy([r.id,r.label,r.unit,r.note,directions[r.kind]].join(' '))]));
  host.innerHTML=content();
  renderCapital(host.querySelector('#capital-panel'),world,onCapital);
  const find=selector=>host.querySelector(selector);
  const el=id=>find('#price-'+id);
  const table=find('tbody'),viewport=find('.pr-scroll'),sidebar=find('.pr-analysis');
  const scope=el('scope'),search=el('search'),status=el('status'),apply=el('apply');
  const tabs=Array.from(host.querySelectorAll('[data-price-kind]'));
  table.innerHTML=rows.map(r=>rowHTML(r,rawInput(r,saved,state.edits),volume(r,totals))).join('');
  for(const tr of table.rows){
    fields.set(tr.dataset.priceRow,{tr,input:tr.querySelector('input'),reset:tr.querySelector('button'),
      effect:tr.querySelector('.pr-effect'),problem:tr.querySelector('.pr-problem')});
  }
  function stage(r){
    const {input,tr,reset,problem}=fields.get(r.id);
    let value=saved[r.id];
    if(state.edits.has(r.id)){
      const raw=state.edits.get(r.id);
      value=raw===null?undefined:parse(raw,r);
      // With mixed contracts the lowest rate is a valid single purchase
      // offer. Only an explicit reset may restore the separate contracts.
      if(!r.mixed&&value===r.base)value=undefined;
      if(value===saved[r.id])state.edits.delete(r.id);
    }
    if(value===null)errors.add(r.id);else errors.delete(r.id);
    if(value==null)delete draft[r.id];else draft[r.id]=value;
    tr.classList.toggle('pr-edited',state.edits.has(r.id));
    tr.classList.toggle('pr-custom',value!=null);
    problem.hidden=value!==null;
    reset.disabled=value===undefined;
    input.setAttribute('aria-invalid',String(value===null));
  }
  function edit(id,raw){
    const row=items.get(id);
    state.edits.set(id,raw);
    stage(row);
    refresh();
  }
  function refresh(){
    const dirty=state.edits.size>0;
    apply.disabled=errors.size>0||!dirty;
    el('cancel').disabled=!dirty;
    el('reset').disabled=!Object.keys(draft).length&&!errors.size;
    el('errors').hidden=!errors.size;
    el('investment').disabled=dirty;
    el('investment').title=dirty?'Сначала примените или отмените изменения цен':'Открыть инвестиционный сценарий с применёнными ценами';
    status.classList.toggle('pr-loss',errors.size>0);
    status.textContent=errors.size?'Проверьте значения · '+errors.size:dirty?
      'Не применено · '+state.edits.size:Object.keys(draft).length?'Свои цены · '+Object.keys(draft).length:'Базовые цены';
    const preview=el('impact');
    let result;
    if(errors.size)preview.textContent='Для сравнения исправьте отмеченные значения.';
    else if(!report)preview.textContent='Ожидаем завершения годового расчёта…';
    else{
      try{
        result=repriceReport(world,report,draft);
        preview.innerHTML=impact(result,dirty,forecast.forecastApproximation);
      }catch(error){
        preview.textContent=error.message;
        apply.disabled=true;
      }
    }
    el('column').textContent=dirty?'Эффект за год':'По балансу';
    el('column').title=dirty?'Изменение операционного результата по каждой статье':'По поступлениям и продажам с учётом скидок за качество';
    for(const [id,{effect}] of fields){
      const delta=result?.byId[id]??0;
      const amount=dirty?delta:amountFor(items.get(id));
      const label=Math.abs(amount)<.005?'—':dirty?sign(delta)+money(delta):money(amount);
      if(effect.textContent!==label){
        effect.textContent=label;
        effect.classList.toggle('pr-loss',delta<0);
        effect.classList.toggle('pr-up',delta>0);
      }
    }
  }
  function filter(){
    scope.value=state.scope;
    search.value=state.query;
    const query=tidy(state.query).split(/\s+/);
    const kind=state.kind;
    for(const button of tabs)button.setAttribute('aria-pressed',String(kind===button.dataset.priceKind));
    const hint=el('hint');
    hint.textContent=kind==='utility'?'Затраты меняются на разницу с базовым тарифом, минимум — 0 ₽. Для электролиза 6.07 учитывается полная стоимость электроэнергии. Вода, пар и топливо из внешних поставок — в закупках.':
      kind==='discount'?'Скидка от цены продажи применяется к соответствующим отгрузкам по анализу качества партии.':'';
    hint.hidden=!hint.textContent;
    let count=0;
    for(const r of rows){
      const tr=fields.get(r.id).tr;
      tr.hidden=!(kind==='all'||kind===r.kind)||state.scope==='active'&&!r.active||
        state.scope==='changed'&&!state.edits.has(r.id)&&!Object.hasOwn(draft,r.id)||
        !query.every(term=>searchTerms.get(r.id).includes(term));
      if(!tr.hidden)count++;
    }
    el('count').textContent='Позиция · '+count;
    el('empty').hidden=count!==0;
    viewport.scrollTop=state.scroll=0;
  }
  function clearFilter(){
    state.kind=state.scope='all';
    state.query='';
    filter();
  }
  function reset(allBase){
    state.edits.clear();
    for(const row of rows){
      if(allBase)state.edits.set(row.id,null);
      fields.get(row.id).input.value=rawInput(row,saved,state.edits);
      stage(row);
    }
    filter();
    refresh();
  }
  const oldScroll=state.scroll;
  for(const row of rows)stage(row);
  filter();
  refresh();
  viewport.onscroll=()=>{state.scroll=viewport.scrollTop;};
  sidebar.onscroll=()=>{state.sideScroll=sidebar.scrollTop;};
  viewport.scrollTop=oldScroll;
  sidebar.scrollTop=state.sideScroll;
  search.oninput=()=>{state.query=search.value;filter();};
  scope.onchange=()=>{state.scope=scope.value;filter();};
  for(const button of tabs)button.onclick=()=>{state.kind=button.dataset.priceKind;filter();};
  find('#price-empty button').onclick=clearFilter;
  el('errors').onclick=()=>{
    clearFilter();
    fields.get(errors.values().next().value).input.focus();
  };
  table.oninput=e=>edit(e.target.dataset.price,e.target.value);
  table.onclick=e=>{
    const button=e.target.closest('button');
    if(!button)return;
    const id=button.dataset.resetPrice,input=fields.get(id).input;
    edit(id,null);
    input.value=rawInput(items.get(id),saved,state.edits);
  };
  table.onkeydown=e=>{
    const id=e.target.dataset.price;
    if(!id)return;
    if(e.key==='Escape'){
      state.edits.delete(id);
      const row=items.get(id);
      e.target.value=rawInput(row,saved,state.edits);
      stage(row);
      refresh();
    }else if(e.key==='Enter'){
      e.preventDefault();
      let next=e.target.closest('tr').nextElementSibling;
      while(next?.hidden)next=next.nextElementSibling;
      if(next){
        const input=next.querySelector('input');
        input.focus();
        input.select();
      }
      else apply.focus();
    }
  };
  el('reset').onclick=()=>reset(true);
  el('cancel').onclick=()=>reset(false);
  apply.onclick=()=>{
    try{
      onApply(normalizePrices(draft));
    }catch(error){
      status.textContent=error.message;
      status.classList.add('pr-loss');
    }
  };
  el('investment').onclick=onInvestment;
  const chooseYear=year=>{
    state.year=year;
    el('year').value=String(year);
    el('chart').innerHTML=chart(year);
  };
  chooseYear(state.year);
  el('year').onchange=e=>chooseYear(Number(e.target.value));
  el('chart').onclick=e=>{
    const box=e.target.closest('svg')?.getBoundingClientRect();
    if(!box)return;
    const x=((e.clientX-box.left)*318/box.width-31)/275;
    chooseYear(years[Math.round(Math.min(1,Math.max(0,x))*(years.length-1))].year);
  };
  if(restore){
    const target=fields.get(restore)?.input??document.getElementById(restore);
    target?.focus({preventScroll:true});
    if(caret!=null)target?.setSelectionRange(caret,caret);
  }
}

import {limitLabel,outsideLimit} from './display-number.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {assessSpecification,productStandards} from './model/product-standards.mjs';
import {commodityBenchmarks,gasoilFuture} from './model/commodity-benchmarks.mjs';

const statuses={within:'В пределах',outside:'Отклонение',missing:'Нет данных',invalid:'Ошибка ввода'};
const results={outside:'Есть отклонения',unknown:'Нет измерений',partial:'Нужны дополнительные анализы',
  screened:'Выбранные критерии выполнены',invalid:'Проверьте значения'};
const operators={min:'≥',max:'≤',lt:'<',gt:'>'};
const names=Object.keys(M);

function samplesFor(report){
  const samples=[];
  for(const s of report.sales??[]){
    const month=s.monthIndex==null?'':' · мес. '+(s.monthIndex%12+1);
    samples.push({id:['sale',s.terminalId,s.marketId,s.material,s.monthIndex].join('-'),material:s.material,
      label:s.channel+' · '+s.terminal+month,quality:s.quality,price:s.unitPrice,mass:s.tonnes});
  }
  for(const tank of report.tanks??[])if(tank.stockT>=1e-12)samples.push({id:'tank-'+tank.id+'-'+tank.material,
    material:tank.material,label:'Резервуар · '+tank.label+' · '+tank.id,quality:tank.quality,mass:tank.stockT});
  for(const m of report.materials){
    for(const [kind,label,mass] of [['output','Вывод',(m.outgoing??0)+(m.sold??0)+(m.offsite??0)],
      ['closing','Запас на конец',m.closing],['input','Поступление',(m.incoming??0)+(m.received??0)]]){
      if(mass>=1e-12)samples.push({id:kind+'-'+m.material,material:m.material,label,quality:m[kind+'Quality']??(kind==='closing'?m.quality:null),mass});
    }
  }
  return samples;
}

export function attachProductStandards(parent,{el,select,options,table,replaceRows,unit,pct}){
  function link(title,url){
    const a=el('a',title+' ↗');a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;
  }
  function note(text){
    const p=el('p',text);p.className='period-note';return p;
  }
  const controls=el('div');controls.className='period-selectors stream-selectors spec-selectors';
  const [gradeLabel,grade]=select('Спецификация','standard',[]);
  const [sampleLabel,sample]=select('Проба','sample',[]);
  controls.append(gradeLabel,sampleLabel);
  const source=note(),summary=note();summary.setAttribute('aria-live','polite');
  parent.append(controls,source,summary);
  const body=table(parent,'standard-checks','Проверка отдельных показателей',['Показатель','Требование','Проба','Результат']);
  const help=note('Сравнение по отдельным показателям. Средняя проба не подтверждает соответствие каждой партии. В пустых полях можно проверить лабораторные значения. Они не меняют отгрузки и выручку.');
  const prices=el('details');prices.className='spec-prices';
  prices.append(el('summary','Рыночные ориентиры · USD'),note('Исторические примеры для разных регионов, сортов и базисов поставки. Выручка в балансе рассчитана по сценарным ценам в ₽/т на границе НПЗ.'));
  const quotes=table(prices,'benchmarks','Индикативные цены',['Продукт','Базис','Период','USD за единицу','Источник']);
  replaceRows(quotes,commodityBenchmarks.map(b=>({cells:[b.name,b.basis,b.period,
    (b.high?pct(b.price)+'–'+pct(b.high):pct(b.price))+' / '+b.unit,link(b.source,b.url)]})));
  const ice=gasoilFuture;
  const contract=note(link(ice.name,ice.url));
  contract.append(' · физическая поставка в регионе Амстердам — Роттердам — Антверпен. ДТ до '+ice.maxSulfurMgKg+
    ' мг/кг серы. Лот '+ice.tonneLot+' т, объём '+unit(ice.deliveryVolumeM3,'м³')+' при '+ice.density15KgM3+
    ' кг/м³ и 15 °C. Шаг цены '+unit(ice.tickUsdPerTonne,'USD/т')+'.');
  prices.append(contract);parent.append(help,prices);

  let report=null,samples=[],lab={},current=null,context='',rendered='';
  function showChecks(){
    if(!current)return;
    const result=assessSpecification(grade.value,current.quality,lab);
    const count=result.rows.filter(row=>row.manual).length;
    summary.dataset.result=result.status;
    summary.textContent=results[result.status]+' · заполнено '+result.measured+' из '+result.total+
      (count?' · вручную '+count:'')+(grade.value==='api-I'?' · для группы I достаточно одного из двух условий «или»':'');
    for(const [i,row] of result.rows.entries()){
      const tr=body.rows[i];
      tr.dataset.result=row.status;
      tr.cells[3].textContent=statuses[row.status];
    }
  }
  function draw(reset=false){
    if(!report||!parent.open)return;
    const spec=productStandards.find(s=>s.id===grade.value);
    const matches=samples.filter(s=>spec.materials.includes(names[s.material]));
    options(sample,[...matches.map(s=>[s.id,MATERIALS[s.material]+' · '+s.label]),['manual','Ввести собственную пробу']]);
    if(reset)sample.selectedIndex=0;
    const next=matches.find(s=>s.id===sample.value)??{id:'manual'};
    if(next.id!==current?.id||reset)lab={};
    current=next;
    const key=JSON.stringify([spec.id,next.id,next.quality]);
    source.replaceChildren(link(spec.standard,spec.url));
    if(next.mass)source.append(' · '+unit(next.mass,'т'));
    if(Number.isFinite(next.price))source.append(' · '+unit(next.price,'₽/т по сценарию'));
    if(!reset&&rendered===key)return;
    rendered=key;
    const {rows}=assessSpecification(spec.id,current.quality,lab);
    replaceRows(body,rows.map(row=>{
      let value=row.status==='outside'?outsideLimit(row.value,row.limits,pct):pct(row.value);
      if(row.manual||row.status==='missing'||row.status==='invalid'&&row.key in lab){
        const input=el('input');input.type='text';input.inputMode='decimal';input.placeholder='—';input.autocomplete='off';
        input.setAttribute('aria-label',row.label);input.dataset.testValue=row.key;
        input.value=lab[row.key]==null?'':String(lab[row.key]).replace('.',',');value=input;
      }
      const rule=Object.entries(row.limits).map(([op,v])=>operators[op]+' '+limitLabel(v)).join(' … ');
      return {attrs:{criterion:row.key},cells:[row.label,(row.alternative?'или ':'')+rule,value,'']};
    }));
    showChecks();
  }
  function refresh(){
    if(!report||!parent.open)return;
    samples=samplesFor(report);
    const used=new Set(samples.map(s=>names[s.material]));
    const active=s=>s.materials.some(key=>used.has(key));
    const ordered=[...productStandards].sort((a,b)=>Number(active(b))-Number(active(a)));
    options(grade,ordered.map(s=>[s.id,s.name+' · '+s.standard+(active(s)?' · есть пробы':'')]));
    if(!grade.value)grade.selectedIndex=0;
    draw(!current);
  }
  body.addEventListener('input',e=>{
    const key=e.target.dataset.testValue;
    if(!key)return;
    const raw=e.target.value.trim().replace(',','.');
    if(raw==='')delete lab[key];
    else lab[key]=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)?Number(raw):NaN;
    showChecks();
  });
  grade.onchange=()=>draw();
  sample.onchange=()=>draw();
  parent.addEventListener('toggle',refresh);
  return (nextReport,scope)=>{
    if(context!==scope){current=null;context=scope;grade.selectedIndex=-1;}
    report=nextReport;refresh();
  };
}

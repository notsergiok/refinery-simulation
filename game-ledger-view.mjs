import {MATERIALS} from './scenario-data.mjs';
import {ledgerPeriods,periodReport} from './game-ledger.mjs';

const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const assay=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});
const unit=(v,u='')=>Number.isFinite(v)?number.format(Math.abs(v)<1e-8?0:v)+(u?' '+u:''):'—';
const pct=v=>Number.isFinite(v)?assay.format(v):'—';
function el(tag,txt){const n=document.createElement(tag);if(txt!=null)n.textContent=txt;return n;}
function monthName(i){return 'Год '+(Math.floor(i/12)+1)+' · месяц '+(i%12+1);}
const gradeName={'standard':'Автомобильное качество','off-spec':'Промышленное качество',component:'Компонент',offsite:'Передача',unclassified:'Без класса'};
function periodName(kind,i){return kind==='month'?monthName(i):'Год '+(i+1);}
function mkSelect(name,id,pairs){
  const label=el('label',name),select=el('select');select.setAttribute('data-ledger-'+id,'');select.setAttribute('aria-label',name);
  for(const [v,t] of pairs)select.append(new Option(t,v));label.append(select);return [label,select];
}
function details(label,open=false){const box=el('details');box.open=open;box.append(el('summary',label));return box;}
function table(parent,key,title,headers){
  const wrap=el('div');wrap.className='period-table';wrap.tabIndex=0;wrap.setAttribute('aria-label',title);
  const t=el('table');t.setAttribute('data-ledger-'+key,'');t.setAttribute('aria-label',title);
  const head=t.createTHead().insertRow();
  for(const title of headers){const th=el('th',title);th.scope='col';head.append(th);}
  const body=t.createTBody();wrap.append(t);parent.append(wrap);return body;
}
function replaceRows(body,rows,emptyText){
  const frag=document.createDocumentFragment(),head=body.parentElement.tHead.rows[0].cells;
  for(const data of rows){
    const tr=el('tr');Object.assign(tr.dataset,data.attrs??{});
    if(data.tip)tr.title=data.tip;
    for(const [i,t] of data.cells.entries()){
      const cell=el(i===0?'th':'td',t);
      if(!i)cell.scope='row';else cell.dataset.label=head[i].textContent;tr.append(cell);
    }
    frag.append(tr);
  }
  if(!rows.length&&emptyText){
    const tr=el('tr'),td=el('td',emptyText);td.colSpan=body.parentElement.tHead.rows[0].cells.length;tr.append(td);frag.append(tr);
  }
  body.replaceChildren(frag);
}
function metrics(parent){
  const list=el('dl');list.className='period-kpis';parent.append(list);
  return data=>{
    const frag=document.createDocumentFragment();
    for(const [label,value] of data){const item=el('div');item.append(el('dt',label),el('dd',value));frag.append(item);}
    list.replaceChildren(frag);
  };
}
const css=`
.working-ledger{min-width:0;margin:16px 0;padding:16px;border:1px solid var(--line);border-radius:9px;background:var(--panel);color:var(--body)}
.working-ledger h3{margin:0;font-size:18px}.period-toolbar,.period-selectors{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.period-toolbar{justify-content:space-between}.period-selectors label{display:flex;gap:6px;align-items:center;color:var(--muted);font-size:12px}.period-selectors select{max-width:100%;padding:5px 26px 5px 8px}
.working-ledger .period-status{margin:7px 0 11px;font-size:12px;color:var(--muted)}
.period-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;margin:0 0 14px}
.period-kpis>div{border:1px solid var(--line-soft);border-radius:5px;padding:8px 10px}.period-kpis dt{font-size:11px;color:var(--muted)}.period-kpis dd{margin:3px 0 0;color:var(--text);font:600 14px var(--mono);font-variant-numeric:tabular-nums}
.working-ledger details{border-top:1px solid var(--line-soft);padding:7px 0}.working-ledger summary{cursor:pointer;color:var(--body);font-size:13px;font-weight:600}.working-ledger .period-note{margin:7px 0;color:var(--muted);font-size:11px}
.period-table{overflow:auto;max-height:22rem;margin-top:8px}.period-table table{border-collapse:separate;border-spacing:0;width:100%;font-size:12px;font-variant-numeric:tabular-nums}
.period-table th,.period-table td{padding:5px 8px;border-bottom:1px solid var(--line-soft);text-align:right;white-space:nowrap;font-weight:400}.period-table th:first-child{text-align:left}
.period-table thead th{position:sticky;top:0;z-index:1;background:var(--field);color:var(--muted);font-size:11px;font-weight:600}
.period-table tbody th{color:var(--body)}.period-table tbody td{font-family:var(--mono)}
.period-table [data-ledger-sales] tbody th,.period-table [data-ledger-sales] tbody td:nth-child(2){min-width:105px;max-width:210px;white-space:normal;text-align:left;overflow-wrap:anywhere}
.period-table [data-ledger-sales] tbody td:nth-child(2){font-family:inherit;color:var(--muted)}
@media(max-width:600px){
.period-table:has([data-ledger-sales]){max-height:28rem}
.period-table [data-ledger-sales],.period-table [data-ledger-sales] tbody{display:block}
.period-table [data-ledger-sales] thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.period-table [data-ledger-sales] tbody tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px 8px;padding:12px 0;border-bottom:1px solid var(--line-soft)}
.period-table [data-ledger-sales] tbody th,.period-table [data-ledger-sales] tbody td{padding:0;border:0;text-align:left;min-width:0;max-width:none;white-space:normal}
.period-table [data-ledger-sales] tbody th,.period-table [data-ledger-sales] tbody td:nth-child(2){grid-column:1/-1}
.period-table [data-ledger-sales] tbody th{font-weight:600}.period-table [data-ledger-sales] tbody td[data-label]:not(:nth-child(2))::before{display:block;content:attr(data-label);font:10px/1.3 sans-serif;color:var(--muted)}
}
@media(max-width:600px){.working-ledger{padding:11px}.period-selectors{gap:7px}.period-selectors label{display:grid;gap:2px}.period-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;
export function renderLedger(container,initialWorld){
  let world=initialWorld,index,follow=true,signature='';
  const panel=el('article');panel.className='working-ledger';const style=el('style',css);panel.append(style);
  const toolbar=el('div');toolbar.className='period-toolbar';toolbar.append(el('h3','Отчёт за период'));
  const selectors=el('div');selectors.className='period-selectors';
  const [basisLabel,basis]=mkSelect('Период','kind',[['month','Месяц'],['year','Год']]);
  const [periodLabel,period]=mkSelect('Интервал','period',[]);
  selectors.append(basisLabel,periodLabel);toolbar.append(selectors);panel.append(toolbar);
  const info=el('p');info.className='period-status';panel.append(info);
  const updateMetrics=metrics(panel);
  const salesBox=details('Отгрузки, качество и рынки',true);
  const saleNote=el('p','Партия объединяет продажи одного сорта одному рынку с одного поста за модельный месяц. Цена и показатели качества усреднены по фактической отгрузке.');saleNote.className='period-note';salesBox.append(saleNote);
  const sales=table(salesBox,'sales','Проданные партии',['Продукт / пост','Рынок','Месяц','Объём, т','Сера, мг/кг','Цетановое','Октановое','Плотность, кг/м³','₽/т','Выручка, ₽']);
  const flowBox=details('Движение материалов и запасы');
  const materialNote=el('p','В начальный и конечный запас входят аппараты и трубопроводы. Выпуск и расход учитывают внутренние превращения.');materialNote.className='period-note';flowBox.append(materialNote);
  const materials=table(flowBox,'materials','Материальный баланс в тоннах',['Среда, т','Начало','Принято','Выпуск','В переработку','Продано','На ОЗХ','Демонтаж','Конец','Невязка']);
  const qualityBox=details('Качество по резервуарам на конец периода');
  const tanks=table(qualityBox,'tanks','Физические резервуары',['Резервуар','Парк','Продукт','Запас, т','Сера, мг/кг','Цетановое','Октановое','Плотность, кг/м³']);
  const stockNote=el('p','Суммарный запас продукта во всех аппаратах и трубопроводах');stockNote.className='period-note';qualityBox.append(stockNote);
  const quality=table(qualityBox,'quality','Качество остатка товарных продуктов',['Продукт','Запас, т','Сера, мг/кг','Цетановое','Октановое','Плотность, кг/м³']);
  const cashBox=details('Доходы, расходы и денежный остаток');
  const cash=table(cashBox,'cash','Денежный баланс',['Статья','Сумма, ₽']);
  const energyBox=details('Энергетический баланс');
  const energy=table(energyBox,'energy','Энергия за период',['Статья','МВт·ч']);
  const energyNote=el('p');energyNote.className='period-note';energyBox.append(energyNote);
  panel.append(salesBox,flowBox,qualityBox,cashBox,energyBox);container.replaceChildren(panel);
  function refresh(next=world){
    if(next!==world){world=next;index=undefined;follow=true;signature='';}
    const kind=basis.value,ids=ledgerPeriods(world,kind),last=ids.at(-1),key=kind+ids.join(',');
    if(follow||!ids.includes(index))index=last;
    if(key!==signature){
      period.replaceChildren(...ids.slice().reverse().map(i=>new Option(periodName(kind,i),String(i))));
      signature=key;
    }
    if(period.value!==String(index))period.value=String(index);
    const r=periodReport(world,kind,index),b=r.balance,e=r.energy,c=r.money;
    info.textContent=(r.partial?'Неполный период':'Полный период')+' · '+unit((r.end-r.start)/86400,'из '+((r.periodEnd-r.periodStart)/86400)+' суток')+
      (r.start>r.periodStart?' · журнал начат с суток '+(Math.floor(r.start/86400)+1):'');
    updateMetrics([['Принято',unit(b.received,'т')],['Продано',unit(b.sold,'т')],['Конечный запас',unit(b.closing,'т')],['Выручка',unit(c.revenue,'₽')]]);
    replaceRows(sales,[...r.sales].sort((a,b)=>b.revenue-a.revenue).map(l=>({attrs:{material:l.material,market:l.marketId,grade:l.grade},
      tip:[gradeName[l.grade],l.reason].filter(Boolean).join(' · '),
      cells:[MATERIALS[l.material]+' · '+l.terminal,l.channel,l.monthIndex%12+1,unit(l.tonnes),pct(l.quality.sulfurMgKg),
        unit(l.quality.cetane),unit(l.quality.ron),unit(l.quality.densityKgM3),unit(l.unitPrice),unit(l.revenue)]})),'За этот период отгрузок не было.');
    replaceRows(materials,r.materials.map(m=>({attrs:{material:m.material},cells:[MATERIALS[m.material],
      ...['opening','received','produced','consumed','sold','offsite','removed','closing','residual'].map(k=>unit(m[k]))]})),
      'За этот период не было запасов и материальных операций.');
    replaceRows(tanks,r.tanks.map(t=>({attrs:{material:t.material,tank:t.id,group:t.groupId??'',key:t.key??''},
      cells:[t.label+' · '+t.id,t.group,MATERIALS[t.material],unit(t.stockT),pct(t.quality.sulfurMgKg),unit(t.quality.cetane),unit(t.quality.ron),
        unit(t.quality.densityKgM3)]})),'Раздельных данных о резервуарах за этот период нет.');
    replaceRows(quality,r.materials.filter(m=>m.closing>0&&m.quality.densityKgM3!=null).map(m=>({attrs:{material:m.material},
      cells:[MATERIALS[m.material],unit(m.closing),pct(m.quality.sulfurMgKg),unit(m.quality.cetane),unit(m.quality.ron),unit(m.quality.densityKgM3)]})),
      'На конец периода учтённого товарного запаса нет.');
    replaceRows(cash,[['На начало периода',c.openingCash],['Выручка',c.revenue],['Закупка сырья и реагентов',-c.purchases],
      ['Эксплуатация',-c.operating],['Операционный результат',c.operatingResult],['Строительство',-c.construction],
      ['Изменение денег',c.netCash],['На конец периода',c.closingCash],['Невязка',c.residual]].map(([l,v])=>({cells:[l,unit(v)]})));
    const erows=[['Потребление электроэнергии',e.electricityKWh],['Выработка электроэнергии',e.generatedKWh],
      ['Чистое потребление электроэнергии',e.netElectricityKWh],['Топливо для внешнего нагрева',e.fuelKWh],['Внешний нагрев',e.heatingKWh],['Охлаждение',e.coolingKWh]];
    if(e.thermalBasisT>0)erows.push(['Энтальпия входов',e.boundaryInputKWh],['Энтальпия выходов',e.boundaryOutputKWh],['Явное топливо процесса',e.explicitFuelKWh],
      ['Эффект реакций',e.reactionKWh],['Вспомогательная работа',e.ancillaryWorkKWh],['Потери и отвод с выхлопом',e.processLossKWh+e.furnaceLossKWh+e.exhaustRejectionKWh],
      ['Рекуперировано внутри установок',e.recoveredKWh],['Невязка теплового баланса',e.residualKWh]);
    replaceRows(energy,erows.map(([l,v])=>({cells:[l,unit(v/1000)]})));
    energyNote.textContent=e.thermalBasisT>0?'Энергия интегрирована по фактически переработанной массе.':'Учитываются статьи энергии, доступные в расчёте для работавших установок.';
  }
  basis.onchange=()=>{follow=true;index=undefined;refresh();};
  period.onchange=()=>{index=Number(period.value);follow=index===ledgerPeriods(world,basis.value).at(-1);refresh();};
  refresh();return {refresh,destroy(){panel.remove();}};
}

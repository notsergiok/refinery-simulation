import {attachStreamTable} from './game-ledger-stream-view.mjs';
import {MATERIALS} from './scenario-data.mjs';
import {ledgerScopes,ledgerPeriods,periodReport} from './game-ledger.mjs';

const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const assay=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});
const small=new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:3});
const unit=(v,u='')=>{
  if(!Number.isFinite(v))return '—';
  const x=Math.abs(v)<1e-8?0:v;
  return (x!==0&&Math.abs(x)<.01?small:number).format(x)+(u?' '+u:'');
};
const pct=v=>Number.isFinite(v)?assay.format(v):'—';
function el(tag,txt){const n=document.createElement(tag);if(txt instanceof Node)n.append(txt);else if(txt!=null)n.textContent=txt;return n;}
function monthName(i){return 'Год '+(Math.floor(i/12)+1)+' · месяц '+(i%12+1);}
const gradeName={'standard':'Автомобильное качество','off-spec':'Промышленное качество',component:'Компонент',offsite:'Передача',unclassified:'Без класса'};
const spans={day:86400,week:7*86400,month:30*86400,year:360*86400};
function periodName(kind,i){
  if(kind==='day')return monthName(Math.floor(i/30))+' · сутки '+(i%30+1);
  if(kind==='week')return 'Неделя '+(i+1)+' · сутки '+(7*i+1)+'–'+(7*i+7);
  return kind==='month'?monthName(i):'Год '+(i+1);
}
function options(control,entries){
  const key=JSON.stringify(entries);
  if(control.dataset.entries===key)return;
  const previous=control.value;
  control.replaceChildren(...entries.map(([value,name])=>new Option(name,String(value))));
  if(entries.some(([value])=>String(value)===previous))control.value=previous;
  control.dataset.entries=key;
}
function clock(t){
  const day=Math.floor(t/86400)+1,min=Math.floor(t%86400/60);
  return 'сутки '+day+', '+String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0');
}
function reportButton(label,action){
  const b=el('button',label);b.type='button';b.setAttribute('data-ledger-'+action,'');return b;
}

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
  const focused=document.activeElement,wasFocused=body.contains(focused)&&focused.dataset.ledgerEndpoint;
  const previousRow=wasFocused?focused.closest('tr')?.dataset:null;
  body.replaceChildren(frag);
  if(wasFocused&&previousRow)for(const button of body.querySelectorAll('[data-ledger-endpoint]')){
    const currentRow=button.closest('tr').dataset;
    if(button.dataset.ledgerEndpoint===wasFocused&&currentRow.line===previousRow.line&&currentRow.direction===previousRow.direction&&currentRow.material===previousRow.material){
      button.focus({preventScroll:true});break;
    }
  }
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
.working-ledger [hidden]{display:none!important}.working-ledger h3{margin:0;font-size:18px}.period-toolbar,.period-selectors{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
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
.ledger-nav,.ledger-scopes,.stream-selectors{display:flex;flex-wrap:wrap;gap:7px;align-items:end}
.ledger-scopes{padding:10px 0;margin-top:8px;border-block:1px solid var(--line-soft)}
.working-ledger select{max-width:100%;min-width:0}
.ledger-scopes label,.stream-selectors label{max-width:100%}
.ledger-scopes select{max-width:min(38ch,100%)}
.working-ledger .period-endpoint{font:inherit;text-align:left;color:var(--accent,var(--body));text-decoration:underline;text-underline-offset:2px;background:none;border:0;padding:0;cursor:pointer}
.working-ledger .ledger-nav button,.ledger-more{padding:5px 8px;font-size:12px}
.working-ledger button:disabled{opacity:.5}.stream-selectors{margin-top:9px}
.period-table [data-ledger-lines] tbody td:nth-child(2),.period-table [data-ledger-lines] tbody td:nth-child(3),.period-table [data-ledger-lines] tbody td:nth-child(4),.period-table [data-ledger-lines] tbody td:nth-child(5){white-space:normal;min-width:12ch;max-width:27ch;text-align:left;font-family:inherit}
.working-ledger .period-status{line-height:1.55}.ledger-more{margin-top:7px}
@media(max-width:600px){.working-ledger .period-toolbar{align-items:flex-start}.working-ledger .period-selectors,.ledger-scopes label{min-width:0;max-width:100%}.ledger-scopes{align-items:start}.ledger-scopes select{width:100%}.period-table{max-width:100%}.working-ledger th[scope=row]{max-width:23ch;white-space:normal}}
`;
export function renderLedger(container,initialWorld){
  let world=initialWorld,index,follow=true,selectedGroup='',selectedProcess='',lastReport=null,lastKey='',lastReadTime=-1;
  let scopes=[],report=null,local=false,contextKey='',scopeStamp='';
  const panel=el('article');panel.className='working-ledger';panel.append(el('style',css));
  const toolbar=el('div');toolbar.className='period-toolbar';toolbar.append(el('h3','Отчёт за период'));
  const selectors=el('div');selectors.className='period-selectors';
  const [basisLabel,basis]=mkSelect('Период','kind',[['day','Сутки'],['week','Неделя'],['month','Месяц'],['year','Год']]);
  basis.value='month';
  const [intervalLabel,interval]=mkSelect('Интервал','period',[]);
  const [yearLabel,yearSelect]=mkSelect('Год интервала','year-filter',[]);
  selectors.append(basisLabel,yearLabel,intervalLabel);
  const nav=el('div');nav.className='ledger-nav';
  const prev=reportButton('←','previous'),next=reportButton('→','next'),latest=reportButton('Текущий','current');
  prev.setAttribute('aria-label','Предыдущий интервал');next.setAttribute('aria-label','Следующий интервал');
  nav.append(prev,next,latest);selectors.append(nav);toolbar.append(selectors);panel.append(toolbar);
  const scopeRow=el('div');scopeRow.className='period-selectors ledger-scopes';
  const [levelLabel,level]=mkSelect('Уровень отчёта','level',[['plant','НПЗ'],['installation','Установка'],['process','Техпроцесс / аппарат']]);
  const [groupLabel,installation]=mkSelect('Установка','installation',[]);
  const [nodeLabel,process]=mkSelect('Техпроцесс / аппарат','process',[]);
  scopeRow.append(levelLabel,groupLabel,nodeLabel);panel.append(scopeRow);
  const info=el('p');info.className='period-status';info.dataset.ledgerStatus='';panel.append(info);
  const archiveNote=el('p','Подробные операции доступны с начала измерений на этой площадке. Более ранние сохранения могут содержать общие отчёты НПЗ только за месяц или год.');archiveNote.className='period-note';
  const archiveHelp=details('О данных архива');archiveHelp.append(archiveNote);
  const content=el('div');panel.append(content,archiveHelp);container.replaceChildren(panel);
  const updateMetrics=metrics(content);
  const flowBox=details('Движение материалов и запасы',true);
  const materialNote=el('p');materialNote.className='period-note';flowBox.append(materialNote);
  const materials=table(flowBox,'materials','Материальный баланс в тоннах',['Среда, т','Начало','Внешний приём','Вход линий','Выпуск','В переработку','Выход линий','Продано','На ОЗХ','Демонтаж','Конец','Невязка']);
  const lineBox=details('Физические потоки, контрагенты и состав');
  const streamTable=attachStreamTable(lineBox,{el,select:mkSelect,table,replaceRows,unit,pct,options,
    openNode(id){
      const target=scopes.find(s=>s.nodeId===id);
      if(!target)return;
      selectedGroup=target.groupId;selectedProcess=target.nodeId;level.value='process';lineBox.open=true;refresh();
      process.focus({preventScroll:true});scopeRow.scrollIntoView({block:'nearest'});
    }});
  const qualityBox=details('Качество запасов и потоков');
  const [qualityLabel,qualityKind]=mkSelect('Источник анализа','quality-basis',[['closing','Конечный запас'],['opening','Начальный запас'],['input','Поступление'],['output','Вывод']]);
  const qualityControls=el('div');qualityControls.className='period-selectors stream-selectors';qualityControls.append(qualityLabel);qualityBox.append(qualityControls);
  const quality=table(qualityBox,'quality','Качество материала',['Материал','Масса, т','Масса с анализом, т','Сера, мг/кг','Плотность, кг/м³','Температура, °C','Давление, бар абс.','Цетановое','Октановое']);
  const tankBox=details('Физические резервуары на конец периода');
  const tanks=table(tankBox,'tanks','Физические резервуары',['Резервуар','Парк','Продукт','Запас, т','Сера, мг/кг','Цетановое','Октановое','Плотность, кг/м³']);
  const salesBox=details('Отгрузки, качество и рынки',true);
  const saleNote=el('p','Цена и анализы партии взвешены по фактической отгрузке одного сорта с одного поста одному рынку.');saleNote.className='period-note';salesBox.append(saleNote);
  const sales=table(salesBox,'sales','Проданные партии',['Продукт / пост','Рынок','Месяц','Объём, т','Сера, мг/кг','Цетановое','Октановое','Плотность, кг/м³','₽/т','Выручка, ₽']);
  const cashBox=details('Доходы, расходы и денежный остаток');
  const cash=table(cashBox,'cash','Денежный баланс',['Статья','Сумма, ₽']);
  const energyBox=details('Энергетический баланс');
  const energy=table(energyBox,'energy','Энергия за период',['Статья','МВт·ч']);
  const energyNote=el('p');energyNote.className='period-note';energyBox.append(energyNote);
  content.append(flowBox,lineBox,qualityBox,tankBox,salesBox,cashBox,energyBox);

  function showScopeControls(){
    const groups=scopes.filter(s=>s.level==='installation'||s.kind==='group');
    const flowStages=scopes.filter(s=>s.level==='process'||s.kind==='process');
    const choice=(s,id)=>[s[id],(id==='nodeId'&&s.stage&&s.stage!==s.label?s.stage+' / ':'')+s.label+' · '+s[id]];
    const choices=groups.map(s=>choice(s,'groupId'));
    if(!selectedGroup && groups.length)selectedGroup=groups[0].groupId;
    if(selectedGroup&&!choices.some(([id])=>id===selectedGroup))choices.push([selectedGroup,selectedGroup+' · вне архива']);
    options(installation,choices);installation.value=selectedGroup;
    const nodes=flowStages.filter(s=>s.groupId===selectedGroup);
    if(!selectedProcess && nodes.length)selectedProcess=nodes[0].nodeId;
    const stages=nodes.map(s=>choice(s,'nodeId'));
    if(selectedProcess&&!stages.some(([id])=>id===selectedProcess))stages.push([selectedProcess,selectedProcess+' · вне архива']);
    options(process,stages);process.value=selectedProcess;
    groupLabel.hidden=level.value==='plant';nodeLabel.hidden=level.value!=='process';
    installation.disabled=!choices.length;process.disabled=!stages.length;
  }
  function updateQuality(){
    if(!report)return;
    const k=qualityKind.value;
    const data=report.materials.map(m=>{
      const q=m[k+'Quality']??(k==='closing'?m.quality:null);
      let mass=m[k];
      if(k==='input')mass=(m.incoming??0)+(m.received??0);
      if(k==='output')mass=(m.outgoing??0)+(m.sold??0)+(m.offsite??0);
      if(!q||!(mass>0)||![q.sulfurMgKg,q.densityKgM3,q.temperatureC,q.pressureBar,q.ron,q.cetane].some(Number.isFinite))return null;
      return {attrs:{material:m.material},cells:[MATERIALS[m.material],unit(mass),unit(q.measuredTonnes),pct(q.sulfurMgKg),unit(q.densityKgM3),unit(q.temperatureC),unit(q.pressureBar),unit(q.cetane),unit(q.ron)]};
    }).filter(Boolean);
    replaceRows(quality,data,'Для выбранных запасов или потоков за этот интервал архивных измерений нет.');
  }
  function updateStreams(reset=false){
    if(report)streamTable.update(report.streams??[],!!report.scopeCoverage&&Array.isArray(report.streams),reset);
  }
  function operatingAccounts(r){
    const c=r.money,e=r.energy;
    if(c){
      replaceRows(cash,[['На начало периода',c.openingCash],['Выручка',c.revenue],['Закупка сырья и реагентов',-c.purchases],
        ['Эксплуатация',-c.operating],['Операционный результат',c.operatingResult],['Строительство',-c.construction],
        ['Изменение денег',c.netCash],['На конец периода',c.closingCash],['Невязка',c.residual]].map(([l,v])=>({cells:[l,unit(v)]})));
    }
    if(!e)return;
    const erows=[['Потребление электроэнергии',e.electricityKWh],['Выработка электроэнергии',e.generatedKWh],
      ['Чистое потребление электроэнергии',e.netElectricityKWh],['Топливо для внешнего нагрева',e.fuelKWh],['Внешний нагрев',e.heatingKWh],['Охлаждение',e.coolingKWh]];
    if(e.thermalBasisT>0)erows.push(['Энтальпия входов',e.boundaryInputKWh],['Энтальпия выходов',e.boundaryOutputKWh],['Явное топливо процесса',e.explicitFuelKWh],
      ['Эффект реакций',e.reactionKWh],['Вспомогательная работа',e.ancillaryWorkKWh],['Потери и отвод с выхлопом',e.processLossKWh+e.furnaceLossKWh+e.exhaustRejectionKWh],
      ['Рекуперировано внутри установок',e.recoveredKWh],['Невязка теплового баланса',e.residualKWh]);
    replaceRows(energy,erows.map(([l,v])=>({cells:[l,unit(v/1000)]})));
    energyNote.textContent=e.thermalBasisT>0?'Энергия интегрирована по фактически переработанной массе.':'Показаны статьи энергии, учтённые для работавших установок.';
  }
  function render(r,reset){
    report=r;
    content.hidden=!r;
    if(!r){
      updateMetrics([]);for(const body of [materials,quality,tanks,sales,energy,cash])body.replaceChildren();
      streamTable.update([],false,true);
      info.textContent='За выбранный интервал фактического архива '+(local?'этого объекта':'НПЗ')+' нет. Выберите другой интервал или уровень отчёта.';
      return;
    }
    const b=r.balance,c=r.money,coverage=r.scopeCoverage;
    const start=local&&coverage?coverage.start:r.start,end=local&&coverage?coverage.end:r.end;
    info.textContent=(r.partial||local&&coverage?.partial?'Неполный период':'Полный период')+' · '+clock(start)+' — '+clock(end)+'.';
    if(!local && coverage && (coverage.start>start||coverage.end<end))info.textContent+=' Архив физических потоков: '+clock(coverage.start)+' — '+clock(coverage.end)+'.';
    if(!coverage&&!local)info.textContent+=' Подробный архив линий за этот интервал отсутствует.';
    updateMetrics(local?[['Поступило в границы',unit((b.received??0)+(b.incoming??0),'т')],['Выведено за границы',unit((b.sold??0)+(b.offsite??0)+(b.removed??0)+(b.outgoing??0),'т')],
      ['Конечный запас',unit(b.closing,'т')],['Невязка',unit(b.residual,'т')]]:
      [['Принято',unit(b.received,'т')],['Продано',unit(b.sold,'т')],['Конечный запас',unit(b.closing,'т')],['Выручка',unit(c?.revenue,'₽')]]);
    materialNote.textContent=local?(level.value==='installation'?'Запас включает аппараты и внутренние линии установки. ':'Запас включает только содержимое выбранного аппарата. ')+'Вход и выход линий учитывают пересечение этой границы.':
      'Запас включает аппараты и трубопроводы. Внутренние перемещения между установками не меняют общий запас НПЗ.';
    replaceRows(materials,r.materials.map(m=>({attrs:{material:m.material},cells:[MATERIALS[m.material],
      ...['opening','received','incoming','produced','consumed','outgoing','sold','offsite','removed','closing','residual'].map(k=>unit(m[k]))]})),
      'За этот период не было запасов и материальных операций.');
    if(reset || lineBox.open)updateStreams(reset);
    updateQuality();
    tankBox.hidden=!Array.isArray(r.tanks);
    const tankRows=r.tanks??[];
    replaceRows(tanks,tankRows.map(t=>({attrs:{material:t.material,tank:t.id,group:t.groupId??'',key:t.key??''},
      cells:[t.label+' · '+t.id,t.group,MATERIALS[t.material],unit(t.stockT),pct(t.quality?.sulfurMgKg),unit(t.quality?.cetane),unit(t.quality?.ron),unit(t.quality?.densityKgM3)]})),
      'За этот интервал записи о физических резервуарах отсутствуют.');
    salesBox.hidden=local&&!r.sales?.length;cashBox.hidden=local||!c;energyBox.hidden=!r.energy;
    replaceRows(sales,[...(r.sales??[])].sort((a,b)=>b.revenue-a.revenue).map(l=>({attrs:{material:l.material,market:l.marketId,grade:l.grade},
      tip:[gradeName[l.grade],l.reason].filter(Boolean).join(' · '),
      cells:[MATERIALS[l.material]+' · '+l.terminal,l.channel,Number.isFinite(l.monthIndex)?l.monthIndex%12+1:'—',unit(l.tonnes),pct(l.quality?.sulfurMgKg),
        unit(l.quality?.cetane),unit(l.quality?.ron),unit(l.quality?.densityKgM3),unit(l.unitPrice),unit(l.revenue)]})),'За этот период зарегистрированных отгрузок не было.');
    operatingAccounts(r);
  }
  function refresh(nextWorld=world){
    if(nextWorld!==world){world=nextWorld;index=undefined;follow=true;selectedGroup='';selectedProcess='';level.value='plant';lastReport=null;scopeStamp='';}
    const kind=basis.value,now=Math.floor(world.time/spans[kind]),known=ledgerPeriods(world,kind);
    if(follow||index==null)index=now;
    const all=new Set(known),yearOf=i=>Math.floor(i*spans[kind]/spans.year);
    let indices=[...new Set([...known,index,now])].sort((a,b)=>b-a);
    const years=[...new Set(indices.map(yearOf))],year=yearOf(index);
    yearLabel.hidden=kind==='year'||years.length<2||indices.length<=120;
    if(!yearLabel.hidden){
      options(yearSelect,years.map(y=>[y,'Год '+(y+1)]));yearSelect.value=String(year);
      indices=indices.filter(i=>yearOf(i)===year);
    }
    options(interval,indices.map(i=>[i,periodName(kind,i)+(all.has(i)?'':' · нет архива')]));
    interval.value=String(index);prev.disabled=index<=0;next.disabled=index>=now;latest.disabled=follow;
    const layout=[world.groups.length,world.nodes.length,world.edges.length,world.nextId].join('.');
    const nextStamp=[kind,index,index===now?layout:'closed',known.includes(index)].join('/');
    if(scopeStamp!==nextStamp){scopes=ledgerScopes(world,kind,index)??[];scopeStamp=nextStamp;}
    showScopeControls();
    local=level.value!=='plant';
    const id=level.value==='process'?'process:'+selectedProcess:local?'group:'+selectedGroup:'plant';
    const key=[kind,index,id,index===now?layout:'closed'].join('/');
    const ctx=[kind,id].join('/'),reset=contextKey!==ctx;
    const available=!local||scopes.some(s=>s.id===id);
    const closed=world.time>=spans[kind]*(index+1);
    const cached=lastReport&&lastKey===key&&(closed&&lastReport.end>=lastReport.periodEnd||lastReadTime===world.time);
    if(cached&&!reset)return;
    const r=known.includes(index)&&available?periodReport(world,kind,index,id):null;
    lastKey=key;lastReport=r;lastReadTime=world.time;contextKey=ctx;render(r,reset);
  }
  let activeKind=basis.value;
  basis.onchange=()=>{
    if(!follow)index=Math.min(Math.floor(world.time/spans[basis.value]),Math.floor(index*spans[activeKind]/spans[basis.value]));
    activeKind=basis.value;refresh();
  };
  yearSelect.onchange=()=>{
    const kind=basis.value,y=Number(yearSelect.value);
    const ids=ledgerPeriods(world,kind).filter(i=>Math.floor(i*spans[kind]/spans.year)===y);
    index=ids.length?ids[ids.length-1]:Math.ceil(y*spans.year/spans[kind]);
    follow=index===Math.floor(world.time/spans[kind]);refresh();
  };
  interval.onchange=()=>{index=Number(interval.value);follow=index===Math.floor(world.time/spans[basis.value]);refresh();};
  prev.onclick=()=>{if(index>0){index--;follow=false;refresh();}};
  next.onclick=()=>{index++;follow=index>=Math.floor(world.time/spans[basis.value]);refresh();};
  latest.onclick=()=>{follow=true;refresh();};
  level.onchange=()=>{lineBox.open=level.value!=='plant';refresh();};
  installation.onchange=()=>{selectedGroup=installation.value;selectedProcess='';refresh();};
  process.onchange=()=>{selectedProcess=process.value;refresh();};
  qualityKind.onchange=updateQuality;lineBox.addEventListener('toggle',()=>{if(lineBox.open)updateStreams();});
  function selectScope({groupId=null,nodeId=null}={}){
    follow=true;
    const ids=ledgerScopes(world,basis.value,Math.floor(world.time/spans[basis.value]))??[];
    const n=nodeId && ids.find(s=>s.nodeId===nodeId);
    selectedGroup=n?.groupId??groupId??'';selectedProcess=n?.nodeId??'';
    level.value=n?'process':selectedGroup?'installation':'plant';lineBox.open=level.value!=='plant';refresh();
  }
  refresh();return {refresh,selectScope,destroy(){panel.remove();}};
}

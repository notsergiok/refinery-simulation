import {displayNumber} from './display-number.mjs';
import {constructionRate,formatConstruction} from './construction.mjs';
import {attachSiteSummary} from './game-ledger-site-view.mjs';
import {attachGasBalance} from './game-ledger-gas-view.mjs';
import {attachFuelBalance} from './game-ledger-fuel-balance-view.mjs';
import {attachProductPools} from './game-ledger-pool-view.mjs';
import {attachBoundary,plantBoundary,boundaryLabels} from './game-boundary-view.mjs';
import {attachEnergyPanel} from './game-ledger-energy-view.mjs';
import {attachFuelClasses} from './game-ledger-fuel-view.mjs';
import {attachFractionation} from './game-ledger-fractionation-view.mjs';
import {attachProductStandards} from './game-product-standards-view.mjs';
import {attachStreamTable} from './game-ledger-stream-view.mjs';
import {renderProductionComparison} from './production-monitor.mjs';
import {MATERIALS} from './scenario-data.mjs';
import {ledgerScopes,ledgerPeriods,periodReport,massAccount} from './game-ledger.mjs';

const number=displayNumber({maximumFractionDigits:2});
const assay=displayNumber({maximumFractionDigits:3});
const small=displayNumber({maximumSignificantDigits:3});
const unit=(v,u='')=>{
  if(!Number.isFinite(v))return '—';
  const x=Math.abs(v)<1e-8?0:v;
  return (x!==0&&Math.abs(x)<.01?small:number).format(x)+(u?' '+u:'');
};
const pct=v=>Number.isFinite(v)?assay.format(v):'—';
function el(tag,txt){const n=document.createElement(tag);if(txt instanceof Node)n.append(txt);else if(txt!=null)n.textContent=txt;return n;}
function monthName(i){return 'Год '+(Math.floor(i/12)+1)+' · месяц '+(i%12+1);}
const gradeName={aviation:'Авиакеросин','standard':'Автомобильное качество','off-spec':'Промышленное качество',component:'Компонент',offsite:'Передача',unclassified:'Без класса'};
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
const horizons=[['day','Сутки'],['week','Неделя'],['month','Месяц'],['year','Год']];
const horizonText={day:'сутки',week:'7 суток',month:'30 суток',year:'360 суток'};
const compositionColors=['#4adace','#a797ff','#76b4ff','#e9aa75','#c6de82','#7e90aa'];
const roundMass=.001;

function compactQuantity(v,symbol){
  const abs=Math.abs(v);
  const scales=symbol==='₽'?[[1e9,'млрд ₽'],[1e6,'млн ₽']]:[[1e6,'млн т'],[1e5,'тыс. т']];
  for(const [threshold,label] of scales)if(abs>=threshold)return [unit(v/(label==='тыс. т'?1e3:threshold)),label];
  return [unit(v),symbol];
}
function metrics(parent){
  const list=el('dl');list.className='period-kpis';parent.append(list);
  return data=>{
    const frag=document.createDocumentFragment();
    for(const [label,value,symbol,sub] of data){
      const item=el('div'),dt=el('dt',label),dd=el('dd'),[display,suffix]=compactQuantity(value,symbol);
      dd.append(el('strong',display),el('small',suffix));dd.title=unit(value,symbol);
      if(value<0)item.dataset.negative='';
      item.append(dt,dd,el('span',sub));frag.append(item);
    }
    list.replaceChildren(frag);
  };
}
function makeStatement(parent){
  const block=el('section');block.className='ledger-card ledger-statement';
  const heading=el('header'),badge=el('span');badge.className='ledger-check';badge.dataset.ledgerCheck='';
  heading.append(el('h3','Сверка массы'),badge);
  const accounts=el('div');accounts.className='ledger-accounts';
  const foot=el('div');foot.className='ledger-residual';
  block.append(heading,accounts,foot);parent.append(block);
  const gases=attachGasBalance(block,{el,unit});
  function account(label,entries){
    const column=el('section'),list=el('dl');
    column.append(el('h4',label),list);
    for(const [key,name,n] of entries){
      const row=el('div');row.dataset.field=key;row.append(el('dt',name),el('dd',unit(n)));list.append(row);
    }
    const total=el('div');total.className='ledger-subtotal';
    total.append(el('dt','Итого, т'),el('dd',unit(entries.reduce((sum,r)=>sum+r[2],0))));list.append(total);
    return column;
  }
  function grouped(entries,field,totals){
    const rows=Object.entries(totals).filter(([,q])=>q>0).sort((a,b)=>b[1]-a[1]);
    // Keep the most important measured flows visible even on a narrow
    // screen. The expandable boundary statement lists every constituent.
    const small=[];
    let count=0;
    for(const [key,q] of rows){
      if(['loss','crude','air','oxygen','nitrogen','exhaust','co2','capturedCO2','offGas','airBallast'].includes(key)||count++<3)entries.push([field,boundaryLabels[key],q]);
      else small.push(q);
    }
    if(small.length)entries.push([field,field==='offsite'?'Прочий отвод':'Прочий приём',small.reduce((a,b)=>a+b,0)]);
  }
  return (r,local,breakdown,source)=>{
    const b=r.balance,q=k=>b[k]??0;
    const incoming=[['opening','Начальный запас',q('opening')]];
    // At the plant boundary, listing the same tonne after every reaction
    // would multiply the apparent mass circulating through the refinery.
    const purchases=r.materials.filter(m=>m.received>0);
    if(!local && purchases.length && purchases.length<=4){
      for(const m of purchases)incoming.push(['received',MATERIALS[m.material],m.received]);
    }else if(breakdown)grouped(incoming,'received',breakdown.received);
    else if(q('received'))incoming.push(['received','Внешний приём',q('received')]);
    const outgoing=[['closing','Конечный запас',q('closing')],['sold','Отгрузка',q('sold')]];
    if(q('incoming')||q('outgoing')){incoming.push(['incoming','Из трубопроводов',q('incoming')]);outgoing.push(['outgoing','В трубопроводы',q('outgoing')]);}
    if(breakdown)grouped(outgoing,'offsite',breakdown.offsite);
    else if(q('offsite'))outgoing.push(['offsite','На ОЗХ / отвод',q('offsite')]);
    if(q('removed'))outgoing.push(['removed','Демонтаж',q('removed')]);
    accounts.replaceChildren(account('Ресурсы, т',incoming),account('Распределение, т',outgoing));
    const audit=massAccount(r,roundMass);
    badge.dataset.state=audit.state;
    badge.textContent={closed:'Сходится',open:'Расхождение',shared:'Общая рецептура'}[audit.state];
    badge.title='Сравниваются физическая граница, итог журнала и каждый материал с допуском 0,001 т.';
    const fact=el('strong',assay.format(Math.abs(audit.boundaryResidualT)<.0005?0:audit.boundaryResidualT)+' т');
    foot.replaceChildren(el('span','Невязка по границе'),fact);
    if(breakdown){
      const loss=breakdown.offsite.loss,stock=q('closing')-q('opening');
      const terms=[['отвод без потерь',q('offsite')-loss],['потери',loss],['демонтаж',q('removed')],['изменение запасов',stock]];
      if(audit.state!=='closed')terms.push(['невязка',audit.boundaryResidualT]);
      const explanation=terms.filter(([,v])=>Math.abs(v)>.0005).map(([key,v])=>key+' '+unit(v,'т'));
      if(explanation.length)foot.append(el('small','Весь приём за вычетом отгрузки — '+unit(q('received')-q('sold'),'т')+'. В том числе '+explanation.join(', ')+'.'));
    }
    gases(source,r,breakdown);
    foot.append(el('small','Строки округлены. Итоги и невязка рассчитаны до округления.'));
    if(audit.state!=='closed'){
      const message=audit.state==='shared'?
        'Выпуск минус расход по общей рецептуре составляет '+unit(audit.conversionNetT,'т')+'. Замыкайте баланс по всей установке.':
        'Отклонение по журналу до '+unit(audit.accountingGapT,'т')+'. Выпуск минус расход '+unit(audit.conversionNetT,'т')+'.';
      foot.append(el('small',message));
    }
  };
}
function makeComposition(parent){
  const block=el('section');block.className='ledger-card ledger-composition';
  const head=el('header'),title=el('h3','Структура отгрузки'),total=el('span');total.className='ledger-card-quantity';
  head.append(title,total);
  const body=el('div');body.className='ledger-composition-body';
  const chart=el('div');chart.className='ledger-ring';chart.setAttribute('aria-hidden','true');
  const centre=el('div');chart.append(centre);
  const list=el('ul');list.className='ledger-products';
  const empty=el('p');empty.className='period-note';empty.textContent='За период продукция на отгрузку не поступала.';
  body.append(chart,list);block.append(head,body,empty);parent.append(block);
  return (r,local)=>{
    const field=local?(r.balance.outgoing>0?'outgoing':r.balance.produced>0?'produced':'sold'):'sold';
    title.textContent=field==='outgoing'?'Состав выходных потоков':field==='produced'?'Продукты переработки':'Структура отгрузки';
    const ranked=r.materials.filter(m=>m[field]>0).map(m=>({name:MATERIALS[m.material],tonnes:m[field]})).sort((a,b)=>b.tonnes-a.tonnes);
    const mass=ranked.reduce((sum,m)=>sum+m.tonnes,0);
    total.textContent=unit(mass,'т');body.hidden=!mass;empty.hidden=!!mass;
    if(!mass){empty.textContent=field==='sold'?'За период отгрузок не было.':'За период выходных потоков не было.';return;}
    const visible=ranked.slice(0,ranked.length<=6?6:5);
    if(ranked.length>6)visible.push({name:'Прочие',tonnes:ranked.slice(5).reduce((sum,m)=>sum+m.tonnes,0)});
    let end=0;const segments=[],frag=document.createDocumentFragment();
    for(const [i,m] of visible.entries()){
      const start=end;end+=100*m.tonnes/mass;
      const color=compositionColors[i],row=el('li'),dot=el('i'),name=el('span',m.name),value=el('strong',unit(100*m.tonnes/mass)+'%');
      dot.style.backgroundColor=color;name.title=m.name;row.append(dot,name,value);
      row.title=unit(m.tonnes,'т');frag.append(row);segments.push(color+' '+start+'% '+end+'%');
    }
    chart.style.background='conic-gradient('+segments.join(',')+')';
    const plural=new Intl.PluralRules('ru').select(ranked.length);
    centre.replaceChildren(el('strong',String(ranked.length)),el('small',plural==='one'?'сорт':plural==='few'?'сорта':'сортов'));
    list.replaceChildren(frag);
  };
}
export function renderLedger(container,initialWorld){
  let world=initialWorld,index,follow=true,selectedGroup='',selectedProcess='',lastReport=null,lastKey='',lastReadTime=-1;
  let scopes=[],report=null,local=false,contextKey='',scopeStamp='';
  let mode='forecast',forecastKind='day',archiveKind='month',forecast=null,forecastProgress=0,forecastError=null,forecastCycle=0;
  const panel=el('article');panel.className='working-ledger';
  const toolbar=el('header');toolbar.className='ledger-masthead';
  const label=el('h2','Баланс производства'),modeBar=el('div');modeBar.className='ledger-mode';
  modeBar.setAttribute('role','group');modeBar.setAttribute('aria-label','Источник отчёта');
  const forecastButton=el('button','Расчёт'),archiveButton=el('button','Архив');
  for(const [button,key] of [[forecastButton,'forecast'],[archiveButton,'archive']]){
    button.type='button';button.dataset.ledgerMode=key;modeBar.append(button);
    button.onclick=()=>{
      if(mode===key)return;
      mode=key;basis.value=activeKind=key==='archive'?archiveKind:forecastKind;
      lastReport=null;scopeStamp='';refresh();
    };
  }
  toolbar.append(label,modeBar);panel.append(toolbar);
  const selectors=el('div');selectors.className='period-selectors ledger-periods';
  const [basisLabel,basis]=mkSelect('Период','kind',horizons);
  basisLabel.className='ledger-native-period';basis.value='day';
  const tabs=el('div');tabs.className='ledger-horizons';tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Продолжительность отчёта');
  const horizonButtons=new Map();
  for(const [key,name] of horizons){
    const b=el('button',name);b.type='button';b.dataset.ledgerHorizon=key;
    b.onclick=()=>{basis.value=key;basis.onchange();};tabs.append(b);horizonButtons.set(key,b);
  }
  const [intervalLabel,interval]=mkSelect('Интервал','period',[]);
  const [yearLabel,yearSelect]=mkSelect('Год интервала','year-filter',[]);
  selectors.append(tabs,basisLabel,yearLabel,intervalLabel);
  const nav=el('div');nav.className='ledger-nav';
  const prev=reportButton('←','previous'),next=reportButton('→','next'),latest=reportButton('Текущий','current');
  prev.setAttribute('aria-label','Предыдущий интервал');next.setAttribute('aria-label','Следующий интервал');
  nav.append(prev,next,latest);selectors.append(nav);
  const scopeRow=el('div');scopeRow.className='period-selectors ledger-scopes';
  const [levelLabel,level]=mkSelect('Уровень отчёта','level',[['plant','НПЗ'],['installation','Установка'],['process','Техпроцесс / аппарат']]);
  const [groupLabel,installation]=mkSelect('Установка','installation',[]);
  const [nodeLabel,process]=mkSelect('Техпроцесс / аппарат','process',[]);
  scopeRow.append(levelLabel,groupLabel,nodeLabel);
  const controls=el('div');controls.className='ledger-controls';controls.append(selectors,scopeRow);panel.append(controls);
  const info=el('p');info.className='period-status';info.dataset.ledgerStatus='';panel.append(info);
  const waiting=el('div');waiting.className='ledger-waiting';const waitingTitle=el('h3'),waitingNote=el('p'),progressBar=el('progress');
  progressBar.max=1;progressBar.setAttribute('aria-label','Ход расчёта');waiting.append(waitingTitle,waitingNote,progressBar);panel.append(waiting);
  const archiveNote=el('p','Подробные операции доступны с начала измерений на этой площадке. Более ранние сохранения могут содержать общие отчёты НПЗ только за месяц или год.');archiveNote.className='period-note';
  const archiveHelp=details('О данных архива');archiveHelp.append(archiveNote);
  const content=el('div');content.className='ledger-content';panel.append(content,archiveHelp);container.replaceChildren(panel);
  const updateMetrics=metrics(content);
  const updateSite=attachSiteSummary(content,{el,unit,pct,compactQuantity,table,replaceRows,details});
  const overview=el('div');overview.className='ledger-overview';content.append(overview);
  const statement=makeStatement(overview),composition=makeComposition(overview);
  const detailTitle=el('h3','Расшифровка показателей');detailTitle.className='ledger-detail-title';content.append(detailTitle);
  const breakdown=el('div');breakdown.className='ledger-breakdown';content.append(breakdown);
  const boundaryBox=details('Внешний приём, отгрузка и отвод по материалам');
  const updateBoundary=attachBoundary(boundaryBox,{el,unit});
  const consumptionBox=details('Топливо и потери');
  const updateConsumption=attachFuelBalance(consumptionBox,{el,unit,table,replaceRows});
  const poolsBox=details('Смешение перед отгрузкой');
  const updatePools=attachProductPools(poolsBox,{el,unit,pct,compactQuantity,table,replaceRows});
  const flowBox=details('Движение по материалам');
  const materialNote=el('p');materialNote.className='period-note';flowBox.append(materialNote);
  let materials=table(flowBox,'materials','Материальный баланс в тоннах',['Среда, т','Начало','Внешний приём','Вход линий','Выпуск','В переработку','Выход линий','Продано','На ОЗХ','Демонтаж','Конец','Невязка']);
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
  const salesBox=details('Отгрузки, качество и рынки');
  const saleNote=el('p','Цена и анализы партии взвешены по фактической отгрузке одного сорта с одного поста одному рынку.');saleNote.className='period-note';salesBox.append(saleNote);
  const sales=table(salesBox,'sales','Проданные партии',['Продукт / пост','Рынок','Месяц','Объём, т','Сера, мг/кг','Цетановое','Октановое','Плотность, кг/м³','Олефины, % об.','₽/т','Выручка, ₽']);
  const fractionationBox=details('Газофракционирование и контур C₃–C₅');
  const updateFractionation=attachFractionation(fractionationBox,{el,table,replaceRows,unit});
  const fuelBox=details('Классы отгруженного топлива · К2–К5');
  const updateFuelClasses=attachFuelClasses(fuelBox,{el,table,replaceRows,unit});
  const standardsBox=details('Спецификации и ориентиры цен');
  standardsBox.className='spec-panel';
  const updateStandards=attachProductStandards(standardsBox,{el,select:mkSelect,options,table,replaceRows,unit,pct});
  const cashBox=details('Доходы, расходы и денежный остаток');
  const cash=table(cashBox,'cash','Денежный баланс',['Статья','Сумма']);
  const effects=el('div');
  const included=el('p','Влияние энергоснабжения и смешения уже учтено в операционном результате. Сравнение проведено с раздельной отгрузкой и оплатой энергии по тарифам.');
  included.className='period-note';effects.append(included);cashBox.append(effects);
  const impactCash=table(effects,'gate-cash','Изменение результата после отбора топлива и смешения',['Статья','Вклад в результат, ₽']);
  const energyBox=details('Тепловой и энергетический баланс');
  const updateEnergy=attachEnergyPanel(energyBox,{el,table,replaceRows,unit,openNode(id){
    const target=scopes.find(s=>s.nodeId===id);
    if(!target)return;
    selectedGroup=target.groupId;selectedProcess=id;level.value='process';refresh();
    energyBox.querySelector('summary').focus({preventScroll:true});
    energyBox.scrollIntoView({block:'nearest'});
  }});
  const impactBox=details('Изменение выпуска после переключения оборудования'),impact=el('div');impactBox.append(impact);
  breakdown.append(boundaryBox,consumptionBox,poolsBox,flowBox,energyBox,lineBox,fractionationBox,qualityBox,tankBox,salesBox,fuelBox,standardsBox,cashBox,impactBox);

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
    const c=r.money;
    if(c){
      replaceRows(cash,[['На начало периода',c.openingCash],['Выручка',c.revenue],['Закупка сырья и реагентов',-c.purchases],
        ['Эксплуатация',-c.operating],['Операционный результат',c.operatingResult],
        ['Строительство',-c.construction||0,v=>formatConstruction(v,constructionRate(world))],
        ['Изменение денег',c.netCash],['На конец периода',c.closingCash],['Невязка',c.residual]]
        .map(([label,value,format])=>({cells:[label,format?format(value):unit(value,'₽')]})));
      const g=r.gate;
      effects.hidden=!g;
      if(g){
        const blend=g.pools.reduce((v,p)=>v+p.deltaRubles,0);
        const delta=g.revenueDeltaRubles-g.purchasesDeltaRubles+g.operatingCreditRubles;
        replaceRows(impactCash,[
          ['Отбор из отгрузки на топливо',g.revenueDeltaRubles-blend],
          ['Изменение выручки от смешения',blend],
          ['Экономия на закупках за вычетом дополнительных поставок',-g.purchasesDeltaRubles],
          ['Экономия на эксплуатации',g.operatingCreditRubles],['Итого',delta]
        ].map(([name,v])=>({cells:[name,unit(v)]})));
      }
    }
  }
  function render(r,reset,source){
    report=r;
    content.hidden=!r;
    if(!r){
      updateMetrics([]);for(const body of [materials,quality,tanks,sales,cash])body.replaceChildren();
      streamTable.update([],false,true);
      info.textContent='За выбранный интервал фактического архива '+(local?'этого объекта':'НПЗ')+' нет. Выберите другой интервал или уровень отчёта.';
      return;
    }
    const b=r.balance,c=r.money,coverage=r.scopeCoverage;
    const start=local&&coverage?coverage.start:r.start,end=local&&coverage?coverage.end:r.end;
    const scopeLabel=r.scope?.label??'НПЗ целиком';
    if(mode==='forecast')info.textContent='Прогноз на '+horizonText[basis.value]+' при текущей конфигурации · '+scopeLabel+
      (forecast?.forecastApproximation?' · Переходный режим оценён приближённо':'');
    else if(!world.time)info.textContent='Исходные запасы проекта до расчёта · '+scopeLabel;
    else{
      info.textContent=(r.partial||local&&coverage?.partial?'Неполный период':'Полный период')+' · '+clock(start)+' — '+clock(end)+' · '+scopeLabel;
      if(!local && coverage && (coverage.start>start||coverage.end<end))info.textContent+=' · Потоки учтены с '+clock(coverage.start)+' до '+clock(coverage.end);
      if(!coverage&&!local)info.textContent+=' · Архив физических линий отсутствует';
    }
    const hours=(end-start)/3600,entrance=(b.received??0)+(b.incoming??0),exit=local?(b.outgoing??0)+(b.sold??0)+(b.offsite??0)+(b.removed??0):b.sold;
    const average=x=>hours>0?unit(x/hours,'т/ч в среднем'):'За выбранный период';
    const delta=b.closing-b.opening;
    const boundary=local?null:plantBoundary(r);
    const oil=boundary?.received.crude;
    const compact=v=>compactQuantity(v,'т').join(' ');
    updateMetrics([
      oil>0?['Приём нефти',oil,'т','Все среды вместе '+compact(entrance)]:
        [local?'Поступление':'Весь внешний приём',entrance,'т',average(entrance)],
      local?['Вывод из объекта',exit,'т',average(exit)]:['Вся отгрузка',exit,'т','В т. ч. полупродукты '+compact(boundary.sold.intermediate)],
      ['Конечный запас',b.closing,'т',(delta>0?'+':'')+unit(delta,'т за период')],
      local?['Расход в процессах',b.consumed,'т',average(b.consumed)]:
        ['Операционный результат',c?.operatingResult,'₽','Выручка '+compactQuantity(c?.revenue,'₽').join(' ')]
    ]);
    updateSite(r,source,local);
    statement(r,local,boundary,source);composition(r,local);updateBoundary(r,boundary);
    materialNote.textContent=local?(level.value==='installation'?'Запас включает аппараты и внутренние линии установки. ':'Запас включает только содержимое выбранного аппарата. ')+'Вход и выход линий учитывают пересечение этой границы.':
      'Запас включает аппараты и трубопроводы. Внутренние перемещения между установками не меняют общий запас НПЗ.';
    const regraded=r.materials.some(m=>m.reclassifiedIn||m.reclassifiedOut);
    const keys=['opening','received','incoming','produced','consumed','outgoing','sold','offsite','removed'];
    if(regraded)keys.push('reclassifiedIn','reclassifiedOut');keys.push('closing','residual');
    if(materials.dataset.regraded!==String(regraded)){
      materials.closest('.period-table').remove();
      const head=['Материал','Начало','Внешний приём','Вход линий','Выпуск','В переработку','Выход линий','Продано','На ОЗХ','Демонтаж'];
      if(regraded)head.push('Приход при смене сорта','Расход при смене сорта');head.push('Конец','Невязка');
      materials=table(flowBox,'materials','Материальный баланс в тоннах',head);materials.dataset.regraded=String(regraded);
    }
    replaceRows(materials,r.materials.map(m=>({attrs:{material:m.material,...(Math.abs(m.residual)>roundMass?{variance:'1'}:{})},cells:[MATERIALS[m.material],
      ...keys.map(k=>unit(m[k]))]})),'За этот период не было запасов и материальных операций.');
    if(reset || lineBox.open)updateStreams(reset);
    updateQuality();
    tankBox.hidden=!Array.isArray(r.tanks);
    const tankRows=r.tanks??[];
    replaceRows(tanks,tankRows.map(t=>({attrs:{material:t.material,tank:t.id,group:t.groupId??'',key:t.key??''},
      cells:[t.label+' · '+t.id,t.group,MATERIALS[t.material],unit(t.stockT),pct(t.quality?.sulfurMgKg),unit(t.quality?.cetane),unit(t.quality?.ron),unit(t.quality?.densityKgM3)]})),
      'За этот интервал записи о физических резервуарах отсутствуют.');
    // A line draining asymptotically can leave a sub-microgram balance on
    // another market. Keep it in accounting but omit it from displayed assays.
    const visibleSales=(r.sales??[]).filter(l=>l.tonnes>=1e-12);
    salesBox.hidden=local&&!visibleSales.length;cashBox.hidden=local||!c;
    replaceRows(sales,visibleSales.sort((a,b)=>b.revenue-a.revenue).map(l=>({attrs:{material:l.material,market:l.marketId,grade:l.grade},
      tip:[gradeName[l.grade],l.reason].filter(Boolean).join(' · '),
      cells:[MATERIALS[l.material]+' · '+l.terminal,l.channel,Number.isFinite(l.monthIndex)?l.monthIndex%12+1:'—',unit(l.tonnes),pct(l.quality?.sulfurMgKg),
        unit(l.quality?.cetane),unit(l.quality?.ron),unit(l.quality?.densityKgM3),pct(l.quality?.olefinsVolPct),unit(l.unitPrice),unit(l.revenue)]})),'За этот период зарегистрированных отгрузок не было.');
    updateFuelClasses(visibleSales,local);
    updateFractionation(r,source.groups,scopes);
    updateStandards({...r,sales:visibleSales},lastKey);
    updateConsumption(r,source,local);
    updatePools(r,local);
    updateEnergy(r,hours);operatingAccounts(r);
    impactBox.hidden=mode!=='archive'||local||!world.productionComparison;
    if(!impactBox.hidden)renderProductionComparison(impact,world);
  }
  function refresh(nextWorld=world){
    if(nextWorld!==world){
      world=nextWorld;index=undefined;follow=true;selectedGroup='';selectedProcess='';level.value='plant';
      forecast=null;forecastError=null;forecastProgress=0;forecastCycle++;lastReport=null;scopeStamp='';
    }
    const isForecast=mode==='forecast',kind=basis.value,now=Math.floor(world.time/spans[kind]);
    const ready=!!forecast&&forecast.time>=spans[kind];
    archiveButton.textContent=world.time?'Архив':'Начальные запасы';
    forecastButton.setAttribute('aria-pressed',String(isForecast));archiveButton.setAttribute('aria-pressed',String(!isForecast));
    for(const [k,button] of horizonButtons)button.setAttribute('aria-pressed',String(k===kind));
    nav.hidden=intervalLabel.hidden=archiveHelp.hidden=isForecast;yearLabel.hidden=true;
    tabs.hidden=!isForecast;basisLabel.classList.toggle('ledger-native-period',isForecast);
    // A compact study report contains the period ledger but omits plant layout.
    const source=isForecast&&ready?(forecast.groups?forecast:{...world,...forecast}):world;
    let chosen=0,exists=true;
    if(!isForecast){
      const known=ledgerPeriods(world,kind);if(follow||index==null)index=now;
      chosen=index;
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
      exists=all.has(index);
    }
    const scopeIndex=isForecast&&!ready?now:chosen;
    const layout=[source.groups.length,source.nodes.length,source.edges.length,source.nextId].join('.');
    const nextStamp=[mode,kind,scopeIndex,isForecast?forecastCycle:0,isForecast&&ready?'ready':'',layout,exists].join('/');
    if(scopeStamp!==nextStamp){
      if(isForecast&&!ready){
        const active=source.groups.filter(g=>!g.qualitative);
        const ids=new Set(active.map(g=>g.id));
        scopes=[...active.map(g=>({id:'group:'+g.id,level:'installation',groupId:g.id,label:g.label})),
          ...source.nodes.filter(n=>ids.has(n.groupId)).map(n=>({id:'process:'+n.id,level:'process',groupId:n.groupId,nodeId:n.id,label:n.label}))];
      }else scopes=ledgerScopes(source,kind,scopeIndex)??[];
      scopeStamp=nextStamp;
    }
    showScopeControls();
    local=level.value!=='plant';
    const id=level.value==='process'?'process:'+selectedProcess:local?'group:'+selectedGroup:'plant';
    if(isForecast&&!ready){
      waiting.hidden=false;content.hidden=true;lastReport=null;report=null;info.textContent='';
      waitingTitle.textContent=forecastError?'Расчёт недоступен':'Расчёт на '+horizonText[kind];
      waitingNote.textContent=forecastError||'Модель рассчитывает движение сырья, выпуск и остатки.';
      progressBar.hidden=!!forecastError;progressBar.value=forecastProgress;return;
    }
    waiting.hidden=true;
    const key=[mode,kind,chosen,id,isForecast?forecastCycle:chosen===now?layout:'closed'].join('/');
    const ctx=[mode,kind,id].join('/'),reset=contextKey!==ctx;
    const available=!local||scopes.some(s=>s.id===id);
    const closed=isForecast||source.time>=spans[kind]*(chosen+1);
    const cached=lastReport&&lastKey===key&&(closed&&lastReport.end>=lastReport.periodEnd||lastReadTime===source.time);
    if(cached&&!reset){content.hidden=false;return;}
    const r=exists&&available?periodReport(source,kind,chosen,id):null;
    lastKey=key;lastReport=r;lastReadTime=source.time;contextKey=ctx;render(r,reset,source);
    if(!r&&isForecast)info.textContent='Для выбранного объекта расчётных материальных операций нет.';
  }
  let activeKind=basis.value;
  basis.onchange=()=>{
    if(mode==='archive')archiveKind=basis.value;else forecastKind=basis.value;
    if(mode==='archive'&&!follow)index=Math.min(Math.floor(world.time/spans[basis.value]),Math.floor(index*spans[activeKind]/spans[basis.value]));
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
    const n=nodeId&&world.nodes.find(s=>s.id===nodeId&&s.process!=='design');
    selectedGroup=n?.groupId??groupId??'';selectedProcess=n?.id??'';
    level.value=n?'process':selectedGroup?'installation':'plant';lineBox.open=level.value!=='plant';refresh();
  }
  function setForecast(forecastWorld,progress=0,error=null){
    if(error&&!forecastWorld&&forecast)forecastWorld=forecast;
    const next=Number.isFinite(progress)?Math.max(0,Math.min(1,progress)):0;
    if(!forecastWorld&&forecast || forecastWorld&&forecast&&(forecastWorld.time<forecast.time||next<forecastProgress)){
      forecastCycle++;if(mode==='forecast'){lastReport=null;scopeStamp='';}
    }
    forecast=forecastWorld;forecastProgress=next;forecastError=error?String(error):null;
    if(mode==='forecast')refresh();
  }
  function selectHorizon(kind){
    if(!Object.hasOwn(spans,kind))return;
    mode='forecast';basis.value=activeKind=forecastKind=kind;level.value='plant';selectedGroup='';selectedProcess='';refresh();
  }
  refresh();return {refresh,selectScope,selectHorizon,setForecast,showForecast(){forecastButton.click();},destroy(){panel.remove();}};
}

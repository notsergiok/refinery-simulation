// A review is the immutable import study. Never infer a site's annual figures
// from a combined group profile, and never turn missing measurements into zero.
import {M,MATERIALS} from './scenario-data.mjs';
import {GROUP_TYPES} from './plant.mjs';

const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});
const tolerance=1e-7;
const known=Number.isFinite;
const difference=(a,b)=>known(a)&&known(b)?a-b:null;
function quantity(value,signed=false){
  if(!known(value))return '—';
  const magnitude=Math.abs(value);
  if(magnitude<tolerance)return '0';
  const sign=value<0?'−':signed?'+':'';
  return sign+(magnitude<.0005?magnitude.toExponential(1).replace('.',','):number.format(magnitude));
}
function tag(name,text,cls){
  const el=document.createElement(name);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function button(label,click,cls){
  const control=tag('button',label,cls);
  control.type='button';
  control.onclick=click;
  return control;
}
function select(label,choices,change){
  const field=tag('select');
  field.setAttribute('aria-label',label);
  for(const [id,text] of choices)field.add(new Option(text,id));
  field.onchange=()=>change(field.value);
  return field;
}
const delta=n=>tag('span',quantity(n,true),!known(n)?'':Math.abs(n)<tolerance?'sr-match':'sr-diff');
const amount=n=>tag('span',quantity(n),'sr-amount');
function table(columns,rows){
  const wrap=tag('div',null,'sr-table'),grid=tag('table');
  const tr=grid.createTHead().insertRow();
  for(const [i,label] of columns.entries())tr.append(tag('th',label,rows[0]?.[i]?.tagName==='SPAN'?'sr-numeric':''));
  const body=grid.createTBody();
  for(const values of rows){
    const row=body.insertRow();
    for(const value of values)row.insertCell().append(value??'—');
  }
  wrap.append(grid);
  return wrap;
}
function block(title,...content){
  const section=tag('section',null,'sr-block');
  section.append(tag('h3',title),...content);
  return section;
}
function messages(rows){
  const list=tag('ul');
  for(const row of rows)list.append(tag('li',row));
  return list;
}
const comparison=(label,x)=>[label,amount(x.feed),amount(x.products),delta(x.gap)];
const recount=(label,x)=>[label,amount(x.calculatedFeed),amount(x.calculatedProducts),delta(x.calculatedGap)];
const balanceTable=rows=>table(['Основание','Вход','Выход','Невязка'],rows);

function overview(panel,items,show){
  const hasTarget=items.some(x=>known(x.summary.targetCrude));
  panel.append(tag('p','Тыс. т/год · Выберите код для подробной сверки. «Пуск» показывает первичное сырьё за 360 суток с пустой схемы. Звёздочкой отмечена оценка режима. Общий вход плана включает воду и другие вспомогательные потоки. Прочерк означает отсутствие сравнения.'));
  const rows=items.map(({summary:s,id,label})=>{
    const link=button(s.site,()=>show(id),'sr-link');
    link.title=label;
    const actual=amount(s.observed);if(s.estimated)actual.append(" *");
    const feed=hasTarget?[amount(s.targetCrude),amount(s.primary),delta(difference(s.primary,s.targetCrude))]:
      [amount(s.feed),amount(s.modelFeed)];
    return [link,...feed,actual,delta(difference(s.observed,s.targetCrude)),delta(difference(s.modelFeed,s.feed)),
      delta(s.modelGap),s.status];
  });
  const primary=hasTarget?['Сырьё, цель','Сырьё, план','Δ к цели']:['Вход листа','Вход модели'];
  const grid=table(['Площадка',...primary,'Пуск','Δ пуска','Δ входа к листу','Невязка плана','План'],rows);
  grid.classList.add('sr-all');
  const choices=tag('div',null,'sr-filters');
  for(const status of new Set([null,...items.map(i=>i.summary.status)])){
    const matches=x=>!status||x.summary.status===status;
    const toggle=button((status||'Все')+' · '+items.filter(matches).length,()=>{
      for(const chip of choices.children)chip.setAttribute('aria-pressed',String(chip===toggle));
      grid.querySelectorAll('tbody tr').forEach((tr,i)=>{tr.hidden=!matches(items[i]);});
      grid.scrollTop=0;
    });
    toggle.setAttribute('aria-pressed',String(!status));
    choices.append(toggle);
  }
  panel.append(choices,grid);
}
function compare(panel,s,{audit:a,simulation:sim={}}){
  const f=a.flows.find(r=>r.site===s.site);
  const heading=tag('div',null,'sr-status');
  heading.append(tag('b',s.status),tag('span',a.unit||'тыс. т/год'));
  const cards=tag('div',null,'sr-summary');
  for(const [label,value,hint] of [
    ['Δ первичной переработки',difference(sim.primary,sim.targetCrude),'План − задание по сырью'],
    ['Δ выхода к листу',difference(s.modelProducts,s.products),'Модель − источник'],
    ['Невязка модели',s.modelGap,'Вход − выход − прирост запасов']
  ]){
    const card=tag('div');
    card.append(tag('span',label),delta(value),tag('small',hint));
    cards.append(card);
  }
  panel.append(heading,cards,tag('p','Сверка отражает стационарный годовой план при создании площадки. Результат последующих изменений смотрите в разделе «Баланс».'),
    table(['Первичная переработка','Задание','План','Δ к заданию'],
      [['Нефтяное сырьё',amount(sim.targetCrude),amount(sim.primary),delta(difference(sim.primary,sim.targetCrude))]]));
  const run=sim.run;
  if(run){
    const start=block('Пуск с пустой схемы · 360 суток',
      table(['Сырьё','Δ к заданию','Всего принято','Продано','Отведено','Δ запасов','Невязка'],
        [[amount(run.crude),delta(difference(run.crude,sim.targetCrude)),amount(run.input),amount(run.sold),
          amount(run.offsite),amount(run.stocks),delta(run.residualT/1000)]]),
      tag('p',run.approx?'Оценка режима. После пуска сохранялись колебания, для продолжения года использован расчёт по средним расходам с ограничениями аппаратов.':
        'Модель учитывает заполнение трубопроводов и оборудования. Устойчивые циклы продолжаются по измеренным средним расходам.'));
    if(run.crude<sim.primary*.95)start.append(tag('p','Недобор при пуске превышает 5 % от стационарного плана. Проверьте обвязку и узкие места в балансе.','eng-warning'));
    panel.append(start);
  }
  const rows=[];
  if(f){
    rows.push(comparison('Лист · '+f.feedCell+' / '+f.productsCell,f),recount('Сумма строк листа',f));
    if(a.recalc)rows.push(comparison('Пересчёт формул листа',{feed:f.recalculatedFeed,products:f.recalculatedProducts,gap:f.recalculatedGap}));
  }
  rows.push(['Модель при создании',amount(s.modelFeed),amount(s.modelProducts),delta(s.modelGap)]);
  if(run)rows.push(['Пуск · 360 суток',amount(run.input),amount(run.sold+run.offsite),delta(run.residualT/1000)]);
  const site=block('Баланс площадки · '+s.site,balanceTable(rows),
    tag('p','Вход модели включает все закупки. Выход включает продажи и отводы. Отводы — '+quantity(sim.offsite)+'. Изменение запасов в стационарном плане — '+quantity(sim.inventory,true)+'.'));
  if(f)site.append(table(['Отклонение от листа','Δ входа','Δ выхода'],
    [['Модель при создании',delta(difference(s.modelFeed,f.feed)),delta(difference(s.modelProducts,f.products))]]));
  if(a.recalc){
    const {count,iterations,maxError,excluded}=a.recalc;
    site.append(tag('p','Пересчитано формул · '+count+' / Итераций · '+iterations+
      ' / Макс. отклонение · '+(known(maxError)?maxError.toExponential(2).replace('.',','):'—')+
      (excluded?.length?' / Исключены '+excluded.join(', '):'')));
  }
  if(sim.note)site.append(tag('p',sim.note));
  if(sim.issues?.length){
    const details=tag('details');
    details.append(tag('summary','Ограничения модели · '+sim.issues.length),messages(sim.issues));
    site.append(details);
  }
  panel.append(site);
  if(a.annual){
    const multi=a.flows.length>1;
    const profile=block('Годовой профиль · '+a.group+' · '+a.year);
    const profileRows=[comparison('Итог профиля',a.annual),recount('Сумма компонентов',a.annual)];
    if(multi){
      profile.append(tag('p','Годовой профиль относится ко всей группе. Внутренние передачи учитываются в балансах площадок и исключаются из итога группы.'));
      for(const row of a.flows)profileRows.push(comparison('Лист · '+row.site,row));
      profileRows.push(comparison('Без внутренних передач',{feed:a.netFeed,products:a.netProducts,gap:difference(a.netFeed,a.netProducts)}));
    }
    profile.append(balanceTable(profileRows));
    const diffRows=[[multi?'Группа без внутренних передач':'Расчётный лист',
      delta(multi?a.netDeltaFeed:a.deltaFeed),delta(multi?a.netDeltaProducts:a.deltaProducts)]];
    if(!multi)diffRows.push(['Модель при создании',delta(difference(s.modelFeed,a.annual.feed)),delta(difference(s.modelProducts,a.annual.products))]);
    profile.append(table(['Отклонение от профиля','Δ входа','Δ выхода'],diffRows));
    if(a.transfers?.length){
      profile.append(tag('p','Между площадками передано '+quantity(a.internalTransfer)+' тыс. т/год.'),
        table(['Откуда','Куда','Ячейка','Объём'],a.transfers.map(t=>[t.from,t.to,t.cell,amount(t.value)])));
    }
    panel.append(profile);
  }
  if(a.partial){
    const p=a.partial;
    panel.append(block('Неполная выборка · '+p.scenario,
      table(['Сырьё','Основные продукты','Разность'],[[amount(p.feed),amount(p.products),amount(p.difference)]]),
      tag('p','Лист охватывает только часть потоков. По этой разности нельзя оценить потери.')));
  }
  if(a.note)panel.append(tag('p',a.note,'eng-warning'));
  if(a.periodNote)panel.append(tag('p','Период на листе · '+a.periodNote));
  panel.append(tag('p','Значения по модулю меньше 0,0000001 тыс. т/год отображаются как ноль. Прочерк означает отсутствие данных.'));
}
function streams(panel,s,{audit:a,simulation:sim}){
  panel.append(tag('p','Тыс. т/год · Позиции внутри каждого списка приведены в исходной номенклатуре. Показатели модели зафиксированы при создании.'));
  const source=a.annual??a.partial;
  const title=a.partial?'Выбранные позиции сценария':a.flows.length>1?'Годовой профиль всей группы '+a.group:'Годовой профиль '+a.year;
  const sheet=a.flows.find(r=>r.site===s.site);
  if(a.annual&&a.flows.length===1){
    // Compare only explicitly identified product families. Intermediates that
    // never reached a blending unit aren't automatically credited as gasoline.
    const families=[
      [/^Автобензин-\s*всего/i,[M.gasoline],'Бензиновая смесь'],
      [/^Дизельное топливо всего/i,[M.diesel,M.finishedDiesel,M.sweetDiesel],'ДТ и очищенный дизельный компонент'],
      [/^Авиакеросин$/i,[M.sweetKerosene],'Гидроочищенный керосин'],
      [/^Вакуумный газойль/i,[M.vgo],'ВГО'],
      [/^Газы углеводородные сжиженные$|^СУГ$/i,[M.lpg],'СУГ'],
      [/^Нефтебитум$/i,[M.bitumen],'Окисленный битум'],
      [/^Сера$/i,[M.sulfur],'Элементарная сера'],
      [/^Кокс$/i,[M.coke,M.wetCoke],'Кокс, включая влажный'],
    ];
    const matches=[];
    for(const [pattern,grades,description] of families){
      const original=a.annual.outputs.find(row=>pattern.test(row.label));
      if(!known(original?.value))continue;
      const total=rows=>rows?.filter(r=>grades.some(m=>MATERIALS[m]===r.label))
        .reduce((sum,r)=>sum+r.value,0);
      const plan=known(s.modelProducts)?total(sim.outputs):null,actual=total(sim.run?.outputs);
      if(!original.value&&!plan&&!actual)continue;
      matches.push([original.label,description,amount(original.value),amount(plan),amount(actual),delta(difference(actual,original.value))]);
    }
    if(matches.length)panel.append(block('Сопоставимые группы продукции',
      table(['Позиция профиля','Аналог в модели','Профиль','План','Пуск','Δ пуска'],matches),
      tag('p','Сравниваются объёмы за год. Масса близкого по назначению компонента не подтверждает соответствие товарной спецификации. Ноль в модели означает отсутствие отгрузки этих сортов.')));
  }
  for(const [label,side] of [['Пуск · 360 суток',sim.run],['План · '+s.site,sim],['Расчётный лист · '+s.site,sheet],[title,source]]){
    if(!side||(!side.inputs&&!side.outputs))continue;
    const pair=tag('div',null,'sr-pair');
    for(const [direction,name] of [['inputs','Поступление'],['outputs',side===sim||side===sim.run?'Продажи':'Выход'],['discharges','Отводы']]){
      const rows=side[direction]??[];
      if(direction==='discharges'&&!rows.length)continue;
      const values=rows.map(x=>[(x.cell?x.cell+' · ':x.row?'Стр. '+x.row+' · ':'')+x.label,amount(x.value)]);
      pair.append(values.length?table([name,'Объём'],values):tag('p',name+' · Нет данных'));
    }
    panel.append(block(label,pair));
  }
}
function loadFactor(n){
  const box=tag('span',known(n)?quantity(n*100)+' %':'—','sr-load');
  if(known(n)){
    const bar=tag('meter');
    bar.value=n;
    bar.setAttribute('aria-label','Загрузка');
    box.prepend(bar);
  }
  return box;
}
function units(panel,s,{mapping:m,simulation:sim,parameters}){
  panel.append(tag('p','Сопоставление при создании площадки. Номера строк соответствуют исходной таблице оборудования.'));
  if(parameters?.length)panel.append(block('Паспорт площадки',table(['Показатель','Значение'],
    parameters.map(p=>[p.label||'Примечание',String(p.value??p.note??'—')]))));
  if(sim?.groups?.length)panel.append(block('Загрузка установок · стационарный план',
    table(['Код','Установка','Переработка, тыс. т/год','Загрузка'],sim.groups.map(g=>[
      g.id,g.label,amount(known(g.throughputT)?g.throughputT/1000:null),loadFactor(g.load)]))));
  if(m.notes?.length)panel.append(messages(m.notes));
  const added=m.units.filter(u=>u.inferred).length;
  if(m.units.length)panel.append(block('Сопоставлено · '+(m.units.length-added)+(added?' / Добавлено по допущению · '+added:''),
    table(['Установка','Строки','Аналог в модели','Задано, тыс. т/год','В модели, тыс. т/год','Допущения'],m.units.map(u=>[
      u.label,u.rows?.join(', ')||(u.inferred?'Добавлено':'—'),[u.groupId,GROUP_TYPES[u.type]?.label??u.type].filter(Boolean).join(' · '),
      amount(u.sourceKty),amount(u.capacityKty),u.note]))));
  if(m.unmapped.length)panel.append(block('Вне модели · '+m.unmapped.length,
    table(['Позиция','Строки','Причина'],m.unmapped.map(u=>[u.label,u.rows?.join(', '),u.note]))));
}
function drawings(panel,s,{images=[]}){
  const files=images.filter(x=>/^data:image\/(?:png|jpeg|webp|svg\+xml)[;,]/i.test(x.src));
  if(!files.length){panel.append(tag('p','В этом проекте нет исходных схем.'));return;}
  const controls=tag('div',null,'sr-tools'),viewport=tag('div',null,'sr-image'),image=tag('img');
  const scale=tag('output');
  let zoom=1;
  function resize(k,x=viewport.clientWidth/2,y=viewport.clientHeight/2){
    const before=zoom;
    zoom=Math.max(1,Math.min(10,k));
    const left=(viewport.scrollLeft+x)*zoom/before-x,top=(viewport.scrollTop+y)*zoom/before-y;
    image.style.width=Math.round(100*zoom)+'%';
    image.style.cursor=zoom>1?'zoom-out':'zoom-in';
    viewport.scrollLeft=left;
    viewport.scrollTop=top;
    scale.textContent=Math.round(100*zoom)+'%';
  }
  function display(index){
    resize(1);
    image.src=files[index].src;
    image.alt=files[index].title+' · '+s.site;
    viewport.scrollTop=viewport.scrollLeft=0;
  }
  const selector=select('Исходная схема',files.map((file,i)=>[i,file.title]),display);
  const natural=()=>image.naturalWidth/Math.max(1,viewport.clientWidth);
  image.onclick=e=>{
    const rect=viewport.getBoundingClientRect();
    resize(zoom>1?1:Math.max(2,natural()),e.clientX-rect.left,e.clientY-rect.top);
  };
  controls.append(selector,button('−',()=>resize(zoom/1.5)),scale,button('+',()=>resize(zoom*1.5)),
    button('1 : 1',()=>resize(natural())),button('По ширине',()=>resize(1)));
  viewport.tabIndex=0;
  viewport.append(image);
  panel.append(controls,viewport);
  display(0);
}

// A group profile has one product total, even when several sites share it.
// Use the frozen group run so hiding a site cannot change its siblings' error.
export function gasolineStudy(items){
  const periods=new Map();
  for(const {summary:s,id,label} of items){
    const r=s.gasoline;
    if(!r)continue;
    const period=r.year+'|'+!!r.scenario,code=s.group??s.site;
    if(!periods.has(period))periods.set(period,{year:r.year,scenario:!!r.scenario,groups:new Map()});
    const {groups}=periods.get(period);
    if(!groups.has(code))groups.set(code,{code,sites:[],target:r.target,
      before:r.grouped?r.groupBefore:r.before,after:r.grouped?r.groupAfter:r.after,
      road:r.grouped?r.groupRoad:r.road,roadBefore:r.grouped?r.groupRoadBefore:r.roadBefore});
    groups.get(code).sites.push({site:s.site,id,label});
  }
  const result=[];
  for(const {year,scenario,groups} of periods.values()){
    const rows=[...groups.values()];
    const comparable=rows.filter(r=>[r.target,r.before,r.after].every(known));
    const sum=fn=>comparable.length?comparable.reduce((total,row)=>total+fn(row),0):null;
    const target=sum(r=>r.target);
    const errors=key=>target>0?sum(r=>Math.abs(r[key]-r.target))/target*100:null;
    const roadSum=key=>comparable.every(r=>known(r[key]))?sum(r=>r[key]):null;
    result.push({year,scenario,rows,count:comparable.length,target,
      roadBefore:roadSum('roadBefore'),road:roadSum('road'),
      before:sum(r=>r.before),after:sum(r=>r.after),wapeBefore:errors('before'),wapeAfter:errors('after')});
  }
  return result.sort((a,b)=>a.year-b.year);
}

const periodTitle=r=>(r.scenario?'Сценарий':'Годовой профиль')+' · '+r.year;
function gasolineOverview(panel,items,show){
  const periods=gasolineStudy(items);
  const percent=n=>tag('span',known(n)?number.format(Math.round(n*10)/10)+' %':'—');
  panel.append(block('Отгрузка бензиновой смеси · тыс. т за 360 суток',
    table(['Период','WAPE до','WAPE после','Групп в расчёте','Источник','До','После'],
      periods.map(p=>[periodTitle(p),percent(p.wapeBefore),percent(p.wapeAfter),p.count+' из '+p.rows.length,
        amount(p.target),amount(p.before),amount(p.after)])),
    tag('p','WAPE — сумма абсолютных отклонений всех сопоставимых групп, делённая на их суммарный объём в источнике. Нулевой выпуск учтён. Группы без данных исключены из итогов. При нулевом общем объёме процент не рассчитывается.')));
  panel.append(block('Проверка качества отгруженных партий',
    table(['Период','Прошли до','Прошли после','Промышленный канал после'],
      periods.map(p=>[periodTitle(p),amount(p.roadBefore),amount(p.road),amount(difference(p.after,p.road))])),
    tag('p','В валовый объём смеси входят и промышленные партии. Для предварительной проверки АИ-92 применяются ИОЧ, сера и плотность. Полное соответствие стандарту по ним установить нельзя.')));
  for(const period of periods){
    const rows=period.rows.map(r=>{
      const links=tag('div',null,'sr-gas-links');
      for(const {site,label,id} of r.sites){
        const link=button(site,()=>show(id),'sr-link');
        link.title=label;links.append(link);
      }
      return [links,amount(r.target),amount(r.before),delta(difference(r.before,r.target)),
        amount(r.after),delta(difference(r.after,r.target)),amount(r.road)];
    });
    const grid=table(['Площадки группы','Источник','До','Δ до','После','Δ после','Прошли после'],rows);
    grid.classList.add('sr-all','sr-gas-groups');
    panel.append(block(periodTitle(period),tag('p','Одна строка на группу. Δ = отгрузка модели − источник. Выберите площадку для проверки смешения.'),grid));
  }
}

function gasoline(panel,s,{simulation:sim}){
  const r=sim?.calibration;
  if(!r){panel.append(tag('p','Для этой площадки нет результатов калибровки.'));return;}
  const heading=tag('div',null,'sr-status');
  heading.append(tag('b',periodTitle(r)+(r.grouped?' · Группа '+s.group:'')),tag('span','тыс. т за 360 суток'));
  const totals=r.grouped?{before:r.groupBefore,after:r.groupAfter}:r;
  const cards=tag('div',null,'sr-summary sr-gas-cards');
  for(const [title,value,hint] of [
    ['Автобензин в источнике',r.target,r.grouped?'Суммарно по группе':'Объём за год'],
    ['Отгрузка до калибровки',totals.before],
    ['Отгрузка после',totals.after]
  ]){
    const card=tag('div');
    card.append(tag('span',title),amount(value),tag('small',hint??'Δ к источнику '+quantity(difference(value,r.target),true)));
    cards.append(card);
  }
  panel.append(heading,cards,tag('p','Оба расчёта начинаются с пустой схемы. Здесь показаны результаты при создании проекта. Изменения рабочей схемы отражаются в «Балансе».'));
  if(r.grouped)panel.append(tag('p','Источник даёт общий объём по группе. Ниже показан вклад площадки '+s.site+'.'));
  const batch=block('Смешение на площадке '+s.site+' · расчёт после калибровки',
    table(['Выпуск базовой смеси','Выпуск смеси, включая эфиры','Отгрузка до','Отгрузка после'],
      [[amount(r.base),amount(r.output),amount(r.before),amount(r.after)]]),
    tag('p','Базовая смесь входит в общий выпуск. Часть продукции может оставаться в ёмкостях и трубопроводах.'));
  if(sim.run?.approx)batch.append(tag('p','Режим оценочный. Год рассчитан по средним расходам после пуска.','eng-warning'));
  if(r.metered?.length)batch.append(
    table(['Компонент','Источник','По документам','Закупка модели','В смеситель','Δ подачи','Продано отдельно'],r.metered.map(m=>[
      m.label,m.external?'Извне':'С установки',amount(m.kt),amount(m.external?m.received:null),
      amount(m.delivered),delta(difference(m.delivered,m.kt)),amount(m.shipped)])),
    tag('p','Δ подачи сравнивает доставленный объём с доступным по документам. Прямые продажи указаны по площадке в целом и исключены из отгрузки смеси. Поступление в парк может отличаться от расхода из-за запасов.'));
  else batch.append(tag('p','Нет показаний расходомеров на входе в смешение.'));
  if(r.quality){
    const q=r.quality;
    batch.append(table(['Отгрузка','Вся смесь','Прошли проверку АИ-92','Промышленный канал'],
      [['До',amount(r.before),amount(r.roadBefore),amount(difference(r.before,r.roadBefore))],
       ['После',amount(r.after),amount(r.road),amount(difference(r.after,r.road))]]),
      table(['Качество смеси','ИОЧ','Сера, мг/кг','Плотность, кг/м³'],
      [['Среднее по отгрузке',amount(q.ron),amount(q.sulfurPpm),amount(q.density)]]),
      tag('p','Проверка выполняется по каждой партии до усреднения. ИОЧ рассчитано по объёмным долям. Сера учитывается по массе. Трёх показателей недостаточно для подтверждения марки.'));
  }
  panel.append(batch);
  if(r.notes?.length)panel.append(block('Что влияет на расхождение',messages(r.notes)));
  const source=block('Компоненты по исходным документам',
    tag('p','Объёмы по документам и показания модели приведены отдельно. Наличие компонента на площадке само по себе не подтверждает его дозировку.'));
  const evidence={
    'full-sum':'Сумма перечисленных потоков совпадает с годовым выпуском группы в пределах одной тонны. Совпадение по массе не доказывает состав каждой партии.',
    'partial-sum':'Для совпадения с выпуском требуется оценить доли, которые ушли в другие продукты или на отдельную отгрузку.',
    'unresolved':'Из доступных данных нельзя однозначно восстановить пропорции всех компонентов.'
  }[r.coverage];
  if(evidence)source.append(tag('p',evidence));
  if(r.components?.length){
    const showAvailable=r.components.some(x=>known(x.availableKt)&&x.availableKt!==x.kt);
    source.append(table(['Внутренний поток','Ячейка',...(showAvailable?['Доступно']:[]),'Оценка для смеси','Основание'],
      r.components.map(x=>[x.label,x.ref,...(showAvailable?[amount(x.availableKt)]:[]),amount(x.kt),
        [x.formula?'='+x.formula:'',x.note].filter(Boolean).join(' · ')||'—'])));
  }
  if(r.imports?.length)source.append(table(['Внешняя поставка','Ячейка','Объём','Компонент','Комментарий'],
    r.imports.map(x=>[x.label,x.ref,amount(x.kt),x.confidence==='confirmed'?'Подтверждён':'Не установлен',
      [x.proxy?'Свойства аналога.':'',x.note].filter(Boolean).join(' ')||'—'])));
  else source.append(tag('p','В источнике не выделены внешние поставки для бензинового смешения.'));
  panel.append(source,tag('p','Прочерк означает отсутствие данных или неприменимый показатель.'));
}

export function showSourceReview({id,items,openSite,openDialog=dialog=>dialog.showModal()}){
  if(!items.length)return;
  const dialog=tag('dialog',null,'engineering-window source-review');
  dialog.setAttribute('aria-label','Сверка с источником');
  const head=tag('div',null,'eng-head'),form=tag('form'),close=tag('button','×','eng-icon');
  form.setAttribute('method','dialog');
  close.setAttribute('aria-label','Закрыть');
  form.append(close);
  const nav=tag('div',null,'sr-nav'),panel=tag('div',null,'sr-panel');
  const selected=items.find(x=>x.id===id);
  const picker=select('Площадка для сверки',items.map(x=>[x.id,x.label]),key=>render(key,tab===overview?compare:tab));
  const go=button('Открыть площадку',()=>{close.click();openSite(picker.value);},'action');
  head.append(tag('h2','Сверка с источником'),picker,go,form);
  const tabs=[[compare,'Сопоставление'],[streams,'Потоки'],[units,'Установки'],[drawings,'Схемы'],[overview,'Все площадки · '+items.length]];
  if(items.some(x=>x.summary.gasoline))tabs.push([gasoline,'Бензины']);
  let tab=selected?compare:overview,current,request,revision=0;
  for(const [view,label] of tabs)nav.append(button(label,()=>render(picker.value,
    view===gasoline&&tab===overview?gasolineOverview:view)));
  async function render(key,view){
    const token=++revision;
    const all=view===overview||view===gasolineOverview;
    tab=view;
    picker.value=key;
    go.hidden=key===id||all;
    picker.hidden=all;
    panel.classList.toggle('sr-overview',view===overview);
    const active=view===gasolineOverview?gasoline:view;
    for(const [i,control] of Array.from(nav.children).entries())control.setAttribute('aria-pressed',String(tabs[i][0]===active));
    panel.replaceChildren();
    panel.scrollTop=0;
    function gasSelector(){
      const choices=tag('div',null,'sr-filters sr-gas-selector');
      for(const [page,label] of [[gasoline,'Площадка · '+items.find(x=>x.id===key).summary.site],[gasolineOverview,'Сводка по группам']]){
        const toggle=button(label,()=>render(key,page));
        toggle.setAttribute('aria-pressed',String(page===view));
        choices.append(toggle);
      }
      panel.append(choices);
    }
    if(view===overview){overview(panel,items,k=>render(k,compare));return;}
    if(view===gasolineOverview){gasSelector();gasolineOverview(panel,items,k=>render(k,gasoline));return;}
    panel.append(tag('p','Загрузка данных…'));
    try{
      const item=items.find(x=>x.id===key);
      if(current!==item){current=item;request=item.detail();}
      const data=await request;
      if(revision!==token||!dialog.hasAttribute('open'))return;
      panel.replaceChildren();
      if(view===gasoline)gasSelector();
      view(panel,item.summary,data);
    }catch{
      if(revision!==token||!dialog.hasAttribute('open'))return;
      current=null;
      panel.replaceChildren(tag('p','Не удалось открыть сверку. Повторите выбор площадки.','eng-warning'));
    }
  }
  dialog.append(head,nav,panel);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);
  openDialog(dialog);
  render((selected??items[0]).id,tab);
  return dialog;
}

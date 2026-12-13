import {fuelLabels} from './model/fuel-classes.mjs';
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
  if(items.some(x=>x.summary.operation))panel.append(tag('p','Откройте «Диагностику» для сравнения отгрузки и простоев по всем площадкам.'));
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
    if(sim.operation)start.append(tag('p','Простои, фактическая подача по расчёту и пути отгрузки доступны на вкладке «Диагностика».'));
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
  if(sim?.operation)panel.append(block('План и годовой пуск · '+flowUnit,
    tag('p','Причины простоев и назначения потоков показаны на вкладке «Диагностика».'),
    table(['Код','Установка','Задание схемы','План','За год','Загрузка за год'],sim.operation.diagnostics.map(g=>[
      g.id,g.label,amount(g.source?.kt),ktValue(g.expected),ktValue(g.tonnes),loadFactor(g.load)]))));
  else if(sim?.groups?.length)panel.append(block('Загрузка установок · стационарный план',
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
  if(s.utility?.dispatch)batch.append(tag('p','Выпуск и подача учитывают смешение перед отгрузкой. При повторном смешении бензина к подаче добавляются только новые компоненты. Состав итоговых смесей приведён на вкладке «ТЗП и выпуск».'));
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


const classNames=['К5','К4','К3','К2','вне классов',null];
const classKeys=['K5','K4','K3','K2','outside','unknown'];
const classHead=['К5','К4','К3','К2','Вне классов','Нет данных'];
const fuels=[['gasoline','Автобензин'],['diesel','ДТ']];
const sumBy=(rows,f)=>rows.reduce((s,r)=>s+f(r),0);
const classValues=levels=>classKeys.map(k=>amount(levels[k]/1000));
const fromSource=(grades,product)=>classNames.map(name=>sumBy(grades.filter(g=>g.product===product&&g.ecoClass===name),g=>g.kt));

// Document grades are published at group level. Simulated sales and pools
// stay within a site, including groups with more than one refinery.
export function fuelStudy(items){
  const periods=new Map();
  for(const item of items){
    const {gasoline:r,fuels:f,group,site}=item.summary;
    if(!r||!f)continue;
    const key=r.year+'|'+!!r.scenario;
    if(!periods.has(key))periods.set(key,{year:r.year,scenario:!!r.scenario,groups:new Map(),sites:[]});
    const p=periods.get(key);
    if(!p.groups.has(group??site))p.groups.set(group??site,f.grades);
    p.sites.push(item);
  }
  return [...periods.values()].map(({year,scenario,groups,sites})=>({
    year,scenario,sites,grades:[...groups.values()].flat()
  })).sort((a,b)=>a.year-b.year);
}

function fuelOverview(panel,items,show){
  panel.append(tag('p','Тыс. т за год. В источнике каждая группа учтена один раз. Марка бензина и экологический класс проверяются раздельно. «Вне классов» и отсутствие данных сохранены как разные категории.'));
  for(const {year,scenario,sites,grades} of fuelStudy(items)){
    const source=fuels.map(([product,title])=>{
      const values=fromSource(grades,product);
      return [title,...values.map(amount),amount(sumBy(values,v=>v))];
    });
    const title=periodTitle({year,scenario});
    const section=block(title+' · состав выпуска по документам',
      table(['Продукт',...classHead,'Всего в строках'],source),
      tag('p','Суммируются положительные строки источника. В сценариях без разбивки по классам весь указанный объём попадает в «Нет данных».'));
    const exceptions=sites.filter(({summary:s})=>s.fuels.paired&&s.fuels.grades.some(g=>g.product==='gasoline'&&['К2','К3','К4'].includes(g.ecoClass)));
    if(exceptions.length){
      section.append(tag('h3','Как класс меняет достижимый выпуск бензина'),
        table(['Площадка','Заказ К2–К4','Все марки К5','Классы из таблицы','Δ выпуска'],exceptions.map(({summary:s,id})=>{
          const {k5,observed}=s.fuels.paired;
          return [button(s.site,()=>show(id),'sr-link'),amount(sumBy(fromSource(s.fuels.grades,'gasoline').slice(1,4),x=>x)),
            amount(k5/1000),amount(observed/1000),delta((observed-k5)/1000)];
        })),
        tag('p','Парный расчёт выполнен только для площадок, где в документах указаны К2–К4. Обе программы используют одинаковые компоненты и ограничения спроса по маркам. Оценка относится к смешению и не увеличивает физическую отгрузку модели.'));
    }
    const grid=table(['Площадка','Продукт','По документам К2–К4','Вне классов в источнике','Модель К5','Модель К2–К4','Прочие партии модели'],
      sites.flatMap(({summary:s,id})=>fuels.map(([product,label])=>{
        const q=s.fuels[product],src=fromSource(s.fuels.grades,product),single=!s.gasoline.grouped&&sumBy(src,x=>x)>0&&!src[5];
        return [button(s.site,()=>show(id),'sr-link'),label,amount(single?src[1]+src[2]+src[3]:null),amount(single?src[4]:null),
          amount(q.K5/1000),amount((q.K4+q.K3+q.K2)/1000),amount((q.outside+q.unknown)/1000)];
      })));
    grid.classList.add('sr-all','sr-gas-groups','sr-fuel-sites');
    section.append(tag('h3','По площадкам · предварительная оценка проданных партий'),grid,
      tag('p','В модели учтены доступные критерии класса, плотность и ИОЧ ≥ 92 либо ЦЧ ≥ 51. Прочерк в источнике означает, что положительной разбивки для отдельной площадки нет. Выберите код, чтобы увидеть ячейки и причины отклонений.'));
    panel.append(section);
  }
}

function fuelReview(panel,s,{simulation:sim}){
  const c=sim.calibration,f=c?.fuels,run=sim.run;
  if(!f||!run?.classes){panel.append(tag('p','Нет расчёта по классам.'));return;}
  const headline=tag('div',null,'sr-status');
  headline.append(tag('b',periodTitle(c)+' · '+s.site),tag('span','тыс. т за 360 суток'));
  panel.append(headline,tag('p','Сверка зафиксирована при калибровке. Текущие продажи и результат изменения схемы доступны в «Балансе». Класс по неполным анализам не подтверждает право на реализацию топлива на АЗС.'));
  const doc=block('Марки и классы в источнике'+(c.grouped?' · вся группа '+s.group:''));
  if(f.grades.length)doc.append(table(['Продукт','Марка или сезон','Экокласс','Объём','Ячейка'],f.grades.map(g=>[
    g.product==='gasoline'?'Автобензин':'ДТ',g.grade,g.ecoClass??'Не указан',amount(g.kt),g.ref])));
  else doc.append(tag('p','В источнике нет положительных объёмов с разбивкой по маркам.'));
  if(c.grouped)doc.append(tag('p','Распределение групповых объёмов между площадками неизвестно. Все расчёты ниже относятся только к выбранной площадке.'));
  if(f.notes?.length)doc.append(messages(f.notes));
  panel.append(doc);
  if(f.contracts){
    const {k5,observed}=f.contracts;
    const plan=block('Одинаковая подача · два задания на смешение',table(['Доступно','Только К5','Классы из таблицы','Разница'],
      [[amount(observed.available/1000),amount(k5.total/1000),amount(observed.total/1000),delta((observed.total-k5.total)/1000)]]),
      table(['Цель из источника','Предел спроса','Расчёт по классам','Не покрыто'],
        observed.grades.map(g=>['АИ-'+g.ron+' · К'+g.ecoClass.slice(1),amount(g.cap/1000),amount(g.tonnes/1000),amount((g.cap-g.tonnes)/1000)])),
      tag('p','Один и тот же набор компонентов распределён между заказами в пределах объёмов по маркам. «ОЧ 95 и выше» проверяется по минимальным требованиям АИ-95. Топливо вне классов в задание не входит. Масса, доступная для смешения, остаётся неизменной.'));
    if(observed.grades.some(g=>g.ecoClass!=='K5')&&run.receipts.lots.length){
      const detail=tag('details');
      detail.append(tag('summary','Какие компоненты удалось вовлечь при изменении класса'),
        table(['Компонент','Источник','Сера, мг/кг','Доступно','Только К5','По заказам','Δ вовлечения'],
          run.receipts.lots.map((l,i)=>[l.label,l.tank,amount(l.quality.sulfurMgKg),amount(l.available/1000),
            amount(k5.used[i]/1000),amount(observed.used[i]/1000),delta((observed.used[i]-k5.used[i])/1000)])),
        tag('p','Отбор приведён за год по входам в смешение. База, повторно направленная на смешение, исключена. При нескольких оптимальных рецептурах распределение отдельных компонентов может меняться.'));
      plan.append(detail);
    }
    panel.append(plan);
  }
  const rows=[];
  for(const [product,title] of fuels){
    const q=run.classes[product];
    for(const [field,text] of [['sulfur','по сере'],['screened','по анализам'],['indicative','с условиями по марке']])
      rows.push([title+' · '+text,...classValues(q[field]),amount(q.totalT/1000)]);
  }
  const check=block('Что отгрузила модель · все каналы',
    table(['Проверка',...classHead,'Всего'],rows),
    tag('p','В каждой строке партия учтена один раз в самом высоком подходящем классе. Строки между собой не складываются. «По анализам» охватывает известные свойства по ТР ТС 013/2011 для лета. Последняя строка дополнительно проверяет плотность и ИОЧ ≥ 92 или ЦЧ ≥ 51. Показатели зимнего ДТ требуют отдельной проверки.'));
  if(run.approx)check.append(tag('p','Годовой режим оценочный. Использовано распределение партий в измеренном окне после пуска.','eng-warning'));
  for(const [product,title] of fuels){
    const q=run.classes[product];
    if(!q.totalT)continue;
    const fields=[...new Set([...Object.keys(q.failed),...Object.keys(q.missing)])];
    const details=tag('details');
    details.append(tag('summary',title+' · отклонения от К5 и пробелы в анализах'),
      tag('p','Массы по показателям могут пересекаться. Класс предварительно определён по неполному анализу для '+quantity(q.partialT/1000)+' тыс. т.'),
      table(['Показатель','Отклонение','Нет измерения'],fields.map(key=>[fuelLabels[key]??(key==='densityKgM3'?'Плотность, кг/м³':key),amount((q.failed[key]??0)/1000),amount((q.missing[key]??0)/1000)])));
    check.append(details);
  }
  panel.append(check);
  if(f.plan){
    const plan=f.plan;
    panel.append(block('Программа по четырём маркам К5 без лимита спроса',
      tag('p','Доступно '+quantity(plan.available/1000)+' тыс. т, в смесь направлено '+quantity(plan.total/1000)+', остаток '+quantity(plan.left/1000)+'. Исключено из-за неполного анализа '+quantity(f.excludedT/1000)+' тыс. т.'),
      table(['Марка','Выпуск','ИОЧ','МОЧ','Сера, мг/кг','Бензол','Ароматика','Олефины','Кислород','ДНП, кПа'],
        plan.grades.map(g=>['АИ-'+g.ron,amount(g.tonnes/1000),...['ron','mon','sulfurMgKg','benzeneVolPct','aromaticsVolPct','olefinsVolPct','oxygenWtPct','vaporPressureKPa'].map(k=>amount(g.quality?.[k]))])),
      tag('p','Вариант с общим парком и условными индексами цен. Олефины, ароматика и бензол даны в % об., кислород в % масс. Для части свойств использованы оценки. Сезон, марки и закупку можно изменить в окне «Смешение продуктов».')));
  }
  const routes=run.routes.filter(r=>r.tonnes>.001&&r.material!==M.hydrogen);
  if(routes.length){
    const unit=type=>GROUP_TYPES[type]?.label??GROUP_TYPES[type]?.name??type;
    panel.append(block('ГФУ, алкилирование и бензин КК · подача между установками',
      table(['Поток','Откуда','Куда','Получено','Сера, мг/кг','ИОЧ','Олефины, % об.'],routes.map(r=>[
        MATERIALS[r.material],unit(r.from),unit(r.to),amount(r.tonnes/1000),amount(r.quality.sulfurMgKg),amount(r.quality.ron),amount(r.quality.olefinsVolPct)])),
      tag('p','Показания на входе получателя включают рециклы и не суммируются с выпуском товарной продукции.')));
  }
}

const flowUnit='тыс. т за 360 суток';
const opName=g=>g.id+' · '+g.label;
const ktValue=tonnes=>amount(known(tonnes)?tonnes/1000:null);
function operatingOverview(panel,items,show){
  panel.append(tag('p','Два пуска на пустой схеме, до и после пересчёта. Все массы в тыс. т за 360 суток. Звёздочкой отмечена оценка по средним расходам. Выберите код для разбора потоков и простоев.'));
  for(const mode of [false,true]){
    const rows=items.filter(x=>x.summary.operation&&!!x.summary.gasoline?.scenario===mode);
    if(!rows.length)continue;
    const data=rows.map(x=>x.summary.operation);
    const total=key=>sumBy(data,r=>r[key]);
    const cards=tag('div',null,'sr-summary');
    for(const [label,metric,detail] of [
      ['Простой',total('priorIdle')+' → '+total('idle'),'Порог 1 т за год · из '+(total('units')-sumBy(data,r=>r.newUnits??0))+' → '+total('units')],
      ['Без пути подачи',total('disconnectedBefore')+' → '+total('disconnected'),'Обязательные входы'],
      ['Без пути отвода',total('stranded'),'После проверки обвязки']
    ]){
      const card=tag('div');
      card.append(tag('span',label),tag('span',metric),tag('small',detail));cards.append(card);
    }
    const grid=table(['Площадка','Нефть','Весь вход','Продано до','Продано','В т. ч. компоненты','Отвод','Δ запаса','Простой','Без подачи¹'],rows.map(({summary:s,id})=>{
      const {original:o,actual:r,priorIdle,idle,disconnected}=s.operation;
      const link=button(s.site,()=>show(id),'sr-link');
      const sold=amount(r.sold);
      if(r.approx)sold.append(' *');
      return [link,amount(r.crude),amount(r.input),amount(o.sold),sold,amount(r.intermediate),amount(r.offsite),amount(r.stocks),
        tag('span',priorIdle+' → '+idle,idle?'sr-diff':'sr-match'),amount(disconnected)];
    }));
    grid.classList.add('sr-operations','sr-all');
    panel.append(block(periodTitle(rows[0].summary.gasoline)+' · '+rows.length,cards,grid));
  }
  panel.append(tag('p','¹ Число установок без пути подачи хотя бы по одному обязательному входу. В общий вход входят нефть, другие закупки и вспомогательные среды. Отвод включает дренажи, технологические газы, отходы и учтённые потери.'));
}

function operatingReview(panel,s,{simulation:sim}){
  const {operation:op,repair,run}=sim;
  if(!op){panel.append(tag('p','Для этой версии нет пары годовых прогонов.'));return;}
  const {original:o,actual:r,priorIdle,idle,trace,started,stopped,disconnected,stranded}=op.metrics;
  panel.append(tag('p',periodTitle(s.gasoline)+' · '+s.site+' · '+flowUnit+'. Сверка двух версий исходного проекта с пустыми ёмкостями. Изменения вашей копии учитываются в разделе «Баланс».'));
  const summary=tag('div',null,'sr-summary sr-operation-cards');
  for(const [label,value,hint] of [
    ['Нефтяное сырьё',r.crude,'Задание '+quantity(sim.targetCrude)],
    ['Продано',r.sold,'Из них полупродуктов '+quantity(r.intermediate)],
    ['Отвод без продажи',r.offsite,'Из него потерь '+quantity(r.loss)]
  ]){
    const card=tag('div');card.append(tag('span',label),amount(value),tag('small',hint));summary.append(card);
  }
  panel.append(summary);
  const primary=op.diagnostics.filter(g=>g.feeds.some(f=>f.material===M.crude));
  const ceiling=sumBy(primary,g=>g.capacityT)/1000;
  if(primary.length&&ceiling<sim.targetCrude-.001)panel.append(tag('p',
    'Задание выше мощности первичной переработки. За 8 640 ч '+primary.map(g=>g.id).join(' и ')+
    ' вместе могут принять до '+quantity(ceiling)+' тыс. т. До задания не хватает '+quantity(sim.targetCrude-ceiling)+
    ' тыс. т даже при полной загрузке.','eng-warning'));
  if(!sim.converged)panel.append(tag('p','Свойства потоков в стационарном плане не сошлись за семь итераций. Для сравнения использован годовой пуск.','eng-warning'));
  panel.append(block('Куда ушла масса',
    table(['Пуск','Нефть','Другой вход','Весь вход','Продано','Отвод','Δ запаса','Невязка, т'],
      [o,r].map((x,i)=>[(i?'После':'До')+(x.approx?' *':''),amount(x.crude),amount(x.input-x.crude),amount(x.input),
        amount(x.sold),amount(x.offsite),amount(x.stocks),delta(x.residualT)])),
    tag('p','Весь вход = продажи + отвод + изменение запасов. Перекачки внутри НПЗ исключены. Продажа компонента учитывается даже при отсутствии готового топлива.'+
      (o.approx||r.approx?' * Для неустойчивого режима после пуска использована оценка по средним расходам.':'')),
    table(['Другие поступления','Масса','Отвод без продажи','Масса'],(()=>{
      const other=run.inputs.filter(x=>x.material!==M.crude);
      return Array.from({length:Math.max(1,other.length,run.discharges.length)},(_,i)=>{
        const a=other[i],b=run.discharges[i];return [a?.label,amount(a?.value),b?.label,amount(b?.value)];
      });
    })())));
  const ranking=['idle','trace','low','running'];
  const labels={idle:'Простой',trace:'Менее 1 %',low:'Ниже плана',running:'В работе'};
  const units=op.diagnostics.slice().sort((a,b)=>ranking.indexOf(a.status)-ranking.indexOf(b.status));
  const grid=table(['Установка','Было','План','За год','Загрузка','Режим и причины'],units.map(g=>{
    const details=tag('details');
    details.append(tag('summary','Входы и задание'));
    if(g.source)details.append(tag('p','По схеме '+quantity(g.source.kt)+' · '+g.source.ref));
    if(g.priorReason)details.append(tag('p','До проверки · '+g.priorReason));
    if(g.feeds.length)details.append(messages(g.feeds.map(f=>MATERIALS[f.material]+' · '+quantity(f.tonnes/1000)+' от '+f.sources.join(', '))));
    const name=tag('div',opName(g));
    name.append(details);
    const status=tag('div',null,'sr-cause');
    status.append(tag('b',labels[g.status],g.status==='running'?'sr-match':'sr-diff'));
    if(g.reason)status.append(tag('p',g.reason));
    return [name,ktValue(g.was),ktValue(g.expected),ktValue(g.tonnes),loadFactor(g.load),status];
  }));
  grid.classList.add('sr-duties');
  panel.append(block('Установки · простой '+priorIdle+' → '+idle+' из '+(units.length-(op.metrics.newUnits??0))+' → '+units.length,
    tag('p','Приступили к переработке · '+started+'   /   Остановились · '+stopped+'   /   Загрузка ниже 1 % без простоев · '+trace+
      '. Нет пути подачи · '+disconnected+'   /   Нет пути отвода · '+stranded+'.'),
    tag('p','Простой означает менее 1 т за год. «Ниже плана» означает выполнение менее 90 % стационарного плана. Расход по первой стадии не суммируется с другими стадиями. Задания из исходных схем являются расчётными ориентирами.'),
    grid));
  const route=rows=>{
    if(!rows.length)return '—';
    const entry=x=>opName(x)+' · '+quantity(x.tonnes/1000);
    if(rows.length===1)return entry(rows[0]);
    const list=tag('details');
    list.append(tag('summary',entry(rows[0])+' и ещё '+(rows.length-1)),messages(rows.slice(1).map(entry)));
    return list;
  };
  const blends=run.gate?.pools??[];
  panel.append(block('Отгрузка по потокам',
    tag('p','Показания линий до терминала могут отличаться от продаж из-за запасов, отбора на топливо и смешения перед отгрузкой. Внутренние передачи не складываются с продажами.'),
    table(['Материал','Продано',...(blends.length?['Из них после смешения']:[]),'На терминал от','На переработку в'],op.sold.map(x=>[
      x.label,amount(x.value),...(blends.length?[ktValue(sumBy(blends.filter(p=>p.material===x.material),p=>p.tonnes))]:[]),
      route(x.outlets),route(x.downstream)]))));
  const edits=block('Изменения обвязки · добавлено '+repair.added.length+' · расширено '+op.changed.length);
  if(repair.notes.length)edits.append(messages(repair.notes));
  if(repair.added.length)edits.append(table(['Линия','Откуда','Куда','Поток','Основание'],repair.added.map(e=>[
    e.id,e.fromGroupId,e.toGroupId,MATERIALS[e.material]+(e.material===e.acceptedMaterial?'':' → '+MATERIALS[e.acceptedMaterial]),e.ref??'Совместимое питание на площадке'])));
  if(op.changed.length)edits.append(table(['Линия','Откуда','Куда','Поток','Было, т/ч','Стало, т/ч'],op.changed.map(e=>[
    e.id,e.from,e.to,MATERIALS[e.material],amount(e.previousTph),amount(e.capacityTph)])));
  panel.append(edits);
}

// Combine only comparable annual boundaries. A single source profile may
// cover multiple sites. The run meters themselves belong to each site.
export function utilityGroups(items){
  const unique=new Map();
  for(const {summary:{utility:u}} of items){
    if(u?.comparable)unique.set(u.group,u.aggregate);
  }
  const all=[...unique.values()];
  const stats=rows=>{
    const sum=k=>sumBy(rows,x=>x[k]);
    const crude=sum('crude'),fuel=sum('fuel'),loss=sum('loss');
    return [rows.length,crude,fuel,loss,crude?(fuel+loss)/crude*100:null];
  };
  return [all,all.filter(x=>x.gas>0),all.filter(x=>x.gas===0),all.filter(x=>!known(x.gas))].map(stats);
}

const poolTitles={gasoline:'Бензин',diesel:'ДТ',kerosene:'Керосиновый компонент',fuelOil:'Остаточное топливо'};
const dispatchMode={gas:'Печи с подпиткой газом',own:'Своё топливо для печей',chp:'ТЭЦ и котёл с подпиткой газом'};
const pooledT=d=>sumBy(Object.values(d.poolT),t=>t);
const millions=rubles=>delta(rubles/1e6);

// One dispatch per run, including sites which share an annual profile.
// Weight the model by its own crude receipts, separately from source totals.
export function dispatchTotals(items){
  const sites=items.filter(x=>x.summary.utility?.dispatch);
  const total=f=>sumBy(sites,x=>f(x.summary.utility.dispatch));
  const crudeT=sumBy(sites,x=>x.summary.operation.actual.crude)*1000;
  const ownFuelT=total(d=>d.ownFuelT),externalFuelT=total(d=>d.externalFuelT),lossT=total(d=>d.lossT);
  const pct=t=>crudeT>0?100*(t+lossT)/crudeT:null;
  return {ownFuelT,externalFuelT,lossT,ownPct:pct(ownFuelT),grossPct:pct(ownFuelT+externalFuelT),
    divertedT:total(d=>d.divertedT),poolGainRubles:total(d=>d.poolGainRubles),
    poolT:Object.fromEntries(Object.keys(poolTitles).map(k=>[k,total(d=>d.poolT[k])]))};
}

// The source may aggregate several sites. Compare the two ratios on the
// same cohort, weighting each side by its own throughput after exclusions.
export function dispatchComparison(rows){
  const comparable=rows.filter(x=>x.summary.utility?.dispatch&&x.summary.utility.comparable);
  if(!comparable.length)return null;
  const [groups,,,,sourcePct]=utilityGroups(comparable)[0];
  const {ownPct,grossPct}=dispatchTotals(comparable);
  return {groups,sites:comparable.length,sourcePct,ownPct,grossPct};
}
function dispatchOverview(section,rows,show){
  const sites=rows.filter(x=>x.summary.utility.dispatch);
  if(!sites.length)return;
  const sum=dispatchTotals(sites);
  const matched=dispatchComparison(sites);
  const gaps=sites.filter(x=>x.summary.utility.dispatch.gasGapT>1);
  const siteLabel=({summary:s,id})=>{
    const link=button(s.site,()=>show(id),'sr-link');
    const {mode}=s.utility.dispatch;
    if(mode==='gas')return link;
    const label=tag('div',null,'sr-dispatch-site');
    label.append(link,tag('small',dispatchMode[mode]));
    return label;
  };
  const grid=(columns,values)=>{
    const all=table(['Площадка',...columns],[
      ['Итого',...values(sum)],
      ...sites.map(x=>[siteLabel(x),...values(x.summary.utility.dispatch,x.summary)])
    ]);
    all.classList.add('sr-all','sr-operations','sr-dispatch');
    return all;
  };
  section.append(tag('h4','Расход топлива в годовом расчёте'));
  if(matched)section.append(tag('p','Сопоставимая выборка · площадок '+matched.sites+', профилей '+matched.groups+
    '. ТЗП по исходным данным '+amount(matched.sourcePct)+' %, в расчёте со своим топливом '+amount(matched.ownPct)+
    ' %, с учётом внешнего топлива '+amount(matched.grossPct)+' %. Обе стороны взвешены по собственному объёму сырья.'));
  if(gaps.length)section.append(tag('p','В профиле закупка газа равна нулю. В расчёте осталась потребность в метане, тыс. т · '+
    gaps.map(({summary:s})=>s.site+' — '+ktValue(s.utility.dispatch.gasGapT)).join(', ')+'.','eng-warning'));
  section.append(
    tag('p','Без пометки у площадки печи используют заводской газ и покупной метан. В режиме «Своё топливо для печей» до закупки метана также используются СУГ и остатки. Этот режим сохраняет внешние поставки пара и электричества.'),
    grid(['Источник, %','Свои ТЗП, %','Все ТЗП, %','Своё топливо','Внешнее¹','Потери','Из продаж²'],
      (d,s)=>[amount(s?.utility.pct),amount(d.ownPct),amount(d.grossPct),ktValue(d.ownFuelT),
        ktValue(d.externalFuelT),ktValue(d.lossT),ktValue(d.divertedT)]),
    tag('p','Обе доли включают потери. Итог модели взвешен по принятой нефти на показанных площадках. ¹ Включая топливо неизвестного происхождения. ² Часть своего топлива, снятая с продажи.'),
    disclosure('Смешение перед отгрузкой · '+quantity(pooledT(sum)/1000)+' тыс. т',
      grid([...Object.values(poolTitles),'Всего','Δ выручки, млн ₽'],d=>[
        ...Object.keys(poolTitles).map(k=>ktValue(d.poolT[k])),ktValue(pooledT(d)),millions(d.poolGainRubles)]),
      tag('p','Выпуск пулов уже входит в отгрузку. Он включает смеси и компоненты, подходящие по качеству без смешения. Изменение выручки рассчитано относительно раздельной продажи компонентов по ценам модели.')));
}

function utilityOverview(panel,items,show){
  panel.append(tag('p','ТЗП — топливные затраты и потери в процентах от нефтяного сырья. Массы в тыс. т за 360 суток, пусковой H₂ в тоннах. Нажмите код для проверки по исходным строкам, потребителям и партиям.'));
  const periods=new Map();
  for(const x of items.filter(x=>x.summary.utility)){
    const title=periodTitle(x.summary.gasoline);
    if(!periods.has(title))periods.set(title,[]);
    periods.get(title).push(x);
  }
  for(const [title,rows] of periods){
    const scenario=rows[0].summary.gasoline.scenario;
    const section=block(title+' · '+rows.length);
    dispatchOverview(section,rows,show);
    if(!scenario){
      const labels=['Сопоставимые группы','Есть закупка газа','Указан ноль','Газ не раскрыт'];
      section.append(table(['Граница профиля','Групп','Сырьё','Топливо','Потери','ТЗП, %'],
        utilityGroups(rows).map((values,i)=>[labels[i],...values.map(amount)])),
        tag('p','Доли взвешены по сырью. Общий профиль нескольких площадок учтён один раз. Исключены профили с другой границей подготовки газа и конденсата. Закупка газа может целиком приходиться на производство водорода.'));
    }
    const grid=table(['Площадка','Источник, %','Своя ТЭЦ, %','С газом, %','Дефицит ТЭЦ, ГВт·ч','Пуск H₂, т','Импорт H₂¹','ДТ >10 ppm','Кандидаты²','П/ф всего','Без передела'],rows.map(({summary:s,id})=>{
      const u=s.utility;
      return [button(s.site,()=>show(id),'sr-link'),amount(u.pct),amount(u.ownPct),amount(u.gasPct),
        amount(u.deficit/1000),amount(u.startH2T),ktValue(u.continuousH2T),ktValue(u.highT),ktValue(u.screenedT),amount(u.sales.total),amount(u.sales.noProcess)];
    }));
    grid.classList.add('sr-utilities','sr-all');
    section.append(tag('h4','Условные варианты энергоснабжения и диагностика выпуска'),grid);
    panel.append(section);
  }
  panel.append(tag('p','«Своя ТЭЦ» и «С газом» показывают долю собственного топлива и потерь при двух условных вариантах энергоснабжения. При дефиците учтена только покрытая часть. ¹ Прочие закупки H₂ без пусковой партии. ДТ свыше 10 ppm включает только товарные партии. ² Кандидаты на ДТ — проданные компоненты, у которых средние показатели серы, плотности и цетанового числа укладываются в ограничения модели. Входят в общий объём полуфабрикатов. Отсутствие следующего передела само по себе не означает ошибку.'));
}
function disclosure(title,...body){
  const details=tag('details');
  details.append(tag('summary',title),...body);return details;
}
function dispatchReview(panel,run,d){
  const {fuel:f,gate:g}=run;
  const {totals:t}=f.actual;
  const mode=dispatchMode[d.mode];
  const energy=block('Годовой расход топлива · '+mode,
    table(['Топливо и потери','Собственное','Внешнее¹','Всего'],[
      ['Установки',ktValue(f.explicitOwnT),ktValue(f.explicitT-f.explicitOwnT),ktValue(f.explicitT)],
      ['Выжиг кокса',ktValue(f.burnedCokeT),'—',ktValue(f.burnedCokeT)],
      ['Дополнительное топливо',ktValue(t.ownFuelT),ktValue(t.methaneT),ktValue(t.ownFuelT+t.methaneT)],
      ['Технологические потери',ktValue(d.lossT),'—',ktValue(d.lossT)],
      ['Итого',ktValue(t.ownFuelLossT),ktValue(d.externalFuelT),ktValue(t.grossFuelLossT)]
    ]),
    tag('p','¹ Включая топливо неизвестного происхождения. На дополнительное топливо направлено '+quantity(t.offsiteUsedT/1000)+
      ' тыс. т из отвода и '+quantity(t.divertedT/1000)+' тыс. т из продаж. Дополнительно закуплено '+quantity(t.methaneT/1000)+
      ' тыс. т метана. Метан на производство водорода учтён отдельно.'),
    table(['Энергия топлива, ГВт·ч','Печи','ТЭЦ','Котёл','Итого'],[
      ['По низшей теплоте сгорания',...[t.furnaceKWh,t.chpKWh,t.boilerKWh,t.fuelKWh].map(v=>amount(v/1e6))]]));
  if(d.mode==='own')energy.append(tag('p','Печи используют заводской газ, СУГ и остаточные потоки. При нехватке топлива модель докупает метан. Дополнительная генерация электроэнергии и пара не предусмотрена.'));
  const fuels=new Map();
  for(const row of f.actual.withdrawals){
    const {material:m}=row;
    if(!fuels.has(m))fuels.set(m,{offsite:0,sale:0});
    fuels.get(m)[row.from]+=row.tonnes;
  }
  if(fuels.size)energy.append(table(['Своё доп. топливо','Из отвода','Из продаж','На сжигание'],
    [...fuels].map(([m,r])=>[MATERIALS[m],ktValue(r.offsite),ktValue(r.sale),ktValue(r.offsite+r.sale)])));
  const streams=f.pools.filter(x=>x.soldT||x.offsiteT||x.receivedT||x.producedT||x.consumedT);
  if(streams.length)energy.append(disclosure('Баланс газа, СУГ и остатков',
    table(['Материал','Приём','Выпуск','Расход','Отвод','Продажи'],streams.map(x=>[
      x.label,...[x.receivedT,x.producedT,x.consumedT,x.offsiteT,x.soldT].map(ktValue)])),
    tag('p','Здесь показано движение материалов после отбора на топливо и смешения. Изменения запасов и переклассификацию смотрите в годовом балансе.')));
  const blends=block('Смешение перед отгрузкой',
    table(['До отбора','На топливо','Итоговая отгрузка','Из них через пулы'],[
      [ktValue(g.soldBeforeT),ktValue(d.divertedT),amount(run.sold),ktValue(pooledT(d))]]));
  if(g.pools.length)blends.append(
    table(['Пул','Масса','Компоненты, тыс. т','Δ выручки, млн ₽'],g.pools.map(p=>[
      poolTitles[p.pool],ktValue(p.tonnes),p.inputs.map(x=>MATERIALS[x.material]+' · '+quantity(x.tonnes/1000)).join(', '),millions(p.deltaRubles)])),
    tag('p','Выпуск пула заменяет продажу исходных компонентов той же массы. Подходящая партия может состоять из одного компонента. Соответствие полной спецификации требует проверки паспорта партии.'));
  else blends.append(tag('p',g.poolsEnabled?'За год дополнительного выпуска через пулы не было.':'Дополнительное смешение отключено.'));
  blends.append(table(['Изменение выручки','Отбор на топливо','Смешение','Итого'],[
    ['Млн ₽',millions(-t.lostRevenueRubles),millions(d.poolGainRubles),millions(g.revenueDeltaRubles)]]));
  panel.append(energy,blends);
}
function utilityReview(panel,s,{simulation:sim}){
  if(!s.utility){panel.append(tag('p','Для этой версии нет сверки топливных затрат.'));return;}
  const {run,utilitySource:r,destiny:d,review={}}=sim;
  const {fuel:f,diesel,startupPurchases:lots}=run;
  const {h2,scenarios:{imported,autonomous}}=f;
  const {dispatch}=s.utility;
  const head=tag('p',periodTitle(s.gasoline)+' · '+s.site+(dispatch&&dispatch.mode!=='gas'?' · '+dispatchMode[dispatch.mode]:'')+' · '+flowUnit+'. Расчёт откалиброванной копии'+
    (run.approx?' с оценкой по средним расходам после пуска.':'.')+' Изменения своей схемы смотрите в разделе «Баланс».');
  const summary=tag('div',null,'sr-summary sr-utility-cards');
  for(const [label,value,hint] of [
    ['ТЗП по источнику, %',r.pct,known(r.depth)?'Глубина '+quantity(r.depth)+' %':'Топливо и потери'],
    ...(dispatch?[
      ['Свои ТЗП, %',dispatch.ownPct,'Собственное топливо и потери'],
      ['Все ТЗП, %',dispatch.grossPct,'С учётом внешнего топлива']
    ]:[
      ['Своя энергия, %',autonomous.ownFuelLossPct,autonomous.uncoveredMWh>.01?'Не покрыто '+quantity(autonomous.uncoveredMWh/1000)+' ГВт·ч':'Условная ТЭЦ и котёл'],
      ['С внешним газом, %',imported.ownFuelLossPct,'Дополнительно '+quantity(imported.externalGasT/1000)+' тыс. т метана']
    ])
  ]){
    const card=tag('div');card.append(tag('span',label),amount(value),tag('small',hint));summary.append(card);
  }
  panel.append(head,summary);
  if(review.comparable===false)panel.append(tag('p','Границы исходного профиля и расчёта различаются. Площадка исключена из взвешенного итога по источнику.','eng-warning'));
  if(dispatch?.gasGapT>1){
    const makeup=f.actual.totals.methaneT;
    panel.append(tag('p','В профиле поступление природного газа равно нулю. За год в модели куплено '+
      ktValue(dispatch.gasGapT)+' тыс. т метана, в том числе на дополнительное топливо '+ktValue(makeup)+
      ' тыс. т. Проверьте источники топлива, сырьё УПВ и тепловую нагрузку. Покупка включена в баланс.','eng-warning'));
  }
  if(dispatch)dispatchReview(panel,run,dispatch);
  if(review.notes?.length)panel.append(messages(review.notes));
  if(sim.utilities?.notes?.length)panel.append(messages(sim.utilities.notes));
  const profile=block('Топливо и потери по источнику',
    table(['Сырьё','Мазут','СУГ','Природный газ','Газ на H₂','Топливо','Потери','ТЗП'],[
      [r.crude,r.oil,r.lpg,r.gas,r.h2Gas,r.fuel,r.loss,r.combined].map(amount)]));
  const pools=[['Мазут прямогонный',r.oilPool],['Фракции СУГ',r.lpgPool]].filter(([,v])=>v);
  if(pools.length)profile.append(table(['Участок баланса','Поступило','Использовано','Осталось на выходе'],
    pools.map(([label,v])=>[label,amount(v.input),amount(v.used),amount(v.output)])));
  profile.append(messages(r.notes),disclosure('Исходные ячейки и слагаемые топлива',
    table(['Строка','Значение, тыс. т','Ячейка'],r.rows.map(x=>[x.label,amount(x.kt),x.ref])),
    ...(r.fuelRows?.length?[table(['Слагаемое топлива','Вклад, тыс. т','Ячейка'],r.fuelRows.map(x=>[x.label,delta(x.kt),x.ref]))]:[])));
  panel.append(profile);
  const hydrogen=block('Пуск и производство водорода',
    table(['Закуплено для пуска, т','Прочие закупки','Получено внутри','Потреблено','Метан на H₂','Газ горелок УПВ'],[
      [amount(s.utility.startH2T),ktValue(s.utility.continuousH2T),ktValue(h2.producedT),ktValue(h2.consumedT),ktValue(h2.methaneT),ktValue(h2.steamReformerFuelT)]]));
  if(lots.length)hydrogen.append(table(['Пусковой материал','Куда','Возврат от','Партия, т','Стоимость, ₽'],
    lots.map(p=>[MATERIALS[p.material],p.groupId,p.producerGroupId,amount(p.tonnes),amount(p.costRubles)])));
  if(h2.bySource.length)hydrogen.append(table(['Производитель','Выпуск H₂'],h2.bySource.map(g=>[opName(g),ktValue(g.hydrogenT)])));
  hydrogen.append(tag('p','Пусковые партии учтены во входе один раз. Регулярные закупки покрывают отдельную потребность. Наличие водородсодержащего газа не гарантирует наличие очищенного H₂.'));
  panel.append(hydrogen);
  const energy=block('Печи, котлы и генерация',
    tag('p','По расчёту требуется '+quantity(f.furnaceMWh/1000)+' ГВт·ч дополнительного топлива для нагрева. Потребление электроэнергии '+quantity(f.powerMWh/1000)+' ГВт·ч, выработка '+quantity(f.generatedMWh/1000)+' ГВт·ч. Оценка выжига кокса '+quantity(f.burnedCokeT/1000)+' тыс. т.'),
    table(['Расчёт НПЗ','ТЭЦ¹','Котёл¹','Свое топливо','Потери','Из продаж','Продажи после','ТЗП свои, %','С закупками, %'],
      [autonomous,imported].map((x,i)=>[i?'С внешним газом':'Своя энергия',amount(x.chpMWh/1000),amount(x.boilerMWh/1000),
        ktValue(x.ownFuelT),ktValue(f.lossT),ktValue(x.divertedT),ktValue(x.soldAfterT),amount(x.ownFuelLossPct),amount(x.grossFuelLossPct)])),
    tag('p','¹ Дополнительная энергия топлива в ГВт·ч. При своей генерации из тепла ТЭЦ зачтено '+quantity(autonomous.cogeneratedSteamMWh/1000)+' ГВт·ч на пар. КПД по электричеству 35 %, доля полезного тепла 40 %, КПД котла 90 %. Вариант с газом сохраняет внешний пар и электричество. Оба варианта сохраняют поставки сырья для УПВ. Сценарные отборы не изменяют продажи в журнале.'));
  if(autonomous.rows.length)energy.append(table(['Своя энергия','Из отвода','Из продаж','Останется к продаже','ГВт·ч'],
    autonomous.rows.map(x=>[x.label,ktValue(x.fromOffsiteT),ktValue(x.fromSalesT),ktValue(x.afterT),amount(x.energyMWh/1000)])));
  if(autonomous.uncoveredMWh>.01)energy.append(tag('p','Дефицит эквивалентен '+quantity(autonomous.shortfallOilT/1000)+' тыс. т мазута с теплотой сгорания 40 ГДж/т. Это оценка потребности. Расчётная доля отражает только покрытую часть.','eng-warning'));
  panel.append(dispatch?disclosure('Сравнить два условных варианта энергоснабжения',
    tag('p','Варианты используют потоки до отбора на топливо и смешения перед отгрузкой. Они не изменяют годовой расчёт.'),energy):energy);
  const products=block('Назначение полупродуктов',
    table(['Товар','Профиль','Передел','Продано','Признаки К5','Без анализа'],[['Автобензин',d.gasoline],['ДТ',d.diesel]].map(([name,x])=>
      [name,amount(x.target),x.hasProcess?'Есть':'Нет',amount(x.kt),amount(x.k5),amount(x.unknown)])),
    table(['Всего п/ф','В профиле','Нет передела','Проверить выпуск','Нет связи','Нет подачи','Мощность','Разделение'],
      [[d.total,d.reference,d.noProcess,d.gap,d.unlinked,d.idle,d.limited,d.split].map(amount)]),messages(d.notes));
  if(d.rows.length){
    const grid=table(['Отгрузка','Всего','В профиле','Остаток','Куда направить и что проверить'],d.rows.map(x=>{
      const cause=tag('div',null,'sr-cause');
      cause.append(tag('b',x.status),tag('p',x.reason+(x.units?' '+x.units:'')));
      return [x.label,amount(x.kt),amount(x.reference),amount(x.kt-x.reference),cause];
    }));
    grid.classList.add('sr-duties');
    products.append(grid);
  }
  panel.append(products);
  const sulfur=block('Сера в дизельном топливе',
    tag('p',(diesel.crudeSource||'Источник без паспорта')+' · сера сырья '+quantity(diesel.crudePpm)+' ppm · плотность '+quantity(diesel.crudeDensity)+' кг/м³. Концентрации в мг/кг (ppm).'));
  const analysis=units=>table(['Установка','Подача','кг/м³','S вход','H₂, кг/т','Цель ГО','После ГО','S выход','Оценка'],units.map(x=>
    [opName(x),ktValue(x.feedT),amount(x.feedDensity),amount(x.feedPpm),amount(x.h2KgT),amount(x.targetPpm),amount(x.hdsPpm),amount(x.productPpm),x.diagnosis]));
  if(diesel.units.length)sulfur.append(analysis(diesel.units));
  else sulfur.append(tag('p','В схеме нет отдельной гидроочистки дистиллята.'));
  if(review.previous)sulfur.append(disclosure('До уточнения состава сырья и пересчёта водородной сети',
    tag('p','Сера исходного сырья '+quantity(review.previous.crudePpm)+' ppm. Изменились свойства сырья и загрузки установок.'),analysis(review.previous.units)));
  if(diesel.sales.length)sulfur.append(tag('p','Среди проданных компонентов '+quantity(s.utility.screenedT/1000)+' тыс. т проходят предварительную проверку по сере ≤ 10 ppm, ЦЧ ≥ 51 и плотности 820–845 кг/м³. Для перевода в товарное ДТ нужно проверить полный паспорт. Масса и выручка отгрузки сохранены.'),table(['Отгрузка','Всего','S средняя','Свыше 10','S неизвестна','Кандидат на ДТ','ЦЧ','кг/м³','Оценка'],
    diesel.sales.map(x=>[x.label,ktValue(x.tonnes),amount(x.sulfurPpm),ktValue(x.over10T),ktValue(x.unknownT),ktValue(x.screenedT),amount(x.cetane),amount(x.density),x.diagnosis])),
    tag('p','Для товарного ДТ проверены отгруженные партии. Для компонентов использованы среднемесячные значения по терминалам. Прямогонный дистиллят не оценивается как дорожное топливо.'));
  panel.append(sulfur);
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
  if(items.some(x=>x.summary.fuels))tabs.push([fuelReview,'Классы и марки']);
  if(items.some(x=>x.summary.operation))tabs.push([operatingReview,'Диагностика']);
  if(items.some(x=>x.summary.utility))tabs.push([utilityReview,'ТЗП и выпуск']);
  const summaries=new Map([[operatingReview,operatingOverview],[gasoline,gasolineOverview],[fuelReview,fuelOverview],[utilityReview,utilityOverview]]);
  const singles=new Map([...summaries].map(([a,b])=>[b,a]));
  let tab=selected?compare:overview,current,request,revision=0;
  for(const [view,label] of tabs)nav.append(button(label,()=>render(picker.value,
    tab===overview?summaries.get(view)??view:view)));
  async function render(key,view){
    const token=++revision;
    const all=view===overview||singles.has(view);
    tab=view;
    picker.value=key;
    go.hidden=key===id||all;
    picker.hidden=all;
    panel.classList.toggle('sr-overview',view===overview);
    const active=singles.get(view)??view;
    for(const [i,control] of Array.from(nav.children).entries())control.setAttribute('aria-pressed',String(tabs[i][0]===active));
    panel.replaceChildren();
    panel.scrollTop=0;
    function selector(single,multiple){
      const choices=tag('div',null,'sr-filters sr-gas-selector');
      for(const [page,label] of [[single,'Площадка · '+items.find(x=>x.id===key).summary.site],[multiple,multiple===operatingOverview||multiple===utilityOverview?'Все площадки':'Сводка по группам']]){
        const toggle=button(label,()=>render(key,page));
        toggle.setAttribute('aria-pressed',String(page===view));
        choices.append(toggle);
      }
      panel.append(choices);
    }
    if(singles.has(view)){selector(active,view);view(panel,items,k=>render(k,active));return;}
    if(view===overview){overview(panel,items,k=>render(k,compare));return;}

    panel.append(tag('p','Загрузка данных…'));
    try{
      const item=items.find(x=>x.id===key);
      if(current!==item){current=item;request=item.detail();}
      const data=await request;
      if(revision!==token||!dialog.hasAttribute('open'))return;
      panel.replaceChildren();
      if(summaries.has(view))selector(view,summaries.get(view));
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

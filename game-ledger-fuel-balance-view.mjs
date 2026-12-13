import {M,MATERIALS} from './scenario-data.mjs';
import {fuelBalance} from './fuel-balance.mjs';
import {defaultLHV} from './model/energy-properties.mjs';

const poolLabel=m=>m===M.atmosphericResidue?'Мазут · атмосферный остаток':MATERIALS[m];
const nonzero=x=>x>1e-8;
const modeLabels={gas:'Газ и покупная энергия',own:'Своё топливо для печей',chp:'ТЭЦ и котёл',mixed:'Несколько режимов'};
const modeNotes={
  gas:'Печи используют в первую очередь заводской газ, затем покупной метан. Потребность во внешнем паре и электроэнергии сохраняется.',
  own:'Печи используют сначала заводской газ, затем СУГ и жидкие остатки. Нехватку топлива покрывает покупной метан. Недостающие пар и электроэнергию завод закупает.',
  chp:'Печи, ТЭЦ и котёл используют сначала заводской газ, затем СУГ и остаточное топливо. Оставшуюся потребность покрывает закупка метана.',
  mixed:'В течение периода менялся режим энергоснабжения. Итог включает все режимы.'
};
const dutyRows=[
  ['Потребность печей, МВт·ч','furnaceMWh'],
  ['Топливо в рецептурах, МВт·ч','explicitMWh'],
  ['Внешний пар, т','steamReceivedT'],
  ['Электропотребление, МВт·ч','powerMWh'],
  ['Собственная выработка, МВт·ч','generatedMWh']
];

// Only the additional, site-wide burners appear in the combustion account.
// Explicit process fuels and coke join them in the overall fuel account.
function attachCombustion(panel,{el,table,replaceRows,unit,note}){
  const cards=el('div'),grid=el('div'),fuel=el('section'),source=el('section');
  cards.className='fuel-cases fuel-actual';grid.className='fuel-grid';
  fuel.append(el('h4','Топливные затраты и потери НПЗ'));
  source.append(el('h4','Дополнительное топливо по источникам'));
  grid.append(fuel,source);
  panel.append(cards,note('Доли рассчитаны от массы принятой нефти. В расход НПЗ входят топливо установок, выжиг кокса, дополнительное топливо и учтённые потери.'),grid);
  const breakdown=table(fuel,'fuel-actual','Топливо и потери НПЗ',['Статья','Масса, т']);
  const sources=table(source,'fuel-sources','Топливо по источникам',['Топливо','Источник','Масса, т','Энергия по НТС, МВт·ч']);
  const supplies=table(source,'fuel-supplies','Изменение закупок для энергоснабжения',['Закупки','Изменение, т','Цена, ₽/т','Изменение, ₽']);
  source.append(note('Затраты на дутьё оценены по тарифу подачи технологического воздуха. Тариф можно изменить в разделе «Макропараметры».'));
  panel.append(el('h4','Дополнительное топливо по потребителям'));
  const loads=table(panel,'fuel-consumers','Баланс сжигания по НТС, МВт·ч',
    ['Потребитель','Топливо, МВт·ч','На печи, МВт·ч','Электроэнергия, МВт·ч','Тепло пара, МВт·ч','Потери генерации, МВт·ч']);
  const balance=note('');
  panel.append(balance);
  const exhaust=el('details');
  exhaust.append(el('summary','Воздух и выбросы при сжигании дополнительного топлива'));
  panel.append(exhaust);
  const gases=table(exhaust,'fuel-combustion','Баланс массы дополнительного сжигания',['Материал','Вход, т','Выход, т']);
  const emissions=note('');
  exhaust.append(emissions,note('CO₂ и SO₂ входят в массу дымовых газов. Для полного сгорания приняты расчётные доли углерода, избыток воздуха 10 % для газов и СУГ и 15 % для жидкого топлива. Улавливание SO₂ не учитывается.'));
  function metric(name,value,caption){
    const card=el('section');
    card.append(el('h4',name),el('strong',value),el('p',caption));
    return card;
  }
  return r=>{
    panel.hidden=!r.actual;
    if(!r.actual){delete panel.dataset.fuelMode;return;}
    const {mode,totals:t,withdrawals,consumers,purchases,replacements}=r.actual;
    const methaneMWh=t.methaneT*defaultLHV.methane/3.6;
    panel.dataset.fuelMode=mode;
    cards.replaceChildren(
      metric('Своё топливо и потери',unit(t.ownFuelLossPct,'%'),unit(t.ownFuelLossT,'т')+' · принято '+unit(r.crudeT,'т нефти')),
      metric('Всё топливо и потери',unit(t.grossFuelLossPct,'%'),unit(t.grossFuelLossT,'т с учётом внешнего топлива')),
      metric('Дополнительный метан',unit(t.methaneT,'т'),unit(methaneMWh,'МВт·ч по НТС')));
    const mass=(label,value,total=false)=>({attrs:total?{fuelTotal:''}:{},cells:[label,unit(value)]});
    replaceRows(breakdown,[
      mass('Своё топливо в рецептурах',r.explicitOwnT),mass('Кокс на регенерацию и нагрев',r.burnedCokeT),
      mass('Из отвода на топливо',t.offsiteUsedT),mass('Из продаж на топливо',t.divertedT),
      mass('Учтённые потери',r.lossT),mass('Своё топливо и потери',t.ownFuelLossT,true),
      mass('Покупное и прочее топливо в рецептурах',r.explicitT-r.explicitOwnT),
      mass('Дополнительный метан',t.methaneT),mass('Всего с внешним топливом',t.grossFuelLossT,true)
    ]);
    const mwh=x=>unit(x/1000);
    const rows=withdrawals.map(x=>({attrs:{material:x.material},tip:x.terminal,cells:[poolLabel(x.material),
      x.from==='sale'?['Продажа',x.terminalId].filter(Boolean).join(' · '):'Отвод',unit(x.tonnes),mwh(x.energyKWh)]}));
    if(nonzero(t.methaneT))rows.push({attrs:{material:M.methane},cells:['Метан','Закупка',unit(t.methaneT),unit(methaneMWh)]});
    const input=t.methaneT+t.ownFuelT;
    rows.push({attrs:{fuelTotal:''},cells:['Итого','',unit(input),mwh(t.fuelKWh)]});
    replaceRows(sources,rows);
    const purchase=(x,sign)=>({attrs:{material:x.material},cells:[
      poolLabel(x.material),unit(sign*x.tonnes),unit(x.unitPrice),unit(sign*x.costRubles)]});
    replaceRows(supplies,[
      ...purchases.map(x=>purchase(x,1)),...replacements.map(x=>purchase(x,-1)),
      {attrs:{fuelTotal:''},cells:['Итого','','',unit(t.purchasedRubles-t.steamCreditRubles)]}
    ]);
    const names={furnace:'Печи',chp:'ТЭЦ',boiler:'Котёл'};
    const duties=consumers.filter(x=>nonzero(x.fuelKWh)).map(x=>({attrs:{consumer:x.kind},cells:[names[x.kind],mwh(x.fuelKWh),
      mwh(x.kind==='furnace'?x.fuelKWh:0),mwh(x.generatedKWh),mwh(x.steamKWh),mwh(x.lossKWh)]}));
    if(duties.length>1)duties.push({attrs:{fuelTotal:''},cells:['Итого',mwh(t.fuelKWh),mwh(t.furnaceKWh),mwh(t.generatedKWh),mwh(t.steamKWh),mwh(t.lossKWh)]});
    replaceRows(loads,duties,'За этот период дополнительное топливо не требовалось.');
    const residual=x=>unit(Math.abs(x)<.0005?0:x);
    balance.textContent='Дополнительная выработка пара '+unit(t.steamT,'т')+'. Невязка по подаче топлива '+residual(t.residualKWh)+
      ' кВт·ч, по распределению энергии '+residual(t.heatResidualKWh)+' кВт·ч.';
    const output=t.flueGasT+t.ashT;
    replaceRows(gases,[
      {cells:['Топливо',unit(input),'—']},{cells:['Воздух',unit(t.airT),'—']},
      {cells:['Дымовые газы','—',unit(t.flueGasT)]},{cells:['Зола','—',unit(t.ashT)]},
      {attrs:{fuelTotal:''},cells:['Итого',unit(input+t.airT),unit(output)]}
    ]);
    emissions.textContent='Невязка '+residual(input+t.airT-output)+' т · CO₂ '+unit(t.co2T,'т')+' · SO₂ '+unit(t.so2T,'т')+
      (nonzero(t.estimatedSulfurFuelT)?'. Для '+unit(t.estimatedSulfurFuelT,'т топлива')+' содержание серы принято по справочнику.':'');
  };
}

export function attachFuelBalance(parent,{el,table,replaceRows,unit}){
  parent.classList.add('fuel-balance');
  const note=text=>{const p=el('p',text);p.className='period-note';return p;};
  const missing=note('Для расчёта нужны полные показания топлива и потоков за выбранный период.');
  const body=el('div'),cards=el('div');
  cards.className='fuel-cases';
  const hint=el('span');hint.className='gate-hint';parent.querySelector('summary').append(hint);
  parent.append(missing,body);
  const actual=el('div');
  body.append(actual);
  const updateCombustion=attachCombustion(actual,{el,table,replaceRows,unit,note});
  const startup=el('div');
  body.append(startup);
  const receipts=table(startup,'fuel-startup','Разовые поставки при пуске',['Пусковая закупка','Потребитель','Возврат от','Масса, т','Сумма, ₽']);
  startup.append(note('Разовые поставки включены во внешний приём и стоимость закупок. Они расходуются при пуске замкнутых контуров. Дальнейшее снабжение зависит от работающих источников и линий.'));
  function part(title,open=false){
    const d=el('details');d.open=open;d.append(el('summary',title));body.append(d);return d;
  }
  const alternatives=part('Сравнить два условных сценария');
  alternatives.append(note('Здесь показана чувствительность к способу снабжения энергией. За основу взяты потоки до отбора на топливо и смешения перед отгрузкой. Эти два сценария не меняют итог периода.'),cards);
  const comparison=table(alternatives,'fuel-scenarios','Сравнение топливных сценариев',
    ['Статья','С внешним газом','Своя генерация']);
  const assumptions=note('В обоих вариантах сначала используется доступный газ НПЗ. В первом нехватку для печей покрывает дополнительная поставка метана. Во втором недостающие электроэнергию и пар даёт условная ТЭЦ с котлом, а в топливо могут пойти СУГ и мазут. Подача сырья и топлива на работающие установки сохраняется.');
  alternatives.append(assumptions,el('h4','Остаток продаж после условного отбора на топливо'));
  const allocations=table(alternatives,'fuel-take','Сценарии отбора и остаток отгрузки в тоннах',
    ['Материал, т','До отбора','Отбор с внешним газом','Остаток','Отбор со своей ТЭЦ','Остаток']);
  alternatives.append(note('Отбор из отвода уменьшает потребность в топливе без сокращения продаж. Сырьё, уже переданное на другие установки, и запасы не отбираются. Сырой кокс и водородсодержащий газ требуют подготовки и здесь не замещают газ печей.'));
  const materials=part('Заводской газ, СУГ, мазут и кокс',true);
  const streams=table(materials,'fuel-pools','Движение потенциального топлива, тонны',
    ['Материал, т','Принято','Выработано','Использовано','Отведено','Продано']);
  const hydrogen=part('Производство водорода и горелки');
  const h2=table(hydrogen,'fuel-hydrogen','Водород и топливо риформера',['Назначение','Масса, т']);
  const produced=table(hydrogen,'fuel-h2-sources','Источники собственного водорода',['Установка','Водород, т']);
  hydrogen.append(note('Технологический метан превращается в водород и CO₂. Подача метана в горелки учитывается в составе топливного газа. Показания на входе могут отличаться от расхода за период из-за изменения запасов.'));
  const power=part('Печи, пар и когенерация');
  const heat=table(power,'fuel-duty','Мощности и расход тепла по схеме',['Показатель','По схеме']);
  const plants=table(power,'fuel-generation','Выработка и топливо генерации',
    ['Установка','Топливо','Расход, т','В т. ч. подача метана, т','Пар, т','Электроэнергия, МВт·ч']);
  const loads=table(power,'fuel-processes','Топливо по установкам по низшей теплоте сгорания',
    ['Установка','Доп. нагрев, МВт·ч','В рецептуре, МВт·ч','Электропотребление, МВт·ч']);
  power.append(note('В рецептурах учтено горение материальных потоков на производстве водорода, ТЭЦ и ПГУ. В дополнительной нагрузке печей уже вычтены рекуперация и использованное тепло явного топлива.'));
  const method=part('Допущения расчёта');
  method.append(
    note('Низшая теплота сгорания в ГДж/т принята равной 47 для заводского газа, 50 для дополнительного метана, 46 для СУГ и 40 для жидкого остаточного топлива. Состав и пригодность конкретной партии для горелок требуют подтверждения.'),
    note('Для замещения внешних поставок приняты электрический КПД ТЭЦ 35 %, доля полезного тепла 40 %, КПД котла 90 % и потребность в тепле 0,75 МВт·ч/т пара. Мазутный эквивалент дефицита показывает, сколько топлива с НТС 40 ГДж/т потребуется дополнительно. Этот объём не учтён в расходе. Тепло ТЭЦ уменьшает нагрузку котла. Скорость отбора, фактические ограничения горелок и график нагрузки не проверяются.'),
    note('В смешанных потоках собственная доля оценивается по доле выпуска за период. Покупки и начальные остатки исключены из собственного ресурса. Технологические потери учитываются по отдельному потоку потерь. Вода, воздух и полная масса дымовых газов в них не входят. При дефиците показана только покрытая часть потребности.'));
  const operation=note('');method.prepend(operation);
  let ledger=null,world=null,previousMode;
  function card(name,key,s){
    const section=el('section');section.dataset.fuelCase=key;
    section.append(el('h4',name),el('strong',unit(s.ownFuelLossPct,'%')),
      el('p','Собственное топливо и потери · '+unit(s.ownFuelLossT,'т')));
    if(nonzero(s.uncoveredMWh)){
      section.dataset.deficit='true';
      section.append(el('b','Не покрыто '+unit(s.uncoveredMWh,'МВт·ч')));
    }else section.append(el('p','Отгрузка после отбора · '+unit(s.soldAfterT,'т')));
    cards.append(section);
  }
  function draw(){
    if(!parent.open||parent.hidden||!ledger)return;
    // Old archives can lack the detailed stream ledger or include processes
    // dismantled since this period. In either case the fuel split is unknown.
    const coverage=ledger.scopeCoverage;
    const known=new Set(world.groups.map(g=>g.id));
    const complete=coverage&&coverage.start===ledger.start&&coverage.end===ledger.end&&
      ledger.streams?.every(s=>!['consumed','produced'].includes(s.direction)||known.has(s.groupId)||s.groupId?.startsWith('site-gate-'));
    const r=complete?fuelBalance(world,ledger):null;
    missing.hidden=!!r;body.hidden=!r;
    if(!r)return;
    const mode=r.actual?.mode??'legacy';
    if(previousMode!==mode)alternatives.open=mode==='legacy';
    previousMode=mode;
    updateCombustion(r);
    operation.hidden=!r.actual;
    operation.textContent=modeNotes[mode]??'';
    const lots=ledger.start===0?world.startupPurchases??[]:[];
    startup.hidden=!lots.length;
    if(lots.length)replaceRows(receipts,lots.map(x=>({cells:[
      poolLabel(x.material),x.groupId,x.producerGroupId,unit(x.tonnes),unit(x.costRubles)]})));
    const {imported:a,autonomous:b}=r.scenarios;
    cards.replaceChildren();
    card('Внешние газ, пар и электричество','imported',a);
    card('Своя генерация без дополнительного газа','autonomous',b);
    const row=(label,x,y=x)=>({cells:[label,unit(x),unit(y)]});
    replaceRows(comparison,[
      row('Принято нефти, т',r.crudeT),
      row('Своё топливо в рецептурах, т',r.explicitOwnT),
      row('Кокс на регенерацию и нагрев, т',r.burnedCokeT),
      row('Из отвода на топливо, т',a.offsiteUsedT,b.offsiteUsedT),
      row('Из продаж на топливо, т',a.divertedT,b.divertedT),
      row('Учтённые потери, т',r.lossT),
      {...row('Собственное топливо и потери, т',a.ownFuelLossT,b.ownFuelLossT),attrs:{fuelTotal:''}},
      row('Топливо стороннего или неустановленного происхождения в рецептурах, т',r.explicitT-r.explicitOwnT),
      row('Дополнительный метан на печи, т',a.externalGasT,b.externalGasT),
      row('Топливо всех источников и потери, % от нефти',a.grossFuelLossPct,b.grossFuelLossPct),
      row('Дополнительное топливо печей, МВт·ч',r.furnaceMWh),
      row('Топливо для дополнительной ТЭЦ, МВт·ч',a.chpMWh,b.chpMWh),
      row('Дополнительный котёл, МВт·ч',a.boilerMWh,b.boilerMWh),
      row('Всего требуется дополнительно, МВт·ч',a.requiredMWh,b.requiredMWh),
      row('Эквивалент дефицита по мазуту, т',a.shortfallOilT,b.shortfallOilT),
      {...row('Непокрытая потребность, МВт·ч',a.uncoveredMWh,b.uncoveredMWh),attrs:nonzero(b.uncoveredMWh)?{variance:'1'}:{}}
    ]);
    const active=p=>[p.receivedT,p.producedT,p.consumedT,p.offsiteT,p.soldT].some(nonzero);
    replaceRows(streams,r.pools.filter(active).map(p=>({attrs:{material:p.material},cells:[poolLabel(p.material),
      unit(p.receivedT),unit(p.producedT),unit(p.consumedT),unit(p.offsiteT),unit(p.soldT)]})),
      'Нет движения по этим потокам.');
    replaceRows(allocations,a.rows.map((p,i)=>{
      const alt=b.rows[i];
      return {attrs:{material:p.material},cells:[poolLabel(p.material),unit(p.afterT+p.fromSalesT),
        unit(p.fromSalesT),unit(p.afterT),unit(alt.fromSalesT),unit(alt.afterT)]};
    }),'Доступной отгрузки нет.');
    const h=r.h2;
    replaceRows(h2,[
      ['Водород извне',h.purchasedT],
      ['В том числе пусковая закупка',lots.reduce((s,x)=>s+(x.material===M.hydrogen?x.tonnes:0),0)],
      ['Водород собственной выработки',h.producedT],
      ['Водород на процессы',h.consumedT],['Природный газ на входе НПЗ',r.gasReceivedT],
      ['Метан на паровую конверсию',h.methaneT],['Топливный газ на горелки паровой конверсии',h.steamReformerFuelT],
      ['В том числе поступило метана на горелки',h.methaneToBurnersT]
    ].map(([name,t])=>({cells:[name,unit(t)]})));
    replaceRows(produced,h.bySource.map(x=>({cells:[x.label+' · '+x.id,unit(x.hydrogenT)]})),
      'В этом периоде установки водород не выдавали.');
    replaceRows(heat,dutyRows.map(([name,k])=>({cells:[name,unit(r[k])]})));
    replaceRows(plants,r.generation.map(x=>({cells:[x.label+' · '+x.id,poolLabel(x.material),unit(x.fuelT),
      unit(x.methaneToBurnersT),unit(x.steamT),unit(x.generatedMWh)]})),
      'В схеме нет отдельных установок ТЭЦ и ПГУ.');
    const totals=new Map();
    for(const m of ledger.energy.meters??[]){
      const id=m.groupId??m.nodeId;
      if(id==='site-gate-energy')continue;
      if(!totals.has(id))totals.set(id,{label:(m.groupLabel??m.label)+' · '+id,heat:0,explicit:0,power:0});
      const t=totals.get(id);
      t.heat+=m.fuelKWh??0;t.explicit+=m.explicitFuelKWh??0;t.power+=m.electricityKWh??0;
    }
    replaceRows(loads,[...totals.values()].sort((l,r)=>r.heat+r.explicit-l.heat-l.explicit)
      .map(t=>({cells:[t.label,unit(t.heat/1000),unit(t.explicit/1000),unit(t.power/1000)]})),
      'Нет показаний отдельных установок.');
  }
  parent.addEventListener('toggle',draw);
  return (report,source,local)=>{
    parent.hidden=local;
    ledger=local?null:report;world=source;
    const mode=ledger?.gate?.utilities?.mode;
    hint.textContent=modeLabels[mode]??'';
    draw();
  };
}

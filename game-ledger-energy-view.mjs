// Thermal utility requirements and the first-law ledger are different views.
// Only the latter has a summable incoming/outgoing side.
export function attachEnergyPanel(panel,{el,table,replaceRows,unit,openNode}){
  panel.classList.add('thermal-panel');
  const summary=panel.querySelector('summary'),hint=el('span');
  hint.className='thermal-hint';summary.append(hint);
  const note=text=>{const p=el('p',text);p.className='period-note';return p;};
  const coverage=note(''),grid=el('div');grid.className='thermal-grid';
  panel.append(coverage,grid);
  const loads=el('section'),balance=el('section');
  grid.append(loads,balance);
  loads.append(el('h4','Потребность и выработка'));
  const utilities=table(loads,'energy','Энергия и средняя мощность',['Статья','МВт·ч','Среднее, МВт']);
  const span=note('');
  loads.append(span,note('Показатели не складываются. Полезный нагрев уже учтён в топливе внешних печей. Тепло рекуперации передаётся внутри процесса.'));
  const checks=el('div'),badge=el('span');badge.className='ledger-check';badge.dataset.heatCheck='';
  checks.className='thermal-check';checks.append(el('h4','Сверка энергии'),badge);balance.append(checks);
  const firstLaw=table(balance,'heat','Приход и расход энергии',['Статья','Приход, МВт·ч','Расход, МВт·ч']);
  const difference=note('');difference.dataset.heatResidual='';
  balance.append(difference,note('Энтальпия отсчитывается от 25 °C. Выделение теплоты реакций увеличивает приход, поглощение увеличивает расход. НТС — низшая теплота сгорания.'));
  const parts=el('section');panel.append(parts);
  parts.append(el('h4','Нагрузки процессов за период'),note('Выберите процесс, чтобы посмотреть его расчёт. Указаны суммарные затраты и отвод тепла за выбранный период.'));
  const list=table(parts,'heat-processes','Энергия по процессам',['Процесс / аппарат','Нагрев, МВт·ч','Отвод, МВт·ч','Рекуперация, МВт·ч','Эл. потребление, МВт·ч','Выработка, МВт·ч']);
  const mwh=x=>unit(x/1000);
  const rows=[
    ['Полезный внешний нагрев','heatingKWh'],['Топливо внешних печей','fuelKWh'],
    ['Внешнее охлаждение','coolingKWh'],['Рекуперация','recoveredKWh'],
    ['Потребление электроэнергии','electricityKWh'],['Выработка электроэнергии','generatedKWh'],
    ['Потребление за вычетом выработки','netElectricityKWh']
  ];
  return (r,hours)=>{
    const e=r?.energy,thermal=e?.thermalBasisT>0,active=thermal||e?.electricityKWh||e?.generatedKWh;
    const process=r?.scope?.kind==='process';
    grid.hidden=!active;parts.hidden=!e?.meters?.length||process;
    if(!active){
      hint.textContent='Нет показаний';
      coverage.textContent=r?.scope?.coupled?'Тепловая нагрузка общей рецептуры учитывается на основном аппарате. Для сводной нагрузки выберите установку.':
        'Для выбранной границы и периода нет записей об энергозатратах. У отдельных вспомогательных аппаратов нет самостоятельной тепловой модели. В старых архивах данные могут быть только по НПЗ.';
      return;
    }
    hint.textContent=thermal&&hours>0?'Нагрев '+unit(e.heatingKWh/(1000*hours),'МВт')+' · отвод '+unit(e.coolingKWh/(1000*hours),'МВт'):'';
    coverage.textContent=(process?(e.meters?.[0]?.coupled?'Здесь учтена нагрузка всей установки по общей рецептуре. Разбивки по аппаратам нет.':'Граница расчёта проходит по входам и выходам процесса.'):
      'Здесь суммируются балансы процессов. Внутренние потоки присутствуют в энтальпии и сырья, и продуктов. Изменение теплового запаса в ёмкостях и трубах не моделируется.')+
      (e.incomplete?' Набор измерений неполный. Сверка энергии недоступна.':'');
    span.textContent=hours>0?'Средняя мощность за '+unit(hours,'ч')+' включает простои. Энергия рассчитана по объёму переработки.':'Продолжительность интервала пока равна нулю.';
    const siteMeter=r.scope?.groupId==='site-gate-energy';
    const includesGeneration=siteMeter||r.gate?.utilities?.totals?.chpKWh>0||r.gate?.utilities?.totals?.boilerKWh>0;
    const fuelLabel=siteMeter?'Топливо ТЭЦ и котла':'Топливо печей, ТЭЦ и котла';
    const duty=(key,label)=>includesGeneration&&key==='fuelKWh'?fuelLabel+' по НТС':label;
    replaceRows(utilities,rows.filter(([,k])=>thermal||['electricityKWh','generatedKWh','netElectricityKWh'].includes(k)).map(([label,k])=>({
      attrs:{duty:k},cells:[duty(k,label),mwh(e[k]),hours>0?mwh(e[k]/hours):'—']})));
    const a=e.account;
    balance.hidden=!a;
    if(a){
      const values=a.rows.map(row=>({attrs:{term:row.key},cells:[duty(row.key,row.label),row.incoming?mwh(row.incoming):'—',row.outgoing?mwh(row.outgoing):'—']}));
      values.push({attrs:{term:'total'},cells:['Итого',mwh(a.inputKWh),mwh(a.outputKWh)]});
      replaceRows(firstLaw,values);
      badge.dataset.state=a.closed?'closed':'open';badge.textContent=a.closed?'Сходится':'Расхождение';
      difference.textContent='Невязка по статьям '+unit(a.residualKWh,'кВт·ч')+' · по процессам '+unit(e.residualKWh,'кВт·ч')+' · допуск '+unit(a.toleranceKWh,'кВт·ч')+'.';
    }
    if(!parts.hidden){
      const load=x=>x.heatingKWh+x.coolingKWh+x.electricityKWh;
      replaceRows(list,[...e.meters].sort((a,b)=>load(b)-load(a)).map(m=>{
        const button=el('button',m.label+' · '+m.nodeId);
        button.type='button';button.dataset.heatProcess=m.nodeId;
        button.onclick=()=>openNode(m.nodeId);
        const marker=el('div');marker.append(button,el('small',[m.groupLabel,m.groupId].filter(Boolean).join(' · ')));
        return {cells:[marker,...[m.heatingKWh,m.coolingKWh,m.recoveredKWh,m.electricityKWh,m.generatedKWh].map(mwh)]};
      }));
    }
  };
}

import {displayNumber} from './display-number.mjs';
import {projectStages} from './investment-phasing.mjs';
import {periodReport} from './game-ledger.mjs';
import {constructionRate,plantEstimate,formatUsdMillion} from './construction.mjs';
import {investmentBase,investmentBaseYear,investmentDefaults,investmentLabels,investmentMacro,
  investmentModes,investmentPeriods,investmentProjection,investmentRanges,investmentSettings} from './investment.mjs';

const currency=displayNumber({minimumFractionDigits:2,maximumFractionDigits:2});
const exchangeRate=displayNumber({maximumFractionDigits:4});
const mass=displayNumber({maximumFractionDigits:1});
const rub=n=>currency.format(n/1e9);
const pct=n=>currency.format(n)+' %';
const capitalKeys=['capex','sustaining'];
function capitalText(key,settings,pricing){
  const usd=key==='capex'&&settings.usePlantEstimate?pricing.plantUsdMillion:
    settings[key+'UsdMillion']??settings[key]*1000/pricing.rubPerUsd;
  return formatUsdMillion(usd,{unit:false});
}
const field=(key,label)=>{
  if(capitalKeys.includes(key))return '<label>'+label+'<input id="inv-'+key+'" type="text" inputmode="decimal" required></label>';
  const [min,max]=investmentRanges[key];
  return '<label>'+label+'<input id="inv-'+key+'" type="number" required min="'+min+'" max="'+max+
    '" step="'+(investmentPeriods.has(key)?'1':'any')+'" inputmode="'+(investmentPeriods.has(key)?'numeric':'decimal')+'"></label>';
};
function table(head,rows){
  return '<div class="iv-scroll" tabindex="0"><table><thead><tr>'+head.map(h=>'<th scope="col">'+h+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(([title,...cells])=>'<tr><th scope="row">'+title+'</th>'+
      cells.map(n=>'<td>'+n+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function macroTable(){
  return table(['Год','Brent¹','ДТ²','Бензин²','ВВП США³','CPI-U³','UST 10 лет'],
    investmentMacro.map(r=>[r.year,currency.format(r.brent),currency.format(r.diesel),currency.format(r.gasoline),
      pct(r.gdpGrowth),pct(r.inflation),pct(r.treasury)]));
}
const dateAt=m=>String(1+m%12).padStart(2,'0')+'.'+(investmentBaseYear+Math.floor(m/12));
const dollars=n=>formatUsdMillion(n,{unit:true});
function spendChart({phasing:{months,duration,stages},initialRub},pricing){
  const total=initialRub/1e6/pricing.rubPerUsd;
  const peak=Math.max(...months.map(m=>m.total));
  const x=m=>64+476*m/duration,y=f=>112-102*f/peak;
  const barWidth=476/duration;
  const bars=months.map((row,i)=>{
    let base=0;
    const parts=stages.filter(stage=>row[stage.key]>0).map(({key})=>{
      const bottom=y(base);
      base+=row[key];
      return '<rect class="iv-'+key+'" x="'+x(i)+'" y="'+y(base)+'" width="'+barWidth+'" height="'+(bottom-y(base))+'"/>';
    });
    const amount=total>0?dollars(row.total*total):pct(100*row.total);
    return '<g><title>'+dateAt(i)+' · '+amount+'</title>'+parts.join('')+'</g>';
  });
  const grid=months.map((m,i)=>i&&i%12===0?'<path d="M'+x(i)+' 8V112" stroke="#39536d" stroke-dasharray="2 3"/>':'');
  const label=total>0?formatUsdMillion(peak*total):pct(100*peak);
  const legend=stages.filter(s=>s.months).map(s=>
    '<div title="'+s.title+'"><span><i class="iv-'+s.key+'"></i>'+s.name+'</span><span>'+dateAt(s.start)+' – '+dateAt(s.start+s.months-1)+
    '</span><span>'+pct(s.share*100)+'</span></div>');
  return '<p class="iv-section">Эпюра затрат · '+(total>0?'млн $ в месяц':'доля сметы в месяц')+'</p>'+
    '<svg id="inv-plot" viewBox="0 0 558 136" role="img" aria-label="Распределение сметы за '+duration+' мес.">'+
    '<path stroke="#39536d" d="M64 10H540 M64 112H540"/>'+grid.join('')+bars.join('')+
    '<text x="57" y="15" text-anchor="end">'+label+'</text><text x="57" y="115" text-anchor="end">0</text>'+
    '<text x="64" y="131">'+dateAt(0)+'</text><text x="540" y="131" text-anchor="end">'+dateAt(duration-1)+'</text></svg>'+
    '<div class="iv-legend">'+legend.join('')+'</div>';
}
function chart(schedule){
  const values=[0,...schedule.map(r=>r.cumulative/1e9)];
  const max=Math.max(...values),min=Math.min(...values),span=max-min||1;
  const x=i=>64+476*i/schedule.length,y=n=>10+98*(max-n)/span;
  const points=values.map((n,i)=>x(i)+','+y(n)).join(' ');
  const marks=[max,min].filter((n,i)=>!i||n!==max);
  const tick=n=>Math.abs(n)>=1e6?n.toExponential(0):mass.format(n);
  return '<svg viewBox="0 0 558 134" role="img" aria-label="Дисконтированный поток нарастающим итогом, млрд рублей">'+
    '<path d="M64 '+y(0)+'H540" stroke="#526780" stroke-dasharray="4 4"/>'+
    marks.map(n=>'<text x="57" y="'+(y(n)+4)+'" text-anchor="end">'+tick(n)+'</text>').join('')+
    '<polyline fill="none" stroke="currentColor" stroke-width="2" points="'+points+'"/>'+
    schedule.map((r,i)=>'<circle cx="'+x(i+1)+'" cy="'+y(values[i+1])+'" r="3" fill="'+(r.cumulative<0?'var(--danger)':'currentColor')+
      '"><title>'+r.year+' · '+rub(r.cumulative)+' млрд ₽</title></circle>').join('')+
    '<text x="64" y="131">'+investmentBaseYear+'</text><text x="540" y="131" text-anchor="end">'+schedule.at(-1).year+'</text></svg>';
}
function summary(result,base,pricing){
  const {settings,schedule,phasing,npv,pi,payback,simplePayback,initialRub}=result;
  const fixed=settings.mode==='flat'?result:investmentProjection(base,{...settings,mode:'flat'},pricing);
  function years(elapsed){
    if(!initialRub)return 'Без CAPEX';
    if(elapsed===null)return 'За горизонтом';
    const m=Math.round(elapsed*12),y=Math.floor(m/12);
    return [y?y+' г.':'',m%12?m%12+' мес.':''].filter(Boolean).join(' ');
  }
  const kpi=(label,key,value,loss=false)=>'<div><span>'+label+'</span><strong id="inv-'+key+'" '+
    (loss?'class="iv-loss"':'')+'>'+value+'</strong></div>';
  const launch=phasing.duration,finish=launch+settings.term*12-1;
  return '<div class="iv-kpis">'+kpi('NPV, млрд ₽','npv',rub(npv),npv<0)+
    kpi('Индекс PI','pi',pi===null?'—':currency.format(pi),pi!==null&&pi<1)+
    kpi('Окупаемость','payback',years(simplePayback))+
    kpi('Диск. окупаемость','discounted-payback',years(payback))+'</div>'+
    '<p>Оба срока от начала ТЭО. NPV при ценах проекта · '+rub(fixed.npv)+' млрд ₽.</p>'+
    '<div id="inv-period"><span>До пуска <b id="inv-duration">'+launch+' мес.</b></span>'+
    '<span>Работа НПЗ <b>'+dateAt(launch)+' – '+dateAt(finish)+'</b></span></div>'+
    spendChart(result,pricing)+'<p class="iv-section">Накопленный дисконтированный поток · млрд ₽</p>'+chart(schedule)+
    (settings.mode==='aeo'&&schedule.at(-1).year>2050?'<p>После 2050 года сохранены последние реальные цены EIA.</p>':'');
}
function projectionTables(result,base,pricing){
  const {schedule,exposure,phasing,initialRub}=result;
  const usd=rub=>rub?formatUsdMillion(rub/1e6/pricing.rubPerUsd):'—';
  // Half-year discount exponents must stay exact even after year ten.
  const power=n=>n>=10?Math.floor(n)+'½':mass.format(n);
  const rows=schedule.map(r=>[r.year,r.operatingMonths,rub(r.revenue),rub(r.purchases),rub(r.operating),
    usd(r.buildRub),usd(r.renewalRub),usd(r.sustainingRub),rub(r.flow),power(r.discountPower),
    rub(r.discounted),rub(r.cumulative)]);
  let accumulated=0;
  const months=phasing.months.map((m,i)=>{
    accumulated+=m.total;
    return [dateAt(i),...projectStages.map(s=>usd(m[s.key]*initialRub)),usd(m.total*initialRub),usd(accumulated*initialRub)];
  });
  return [
    table(['Год','Работа, мес.','Продажи','Закупки','OPEX','Смета, млн $','Восст., млн $','Доп., млн $',
      'Поток','Степень','Диск. поток','Накоплено'],rows),
    table(['Группа','Ввоз, т','Сбыт, т','Закупки','Продажи','Индекс '+schedule.at(-1).year,'Эффект +1 %'],
      Object.entries(investmentLabels).map(([key,label])=>{
        const b=base.basket[key];
        return [label,mass.format(b.received),mass.format(b.sold),rub(b.purchases),rub(b.revenue),
          pct(schedule.at(-1).indexes[key]*100),rub(exposure[key]*.01)];
      })),
    table(['Месяц',...projectStages.map(s=>s.name),'За месяц','Накоплено'],months),
  ];
}
function content(){
  const options=Object.entries(investmentModes).map(([value,label])=>'<option value="'+value+'">'+label+'</option>').join('');
  const rates=Object.entries({...investmentLabels,operating:'OPEX'}).map(([k,label])=>field(k,label)).join('');
  return `
    <div class="iv-top"><h2 id="investment-title">Инвестиционный сценарий</h2>
      <form method="dialog"><button value="cancel">Закрыть</button></form>
    </div>
    <p id="inv-basis" role="status">Ждём годовой расчёт площадки…</p>
    <div id="inv-body" hidden>
      <div class="iv-grid">
        <section id="inv-controls">
          <label>Динамика цен<select id="inv-mode">${options}</select></label>
          <p id="inv-estimate"></p>
          <label>Начальные вложения<select id="inv-source">
            <option value="plant">По смете схемы</option>
            <option value="manual">Указать вручную</option>
          </select></label>
          <div class="iv-inputs">
            ${field('term','Работа НПЗ, лет')}${field('discount','Реальная ставка, %')}
            ${field('capex','Вложения, млн $')}${field('sustaining','Доп. вложения, млн $/год')}
          </div>
          <p class="iv-section">Этапы проекта · месяцы</p>
          <div class="iv-inputs">${projectStages.map(s=>field(s.key,s.name)).join('')}</div>
          <p>После ТЭО и ПД/РД одновременно начинаются стройка и поставка ОДЦИ. Пуск после завершения обеих.</p>
          <p>Восстановление фондов · 2 % сметы каждые 4 года работы, сверх дополнительных вложений.</p>
          <div id="inv-rates" hidden>
            <p>Реальный рост, % в год</p><div class="iv-inputs">${rates}</div>
          </div>
          <p id="inv-explain"></p>
          <button type="button" class="action" id="inv-save">Сохранить в проекте</button>
          <span id="inv-status" role="status"></span>
        </section>
        <section class="iv-panel">
          <h3>До налогов · реальные цены 2026 года</h3>
          <div id="inv-summary"></div>
        </section>
      </div>
      <p>Каждый год повторяет объёмы и структуру продаж за 360 суток. Начальные вложения в ценах 2026 года учитываются один раз.
        Смета обновляется вместе со схемой. В расчёт входят суммы до округления.
        Налоги, финансирование, оборотный капитал и ликвидационная стоимость исключены.</p>
      <details><summary>Этапы и затраты по месяцам · млн $</summary>
        <p>ТЭО — технико-экономическое обоснование. ПД/РД — проектная и рабочая документация.
        ОДЦИ — оборудование длительного цикла изготовления. Срок 0 переносит долю этапа в строительство.</p>
        <p>На ТЭО принято 1 % сметы. Из остатка 9 % идут на проектирование, 52 % на закупки и 39 % на стройку.
        ОДЦИ занимают 40 % закупок по допущению модели. Прочие закупки учтены вместе со стройкой.
        <a href="https://github.com/notsergiok/refinery-simulation/blob/main/docs/investment.md" rel="noopener noreferrer" target="_blank">Методика и источники ↗</a></p>
        <div id="inv-months"></div>
      </details>
      <details open><summary>Денежные потоки · млрд ₽, вложения · млн $</summary>
        <p>Потоки дисконтируются на середину каждого года, начиная со степени 0,5.
        PI делит приведённую операционную маржу на приведённые вложения, включая восстановление и дополнительные инвестиции.</p>
        <div id="inv-cash"></div>
      </details>
      <details><summary>Корзина продуктов и чувствительность · млрд ₽</summary>
        <p>Закупки и продажи из годового отчёта с учётом скидок за качество. Индексы относительно 2026 года.
          Последний столбец показывает изменение текущей стоимости при увеличении всех цен группы на 1 % с 2027 года, включая закупки.</p>
        <div id="inv-basket"></div>
      </details>
    </div>
    <details><summary>Макропоказатели и цены EIA до 2050 года</summary>
      <p>U.S. EIA · Annual Energy Outlook 2026 · Counterfactual Baseline · 08.04.2026.
        В расчёт EIA входят отношения цен нефти и оптовых топлив США к уровням 2026 года.
        Для российского рынка это сценарное допущение. Реальный курс и относительные скидки приняты неизменными.
        ВВП, инфляция и доходность гособлигаций США приведены для сравнения.</p>
      <p>¹ USD 2025 за баррель · ² USD 2025 за американский галлон, опт · ³ изменение за год.
        Источники — <a href="https://www.eia.gov/outlooks/aeo/tables_ref.php" rel="noopener noreferrer" target="_blank">таблицы EIA 12, 20 и 57</a>.</p>
      ${macroTable()}
    </details>`;
}
export function openInvestment(study,openDialog,{world,settings,onSave}={}){
  const dialog=document.getElementById('investment-dialog');
  dialog.innerHTML=content();
  const find=key=>dialog.querySelector('#inv-'+key);
  const output=find('basis'),button=find('save'),status=find('status');
  let base,scenario,timer,pricing;
  const capital={};
  function displayAmount(key){
    const input=find(key);
    input.readOnly=key==='capex'&&capital.usePlantEstimate;
    input.value=capitalText(key,capital,pricing);
    input.setCustomValidity('');
  }
  function bindAmount(key,stored){
    const input=find(key),usd=key+'UsdMillion';
    capital[key]=stored[key];
    if(Object.hasOwn(stored,usd))capital[usd]=stored[usd];
    displayAmount(key);
    input.oninput=()=>{
      const text=input.value.trim().replace(',','.');
      const value=/^(?:\d+\.?\d*|\.\d+)$/.test(text)?Number(text):NaN;
      const valid=Number.isFinite(value*1e6*pricing.rubPerUsd);
      input.setCustomValidity(valid?'':'Введите неотрицательное число.');
      if(valid)capital[usd]=value;
    };
    input.onblur=()=>{if(input.validity.valid)displayAmount(key);};
  }
  function calculate(){
    const mode=find('mode').value;
    find('rates').hidden=mode!=='custom';
    find('explain').textContent=mode==='aeo'?
      'Индексы EIA для нефти, ДТ и бензина. Прочие цены и OPEX постоянны.':
      mode==='flat'?'Все цены и OPEX остаются на уровне расчётного года.':
        'Изменение цен и OPEX начинается в 2027 году.';
    button.disabled=true;
    status.textContent='';
    try{
      const fields={mode,...capital};
      for(const key of Object.keys(investmentRanges)){
        const field=find(key);
        if(capitalKeys.includes(key)){
          if(!field.validity.valid)throw new Error('Проверьте вложения.');
          continue;
        }
        // An invalid draft escalation must not prevent switching to fixed prices.
        if(mode!=='custom'&&field.closest('#inv-rates')&&!field.validity.valid)field.value='0';
        fields[key]=field.valueAsNumber;
      }
      scenario=investmentProjection(base,fields,pricing);
      find('summary').innerHTML=summary(scenario,base,pricing);
      const [cash,basket,months]=projectionTables(scenario,base,pricing);
      find('cash').innerHTML=cash;
      find('months').innerHTML=months;
      find('basket').innerHTML=basket;
      button.disabled=false;
    }catch{
      scenario=null;
      find('summary').textContent='Проверьте значения. ТЭО и ПД/РД от 0 до 120 мес., стройка от 1 до 240 мес., ОДЦИ от 0 до 240 мес. Работа НПЗ от 1 до 24 полных лет. Ставка до 100 %, темп роста от −50 до 50 %.';
      find('cash').replaceChildren();
      find('months').replaceChildren();
      find('basket').replaceChildren();
    }
  }
  function prepare(forecast){
    const site=world??forecast;
    const estimate=plantEstimate(site);
    pricing={rubPerUsd:constructionRate(site),plantUsdMillion:estimate.total};
    const report=periodReport(forecast,'year',0);
    base=investmentBase(report);
    output.textContent='База 2026 · отгружено '+mass.format(base.sold)+' т · изменение запасов '+mass.format(base.inventoryChange)+' т.'+
      (forecast.forecastApproximation?' Режим не стабилизировался, прогноз приближённый.':'')+
      (base.sold<=0?' У площадки нет отгрузки.':'');
    let stored;
    try{stored=investmentSettings(settings);}
    catch{stored=investmentDefaults;output.textContent+=' Некорректные параметры сброшены.';}
    find('mode').value=stored.mode;
    for(const key of Object.keys(investmentRanges))if(!capitalKeys.includes(key))find(key).value=String(stored[key]);
    capital.usePlantEstimate=!!stored.usePlantEstimate;
    function displayPricing(){
      find('estimate').textContent='Смета схемы · '+formatUsdMillion(pricing.plantUsdMillion,{unit:true})+
      ' · '+exchangeRate.format(pricing.rubPerUsd)+' ₽/$'+
      (estimate.unpriced.length?'. Объектов без оценки · '+estimate.unpriced.length+'.':'');
    }
    displayPricing();
    dialog.addEventListener('capitalrate',()=>{
      pricing.rubPerUsd=constructionRate(site);
      displayPricing();
      for(const key of capitalKeys){
        const input=find(key);
        if(input.validity.valid&&document.activeElement!==input)displayAmount(key);
      }
      calculate();
    },{signal:subscriptions.signal});
    if(estimate.unpriced.length)find('estimate').title=estimate.unpriced.join(', ');
    find('source').value=capital.usePlantEstimate?'plant':'manual';
    for(const key of capitalKeys)bindAmount(key,stored);
    find('source').onchange=()=>{
      capital.usePlantEstimate=find('source').value==='plant';
      displayAmount('capex');
      calculate();
    };
    find('body').hidden=false;
    button.hidden=!onSave;
    find('controls').oninput=calculate;
    find('mode').onchange=calculate;
    button.onclick=async()=>{
      button.disabled=true;
      const submitting=scenario.settings;
      let ok=false;
      try{ok=(await onSave(submitting))!==false;}catch{}
      if(submitting===scenario?.settings){
        status.textContent=ok?'Сохранено':'Не удалось сохранить';
        button.disabled=false;
      }
    };
    calculate();
  }
  function check(){
    study.updateLedger({setForecast(world,progress,error){
      if(error)output.textContent='Ошибка расчёта площадки. Проверьте материальный баланс.';
      else if(progress!==1||!world){
        output.textContent='Ждём годовой расчёт площадки · '+Math.floor(progress*100)+' %';
        timer=setTimeout(check,500);
      }else{
        try{prepare(world);}catch(e){output.textContent=e.message;}
      }
    }});
  }
  const subscriptions=new AbortController();
  dialog.returnValue='cancel';
  dialog.addEventListener('close',()=>{subscriptions.abort();clearTimeout(timer);dialog.replaceChildren();},{once:true});
  openDialog(dialog);
  check();
}

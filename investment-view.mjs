import {periodReport} from './game-ledger.mjs';
import {constructionRate,plantEstimate,formatUsdMillion} from './construction.mjs';
import {investmentBase,investmentBaseYear,investmentDefaults,investmentLabels,investmentMacro,
  investmentModes,investmentProjection,investmentRanges,investmentSettings} from './investment.mjs';

const currency=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
const mass=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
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
    '" step="'+(key==='term'?'1':'any')+'" inputmode="'+(key==='term'?'numeric':'decimal')+'"></label>';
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
function chart(schedule,capex){
  const values=[-capex||0,...schedule.map(r=>r.cumulative/1e9)];
  const max=Math.max(0,...values),min=Math.min(0,...values),span=max-min||1;
  const x=i=>64+476*i/schedule.length,y=n=>10+98*(max-n)/span;
  const points=values.map((n,i)=>x(i)+','+y(n)).join(' ');
  const marks=[max,min].filter((n,i)=>!i||n!==max);
  const year=investmentBaseYear;
  const tick=n=>Math.abs(n)>=10000?n.toExponential(1).replace('.',','):mass.format(n);
  return '<svg viewBox="0 0 558 134" role="img" aria-label="Дисконтированный поток нарастающим итогом, млрд рублей">'+
    '<path d="M64 '+y(0)+'H540" stroke="#526780" stroke-dasharray="4 4"/>'+
    marks.map(n=>'<text x="57" y="'+(y(n)+4)+'" text-anchor="end">'+tick(n)+'</text>').join('')+
    '<polyline fill="none" stroke="currentColor" stroke-width="2" points="'+points+'"/>'+
    values.map((n,i)=>'<circle cx="'+x(i)+'" cy="'+y(n)+'" r="3" fill="'+(n<0?'var(--danger)':'currentColor')+
      '"><title>'+ (year+i)+' · '+currency.format(n)+' млрд ₽</title></circle>').join('')+
    '<text x="64" y="131">'+year+'</text><text x="540" y="131" text-anchor="end">'+(year+schedule.length)+'</text></svg>';
}
function summary(result,base,pricing){
  const {settings,schedule,npv,payback,initialRub}=result;
  const fixed=investmentProjection(base,{...settings,mode:'flat'},pricing);
  return '<div class="iv-kpis"><div><span>'+(initialRub===0?'PV до начальных вложений':'NPV до налогов')+
    '</span><strong id="inv-npv" '+(npv<0?'class="iv-loss"':'')+'>'+rub(npv)+'</strong></div>'+
    '<div><span>При ценах проекта</span><strong>'+rub(fixed.npv)+'</strong></div>'+
    '<div><span>Диск. окупаемость</span><strong>'+(!initialRub?'Без CAPEX':payback?
      payback+' г.':'За горизонтом')+'</strong></div></div>'+
    '<p>Накопленный дисконтированный поток · млрд ₽</p>'+chart(schedule,initialRub/1e9);
}
function projectionTables(result,base,pricing){
  const {schedule,exposure,initialRub,settings}=result;
  const annual=capitalText('sustaining',settings,pricing);
  const start=rub(-initialRub||0);
  const rows=[['2026 · старт','—','—','—',capitalText('capex',settings,pricing),start,start,start]];
  for(const r of schedule)rows.push([r.year,rub(r.revenue),rub(r.purchases),rub(r.operating),annual,
    rub(r.flow),rub(r.discounted),rub(r.cumulative)]);
  return [
    table(['Год','Продажи','Закупки','OPEX','Вложения, млн $','Поток','Диск. поток','Накоплено'],rows),
    table(['Группа','Ввоз, т','Сбыт, т','Закупки','Продажи','Индекс '+schedule.at(-1).year,'Эффект +1 %'],
      Object.entries(investmentLabels).map(([key,label])=>{
        const b=base.basket[key];
        return [label,mass.format(b.received),mass.format(b.sold),rub(b.purchases),rub(b.revenue),
          pct(schedule.at(-1).indexes[key]*100),rub(exposure[key]*.01)];
      })),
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
            <option value="manual">Указать вручную</option>
            <option value="plant">По смете схемы</option>
          </select></label>
          <div class="iv-inputs">
            ${field('term','Горизонт, лет')}${field('discount','Реальная ставка, %')}
            ${field('capex','Вложения, млн $')}${field('sustaining','Реинвест., млн $/год')}
          </div>
          <div id="inv-rates" hidden>
            <p>Реальный рост, % в год</p><div class="iv-inputs">${rates}</div>
          </div>
          <p id="inv-explain"></p>
          <button type="button" class="action" id="inv-save">Сохранить в проекте</button>
          <span id="inv-status" role="status"></span>
        </section>
        <section class="iv-panel">
          <h3>Оценка до налогов · млрд ₽</h3>
          <div id="inv-summary"></div>
        </section>
      </div>
      <p>Каждый год повторяет объёмы и структуру продаж за 360 суток. Начальные вложения в ценах 2026 года учитываются один раз.
        Смета обновляется вместе со схемой. В расчёт входят суммы до округления.
        Налоги, финансирование, оборотный капитал и ликвидационная стоимость исключены.</p>
      <details open><summary>Денежные потоки · млрд ₽, вложения · млн $</summary><div id="inv-cash"></div></details>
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
      const [cash,basket]=projectionTables(scenario,base,pricing);
      find('cash').innerHTML=cash;
      find('basket').innerHTML=basket;
      button.disabled=false;
    }catch{
      scenario=null;
      find('summary').textContent='Проверьте значения. Горизонт от 1 до 24 целых лет, ставка от 0 до 100 %, вложения от 0 млн $, темп роста от −50 до 50 %.';
      find('cash').replaceChildren();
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
      ' · '+pricing.rubPerUsd.toLocaleString('ru-RU',{maximumFractionDigits:4})+' ₽/$'+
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

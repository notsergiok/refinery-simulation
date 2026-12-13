// A fixed-throughput, pre-tax scenario. Cash flows are in project RUB.
// EIA dollar levels appear only in dimensionless relative price calculations.
import {M} from './scenario-data.mjs';
import {aeoYears} from './investment-outlook.mjs';

export const investmentBaseYear=2026;
export const investmentLabels={brent:'Нефть',diesel:'Дизельное топливо',gasoline:'Бензин',other:'Остальные потоки'};
export const investmentModes={aeo:'EIA · AEO 2026',flat:'Цены проекта',custom:'Свой сценарий'};
export const investmentDefaults={mode:'aeo',term:10,discount:10,capex:0,sustaining:0,
  brent:0,diesel:0,gasoline:0,other:0,operating:0};
export const investmentRanges={term:[1,24],discount:[0,100],capex:[0,1e6],sustaining:[0,1e6],
  brent:[-50,50],diesel:[-50,50],gasoline:[-50,50],other:[-50,50],operating:[-50,50]};

export function investmentSettings(input={}){
  if(typeof input!=='object'||input===null||Array.isArray(input))throw new Error('Проверьте настройки сценария.');
  const output={...investmentDefaults};
  if(Object.hasOwn(input,'mode')){
    if(typeof input.mode!=='string'||!Object.hasOwn(investmentModes,input.mode))throw new Error('Выберите сценарий цен.');
    output.mode=input.mode;
  }
  for(const [key,[min,max]] of Object.entries(investmentRanges)){
    if(!Object.hasOwn(input,key))continue;
    const n=input[key];
    if(!Number.isFinite(n)||n<min||n>max||key==='term'&&!Number.isInteger(n))
      throw new Error('Проверьте диапазон и формат введённых параметров.');
    output[key]=n;
  }
  // An existing RUB assumption stays denominated in RUB until that specific
  // field is edited. Do not migrate by reading rounded values from the UI.
  for(const key of ['capex','sustaining']){
    const usd=key+'UsdMillion';
    if(!Object.hasOwn(input,usd))continue;
    output[usd]=validAmount(input[usd]);
    output[key]=0;
  }
  if(Object.hasOwn(input,'usePlantEstimate')){
    if(typeof input.usePlantEstimate!=='boolean')throw new Error('Выберите источник начальных вложений.');
    if(input.usePlantEstimate)output.usePlantEstimate=true;
  }
  return output;
}
function driver(material){
  if(material===M.crude)return 'brent';
  if(material===M.gasoline)return 'gasoline';
  if(material===M.diesel||material===M.finishedDiesel)return 'diesel';
  return 'other';
}
const keys=Object.keys(investmentLabels);
function byDriver(value){return Object.fromEntries(keys.map(key=>[key,value(key)]));}
function validAmount(n){
  if(!Number.isFinite(n)||n<0)throw new Error('Недопустимая сумма в отчёте за год.');
  return n;
}
export function investmentBase(report){
  if(report?.scope?.id!=='plant'||report.kind!=='year'||!report.closed||report.partial||
     report.end-report.start!==360*86400)throw new Error('Нужен завершённый расчёт всего НПЗ за 360 суток.');
  const {money,balance,sales,materials}=report;
  if(!(balance.sold>0||balance.received>0||money.operating>0))throw new Error('Нет поступлений, отгрузок и операционных затрат. Проверьте обвязку площадки.');
  const basket=byDriver(()=>({revenue:0,purchases:0,sold:0,received:0}));
  for(const lot of sales){
    const b=basket[driver(lot.material)];
    b.revenue+=validAmount(lot.revenue);
    b.sold+=validAmount(lot.tonnes);
  }
  for(const row of materials){
    const b=basket[driver(row.material)];
    b.purchases+=validAmount(row.purchaseRubles);
    b.received+=validAmount(row.received);
  }
  for(const key of ['revenue','purchases']){
    const accounted=keys.reduce((sum,k)=>sum+basket[k][key],0);
    const total=validAmount(money[key]);
    if(Math.abs(accounted-total)>Math.max(.01,total*1e-8))
      throw new Error('Итоги продаж или закупок расходятся с годовым отчётом. Пересчитайте площадку.');
  }
  return {basket,operating:validAmount(money.operating),sold:balance.sold,received:balance.received,
    inventoryChange:balance.closing-balance.opening};
}
const initial=aeoYears.find(r=>r.year===investmentBaseYear);
export const investmentMacro=aeoYears.slice(1).map((r,i)=>({...r,
  gdpGrowth:100*(r.gdp/aeoYears[i].gdp-1),inflation:100*(r.cpi/aeoYears[i].cpi-1)}));
function priceIndex(key,settings,period){
  if(settings.mode==='custom')return (1+settings[key]/100)**period;
  if(settings.mode==='aeo'&&['brent','diesel','gasoline'].includes(key))
    return investmentMacro[period][key]/initial[key];
  return 1;
}
export function investmentProjection(base,input,{rubPerUsd,plantUsdMillion}={}){
  const settings=investmentSettings(input);
  const {term,discount}=settings;
  // The plant estimate replaces the manual initial outlay. The historical
  // construction ledger never enters a 360-day operating cash flow.
  function rubles(key){
    const usd=key==='capex'&&settings.usePlantEstimate?
      validAmount(plantUsdMillion):settings[key+'UsdMillion'];
    if(usd===undefined)return settings[key]*1e9;
    if(!(rubPerUsd>0&&Number.isFinite(rubPerUsd)))throw new Error('Проверьте курс доллара.');
    return validAmount(usd*1e6*rubPerUsd);
  }
  const initialRub=rubles('capex'),annualRub=rubles('sustaining');
  const schedule=[];
  const exposure=byDriver(()=>0);
  // Capital is paid at t=0. A calendar year is a discounting step, each
  // carrying the same measured plant quantities from the closed study year.
  let npv=-initialRub;
  for(let period=1;period<=term;period++){
    const factor=(1+discount/100)**-period;
    const indexes=byDriver(key=>priceIndex(key,settings,period));
    let revenue=0,purchases=0;
    for(const key of keys){
      const row=base.basket[key];
      revenue+=row.revenue*indexes[key];
      purchases+=row.purchases*indexes[key];
      exposure[key]+=(row.revenue-row.purchases)*indexes[key]*factor;
    }
    const operating=base.operating*priceIndex('operating',settings,period);
    const flow=revenue-purchases-operating-annualRub;
    const discounted=flow*factor;
    npv+=discounted;
    schedule.push({year:investmentBaseYear+period,indexes,revenue,purchases,operating,flow,discounted,cumulative:npv});
  }
  // Require a nonnegative balance for all remaining year ends after payback.
  let payback=null;
  if(initialRub>0)for(let i=schedule.length-1;i>=0&&schedule[i].cumulative>=0;i--)payback=i+1;
  return {settings,schedule,npv,payback,exposure,initialRub,annualRub};
}

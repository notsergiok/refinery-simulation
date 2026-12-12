// Scenario buyers at the plant gate. Sulfur is in mass percent, prices in RUB/t.
// Road qualification below checks selected simulation properties, not certification.
import {M,MATERIALS,PRICES} from './scenario-data.mjs';
import {screeningLimits} from './model/product-standards.mjs';
import {qualityChecks} from './model/specifications.mjs';

const keys=Object.keys(M);
export const DIESEL_SPEC=Object.freeze(screeningLimits('diesel-C'));
const GASOLINE_SPEC=screeningLimits('ai-92');
const GLOBAL_MARINE=screeningLimits('imo-global'),ECA_MARINE=screeningLimits('imo-eca');
const dieselProducts=new Set(['diesel','finishedDiesel']);
const jetComponents=new Set(['hefaJet','atjJet','ftKerosene']);
const propertyRanges={sulfurWtPct:[0,100],cetane:[0,120],ron:[0,150],densityKgM3:[Number.MIN_VALUE,Infinity]};
function productKey(material) {
  const key=Number.isInteger(material)?keys[material]:material;
  if(typeof key!=='string'||!Object.hasOwn(M,key))throw new RangeError('Неизвестный сорт продажи '+material);
  return key;
}
export function quoteSale(material,stream) {
  const key=productKey(material);
  if(stream?.material!=null && stream.material!==key && stream.material!==M[key])
    throw new RangeError('Сорт анализа не соответствует продаваемой партии');
  const quality={};
  for(const [name,[min,max]] of Object.entries(propertyRanges)){
    const value=stream?.[name];
    quality[name]=Number.isFinite(value)&&value>=min&&value<=max?value:null;
  }
  const base=PRICES[M[key]];
  const offer=(marketId,channel,eligible,pricePerTonne,reason)=>({marketId,channel,eligible,pricePerTonne,
    basePricePerTonne:base,...(key==='bunkerFuel'?{grade:eligible?'component':'off-spec'}:{}),discountPercent:base?Math.round(100*(1-pricePerTonne/base)):0,reason,material:key,quality});
  if(dieselProducts.has(key) || key==='gasoline'){
    const diesel=dieselProducts.has(key),spec=diesel?DIESEL_SPEC:GASOLINE_SPEC;
    const issues=qualityChecks({[key]:quality},{[key]:spec},'output');
    if(issues.length)return offer(diesel?'industrialDistillate':'industrialGasoline',
      diesel?'Промышленный дистиллят':'Промышленный бензиновый компонент',false,
      Math.round(base*(diesel?.72:.78)),issues.map(i=>i.reason).join(' · '));
    return offer(diesel?'roadDiesel':'roadGasoline',diesel?'Автомобильное ДТ':'Автомобильный бензин',true,
      base,diesel?'ДТ летнее · S ≤ 10 мг/кг, ЦЧ ≥ 51, плотность 820–845 кг/м³ при 15 °C':'АИ-92 · S ≤ 10 мг/кг, ИОЧ ≥ 92, плотность 725–780 кг/м³ при 15 °C');
  }
  if(key==='bunkerFuel'){
    const sulfur=quality.sulfurWtPct;
    if(sulfur!=null&&sulfur<=ECA_MARINE.sulfurWtPct.max+1e-8)
      return offer('marineECA','Судовое топливо · ECA',true,base,'Сера ≤ 0,10 % мас. по MARPOL VI');
    if(sulfur!=null&&sulfur<=GLOBAL_MARINE.sulfurWtPct.max+1e-8)
      return offer('marineGlobal','Судовое топливо · вне ECA',true,Math.round(base*.95),'Сера ≤ 0,50 % мас. по MARPOL VI');
    return offer('marineFeed','Остаток на переработку',false,Math.round(base*.72),
      sulfur==null?'Содержание серы неизвестно':'Сера выше 0,50 % мас. · требуется обработка или эквивалентная очистка выхлопа');
  }
  if(!base)return offer('offsite','Внешняя передача',true,0,'В сценарии передача без выручки');
  if(jetComponents.has(key))return offer('jetBlendComponent','Компонент авиационного топлива',true,base,
    'Цена компонента для смешения и дальнейшего контроля качества');
  return offer('component','Рынок · '+MATERIALS[M[key]],true,base,'Сценарная цена этого сорта на границе площадки');
}
export const quote=quoteSale;

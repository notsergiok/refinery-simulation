// Scenario buyers at the plant gate. Sulfur is in mass percent, prices in RUB/t.
// Road qualification below checks selected simulation properties, not certification.
import {M,MATERIALS,PRICES} from './scenario-data.mjs';
import {qualityChecks} from './model/specifications.mjs';

const keys=Object.keys(M);
export const DIESEL_SPEC=Object.freeze({sulfurWtPct:{max:.001},cetane:{min:51}});
const GASOLINE_SPEC={sulfurWtPct:{max:.001},ron:{min:92}};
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
    basePricePerTonne:base,discountPercent:base?Math.round(100*(1-pricePerTonne/base)):0,reason,material:key,quality});
  if(dieselProducts.has(key) || key==='gasoline'){
    const diesel=dieselProducts.has(key),spec=diesel?DIESEL_SPEC:GASOLINE_SPEC;
    const issues=qualityChecks({[key]:quality},{[key]:spec},'output');
    if(issues.length)return offer(diesel?'industrialDistillate':'industrialGasoline',
      diesel?'Промышленный дистиллят':'Промышленный бензиновый компонент',false,
      Math.round(base*(diesel?.72:.78)),issues.map(i=>i.reason).join(' · '));
    return offer(diesel?'roadDiesel':'roadGasoline',diesel?'Автомобильное ДТ':'Автомобильный бензин',true,
      base,diesel?'Сера ≤ 10 ppm и цетановое число ≥ 51':'Сера ≤ 10 ppm и октановое число ≥ 92');
  }
  if(!base)return offer('offsite','Внешняя передача',true,0,'В сценарии передача без выручки');
  if(jetComponents.has(key))return offer('jetBlendComponent','Компонент авиационного топлива',true,base,
    'Цена компонента для смешения и дальнейшего контроля качества');
  return offer('component','Рынок · '+MATERIALS[M[key]],true,base,'Сценарная цена этого сорта на границе площадки');
}
export const quote=quoteSale;

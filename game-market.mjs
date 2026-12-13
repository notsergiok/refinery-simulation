// Scenario buyers at the plant gate. Sulfur is in mass percent, prices in RUB/t.
// Road qualification below checks selected simulation properties, not certification.
import {salePrice,marketDiscount} from './project-prices.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {screeningLimits,specificationLabels} from './model/product-standards.mjs';
import {qualityChecks} from './model/specifications.mjs';
import {referenceGrade,gradeDeviations} from './reference-products.mjs';
import {fuelLabels} from './model/fuel-classes.mjs';

const gradeLabels={...specificationLabels,...fuelLabels,viscosity50:'Вязкость при 50 °C, мм²/с'};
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
export function quoteSale(material,stream,prices) {
  const key=productKey(material);
  if(stream?.material!=null && stream.material!==key && stream.material!==M[key])
    throw new RangeError('Сорт анализа не соответствует продаваемой партии');
  const quality={};
  for(const [name,[min,max]] of Object.entries(propertyRanges)){
    const value=stream?.[name];
    quality[name]=Number.isFinite(value)&&value>=min&&value<=max?value:null;
  }
  if(Number.isFinite(stream?.olefinsVolPct)&&stream.olefinsVolPct>=0&&stream.olefinsVolPct<=100)
    quality.olefinsVolPct=stream.olefinsVolPct;
  const base=salePrice(prices,key);
  const offer=(marketId,channel,eligible,reason)=>{
    const pricePerTonne=salePrice(prices,key,marketId);
    return {marketId,channel,eligible,pricePerTonne,
      basePricePerTonne:base,...(key==='bunkerFuel'?{grade:eligible?'component':'off-spec'}:{}),
      ...(marketId==='aviation'?{grade:'aviation'}:marketId==='industrialKerosene'?{grade:'off-spec'}:{}),
      discountPercent:marketDiscount(prices,marketId),reason,material:key,quality};
  };
  // Named deliveries use the applicable seasonal/grade contract. A failed
  // contract is not silently priced as the basic AI-92 or summer grade.
  const grade=referenceGrade(stream?.productGrade);
  if(grade?.season&&key==='diesel'){
    // At the ordinary diesel outlet only the transported properties are
    // known. The reference blender separately checks its full grade assay.
    const {season}=grade;
    const failed=[];
    for(const k of ['sulfurMgKg','densityKgM3','cetane','cfppC','cloudC']){
      const limit=grade.rules[k],v=k==='sulfurMgKg'?stream.sulfurWtPct*1e4:stream[k];
      if(limit&&(!Number.isFinite(v)||v<(limit.min??-Infinity)||v>(limit.max??Infinity)))failed.push(gradeLabels[k]??k);
    }
    Object.assign(quality,{productGrade:season,cfppC:stream.cfppC,cloudC:stream.cloudC});
    return failed.length?offer('industrialDistillate','Промышленный дистиллят',false,grade.label+' · '+failed.join(', ')):
      offer('roadDiesel',grade.label,true,'Расчётная партия · S, ЦЧ, плотность и холодные свойства. Требуется полный анализ.');
  }
  if(grade&&grade.material===key){
    quality.productGrade=grade.id;
    for(const k in grade.rules)if(Number.isFinite(stream[k]))quality[k]=stream[k];
    const failed=gradeDeviations(grade,stream);
    if(!failed.length){
      const marketId=grade.product==='gasoline'?'roadGasoline':grade.product==='diesel'?'roadDiesel':
        grade.product==='aviation'?'aviation':grade.id==='ulsfo'?'marineECA':'marineGlobal';
      return offer(marketId,grade.label,true,'Проверены расчётные показатели партии '+grade.label);
    }
    const reason=grade.label+' · отклонение или нет данных · '+failed.map(k=>gradeLabels[k]??k).join(' · ');
    if(grade.product==='gasoline')return offer('industrialGasoline','Промышленный бензиновый компонент',false,reason);
    if(grade.product==='diesel')return offer('industrialDistillate','Промышленный дистиллят',false,reason);
    if(grade.product==='aviation')return offer('industrialKerosene','Керосин для промышленного применения',false,reason);
    return offer('marineFeed','Остаток на переработку',false,reason);
  }
  if(referenceGrade(key)?.product==='aviation')return offer('industrialKerosene','Керосин для промышленного применения',
    false,'Нет анализа соответствующей марки авиакеросина');
  if(dieselProducts.has(key) || key==='gasoline'){
    const diesel=dieselProducts.has(key),spec=diesel?DIESEL_SPEC:GASOLINE_SPEC;
    const issues=qualityChecks({[key]:quality},{[key]:spec},'output');
    if(issues.length)return offer(diesel?'industrialDistillate':'industrialGasoline',
      diesel?'Промышленный дистиллят':'Промышленный бензиновый компонент',false,
      issues.map(i=>i.reason).join(' · '));
    return offer(diesel?'roadDiesel':'roadGasoline',diesel?'Автомобильное ДТ':'Автомобильный бензин',true,
      diesel?'ДТ летнее · S ≤ 10 мг/кг, ЦЧ ≥ 51, плотность 820–845 кг/м³ при 15 °C':'АИ-92 · S ≤ 10 мг/кг, ИОЧ ≥ 92, плотность 725–780 кг/м³ при 15 °C');
  }
  if(key==='bunkerFuel'){
    const sulfur=quality.sulfurWtPct;
    if(sulfur!=null&&sulfur<=ECA_MARINE.sulfurWtPct.max+1e-8)
      return offer('marineECA','Судовое топливо · ECA',true,'Сера ≤ 0,10 % мас. по MARPOL VI');
    if(sulfur!=null&&sulfur<=GLOBAL_MARINE.sulfurWtPct.max+1e-8)
      return offer('marineGlobal','Судовое топливо · вне ECA',true,'Сера ≤ 0,50 % мас. по MARPOL VI');
    return offer('marineFeed','Остаток на переработку',false,
      sulfur==null?'Содержание серы неизвестно':'Сера выше 0,50 % мас. · требуется обработка или эквивалентная очистка выхлопа');
  }
  if(!salePrice(null,key))return offer('offsite','Внешняя передача',true,'В сценарии передача без выручки');
  if(jetComponents.has(key))return offer('jetBlendComponent','Компонент авиационного топлива',true,
    'Цена компонента для смешения и дальнейшего контроля качества');
  return offer('component','Рынок · '+MATERIALS[M[key]],true,'Сценарная цена этого сорта на границе площадки');
}
export const quote=quoteSale;

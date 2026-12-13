// Annual diagnostics use the actual reaction feeds and product postings, so
// transfers into storage and the next stage never count as a second output.
import {M,MATERIALS} from '../scenario-data.mjs';
import {DIESEL_SPEC,quoteSale} from '../game-market.mjs';
import {fuelClassBreakdown} from '../game-fuel-classes.mjs';
import {hydrotreatingPlan} from '../model/hydrotreating.mjs';
import {processes} from '../model/catalog.mjs';

const sum=(xs,fn=x=>x.tonnes)=>xs.reduce((a,x)=>a+fn(x),0);
const finished=new Set([M.diesel,M.finishedDiesel]);
const pool=[...finished,M.sweetDiesel,M.hydroDiesel,M.paraffinicDiesel,M.distillate];
const limit=DIESEL_SPEC.sulfurWtPct.max*10000;
function assay(rows){
  const tonnes=sum(rows);
  const known=k=>tonnes>0&&rows.every(x=>Number.isFinite(x.quality?.[k]));
  const volume=x=>x.tonnes/x.quality.densityKgM3;
  const v=known('densityKgM3')&&rows.every(x=>x.quality.densityKgM3>0)?sum(rows,volume):0;
  return {tonnes,sulfurPpm:known('sulfurMgKg')?sum(rows,x=>x.quality.sulfurMgKg*x.tonnes)/tonnes:null,
    density:v?tonnes/v:null,cetane:v&&known('cetane')?sum(rows,x=>x.quality.cetane*volume(x))/v:null};
}
function otherLimits(q){
  const notes=[];
  if(q.cetane!=null&&q.cetane<DIESEL_SPEC.cetane.min-1e-8)notes.push('Цетановое число ниже дорожного минимума');
  const {min,max}=DIESEL_SPEC.densityKgM3;
  if(q.density!=null&&(q.density<min-1e-8||q.density>max+1e-8))notes.push('Плотность вне дорожного диапазона');
  return notes;
}
function unit(g,streams){
  const {id,type,label,operatingMode:mode='normal'}=g;
  const own=streams.filter(x=>x.groupId===id);
  const consumed=(...ms)=>own.filter(x=>x.direction==='consumed'&&ms.includes(x.material));
  const product=m=>assay(own.filter(x=>x.direction==='produced'&&x.material===m));
  const feed=assay(consumed(M.distillate,M.kerosene)),dist=assay(consumed(M.distillate));
  const hydrogenT=sum(consumed(M.hydrogen)),treated=product(M.sweetDiesel);
  const out=type==='diesel'?product(M.diesel):treated;
  const spec=processes[type==='diesel'?'card:2.04':type];
  const kero=assay(consumed(M.kerosene)),operating=spec.modes[mode];
  const inputs={distillate:{sulfurWtPct:dist.sulfurPpm/10000,densityKgM3:dist.density,cetane:dist.cetane},
    kerosene:{sulfurWtPct:kero.sulfurPpm/10000}};
  const estimate=feed.sulfurPpm!=null&&dist.density>0?hydrotreatingPlan(spec,inputs,operating):null;
  const targetPpm=estimate?.targetSulfurMgKg??null;
  const notes=[];
  if(feed.tonnes<1)notes.push('Нет значимой переработки. Проверьте загрузку и подачу дистиллята и водорода');
  else if(out.sulfurPpm==null)notes.push('Нет полного анализа выхода');
  else if(out.sulfurPpm>limit+1e-8){
    if(treated.sulfurPpm!=null&&treated.sulfurPpm<=limit)notes.push('Сера концентрируется в жидких продуктах депарафинизации');
    else if(mode==='low')notes.push('Выбран режим компонента. Проверьте дорожный режим');
    else if(estimate&&!estimate.targetAchieved){
      const deeper=hydrotreatingPlan(spec,inputs,spec.modes.high);
      notes.push('На среднем сырье цель недостижима при минимальной подаче в выбранном режиме',
        deeper.targetAchieved?'Проверьте глубокую очистку и обеспеченность водородом':'Проверьте долю вторичных фракций и необходимость второй ступени');
    }else notes.push('Проверьте колебания качества сырья и ограничения режима по партиям');
  }else notes.push('Средняя сера в пределах 10 мг/кг');
  if(dist.density>900)notes.push('Высокая плотность сырья. Проверьте паспорт нефти и состав дистиллятов');
  notes.push(...otherLimits(out));
  return {id,type,label,mode,feedT:feed.tonnes,feedPpm:feed.sulfurPpm,feedDensity:feed.density,
    hydrogenT,h2KgT:feed.tonnes?1000*hydrogenT/feed.tonnes:null,targetPpm,hdsPpm:treated.sulfurPpm,
    productT:out.tonnes,productPpm:out.sulfurPpm,cetane:out.cetane,density:out.density,diagnosis:notes.join('. ')};
}
function reviewSale(material,rows){
  const q=assay(rows),final=finished.has(material);
  // Only designated fuel lots have an exact additive sulfur histogram.
  // Components can be screened by the terminal/month average only.
  const histogram=final?fuelClassBreakdown(rows).diesel.sulfur:null;
  const over10T=final?histogram.K4+histogram.K3+histogram.K2+histogram.outside:
    sum(rows.filter(x=>x.quality?.sulfurMgKg>limit+1e-8));
  const unknownT=final?histogram.unknown:sum(rows.filter(x=>!Number.isFinite(x.quality?.sulfurMgKg)));
  // For intermediate parcels, check each terminal-month independently.
  // Keep this potential outside the sold fuel and sales value.
  const screenedT=final||material===M.distillate?null:sum(rows.filter(({quality:s})=>
    quoteSale('diesel',{sulfurWtPct:Number.isFinite(s?.sulfurMgKg)?s.sulfurMgKg/10000:null,cetane:s?.cetane,densityKgM3:s?.densityKgM3}).eligible));
  const notes=[];
  if(screenedT>0)notes.push('Проверить остальные показатели, наличие присадок и товарное оформление');
  if(material===M.distillate)notes.push('Неочищенное сырьё. Проверьте наличие и свободную мощность ГО');
  else{
    if(!final)notes.push('Полупродукт. Проверка по среднемесячным партиям терминалов');
    if(over10T>.001)notes.push('Есть превышение 10 мг/кг');
    else if(unknownT<q.tonnes)notes.push('По доступным пробам сера в пределах 10 мг/кг');
    notes.push(...otherLimits(q));
  }
  if(unknownT>.001)notes.push('Неполные данные по сере');
  return {material,label:MATERIALS[material],...q,over10T,unknownT,screenedT,diagnosis:notes.join('. ')};
}
export function dieselReview(world,report){
  const streams=report.streams.filter(x=>x.tonnes>0);
  const crude=streams.filter(x=>x.direction==='received'&&x.material===M.crude);
  const sources=crude.map(x=>world.nodes.find(n=>n.id===x.nodeId)?.assayName??'Базовые свойства модели');
  const units=world.groups.filter(g=>['card:2.04','card:2.05','diesel'].includes(g.type)).map(g=>unit(g,streams));
  const sales=[];
  for(const m of pool){
    const rows=report.sales.filter(x=>x.material===m&&x.tonnes>0);
    if(rows.length)sales.push(reviewSale(m,rows));
  }
  const q=assay(crude);
  return {crudePpm:q.sulfurPpm,crudeDensity:q.density,crudeSource:[...new Set(sources)].join(', '),units,sales};
}

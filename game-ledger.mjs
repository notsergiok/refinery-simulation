// The economic calendar shares the game's 30-day month. Records belong to
// [opening, closing). World inventories and cash are measured independently of
// the transaction journal so a failed account shows up as a residual.
import {usesFuelDispatch} from './site-policy.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {recordFuelSale,mergeFuelSales} from './game-fuel-classes.mjs';
import {recordGradeAnalysis,gradeAnalysis} from './grade-analysis.mjs';
import {recordEnergy,reportEnergy,mergeEnergyByProcess} from './game-energy-ledger.mjs';
import {activeGate,settleGate} from './site-gate.mjs';
import {mergeGate} from './gate-history.mjs';
import {operatingPrice,netUtilityPrices} from './project-prices.mjs';
import {inventoryQuality} from './game-transport.mjs';

import {DAY_SECONDS,PERIOD_SECONDS,createCalendar,rotateCalendar,calendarPeriods,calendarSlice} from './game-history-archive.mjs';
import {createScopeBook,createScopeBucket,captureScopes,mergeScopeBucket,reportScope,listScopes,bindScopePipe,recordScopeProcessing,recordScopeTransaction} from './game-scope-history.mjs';
export {DAY_SECONDS};
export const MONTH_SECONDS=30*86400;
export const YEAR_SECONDS=12*MONTH_SECONDS;
const materialCount=MATERIALS.length;
const fields=['received','produced','consumed','sold','offsite','removed'];
const cashFields=['cash','revenue','purchases','operating','construction'];
const tankShapes=new Set(['tank','productTank','heatedTank','crudeTank','sphere','cokeSilo','vessel']);
const productIndices=new Set(['gasoline','finishedDiesel','diesel','bunkerFuel','ts1','jetA1','hefaJet','atjJet','ftKerosene','lpg','coke','vgo']
  .map(k=>M[k]).filter(Number.isInteger));

function quantities(){return Array(materialCount).fill(0);}
function qualitySample(){
  return {mass:0,sulfurMass:0,sulfurWeight:0,volume:0,densityWeight:0,ronSum:0,ronWeight:0,cetaneSum:0,cetaneWeight:0};
}
// Sulfur is mass-weighted. Density is total mass / actual volume; octane and
// cetane are volume-weighted like the game's mixing model. Each property has
// its own measured coverage, so an unavailable assay never becomes zero.
function takeSample(sample,q,mass){
  if(!q||!(mass>0))return;
  sample.mass+=mass;
  if(Number.isFinite(q.sulfurWtPct)){sample.sulfurMass+=mass*q.sulfurWtPct;sample.sulfurWeight+=mass;}
  if(!(Number.isFinite(q.densityKgM3)&&q.densityKgM3>0))return;
  const volume=mass/q.densityKgM3;
  sample.volume+=volume;sample.densityWeight+=mass;
  if(Number.isFinite(q.olefinsVolPct)){
    sample.olefinsSum=(sample.olefinsSum??0)+q.olefinsVolPct*volume;
    sample.olefinsMass=(sample.olefinsMass??0)+mass;
  }
  for(const name of ['ron','cetane'])if(Number.isFinite(q[name])){
    sample[name+'Sum']+=q[name]*volume;sample[name+'Weight']+=volume;
  }
  if(q.productGrade)recordGradeAnalysis(sample,q,mass,volume);
}
function sampleValues(s,tonnes=s?.mass){
  const mean=(sum,weight)=>weight>0?sum/weight:null;
  const sulfurWtPct=mean(s?.sulfurMass,s?.sulfurWeight);
  return {...gradeAnalysis(s,tonnes,s?.volume),sulfurWtPct,sulfurMgKg:sulfurWtPct==null?null:sulfurWtPct*10000,densityKgM3:mean(s?.densityWeight,s?.volume),
    ...(s?.olefinsMass>0&&s.olefinsMass>=tonnes*(1-1e-9)?{olefinsVolPct:mean(s.olefinsSum,s.volume)}:{}),
    ron:mean(s?.ronSum,s?.ronWeight),cetane:mean(s?.cetaneSum,s?.cetaneWeight)};
}
function capture(world){
  const stock=quantities(),quality={},tanks=[],saleGrades=new Set(productIndices);
  const groups=new Map((world.groups??[]).map(g=>[g.id,g.label]));
  for(const n of world.nodes)if(n.process==='sale')for(const i of n.inputs)saleGrades.add(i);
  function scan(owner,values,cell){
    if(!values)return;
    for(let i=0;i<values.length;i++)if(values[i]>0){
      stock[i]+=values[i];
      if(saleGrades.has(i)){
        const q=inventoryQuality(owner,i,cell);
        if(q)takeSample(quality[i]??=qualitySample(),q,values[i]);
      }
    }
  }
  for(const n of world.nodes){
    scan(n,n.stock);
    if(n.process!=='transfer'||!tankShapes.has(n.equipmentType))continue;
    const pool=n.type==='tank'||n.type==='finishedDieselPark'||n.type==='primaryStorage'||n.type?.startsWith('dispatch:');
    for(const i of n.inputs??[]){
      if(!(pool||saleGrades.has(i))||(!n.stock[i]&&n.inputs.length!==1))continue;
      const sample=qualitySample();
      if(n.stock[i]>0)takeSample(sample,inventoryQuality(n,i),n.stock[i]);
      tanks.push({id:n.id,key:n.key,groupId:n.groupId,label:n.label??n.id,group:groups.get(n.groupId)??'',
        material:i,stockT:n.stock[i],capacityT:n.capacity,quality:sampleValues(sample)});
    }
  }
  for(const e of world.edges)for(let k=0;k<e.cells.length;k++)scan(e,e.cells[k],k);
  return {stock,quality,tanks,money:Object.fromEntries(cashFields.map(k=>[k,world[k]??0]))};
}
function newPlantData(){
  return {quantities:Object.fromEntries(fields.map(f=>[f,{}])),sales:[],purchaseRubles:{},thermalBasisT:0,energy:{}};
}
function newData(){return {plant:newPlantData(),scope:createScopeBucket(),energyByProcess:{}};}
function snapshot(world,book){return {plant:capture(world),scope:captureScopes(world,book.scopes)};}
function mergePlant(dst,src,legacyMonth){
  if(src.gate)dst.gate=mergeGate(dst.gate,src.gate);
  for(const field of fields)for(const [i,t] of Object.entries(src.quantities[field]))credit(dst.quantities[field],i,t);
  for(const [i,t] of Object.entries(src.purchaseRubles??{}))credit(dst.purchaseRubles,i,t);
  for(const [k,v] of Object.entries(src.energy))credit(dst.energy,k,v);
  dst.thermalBasisT+=src.thermalBasisT??0;
  if(src.energyIncomplete)dst.energyIncomplete=true;
  for(const source of src.sales){
    const monthIndex=source.monthIndex??legacyMonth,key=monthIndex+'|'+source.key;
    let index=lotIndexes.get(dst);if(!index){index=new Map();lotIndexes.set(dst,index);}
    let lot=index.get(key);
    if(!lot){
      const {fuelClasses,...commercial}=source;
      lot={...commercial,monthIndex,sample:{...source.sample}};
      mergeFuelSales(lot,fuelClasses);
      dst.sales.push(lot);index.set(key,lot);continue;
    }
    mergeFuelSales(lot,source.fuelClasses);
    lot.tonnes+=source.tonnes;lot.revenue+=source.revenue;
    lot.minPrice=Math.min(lot.minPrice,source.minPrice);lot.maxPrice=Math.max(lot.maxPrice,source.maxPrice);
    for(const [k,q] of Object.entries(source.sample))credit(lot.sample,k,q);
  }
}
function mergeData(dst,src){mergePlant(dst.plant,src.plant);mergeScopeBucket(dst.scope,src.scope);mergeEnergyByProcess(dst,src);}
const acceptedBooks=new WeakSet();
function readableBook(book,time){
  if(book?.version!==1||!Number.isFinite(book.startedAt)||!Array.isArray(book.months)||!book.months.length)return false;
  const snapshot=s=>s && Array.isArray(s.stock) && s.stock.every(n=>Number.isFinite(n)&&n>=0) &&
    cashFields.every(k=>Number.isFinite(s.money?.[k]));
  let previous=-1;
  for(const m of book.months){
    if(!m||!Number.isInteger(m.index)||m.index<=previous||!Number.isFinite(m.start)||m.start>time||
      !snapshot(m.opening)||m.closing!=null&&!snapshot(m.closing)||!m.energy||
      !fields.every(f=>m.quantities?.[f]&&Object.values(m.quantities[f]).every(Number.isFinite))||
      !Array.isArray(m.sales)||!m.sales.every(l=>l&&Number.isInteger(l.material)&&l.tonnes>0&&Number.isFinite(l.revenue)&&l.sample))return false;
    previous=m.index;
  }
  return true;
}
function archiveAdapter(world,book){
  // Older scenario tools inspect this monthly sales view directly. It stays
  // non-enumerable so saves do not duplicate any of the archived evidence.
  Object.defineProperty(book,'months',{configurable:true,get(){
    return ledgerPeriods(world,'month').map(index=>{
      const detail=slice(world,'month',index),older=legacyRows(book,'month',index);
      const {data,opening,closing,start,end}=plantInterval(detail,older);
      const closed=detail?detail.closed:end>=(index+1)*MONTH_SECONDS;
      return {...data,index,opening,start,closing:closed?closing:null,end:closed?end:null};
    });
  }});
  acceptedBooks.add(book);
}
function initialize(world,legacy){
  const book={version:2,startedAt:legacy?.startedAt??world.time,scopes:createScopeBook()};
  if(legacy){
    book.legacyMonths=legacy.months.slice();
    const last=book.legacyMonths.at(-1);
    if(last&&!last.closing){last.closing=capture(world);last.end=world.time;}
  }
  const opening=snapshot(world,book);
  book.calendar=createCalendar(world.time,opening,newData);
  if(activeGate(world))book.calendar.open.day.data.plant.startStock=opening.plant.stock;
  world.periodLedger=book;archiveAdapter(world,book);return book.calendar.open.day.data;
}
export function resetLedger(world){return initialize(world,null);}
function validCalendar(book){
  const c=book?.calendar;
  return book?.version===2&&!!book.scopes&&c?.version===1&&Number.isFinite(c.startedAt)&&
    Object.keys(PERIOD_SECONDS).every(k=>Number.isSafeInteger(c.open?.[k]?.index)&&c.open[k].data?.scope&&
      c.open[k].data.plant?.quantities?.received&&Array.isArray(c.closed?.[k])&&c.snapshots?.[c.open[k].start]);
}
export function beginLedger(world){
  const book=world.periodLedger;
  if(!book)return resetLedger(world);
  if(!acceptedBooks.has(book)){
    if(readableBook(book,world.time))return initialize(world,book);
    if(!validCalendar(book))return resetLedger(world);
    archiveAdapter(world,book);
  }
  const cal=book.calendar,now=Math.floor(world.time/DAY_SECONDS);
  if(now<cal.open.day.index)return resetLedger(world);
  if(cal.open.day.index!==now){
    const enabled=activeGate(world),day=cal.open.day.data;
    if(enabled)settleGate(world,book.scopes,day,recordTransaction,sampleValues);
    delete day.plant.startStock;
    delete day.plant.utilityCredit;
    const closing=snapshot(world,book);
    rotateCalendar(cal,world.time,closing,newData,mergeData);
    if(enabled)cal.open.day.data.plant.startStock=closing.plant.stock;
  }
  return cal.open.day.data;
}
function current(world){return world.periodLedger?.calendar?.open?.day?.data??beginLedger(world);}
function credit(account,i,q){account[i]=(account[i]??0)+q;}

const lotIndexes=new WeakMap();
function lotFor(month,material,node,quote,monthIndex){
  const terminalId=node?.id??'',marketId=quote?.marketId??'unclassified';
  const grade=quote?.grade??(['roadDiesel','roadGasoline'].includes(marketId)?'standard':
    ['industrialDistillate','industrialGasoline'].includes(marketId)?'off-spec':marketId==='offsite'?'offsite':quote?.eligible===true||marketId==='component'?'component':'unclassified');
  // One commercial lot per terminal, grade and market in this calendar
  // month. Weighted realized prices retain variable-price receipts exactly.
  const target=quote?.quality?.productGrade;
  const key=terminalId+'|'+material+'|'+marketId+'|'+grade+(target?'|'+target:'');
  let index=lotIndexes.get(month);
  if(!index){
    index=new Map(month.sales.map(l=>[l.key,l]));lotIndexes.set(month,index);
  }
  let lot=index.get(key);
  if(!lot){
    lot={key,monthIndex,material,terminalId,terminal:node?.label??terminalId,marketId,channel:quote?.channel??'Без классификации',
      grade,reason:quote?.reason??null,tonnes:0,revenue:0,minPrice:null,maxPrice:null,sample:qualitySample()};
    month.sales.push(lot);index.set(key,lot);
  }
  return lot;
}
export function recordTransaction(world,category,material,tonnes,rubles=0,node=null,quote=null,stream=null,fuelClasses=null){
  if(!(tonnes>0))return;
  const data=current(world),month=data.plant;
  recordScopeTransaction(world,world.periodLedger.scopes,data.scope,category,material,tonnes,node,stream??quote?.quality);
  credit(month.quantities[category],material,tonnes);
  if(category==='received')credit(month.purchaseRubles??={},material,rubles);
  if(category!=='sold')return;
  const lot=lotFor(month,material,node,quote,Math.floor(world.periodLedger.calendar.open.day.index/30));
  lot.tonnes+=tonnes;lot.revenue+=rubles;
  const price=rubles/tonnes;
  lot.minPrice=lot.minPrice==null?price:Math.min(price,lot.minPrice);
  lot.maxPrice=lot.maxPrice==null?price:Math.max(price,lot.maxPrice);
  if(fuelClasses)mergeFuelSales(lot,fuelClasses,tonnes);
  else recordFuelSale(lot,material,stream??quote?.quality,tonnes);
  takeSample(lot.sample,stream??quote?.quality,tonnes);
}
export function recordProcessing(world,node,extent,energyPerT,assays){
  if(!(extent>0))return;
  const data=current(world),month=data.plant,r=node.recipe;
  recordScopeProcessing(world,world.periodLedger.scopes,data.scope,node,extent,energyPerT,assays);
  for(const [m,q] of r.inputs)credit(month.quantities.consumed,m,q*extent);
  for(const [m,q] of r.outputs)credit(month.quantities.produced,m,q*extent);
  recordEnergy(data,node,extent,energyPerT);
  // The operating tariff already includes fuel and bought electricity.
  // Reverse only the embedded amount, at each original cost floor.
  const mode=world.sitePolicy?.mode;
  if(world.engineeringMode&&usesFuelDispatch(mode)&&
    (energyPerT?.fuelKWh||mode==='chp'&&(energyPerT?.electricityKWh||r.energyKWhPerT<0))){
    const charge=prices=>operatingPrice(r,energyPerT,prices,node.secondaryBlend);
    const credit=charge(world.prices)-charge(netUtilityPrices(world.prices,mode));
    month.utilityCredit=(month.utilityCredit??0)+extent*credit;
  }
}

// A fitted campaign can advance years with one call. Splitting the physical
// integration at accounting boundaries captures the actual stocks there,
// including pipe hold-up, transient intervals and accelerated production.
export function advanceLedgerTime(world,seconds,integrate){
  if(!Number.isFinite(seconds)||seconds<0)throw new RangeError('Некорректное время расчёта');
  let left=seconds,exactSeconds=0,projectedSeconds=0;
  beginLedger(world);
  while(left>0){
    const until=(Math.floor(world.time/DAY_SECONDS)+1)*DAY_SECONDS-world.time-(world.remainder??0);
    const h=Math.min(left,until);
    if(!(h>0))throw new Error('Не удалось определить границу суток');
    const r=integrate(h);
    exactSeconds+=r?.exactSeconds??0;projectedSeconds+=r?.projectedSeconds??0;
    left-=h;beginLedger(world);
  }
  return {exactSeconds,projectedSeconds};
}

function legacyRows(book,kind,index){
  if(kind!=='month'&&kind!=='year')return [];
  return (book.legacyMonths??[]).filter(m=>index==null||(kind==='year'?Math.floor(m.index/12):m.index)===index);
}
function slice(world,kind,index){
  const book=world.periodLedger;
  return calendarSlice(book.calendar,kind,index,world.time,()=>snapshot(world,book));
}
const plantScope={id:'plant',kind:'plant',level:'plant',label:'Весь завод'};
function publicScope(s){return {...s,level:s.kind==='group'?'installation':s.kind};}
function asScope(id){return typeof id==='string'?id:id?.nodeId?'process:'+id.nodeId:id?.groupId?'group:'+id.groupId:'plant';}
function checkKind(kind){if(!Object.hasOwn(PERIOD_SECONDS,kind))throw new RangeError('Неизвестный вид периода');}
export function ledgerPeriods(world,kind='month',scopeId='plant'){
  checkKind(kind);beginLedger(world);
  const book=world.periodLedger;
  const rows=calendarPeriods(book.calendar,kind);
  if(asScope(scopeId)==='plant')return [...new Set([...legacyRows(book,kind).map(m=>kind==='year'?Math.floor(m.index/12):m.index),...rows])].sort((a,b)=>a-b);
  return rows.filter(i=>ledgerScopes(world,kind,i).some(s=>s.id===asScope(scopeId)));
}
export function ledgerScopes(world,kind='month',index){
  const periods=ledgerPeriods(world,kind);index??=periods.at(-1);
  const detail=slice(world,kind,index);
  if(!detail)return periods.includes(index)?[plantScope]:[];
  const records=listScopes(world.periodLedger.scopes,detail.opening.scope,detail.closing.scope,detail.data.map(d=>d.scope));
  return [plantScope,...records.filter(r=>r.id!=='plant').map(publicScope)];
}
export function ledgerRetention(world){
  beginLedger(world);return {startedAt:world.periodLedger.calendar.startedAt,
    retained:Object.fromEntries(Object.keys(PERIOD_SECONDS).map(k=>[k,calendarPeriods(world.periodLedger.calendar,k)]))};
}
function plantInterval(detail,older){
  const data=newPlantData();
  for(const month of older)mergePlant(data,month,month.index);
  if(detail)for(const bucket of detail.data)mergePlant(data,bucket.plant);
  return {data,opening:older[0]?.opening??detail.opening.plant,closing:detail?.closing.plant??older.at(-1).closing,
    start:older[0]?.start??detail.start,end:detail?.end??older.at(-1).end};
}
// The journal balances each material with transformations. A second,
// independent check uses only measurements that cross the physical boundary.
// Gross internal production and consumption must not cancel a mass defect.
export function massAccount(report,toleranceT=.001){
  const {balance:b,scope,materials}=report;
  const resourcesT=b.opening+b.received+(b.incoming??0);
  const distributionT=b.closing+b.sold+b.offsite+b.removed+(b.outgoing??0);
  const boundaryResidualT=resourcesT-distributionT;
  const conversionNetT=b.produced-b.consumed;
  const accountingGapT=materials.reduce((peak,m)=>Math.max(peak,Math.abs(m.residual)),Math.abs(b.residual));
  // Some card recipes synchronise multiple apparatus. A stage can receive a
  // reagent and release its product at another stage without an assay in between.
  const shared=scope?.kind==='process'&&scope.coupled&&Math.abs(conversionNetT)>toleranceT;
  const state=accountingGapT>toleranceT?'open':shared?'shared':
    Math.max(Math.abs(boundaryResidualT),Math.abs(conversionNetT))<=toleranceT?'closed':'open';
  return {resourcesT,distributionT,boundaryResidualT,conversionNetT,accountingGapT,state};
}

export function periodReport(world,kind='month',index,scopeId='plant'){
  checkKind(kind);beginLedger(world);
  index??=world.periodLedger.calendar.open[kind].index;scopeId=asScope(scopeId);
  const book=world.periodLedger,detail=slice(world,kind,index),older=legacyRows(book,kind,index);
  if(!detail&&!older.length)return null;
  const span=PERIOD_SECONDS[kind],periodStart=index*span,periodEnd=periodStart+span;
  const scopeCoverage=detail?{start:detail.start,end:detail.end,partial:detail.start!==periodStart||detail.end!==periodEnd}:null;
  const context={kind,index,periodStart,periodEnd,startedAt:book.startedAt,scopeCoverage};
  if(scopeId!=='plant'){
    if(!detail)return null;
    const buckets=detail.data.map(d=>d.scope),scopes=listScopes(book.scopes,detail.opening.scope,detail.closing.scope,buckets);
    const scope=scopes.find(s=>s.id===scopeId);if(!scope)return null;
    const report=reportScope(book.scopes,scopeId,detail.opening.scope,detail.closing.scope,buckets);
    if(!report)return null;
    return {...report,...context,scope:publicScope(scope),energy:reportEnergy(detail,book.scopes,scope),start:detail.start,end:detail.end,closed:detail.closed,partial:scopeCoverage.partial};
  }
  const {data:merged,opening,closing,start,end}=plantInterval(detail,older);
  const months=[merged];
  const tables=Object.fromEntries(fields.map(k=>[k,quantities()])),purchaseRubles=quantities();
  const energy=reportEnergy(detail,book.scopes,plantScope,merged,!!older.length),sales=[];
  for(const month of months){
    for(const f of fields)for(const [i,q] of Object.entries(month.quantities[f]))tables[f][i]+=q;
    for(const [i,q] of Object.entries(month.purchaseRubles??{}))purchaseRubles[i]+=q;
    for(const l of month.sales)sales.push({material:l.material,marketId:l.marketId,channel:l.channel,grade:l.grade,reason:l.reason,
      terminal:l.terminal,terminalId:l.terminalId,monthIndex:l.monthIndex,tonnes:l.tonnes,revenue:l.revenue,
      unitPrice:l.revenue/l.tonnes,minPrice:l.minPrice,maxPrice:l.maxPrice,quality:sampleValues(l.sample,l.tonnes),fuelClasses:l.fuelClasses??null,
      sampledTonnes:l.sample.mass});
  }
  const scoped=detail?reportScope(book.scopes,'plant',detail.opening.scope,detail.closing.scope,detail.data.map(d=>d.scope)):null;
  const detailedRows=new Map((scoped?.materials??[]).map(r=>[r.material,r]));
  const materials=[],balance={opening:0,closing:0,reclassifiedIn:0,reclassifiedOut:0,received:0,produced:0,consumed:0,sold:0,offsite:0,removed:0,residual:0};
  for(let i=0;i<materialCount;i++){
    const row={material:i,opening:opening.stock[i]??0,closing:closing.stock[i]??0};
    for(const f of fields)row[f]=tables[f][i];
    row.purchaseRubles=purchaseRubles[i];
    const transfers=detailedRows.get(i);
    row.reclassifiedIn=transfers?.reclassifiedIn??0;row.reclassifiedOut=transfers?.reclassifiedOut??0;
    row.residual=row.opening+row.received+row.produced+row.reclassifiedIn-row.reclassifiedOut-row.consumed-row.sold-row.offsite-row.removed-row.closing;
    if(row.opening||row.closing||row.reclassifiedIn||row.reclassifiedOut||fields.some(f=>row[f])){
      row.quality=sampleValues(closing.quality?.[i]);materials.push(row);
      for(const k of Object.keys(balance))balance[k]+=row[k];
    }
  }
  const money={openingCash:opening.money.cash,closingCash:closing.money.cash};
  for(const k of cashFields.slice(1))money[k]=closing.money[k]-opening.money[k];
  money.netCash=money.closingCash-money.openingCash;
  money.operatingResult=money.revenue-money.purchases-money.operating;
  money.residual=money.netCash-money.operatingResult+money.construction;
  for(const row of materials){
    const extra=detailedRows.get(row.material);
    if(extra){const {residual,...more}=extra;for(const [k,v] of Object.entries(more))if(!(k in row))row[k]=v;}
    row.incoming??=0;row.outgoing??=0;
  }
  return {...context,start,end,scope:plantScope,streams:scoped?.streams??[],partial:start!==periodStart||end!==periodEnd,
    closed:detail?detail.closed:end>=periodEnd,...(merged.gate?{gate:merged.gate}:{}),sales,materials,tanks:closing.tanks??[],energy,balance,money};
}
export function bindPipeHistory(world,edge,from,to){
  if(edge.kind==='design'||!edge.id||!from||!to)return null;
  beginLedger(world);
  let book=world.periodLedger,put=bindScopePipe(book.scopes,edge,from,to,world);
  return (material,tonnes,quality,side)=>{
    if(book!==world.periodLedger){book=world.periodLedger;put=bindScopePipe(book.scopes,edge,from,to,world);}
    put(book.calendar.open.day.data.scope,material,tonnes,quality,side);
  };
}
export function recordPipeFlow(world,edge,from,to,material,tonnes,quality,side){
  if(!(tonnes>0))return;
  const put=bindPipeHistory(world,edge,from,to);if(put)put(material,tonnes,quality,side);
}

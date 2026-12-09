// The economic calendar shares the game's 30-day month. Records belong to
// [opening, closing). World inventories and cash are measured independently of
// the transaction journal so a failed account shows up as a residual.
import {M,MATERIALS} from './scenario-data.mjs';
import {inventoryQuality} from './game-transport.mjs';

export const MONTH_SECONDS=30*86400;
export const YEAR_SECONDS=12*MONTH_SECONDS;
const materialCount=MATERIALS.length;
const fields=['received','produced','consumed','sold','offsite','removed'];
const cashFields=['cash','revenue','purchases','operating','construction'];
const energyFields=['electricityKWh','fuelKWh','coolingKWh','generatedKWh','heatingKWh','boundaryInputKWh','boundaryOutputKWh',
  'explicitFuelKWh','reactionKWh','ancillaryWorkKWh','processLossKWh','furnaceLossKWh','exhaustRejectionKWh','recoveredKWh','residualKWh'];
const tankShapes=new Set(['tank','productTank','heatedTank','crudeTank','sphere','cokeSilo','vessel']);
const productIndices=new Set(['gasoline','finishedDiesel','diesel','bunkerFuel','hefaJet','atjJet','ftKerosene','lpg','coke','vgo']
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
  for(const name of ['ron','cetane'])if(Number.isFinite(q[name])){
    sample[name+'Sum']+=q[name]*volume;sample[name+'Weight']+=volume;
  }
}
function sampleValues(s){
  const mean=(sum,weight)=>weight>0?sum/weight:null;
  const sulfurWtPct=mean(s?.sulfurMass,s?.sulfurWeight);
  return {sulfurWtPct,sulfurMgKg:sulfurWtPct==null?null:sulfurWtPct*10000,densityKgM3:mean(s?.densityWeight,s?.volume),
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
function openMonth(world,opening){
  return {index:Math.floor(world.time/MONTH_SECONDS),start:world.time,end:null,opening,closing:null,
    quantities:Object.fromEntries(fields.map(f=>[f,{}])),sales:[],purchaseRubles:{},thermalBasisT:0,energy:Object.fromEntries(energyFields.map(k=>[k,0]))};
}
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
export function resetLedger(world){
  const month=openMonth(world,capture(world));
  world.periodLedger={version:1,startedAt:world.time,months:[month]};acceptedBooks.add(world.periodLedger);return month;
}
export function beginLedger(world){
  const book=world.periodLedger;
  if(!book)return resetLedger(world);
  if(!acceptedBooks.has(book)){
    if(!readableBook(book,world.time))return resetLedger(world);
    acceptedBooks.add(book);
  }
  const old=book.months[book.months.length-1],index=Math.floor(world.time/MONTH_SECONDS);
  if(old.index===index)return old;
  if(old.index>index)return resetLedger(world);
  const snapshot=capture(world);
  old.end=Math.min((old.index+1)*MONTH_SECONDS,world.time);old.closing=snapshot;
  const current=openMonth(world,snapshot);book.months.push(current);return current;
}
function current(world){
  const b=world.periodLedger,month=b?.months?.[b.months.length-1];
  return month?.index===Math.floor(world.time/MONTH_SECONDS)?month:beginLedger(world);
}
function credit(account,i,q){account[i]=(account[i]??0)+q;}

const lotIndexes=new WeakMap();
function lotFor(month,material,node,quote){
  const terminalId=node?.id??'',marketId=quote?.marketId??'unclassified';
  const grade=quote?.grade??(['roadDiesel','roadGasoline'].includes(marketId)?'standard':
    ['industrialDistillate','industrialGasoline'].includes(marketId)?'off-spec':marketId==='offsite'?'offsite':quote?.eligible===true||marketId==='component'?'component':'unclassified');
  // One commercial lot per terminal, grade and market in this calendar
  // month. Weighted realized prices retain variable-price receipts exactly.
  const key=terminalId+'|'+material+'|'+marketId+'|'+grade;
  let index=lotIndexes.get(month);
  if(!index){
    index=new Map(month.sales.map(l=>[l.key,l]));lotIndexes.set(month,index);
  }
  let lot=index.get(key);
  if(!lot){
    lot={key,material,terminalId,terminal:node?.label??terminalId,marketId,channel:quote?.channel??'Без классификации',
      grade,reason:quote?.reason??null,tonnes:0,revenue:0,minPrice:null,maxPrice:null,sample:qualitySample()};
    month.sales.push(lot);index.set(key,lot);
  }
  return lot;
}
export function recordTransaction(world,category,material,tonnes,rubles=0,node=null,quote=null,stream=null){
  if(!(tonnes>0))return;
  const month=current(world);
  credit(month.quantities[category],material,tonnes);
  if(category==='received')credit(month.purchaseRubles??={},material,rubles);
  if(category!=='sold')return;
  const lot=lotFor(month,material,node,quote);
  lot.tonnes+=tonnes;lot.revenue+=rubles;
  const price=rubles/tonnes;
  lot.minPrice=lot.minPrice==null?price:Math.min(price,lot.minPrice);
  lot.maxPrice=lot.maxPrice==null?price:Math.max(price,lot.maxPrice);
  takeSample(lot.sample,stream??quote?.quality,tonnes);
}
export function recordProcessing(world,node,extent,energyPerT){
  if(!(extent>0))return;
  const month=current(world),r=node.recipe;
  for(const [m,q] of r.inputs)credit(month.quantities.consumed,m,q*extent);
  for(const [m,q] of r.outputs)credit(month.quantities.produced,m,q*extent);
  if(energyPerT){
    for(const k of energyFields)month.energy[k]=(month.energy[k]??0)+(energyPerT[k]??0)*extent;
    if(energyPerT.boundaryInputKWh!=null)month.thermalBasisT+=extent;
  }else{
    const signed=r.energyKWhPerT??0;
    if(signed>0)month.energy.generatedKWh+=signed*extent;
    if(signed<0)month.energy.electricityKWh-=signed*extent;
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
    const until=(Math.floor(world.time/MONTH_SECONDS)+1)*MONTH_SECONDS-world.time-(world.remainder??0);
    const h=Math.min(left,until);
    if(!(h>0))throw new Error('Не удалось определить границу месяца');
    const r=integrate(h);
    exactSeconds+=r?.exactSeconds??0;projectedSeconds+=r?.projectedSeconds??0;
    left-=h;beginLedger(world);
  }
  return {exactSeconds,projectedSeconds};
}

export function ledgerPeriods(world,kind='month'){
  if(kind!=='month'&&kind!=='year')throw new RangeError('Неизвестный вид периода');
  beginLedger(world);
  const out=[];
  for(const m of world.periodLedger.months){
    const i=kind==='year'?Math.floor(m.index/12):m.index;
    if(out.at(-1)!==i)out.push(i);
  }
  return out;
}
export function periodReport(world,kind='month',index){
  const periods=ledgerPeriods(world,kind);
  index??=periods.at(-1);
  if(!periods.includes(index))return null;
  const months=world.periodLedger.months.filter(m=>(kind==='year'?Math.floor(m.index/12):m.index)===index);
  const first=months[0],last=months[months.length-1];
  const closing=last.closing??capture(world),opening=first.opening;
  const start=first.start,end=last.end??world.time;
  const span=kind==='year'?YEAR_SECONDS:MONTH_SECONDS,periodStart=index*span;
  const tables=Object.fromEntries(fields.map(k=>[k,quantities()])),purchaseRubles=quantities();
  const energy=Object.fromEntries(energyFields.map(k=>[k,0])),sales=[];
  for(const month of months){
    for(const f of fields)for(const [i,q] of Object.entries(month.quantities[f]))tables[f][i]+=q;
    for(const [i,q] of Object.entries(month.purchaseRubles??{}))purchaseRubles[i]+=q;
    for(const k of energyFields)energy[k]+=month.energy[k]??0;
    for(const l of month.sales)sales.push({material:l.material,marketId:l.marketId,channel:l.channel,grade:l.grade,reason:l.reason,
      terminal:l.terminal,terminalId:l.terminalId,monthIndex:month.index,tonnes:l.tonnes,revenue:l.revenue,
      unitPrice:l.revenue/l.tonnes,minPrice:l.minPrice,maxPrice:l.maxPrice,quality:sampleValues(l.sample),
      sampledTonnes:l.sample.mass});
  }
  const materials=[],balance={opening:0,closing:0,received:0,produced:0,consumed:0,sold:0,offsite:0,removed:0,residual:0};
  for(let i=0;i<materialCount;i++){
    const row={material:i,opening:opening.stock[i]??0,closing:closing.stock[i]??0};
    for(const f of fields)row[f]=tables[f][i];
    row.purchaseRubles=purchaseRubles[i];
    row.residual=row.opening+row.received+row.produced-row.consumed-row.sold-row.offsite-row.removed-row.closing;
    if(row.opening||row.closing||fields.some(f=>row[f])){
      row.quality=sampleValues(closing.quality?.[i]);materials.push(row);
      for(const k of Object.keys(balance))balance[k]+=row[k];
    }
  }
  const money={openingCash:opening.money.cash,closingCash:closing.money.cash};
  for(const k of cashFields.slice(1))money[k]=closing.money[k]-opening.money[k];
  money.netCash=money.closingCash-money.openingCash;
  money.operatingResult=money.revenue-money.purchases-money.operating;
  money.residual=money.netCash-money.operatingResult+money.construction;
  energy.netElectricityKWh=energy.electricityKWh-energy.generatedKWh;
  energy.thermalBasisT=months.reduce((s,m)=>s+(m.thermalBasisT??0),0);
  return {kind,index,start,end,periodStart,periodEnd:periodStart+span,
    partial:start!==periodStart||end!==periodStart+span,startedAt:world.periodLedger.startedAt,
    closed:last.closing!==null,sales,materials,tanks:closing.tanks??[],energy,balance,money};
}

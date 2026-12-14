import {displayNumber} from './display-number.mjs';
// Sparse price overrides belong to one site. Keep the original meter contracts
// intact: resetting a project must restore each contract, including mixed ones.
import {usesFuelDispatch} from './site-policy.mjs';
import {M,PRICES} from './scenario-data.mjs';
import {boundaryOptions} from './process-boundaries.mjs';

const tariff=displayNumber({maximumFractionDigits:4});
const keys=Object.keys(M);
const buys=keys.map(k=>'buy:'+k),sells=keys.map(k=>'sell:'+k);
const discounts={
  industrialDistillate:[28,'Промышленный дистиллят',[M.diesel,M.finishedDiesel]],
  industrialKerosene:[20,'Керосин для промышленного применения',[M.ts1,M.jetA1]],
  industrialGasoline:[22,'Промышленный бензиновый компонент',[M.gasoline]],
  marineGlobal:[5,'Судовое топливо вне ECA',[M.bunkerFuel]],
  marineFeed:[28,'Судовой остаток на переработку',[M.bunkerFuel]]
};
const utilities={
  electricity:[5.5,'Электроэнергия','Потребление установок. Электролиз 6.07 оплачивает полный расход. Выручка от собственной генерации не моделируется.'],
  fuel:[.7,'Топливо внешнего нагрева','По низшей теплоте сгорания. Топливо в явных материальных потоках оплачивается при закупке.'],
  cooling:[.05,'Отвод тепла','За кВт·ч отведённого тепла. Покупная вода и технологический пар оплачиваются на входах отдельно.']
};
const catalog=[];
function add(id,kind,label,unit,base,material,note,max){
  catalog.push({id,kind,label,unit,base,material,note,min:0,max});
}
for(const o of boundaryOptions.import){
  add(buys[o.material],'buy',o.label,'₽/т',o.unitPrice,o.material,
    'Цена с доставкой до входа в НПЗ. Изменение применяется ко всем поставкам этого сорта.',1e8);
}
for(const o of boundaryOptions.dispatch){
  if(!o.unitPrice)continue; // Waste disposal and internal transfers are not marketable sales.
  add(sells[o.material],'sell',o.label,'₽/т',o.unitPrice,o.material,
    [M.ts1,M.jetA1].includes(o.material)?'Сценарная цена авиакеросина на выходе с НПЗ. Задаётся отдельно для каждой марки.':
      'Базовая цена на выходе с НПЗ до поправки на качество партии.',1e8);
}
for(const [k,[base,label,note]] of Object.entries(utilities))
  add('utility:'+k,'utility',label,'₽/кВт·ч',base,null,note,1e5);
for(const [k,[base,label]] of Object.entries(discounts))
  add('discount:'+k,'discount',label,'%',base,null,'Скидка от базовой цены реализации для соответствующей категории качества.',100);
const definitions=new Map(catalog.map(row=>[row.id,row]));

export function normalizePrices(prices={}){
  if(!prices||typeof prices!=='object'||Array.isArray(prices))throw new RangeError('Некорректный список цен проекта.');
  const clean={};
  for(const [id,v] of Object.entries(prices)){
    const spec=definitions.get(id);
    if(!spec)throw new RangeError('Неизвестная статья цены проекта «'+id+'».');
    if(!Number.isFinite(v)||v<spec.min||v>spec.max)
      throw new RangeError(spec.label+' · допустимо от '+spec.min+' до '+spec.max+' '+spec.unit+'.');
    clean[id]=v;
  }
  return clean;
}
export function setProjectPrices(world,prices){
  const clean=normalizePrices(prices);
  if(Object.keys(clean).length)world.prices=Object.freeze(clean);
  else delete world.prices;
  return clean;
}
export function priceRows(world,report){
  const sources=new Map(),sales=new Set();
  let process=false;
  for(const n of world.nodes??[]){
    if(n.recipe)process=true;
    if(n.process==='source'){
      const m=n.outputs[0];
      if(!sources.has(m))sources.set(m,new Set());
      sources.get(m).add(n.price??PRICES[m]);
    }
    if(n.process==='sale')for(const m of n.inputs)sales.add(m);
  }
  const utility=report?.gate?.utilities;
  for(const r of utility?.purchases??[]){
    if(!sources.has(r.material))sources.set(r.material,new Set());
    sources.get(r.material).add(definitions.get(buys[r.material])?.base??PRICES[r.material]);
  }
  for(const r of report?.gate?.pools??[])sales.add(r.material);
  return catalog.map(row=>{
    let {base,note}=row;
    const {material:m,kind,id}=row;
    let active=process,contracts;
    if(kind==='buy'){
      const tariffs=sources.get(m);
      active=!!tariffs;
      if(active){
        const sorted=[...tariffs].sort((a,b)=>a-b);
        base=sorted[0];
        if(sorted.length>1){
          contracts=sorted;
          const labels=sorted.map(tariff.format);
          const detail=new Set(labels).size===labels.length?' ('+labels.join(', ')+' ₽/т)':'';
          note='На площадке несколько тарифов'+detail+'. Правка задаёт единую цену, сброс восстанавливает условия каждого узла.';
        }
      }
    }else if(utility&&(id==='utility:fuel'||id==='utility:electricity'&&utility.mode==='chp')){
      active=false;
      note='В выбранном режиме снабжение учтено отбором топлива и внешними закупками. Изменение тарифа не влияет на результат.';
    }else if(kind==='sell')active=sales.has(m);
    else if(kind==='discount')active=discounts[id.slice(9)][2].some(i=>sales.has(i));
    return {...row,active,base,note,mixed:!!contracts,contracts,value:world.prices?.[id]??base};
  });
}

const indexOf=m=>typeof m==='number'?m:M[m];
export function purchasePrice(prices,material,contract){
  const i=indexOf(material);
  return prices?.[buys[i]]??contract??PRICES[i];
}
export function marketDiscount(prices,marketId){
  return prices?.['discount:'+marketId]??discounts[marketId]?.[0]??0;
}
export function salePrice(prices,material,marketId){
  const i=indexOf(material),base=prices?.[sells[i]]??PRICES[i];
  const discount=marketId?marketDiscount(prices,marketId):0;
  return discount?Math.round(base*(100-discount))/100:base;
}

// Per tonne of reaction extent. The network engine stores kWh/t while
// calculateGameProcess supplies MW at a one-tonne-per-hour basis.
export function operatingPrice(recipe,energy,prices,secondaryBlend=false){
  const base=recipe?.cost??0;
  if(recipe?.train){
    const electricity=recipe.train.gridPower?(energy?.electricityKWh??0)*(prices?.['utility:electricity']??utilities.electricity[0]):0;
    return base+electricity+(energy?.coolingKWh??0)*(prices?.['utility:cooling']??utilities.cooling[0]);
  }
  if(recipe?.coupled&&recipe.primaryBasis===0)return base;
  const electrolysis=recipe?.meteredElectricity||recipe?.id==='card:6.07';
  if(!prices&&!electrolysis)return base;
  const electric=energy?.electricityKWh??(energy?.electricityMW!=null?1000*energy.electricityMW:Math.max(0,-(recipe?.energyKWhPerT??0)));
  const fuel=energy?.fuelKWh??(energy?.fuelMW??0)*1000;
  const cooling=energy?.coolingKWh??(energy?.coolingMW??0)*1000;
  const tariff=prices?.['utility:electricity']??utilities.electricity[0];
  const delta=electric*(electrolysis?tariff:tariff-utilities.electricity[0])+
    fuel*((prices?.['utility:fuel']??utilities.fuel[0])-utilities.fuel[0])+
    cooling*((prices?.['utility:cooling']??utilities.cooling[0])-utilities.cooling[0]);
  // Both campaigns of a variable-ratio blender carry utility readings, but
  // only its first column carries the base cost. Preserve the second credit.
  return secondaryBlend?delta:Math.max(0,base+delta);
}

export function netUtilityPrices(prices,mode){
  if(!usesFuelDispatch(mode))return prices;
  return {...prices,'utility:fuel':0,...(mode==='chp'?{'utility:electricity':0}:{})};
}

// Value the existing programme at a prospective price sheet. Keep each
// measured sale lane, even when the average assay would cross a grade limit.
export function repriceReport(world,report,draft={}){
  const prices=normalizePrices(draft),prior=world.prices,byId={};
  const add=(id,delta)=>{if(delta)byId[id]=(byId[id]??0)+delta;};
  let {revenue,purchases,operating}=report.money;
  for(const lot of report.sales??[]){
    const {material:m,marketId:id,tonnes:t}=lot;
    const before=salePrice(prior,m,id);
    const revised=salePrice(prices,m,id);
    const step=discounts[id]?salePrice({...prior,[sells[m]]:salePrice(prices,m)},m,id):revised;
    add(sells[m],(step-before)*t);
    add('discount:'+id,(revised-step)*t);
    revenue+=(revised-before)*t;
  }
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  for(const r of report.streams??[]){
    if(r.direction!=='received')continue;
    const meter=nodes.get(r.nodeId);
    // A commissioning delivery is metered at the receiving reactor. Restore
    // the delivered tariff on reset, just as for an import terminal.
    const contract=(meter?.recipe||r.nodeId==='site-gate-energy-meter')?definitions.get(buys[r.material])?.base:meter?.price;
    const delta=r.tonnes*(purchasePrice(prices,r.material,contract)-purchasePrice(prior,r.material,contract));
    add(buys[r.material],-delta);
    purchases+=delta;
  }
  // Revalue each meter separately so the zero lower bound on the process
  // charge is respected. A meter accumulates duties, so its base charge is
  // scaled by the measured extent exactly once, not once per apparatus.
  const mode=report.gate?.utilities?.mode;
  const intermediate={...netUtilityPrices(prior,mode)};
  const net=netUtilityPrices(prices,mode);
  const meters=(report.energy?.meters??[]).map(m=>{
    const node=nodes.get(m.nodeId);
    const recipe={train:node?.recipe?.train,cost:(node?.recipe?.cost??0)*m.thermalBasisT,meteredElectricity:node?.type==='card:6.07'};
    return {m,recipe};
  }).filter(({m})=>m.nodeId!=='site-gate-energy-meter');
  for(const name of Object.keys(utilities)){
    const id='utility:'+name,base=utilities[name][0];
    const rate=net[id]??base,change=rate-(intermediate[id]??base);
    if(!change)continue;
    const revised={...intermediate,[id]:rate};
    let delta=change*(report.energy?.[name+'KWh']??0);
    if(meters.length)delta=meters.reduce((sum,{recipe,m})=>
      sum+(operatingPrice(recipe,m,revised)-operatingPrice(recipe,m,intermediate)),0);
    intermediate[id]=rate;
    add(id,-delta);
    operating+=delta;
  }
  // Small negative residues may remain after clearing the last tariff.
  revenue=Math.max(0,revenue);
  purchases=Math.max(0,purchases);
  operating=Math.max(0,operating);
  const operatingResult=revenue-purchases-operating;
  return {revenue,purchases,operating,operatingResult,delta:operatingResult-report.money.operatingResult,byId};
}

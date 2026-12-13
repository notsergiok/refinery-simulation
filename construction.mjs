import {GROUP_TYPES} from './plant.mjs';
import {M} from './scenario-data.mjs';
import {assemblies,basisFor,basisKey} from './construction-basis.mjs';
import {usdDeflator} from './usd-deflator.mjs';
import {fallbackRate} from './cbr-rate.mjs';

export function locationFactor(country){
  if(country==='US')return 1;
  if(country==='CN')return .8;
  return 1.3;
}

export function constructionRate(world){
  const fx=world?.capitalFx?.rate;
  return Number.isFinite(fx)&&fx>0?fx:fallbackRate;
}
export function formatUsdMillion(millions,{unit=false}={}){
  if(!Number.isFinite(millions))return '—';
  const value=Math.abs(millions);
  const decimals=value>=9.95?0:value>=1?1:0;
  const formatted=(millions||0).toLocaleString('ru-RU',{
    useGrouping:unit,minimumFractionDigits:decimals,
    maximumFractionDigits:value>0&&value<1?Math.min(20,Math.max(6,4-Math.floor(Math.log10(value)))):decimals
  });
  return formatted+(unit?' млн $':'');
}
export const formatConstruction=(rubles,rate=fallbackRate)=>formatUsdMillion(rubles/1e6/rate,{unit:true});

// Undo the source location once. All costs in a composite are added in the
// same US dollar year before the destination multiplier is applied.
function normalized(b,q){
  return b.usd*usdDeflator(b.basisYear)/locationFactor(b.country)*(q/b.referenceTph)**b.exponent;
}
// The reference train nameplate is measured on its first inlet. Convert
// the published basis to that inlet using the actual recipe, including on
// old saves. The same H2 output need not take the same mass of methane or LPG.
function trainBasis(type,b,recipe){
  let ratio=1;
  const sum=(pairs,accept)=>pairs.reduce((s,[m,r])=>s+(accept(m)?r:0),0);
  if(type==='train:smr'){
    ratio=sum(recipe.outputs,m=>m===M.hydrogen)/.5;
  }else if(type==='train:utilities'){
    const electric=recipe.train.generator?.electricity;
    if(electric>0){
      b=basisFor('5.05');
      ratio=electric/4600;
    }else ratio=sum(recipe.inputs,m=>m!==M.air&&m!==M.deminWater);
  }else if(type.startsWith('train:blend-')||type==='train:lubricants'){
    ratio=sum(recipe.outputs,()=>true);
  }else if(['train:hydrocrack','train:nht','train:dhds'].includes(type)||type.startsWith('train:jet')){
    ratio=sum(recipe.inputs,m=>m!==M.hydrogen);
  }else if(type==='train:alkylate'){
    ratio=sum(recipe.inputs,()=>true)/1.9655172413793103;
  }
  return ratio>0?{...b,referenceTph:b.referenceTph/ratio}:b;
}
export function constructionQuote(type,capacityTph,country='SIM',recipe){
  const spec=GROUP_TYPES[type],key=basisKey(type);
  const q=capacityTph??spec?.nominalRate*3600;
  if(!Number.isFinite(q)||q<=0)return null;
  let b=basisFor(key,spec);
  if(Object.prototype.hasOwnProperty.call(assemblies,key)){
    const [exponent,...parts]=assemblies[key];
    const referenceTph=spec?.nominalRate*3600||100;
    const usd=parts.reduce((sum,[part,ratio])=>sum+normalized(basisFor(part),ratio*referenceTph),0);
    b={country:'US',basisYear:2026,method:'composite',exponent,usd,referenceTph,
      sourceLabel:parts.map(([part])=>({dewax:'Депарафинизация',lipidRetrofit:'Совместная переработка липидов',
        '1.05:lpg':'ГФУ'})[part]??part).join(' + ')};
  }
  if(!b)return null;
  if(recipe?.train)b=trainBasis(type,b,recipe);
  const multiplier=locationFactor(country);
  return {...b,capacityTph:q,type,locationFactor:multiplier,deflator:usdDeflator(b.basisYear),
    usdMillion:normalized(b,q)*multiplier};
}

// The browser always runs engineering designs. Retain the small credit
// budgets of the original unfinanced, non-engineering engine API.
export function constructionCost(world,type,capacityTph,credits=GROUP_TYPES[type]?.cost,recipe){
  if(!world?.engineeringMode)return credits;
  const quote=constructionQuote(type,capacityTph,'SIM',recipe);
  if(!quote)throw new RangeError('Не задана смета для '+type);
  return Math.round(quote.usdMillion*1e6*constructionRate(world));
}
export function siteDistance(from,to){
  return Math.hypot((from.siteX??from.x)-(to.siteX??to.x),(from.siteY??from.y)-(to.siteY??to.y));
}
function pipeBase(from,to){return 10000+siteDistance(from,to)*90;}
export function pipeCost(from,to,world){
  const base=pipeBase(from,to);
  return Math.round(world?.engineeringMode?base*locationFactor()*constructionRate(world):base);
}

export function plantEstimate(world){
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const trains=new Map(),terminals=new Map();
  for(const n of world.nodes){
    if(n.recipe?.train)trains.set(n.groupId,n.recipe);
    if(n.key==='buffer')terminals.set(n.groupId,n);
  }
  const lines=world.edges.filter(e=>!e.groupId&&!e.schematic);
  const pipes=lines.reduce((sum,e)=>sum+pipeBase(nodes.get(e.from),nodes.get(e.to))*locationFactor(),0)/1e6;
  const rows=[],unpriced=[];
  for(const g of world.groups){
    const type=g.type;
    const spec=GROUP_TYPES[type];
    // Existing parallel terminal banks also carry the original lane count
    // on the buffer. Reference sites can have bespoke terminal capacities.
    const buffer=spec?.boundary&&terminals.get(g.id);
    const lanes=g.capitalLanes??buffer?.equipmentCount;
    const count=Number.isSafeInteger(lanes)&&lanes>0?lanes:1;
    const q=g.sizing?.capacityTph??(buffer?buffer.nominalRate/count:spec?.nominalRate)*3600;
    const quote=constructionQuote(type,q,'SIM',trains.get(g.id));
    if(!quote){unpriced.push(g.label);continue;}
    rows.push({...quote,id:g.id,label:g.label,count,usdMillion:quote.usdMillion*count,
      process:!!(g.cardId||type.startsWith('train:')||spec?.units.some(n=>n.recipe))});
  }
  for(const n of world.nodes)if(!n.groupId){
    const quote=constructionQuote(n.type,n.nominalRate*3600);
    if(quote)rows.push({...quote,id:n.id,label:n.label,count:1,process:!!n.recipe});
    else unpriced.push(n.label);
  }
  const processes=rows.filter(r=>r.process).reduce((s,r)=>s+r.usdMillion,0);
  const offsites=rows.filter(r=>!r.process).reduce((s,r)=>s+r.usdMillion,0);
  return {rows,unpriced,processes,offsites,pipes,lineCount:lines.length,total:processes+offsites+pipes};
}
export const plantCostMillion=world=>plantEstimate(world).total;

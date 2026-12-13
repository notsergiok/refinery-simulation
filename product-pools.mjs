// One common dispatch battery on one site-day. Upper bounds are remaining
// domestic sales AFTER internal fuel use. Each cut belongs to exactly one
// family. A returned withdrawal replaces that part of the original sale.
import {M} from './scenario-data.mjs';
import {salePrice} from './project-prices.mjs';
import {quoteSale} from './game-market.mjs';
import {assessSpecification,screeningLimits,productStandards} from './model/product-standards.mjs';
import {solveLP} from './lp-solver.mjs';

const families={
  gasoline:[M.gasoline,M.isomerate,M.reformate,M.alkylate,M.sweetFccNaphtha,M.oligomerGasoline,
    M.mtbe,M.toluene,M.xylenes,M.lightNaphtha,M.sweetNaphtha,M.aromaticRaffinate],
  diesel:[M.diesel,M.finishedDiesel,M.sweetDiesel,M.hydroDiesel,M.sweetGasOil,M.paraffinicDiesel,M.syntheticGasOil],
  kerosene:[M.sweetKerosene,M.kerosene],
  fuelOil:[M.vacuumResidue,M.visResidue,M.atmosphericResidue,M.deSulfurResidue,M.vgo,M.lightGasOil]
};
const family=new Map(Object.entries(families).flatMap(([k,cuts])=>cuts.map(cut=>[cut,k])));
const labProfiles={gasoline:'ai-92',diesel:'diesel-C',fuelOil:'m100',kerosene:'ts-1'};
const mixedKeys=new Set(['sulfurMgKg','densityKgM3','cetane','ron','olefinsVolPct']);
const labKeys=Object.fromEntries(Object.entries(labProfiles).map(([pool,id])=>[
  pool,Object.keys(productStandards.find(p=>p.id===id).criteria).filter(k=>!mixedKeys.has(k))
]));
const boosters=new Set([M.mtbe,M.toluene,M.xylenes]);
const lightCuts=new Set([M.lightNaphtha,M.sweetNaphtha,M.aromaticRaffinate]);
const heavy=new Set([M.vacuumResidue,M.visResidue]);
const marketGrades=[
  ['gasoline',M.gasoline,'ai-92','roadGasoline'],
  ['diesel',M.finishedDiesel,'diesel-C','roadDiesel'],
  ['kerosene',M.sweetKerosene,'ts-1','jetBlendComponent'],
  ['fuelOil',M.bunkerFuel,'imo-eca','marineECA'],
  ['fuelOil',M.bunkerFuel,'imo-global','marineGlobal'],
  ['fuelOil',M.bunkerFuel,'m100','marineFeed']
].map(([pool,material,standard,market])=>({pool,material,standard,market,limits:screeningLimits(standard)}));
const within=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const EPS=1e-8;
const screen={
  gasoline:'АИ-92 · сера, ИОЧ, плотность. Нужны анализы бензола, ароматики, кислорода и МОЧ.',
  diesel:'ДТ · сера, ЦЧ, плотность. Нужны контроль ПТФ, вспышки, вязкости и состава.',
  kerosene:'Керосиновый компонент · сера и плотность при 15 °C. Для ТС-1 нужны плотность при 20 °C, кристаллизация, вспышка и другие анализы.',
  fuelOil:'Остаточная смесь · сера и плотность. Нужны контроль вязкости, стабильности, вспышки и застывания.'
};

function parcel(lot,pool,prices){
  if(lot.external||lot.imported||lot.grade==='standard'||['roadGasoline','roadDiesel','jetBlendComponent'].includes(lot.marketId))return;
  if(!Number.isFinite(lot.tonnes)||lot.domesticT!=null&&!Number.isFinite(lot.domesticT))return;
  const tonnes=Math.min(lot.tonnes,lot.domesticT??lot.tonnes);
  if(tonnes<=EPS)return;
  const {material,id,quality:q}=lot;
  const s=q?.sulfurWtPct??(Number.isFinite(q?.sulfurMgKg)?q.sulfurMgKg/10000:null);
  if(!within(s,0,100)||!within(q.densityKgM3,1,2500))return;
  if(q.sulfurMgKg!=null&&(!within(q.sulfurMgKg,0,1e6)||Math.abs(q.sulfurMgKg-s*10000)>.0001))return;
  if(pool==='gasoline'&&(!within(q.ron,0,150)||q.olefinsVolPct!=null&&!within(q.olefinsVolPct,0,100)))return;
  if(pool==='diesel'&&!within(q.cetane,0,120))return;
  const quality={...q,sulfurWtPct:s,sulfurMgKg:s*10000};
  // At 15 °C this is only a scenario guard. The independent TS-1
  // density criterion at 20 °C is applied only to actual lab results.
  if(pool==='kerosene'&&!within(q.densityKgM3,780,840))return;
  // Do not "cure" a known failure of a property for which there is no
  // blending law (flash point, cold flow, etc.) by dropping the result.
  if(pool==='kerosene'||labKeys[pool].some(k=>q[k]!=null)){
    const {rows}=assessSpecification(labProfiles[pool],quality);
    if(rows.some(r=>r.status==='invalid'||r.status==='outside'&&(pool==='kerosene'||!mixedKeys.has(r.key))))return;
  }
  const original=quoteSale(material,quality,prices);
  if(original.marketId==='roadGasoline'||original.marketId==='roadDiesel')return;
  const unitPrice=lot.unitPrice??original.pricePerTonne;
  if(!Number.isFinite(unitPrice)||unitPrice<0)return;
  return {id,material,tonnes,quality,unitPrice};
}

// All rows are homogeneous per tonne. Indices and olefins blend by
// additive reference volume. Sulfur and recipe shares blend by mass.
// The share limits are scenario constraints, not legal specifications.
function recipe({pool,limits},lots){
  const rows=[l=>l.quality.sulfurMgKg-limits.sulfurWtPct.max*10000];
  const density=limits.densityKgM3;
  if(density)rows.push(l=>density.min/l.quality.densityKgM3-1,l=>1-density.max/l.quality.densityKgM3);
  if(pool==='diesel')rows.push(l=>(limits.cetane.min-l.quality.cetane)/l.quality.densityKgM3);
  if(pool==='gasoline'){
    rows.push(l=>(limits.ron.min-l.quality.ron)/l.quality.densityKgM3,
      l=>Number(boosters.has(l.material))-.10,l=>Number(lightCuts.has(l.material))-.20,
      // An unknown olefin assay cannot supply headroom to a high-olefin lot.
      l=>((l.quality.olefinsVolPct??18)-18)/l.quality.densityKgM3);
    // At least 5% must come from another cut, even with multiple tanks.
    for(const m of new Set(lots.map(l=>l.material)))rows.push(l=>Number(l.material===m)-.95);
  }
  if(pool==='kerosene')rows.push(l=>Number(l.material===M.kerosene)-.5);
  if(pool==='fuelOil')rows.push(l=>.20-Number(heavy.has(l.material)),l=>Number(heavy.has(l.material))-.90,
    l=>1-991/l.quality.densityKgM3);
  return rows;
}

function sample(parts,tonnes){
  const sum=f=>parts.reduce((a,p)=>a+f(p.lot.quality,p.tonnes),0);
  const volume=sum((q,t)=>t/q.densityKgM3);
  const sulfurMgKg=sum((q,t)=>t*q.sulfurMgKg)/tonnes;
  const quality={sulfurMgKg,sulfurWtPct:sulfurMgKg/10000,densityKgM3:tonnes/volume};
  for(const key of ['ron','cetane','olefinsVolPct']){
    if(parts.every(({lot})=>Number.isFinite(lot.quality[key])))
      quality[key]=sum((q,t)=>q[key]*t/q.densityKgM3)/volume;
  }
  if(parts.every(({lot})=>Number.isFinite(lot.quality.density20KgM3)))
    quality.density20KgM3=tonnes/sum((q,t)=>t/q.density20KgM3);
  return quality;
}

function plan(grade,lots,prices){
  const {pool,material,standard,market}=grade;
  if(!lots.length)return;
  const price=salePrice(prices,material,market);
  // Equal-value domestic kerosene can be consolidated at its current price.
  const margin=l=>Math.abs(price-l.unitPrice)<EPS?0:price-l.unitPrice;
  const objective=lots.map(l=>margin(l)+(pool==='kerosene'?1e-6:0));
  if(!objective.some(v=>v>0))return;
  const constraints=recipe(grade,lots).map(row=>({terms:lots.map((l,i)=>{
    const v=row(l);
    return [i,Math.abs(v)<1e-13?0:v];
  }),rhs:0,op:'<='}));
  const result=solveLP({objective,upper:lots.map(l=>l.tonnes),constraints});
  if(result.status!=='optimal')return;
  const parts=lots.map((lot,i)=>({lot,tonnes:result.solution[i]})).filter(p=>p.tonnes>EPS);
  if(!parts.length)return;
  const tonnes=parts.reduce((s,p)=>s+p.tonnes,0);
  const quality=sample(parts,tonnes);
  const assessment=assessSpecification(standard,quality);
  if(['invalid','outside'].includes(assessment.status))return;
  const quote=quoteSale(material,quality,prices);
  if(pool==='kerosene')Object.assign(quote,{marketId:market,grade:'component',channel:'Керосиновый компонент',reason:screen.kerosene});
  // A stricter marine grade has its own price and independent optimization.
  if(quote.marketId!==market)return;
  const deltaRubles=parts.reduce((s,p)=>s+p.tonnes*margin(p.lot),0);
  if(deltaRubles<0||pool!=='kerosene'&&deltaRubles<=EPS)return;
  const screening=screen[pool]+(pool==='gasoline'&&quality.olefinsVolPct==null?' Олефины определены не во всех партиях.':'');
  const inputs=parts.map(({lot,tonnes})=>({id:lot.id,tonnes}));
  return {id:'pool:'+pool+':'+standard,pool,material,standard,screening,tonnes,quality,quote,inputs,deltaRubles};
}

export function planProductPools(lots,prices,options={}){
  const groups={gasoline:[],diesel:[],kerosene:[],fuelOil:[]};
  const seen=new Set();
  for(const lot of lots){
    const pool=family.get(lot.material);
    if(!pool||options[pool]===false||pool==='diesel'&&lot.quality?.productGrade)continue;
    if(lot.id==null||seen.has(lot.id))throw new RangeError('Нужен уникальный идентификатор партии отгрузки');
    seen.add(lot.id);
    const p=parcel(lot,pool,prices);
    if(p)groups[pool].push(p);
  }
  const selected=new Map();
  for(const grade of marketGrades){
    const candidate=plan(grade,groups[grade.pool],prices);
    if(candidate&&candidate.deltaRubles>(selected.get(grade.pool)?.deltaRubles??-Infinity))selected.set(grade.pool,candidate);
  }
  return [...selected.values()];
}

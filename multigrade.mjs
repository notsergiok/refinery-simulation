// Single-period planning model. Pass either tank inventories or net component
// receipts for one period, never both or a preblend and its own ingredients.
import {solveLP} from './lp-solver.mjs';
import {classLimits,gradeLimits,gasolineRons} from './model/fuel-classes.mjs';

// Scenario priors, NOT laboratory data. Columns: RON−MON sensitivity,
// benzene / aromatics / olefins (% vol), RVP (kPa), oxygen (% mass).
// Pure MTBE and ethanol use stoichiometric oxygen fractions.
// See docs/multigrade.md for assumptions, variables and limitations.
const priors={
  gasoline:          [ 9, .7, 30,  8, 55, 0],
  isomerate:         [ 3,  0,  0,  0, 90, 0],
  reformate:         [11,1.5, 65,  0, 30, 0],
  alkylate:          [ 3,  0,  0,  0, 40, 0],
  fccNaphtha:        [12, .9, 30, 30, 60, 0],
  sweetFccNaphtha:   [11, .9, 30, 20, 60, 0],
  oligomerGasoline:  [14,  0,  0, 85, 40, 0],
  lightNaphtha:      [ 2, .5,  2,  0, 95, 0],
  naturalGasoline:   [ 2, .5,  2,  0, 95, 0],
  sweetNaphtha:      [ 3, .7, 10,  0, 55, 0],
  aromaticRaffinate: [ 4, .4,  5,  0, 50, 0],
  toluene:           [12,  0,100,  0,  7, 0],
  xylenes:           [12,  0,100,  0,  3, 0],
  mtbe:              [15,  0,  0,  0, 55,18.15],
  ethanol:           [18,  0,  0,  0, 16,34.73]
};
const boosters=new Set(['mtbe','toluene','xylenes','ethanol']);
export const gasolinePriceIndices=Object.freeze({92:1,95:1.04,100:1.10});
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const valid=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
const massProps=new Set(['sulfurMgKg','oxygenWtPct','boosterWtPct']);
const index=(key,v)=>key==='vaporPressureKPa'?v**1.25:v;
const basis=(key,q)=>massProps.has(key)?1:1000/q.densityKgM3;

function prepareLots(lots){
  const seen=new Set();
  return lots.map(lot=>{
    const {material,available,quality:q}=lot;
    if(!Object.hasOwn(priors,material))throw new RangeError('Неизвестный компонент бензина '+material);
    if(!valid(available,0,Infinity))throw new RangeError('Проверьте запас партии '+material);
    const id=lot.lotId??lot.nodeId;
    if(id!=null){
      const key=JSON.stringify([id,material]);
      if(seen.has(key))throw new RangeError('Повторная партия '+material);
      seen.add(key);
    }
    const sulfurMgKg=q?.sulfurWtPct!=null?q.sulfurWtPct*1e4:q?.sulfurMgKg??q?.sulfurPpm;
    const sulfurOk=(q?.sulfurWtPct==null||Number.isFinite(q.sulfurWtPct))&&
      [q?.sulfurMgKg,q?.sulfurPpm].every(x=>x==null||Number.isFinite(x)&&Math.abs(x-sulfurMgKg)<1e-8);
    if(!sulfurOk||!valid(q?.densityKgM3,1,2500)||!valid(sulfurMgKg,0,1e6)||!valid(q.ron,0,150))
      throw new RangeError('Проверьте плотность, серу и ИОЧ партии '+material);
    const [sensitivity,benzeneVolPct,aromaticsVolPct,olefinsVolPct,vaporPressureKPa,oxygenWtPct]=priors[material];
    const defaults={mon:Math.max(0,q.ron-sensitivity),benzeneVolPct,aromaticsVolPct,olefinsVolPct,
      vaporPressureKPa,oxygenWtPct,monomethylanilineVolPct:0,ethersVolPct:material==='mtbe'?100:0,ethanolVolPct:material==='ethanol'?100:0};
    const assay={densityKgM3:q.densityKgM3,sulfurMgKg,ron:q.ron,boosterWtPct:boosters.has(material)?100:0};
    const estimated=[];
    for(const [key,guess] of Object.entries(defaults)){
      const value=q[key]??(key==='vaporPressureKPa'?q.rvpKpa:null);
      if(value==null)estimated.push(key);
      assay[key]=value??guess;
      if(!valid(assay[key],0,key==='mon'?150:key==='vaporPressureKPa'?1000:100))
        throw new RangeError('Проверьте '+key+' партии '+material);
    }
    return {...lot,assay,estimated};
  });
}

function targets(grades,ecoClass,season,maxBoosterWtPct){
  const seen=new Set();
  return grades.map(({ron,ecoClass:target=ecoClass,min=0,max=Infinity,price=gasolinePriceIndices[ron]})=>{
    if(!gasolineRons.includes(ron)||!['K2','K3','K4','K5'].includes(target)
      ||!valid(min,0,Infinity)||!(max===Infinity||valid(max,min,Infinity))||!valid(price,0,Infinity))
      throw new RangeError('Проверьте марку, класс, объём и цену бензина');
    const key=ron+'-'+target;
    if(seen.has(key))throw new RangeError('Повторная цель '+key);
    seen.add(key);
    const limits={...classLimits('gasoline',target,season),...gradeLimits(ron),
      densityKgM3:{min:725,max:780},boosterWtPct:{max:maxBoosterWtPct}};
    return {ron,ecoClass:target,min,max,price,limits};
  });
}

// Additive reference volumes at 15 °C. A volume-weighted density is exactly
// mass / sum(volume). Sulfur, oxygen and the dosing limit use mass instead.
function blend(portions){
  const used=portions.filter(p=>p.taken>0);
  if(!used.length)return null;
  const quality={};
  for(const key of Object.keys(used[0].assay)){
    let numerator=0,denominator=0;
    for(const {assay,taken} of used){
      const weight=taken*basis(key,assay);
      numerator+=weight*index(key,assay[key]);
      denominator+=weight;
    }
    const average=numerator/denominator;
    quality[key]=key==='vaporPressureKPa'?average**.8:average;
  }
  return {...quality,sulfurPpm:quality.sulfurMgKg,sulfurWtPct:quality.sulfurMgKg/1e4,rvpKpa:quality.vaporPressureKPa};
}

function run(lots,grades,objective){
  // Column (g, i) is the mass drawn from lot i for grade g. The shared
  // inventory bound prevents double counting even across ecological classes.
  const col=(g,i)=>g*lots.length+i;
  // Solving in fractions of a reference mass keeps homogeneous quality rows
  // well conditioned at both tank and annual scales.
  const scale=Math.max(1,...lots.map(l=>l.available));
  const constraints=lots.map(({available},i)=>({
    terms:grades.map((_,g)=>[col(g,i),1]),op:'<=',rhs:available/scale
  }));
  const prices=[];
  grades.forEach(({min,max,price,limits},g)=>{
    const terms=lots.map((_,i)=>[col(g,i),1]);
    if(min>0)constraints.push({terms,op:'>=',rhs:min/scale});
    if(Number.isFinite(max))constraints.push({terms,op:'<=',rhs:max/scale});
    for(const [key,bounds] of Object.entries(limits)){
      for(const [bound,op] of [['min','>='],['max','<=']]){
        if(bounds[bound]==null)continue;
        const limit=index(key,bounds[bound]);
        const terms=lots.map(({assay:q},i)=>[col(g,i),basis(key,q)*(index(key,q[key])-limit)]);
        constraints.push({terms,op,rhs:0});
      }
    }
    for(const lot of lots)prices.push(price);
  });
  const volume=prices.map(()=>1);
  const [first,second]=objective==='volume'?[volume,prices]:[prices,volume];
  const solve=objective=>{
    // Multiple similar grades introduce degenerate vertices. The common
    // mass scale allows a more stable pivot threshold. Retry with range
    // scaling, then reversed column order to break ties if necessary.
    const settings={pivotTolerance:1e-9,maxIterations:Math.max(1400,5*(objective.length+constraints.length))};
    const result=solveLP({...settings,objective,constraints,scaleByRange:false});
    if(result.status==='optimal'||result.status==='infeasible')return result;
    const retry=solveLP({...settings,objective,constraints});
    if(retry.status==='optimal')return retry;
    const reversed=solveLP({...settings,scaleByRange:false,objective:objective.slice().reverse(),
      constraints:constraints.map(row=>({...row,terms:row.terms.map(([j,a])=>[objective.length-1-j,a])}))});
    reversed.solution?.reverse();
    return reversed;
  };
  const best=solve(first);
  if(best.status!=='optimal'||!prices.length)return best;
  // Lexicographic optimization, no arbitrary price per extra tonne.
  constraints.push({terms:first.map((v,j)=>[j,v]),op:'=',rhs:best.value});
  const result=solve(second);
  if(result.solution)result.solution=result.solution.map(x=>scale*x);
  return result;
}

export function optimizeGasolinePool(input,{
  ecoClass='K5',grades=gasolineRons.map(ron=>({ron})),season='summer',
  objective='volume',maxBoosterWtPct=10
}={}){
  if(!['summer','winter'].includes(season)||!['volume','value'].includes(objective)
    ||!valid(maxBoosterWtPct,0,100)||!grades.length)throw new RangeError('Проверьте параметры смешения');
  const lots=prepareLots(input);
  const goals=targets(grades,ecoClass,season,maxBoosterWtPct);
  const {status,solution}=run(lots,goals,objective);
  const available=sum(lots.map(l=>l.available));
  const estimated=[...new Set(lots.flatMap(l=>l.estimated))];
  const empty=reason=>({status:reason,available,total:0,left:available,value:0,estimated,
    lots:lots.map(l=>({...l,taken:0,left:l.available})),
    grades:goals.map(g=>({...g,tonnes:0,quality:null,portions:[],value:0}))});
  if(status!=='optimal')return empty(status);
  const residual=lots.map(l=>({...l,taken:0,left:l.available}));
  const trace=Math.max(1e-9,available*1e-13);
  const products=goals.map((goal,g)=>{
    const batch=solution.slice(g*lots.length,(g+1)*lots.length);
    const negligible=goal.min===0&&sum(batch)<available*1e-10;
    const portions=lots.map((lot,i)=>{
      const amount=batch[i];
      const taken=negligible||amount<trace?0:Math.min(residual[i].left,amount);
      residual[i].taken+=taken;
      residual[i].left-=taken;
      return {...lot,taken};
    });
    const tonnes=sum(portions.map(p=>p.taken));
    return {...goal,tonnes,quality:blend(portions),portions,value:tonnes*goal.price};
  });
  // Verify the actual reported recipes, including any floating-point clipping.
  for(const {tonnes,min,max,quality,limits} of products){
    if(tonnes<min-1e-7||tonnes>max+1e-7)return empty('numerical');
    if(!quality)continue;
    for(const [key,range] of Object.entries(limits)){
      if(!Number.isFinite(quality[key])||quality[key]<range.min-1e-6||quality[key]>range.max+1e-6)
        return empty('numerical');
    }
  }
  return {status,available,total:sum(products.map(g=>g.tonnes)),left:sum(residual.map(l=>l.left)),
    value:sum(products.map(g=>g.value)),grades:products,lots:residual,estimated};
}

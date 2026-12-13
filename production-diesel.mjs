// Annual LP for ordinary sites. All fitted sections follow the same campaign
// calendar. Each still runs in its own selected severity and feed assay.
import {coldMonths,dieselNames,dieselPlan} from './diesel-season.mjs';
import {calculateGameProcess} from './game-process.mjs';
import {mixedAssay} from './game-transport.mjs';
import {operatingPrice} from './project-prices.mjs';
import {M} from './scenario-data.mjs';
import {RECIPES} from './scenario-recipes.mjs';

const batch=(qualities,mode,dieselGrade)=>calculateGameProcess('diesel','dewax',qualities,mode,{dieselGrade});
const yieldByMode=new Map();
function dieselYield(mode,grade){
  // Only severity and grade change the mass yield. Sulfur and wax properties
  // are re-evaluated with actual inlet assays in annualDewax below.
  const key=mode+'|'+grade;
  if(!yieldByMode.has(key))yieldByMode.set(key,new Map(batch({},mode,grade).outputs).get(M.diesel));
  return yieldByMode.get(key);
}

export function campaignShares(sections,hours,plan,warnings){
  if(!plan){
    const cold=coldMonths.length/12,arctic=coldMonths.includes(1)?1/12:0;
    return {arctic,winter:cold-arctic,summer:1-cold};
  }
  // An order is tonnes of product, not charge or capacity. Refit the number
  // of campaign hours using the previous LP solution for the whole site.
  const orders=dieselPlan(plan);
  let remaining=orders.months.length/12;
  const shares={};
  for(const grade of ['arctic','winter']){
    const target=orders[grade+'T'];
    const potential=hours*sections.reduce((s,r)=>s+r.feedTph*dieselYield(r.mode,grade),0);
    const fraction=shares[grade]=target>0?Math.min(remaining,potential>0?target/potential:remaining):0;
    remaining-=fraction;
    const shortfall=target-fraction*potential;
    if(shortfall>.01)warnings.push(dieselNames[grade]+' · при расчётной загрузке за выбранные месяцы до цели не хватает '+
      Math.ceil(shortfall).toLocaleString('ru-RU')+' т. Проверьте выпуск в годовом расчёте.');
  }
  shares.summer=1-shares.arctic-shares.winter;
  return shares;
}

export function annualDewax(qualities,mode,shares,prices){
  const recipe=RECIPES.dewax;
  // Preserve zero columns on summer bypass, including the hydrogen inlet.
  const zeros=rows=>new Map(rows.map(([m])=>[m,0]));
  const inputs=zeros(recipe.inputs),outputs=zeros(recipe.outputs);
  const energy={},outputQuality={};
  let operatingCost=0;
  for(const [grade,f] of Object.entries(shares)){
    if(f<=0)continue;
    const run=batch(qualities,mode,grade);
    for(const [m,q] of run.inputs)inputs.set(m,inputs.get(m)+f*q);
    for(const [m,q] of run.outputs){
      const before=outputs.get(m),amount=f*q;
      const assay=mixedAssay(outputQuality[m],before,run.outputQuality[m],amount);
      outputs.set(m,before+amount);
      outputQuality[m]={...assay,tph:before+amount};
    }
    for(const [k,value] of Object.entries(run.energy))if(k.endsWith('MW'))
      energy[k]=(energy[k]??0)+f*value;
    // Apply the same cost and tariff floor per campaign as in transport.
    const cost=recipe.cost*(run.dewaxing.bypass?0:grade==='arctic'?1.25:1);
    operatingCost+=f*operatingPrice({...recipe,cost},run.energy,prices);
  }
  return {inputs:[...inputs],outputs:[...outputs],energy,operatingCost,outputQuality,
    primaryIndex:M.sweetDiesel,primaryTph:1,mode,source:recipe.source,dewaxing:{shares}};
}

// One model year has twelve 30-day months. Only a fitted hydrodewaxing
// section can make cold grades. A plain 2.04 hydrotreater has no such duty.
import {M} from './scenario-data.mjs';
export const dieselNames={summer:'ДТ-Л',winter:'ДТ-З',arctic:'ДТ-А'};
export const coldMonths=Object.freeze([1,2,3,11,12]);
export function dieselPlan(input){
  const {months,winterT,arcticT}=input??{};
  if(!Array.isArray(months)||!months.length||new Set(months).size!==months.length||
     !months.every(m=>Number.isInteger(m)&&m>0&&m<=12))throw new RangeError('Выберите месяцы работы депарафинизации.');
  if(![winterT,arcticT].every(t=>Number.isFinite(t)&&t>=0&&t<=1e10))
    throw new RangeError('Укажите оба годовых выпуска. Для отказа от сорта введите ноль.');
  return {months:[...months].sort((a,b)=>a-b),winterT,arcticT};
}
export const isDewax=n=>n.type==='diesel'&&n.key==='dewax';
export function seasonalGrade(q){
  if(!Number.isFinite(q?.cfppC)||!Number.isFinite(q?.cloudC))return;
  if(q.cfppC<=-44&&q.cloudC<=-34)return 'arctic';
  if(q.cfppC<=-32&&q.cloudC<=-22)return 'winter';
  return 'summer';
}
// Volume-weight the same wax severity index as the reference blending LP.
// Keep an unknown assay unknown until a tank has effectively turned over.
export function coldMixture(a,b,v){
  if(!a?.productGrade&&!b?.productGrade&&!a?.coldTrace&&!b?.coldTrace)return;
  if(a.material!=='diesel')return;
  const first=a.coldTrace??a,last=b.coldTrace??b;
  const weight=q=>Number.isFinite(q.cfppC)&&Number.isFinite(q.cloudC)?q.coverage??1:0;
  const x=(1-v)*weight(first),y=v*weight(last),coverage=x+y;
  if(coverage<1e-8)return;
  const result={};
  for(const k of ['cfppC','cloudC']){
    const index=(q,r)=>r?r*Math.exp(q[k]/20):0;
    result[k]=20*Math.log((index(first,x)+index(last,y))/coverage);
  }
  if(coverage<.99999)return {coldTrace:{...result,coverage}};
  result.productGrade=seasonalGrade(result);
  return result;
}

// Daily campaign controller. Stop a grade after its actual metered output
// reaches the annual order. Estimate the last partial shift from observed
// throughput, never from the nameplate alone. No inventory is reset.
export function startDieselCampaign(world,advance,invalidate){
  const sections=world.nodes.filter(isDewax);
  if(!sections.length)return null;
  const plan=world.dieselPlan&&dieselPlan(world.dieselPlan);
  const months=plan?.months??coldMonths,actual={summer:0,winter:0,arctic:0};
  const history=world.dieselCampaign={months:[]};
  const daySeconds=86400;
  let previous,observed=0;
  function target(month){
    if(!months.includes(month))return 'summer';
    if(!plan)return month===1?'arctic':'winter';
    for(const grade of ['arctic','winter'])if(plan[grade+'T']-actual[grade]>.001)return grade;
    return 'summer';
  }
  function run(row,grade,time){
    if(grade!==previous){
      for(const n of sections)n.dieselGrade=grade;
      invalidate(world);
      previous=grade;
    }
    const before=sections.map(n=>n.reactionExtent??0);
    const result=advance(world,time);
    let made=0;
    for(const [i,n] of sections.entries()){
      const feed=(n.reactionExtent??0)-before[i];
      const out=feed*(n.recipe.outputs.find(([m])=>m===M.diesel)?.[1]??0);
      made+=out;
      if(grade!=='summer'){
        row.feedT+=feed;
        row.hydrogenT+=feed*(n.recipe.inputs.find(([m])=>m===M.hydrogen)?.[1]??0);
      }
    }
    if(made>0||time>=3600)observed=made/time;
    actual[grade]+=made;
    row[grade+'T']+=made;
    return result.exactSeconds;
  }
  return day=>{
    const i=Math.floor((day-1)/30),month=i+1;
    const row=history.months[i]??={month,summerT:0,winterT:0,arcticT:0,feedT:0,hydrogenT:0};
    let left=daySeconds,exactSeconds=0,retry=1;
    while(left>0){
      const grade=target(month);
      let time=left;
      if(plan&&grade!=='summer'){
        const remaining=plan[grade+'T']-actual[grade];
        const rate=observed||sections.reduce((s,n)=>s+n.nominalRate*n.setting,0);
        if(rate>0)time=Math.min(left,Math.max(retry,Math.ceil(remaining/rate)));
      }
      const old=actual[grade];
      exactSeconds+=run(row,grade,time);
      left-=time;
      // An unavailable unit cannot meet a tiny order. Do not retry a
      // one-second estimate 86 400 times before advancing the calendar.
      retry=target(month)===grade&&actual[grade]-old<.001?Math.min(900,retry*4):1;
    }
    return {exactSeconds};
  };
}

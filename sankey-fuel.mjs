// Commercial lots are already net of the daily blend pools and fuel use.
// Keep lots separate until the grade is known: a shared rail rack can sell
// different seasons, octanes and industrial deliveries in a single year.
import {M,MATERIALS} from './scenario-data.mjs';
import {referenceGrade} from './reference-products.mjs';
import {screenFuel} from './model/fuel-classes.mjs';
import {seasonalGrade,dieselNames} from './diesel-season.mjs';

export const isMotorFuel=m=>m===M.gasoline||m===M.diesel||m===M.finishedDiesel;
const sulfur=q=>q?.sulfurMgKg??(Number.isFinite(q?.sulfurWtPct)?q.sulfurWtPct*1e4:null);
const sampled=s=>(s.sampledTonnes??s.tonnes??0)>=(s.tonnes??0)*(1-1e-9);
export function saleGradeLabel(sale){
  const {quality:q,marketId,grade}=sale;
  const m=typeof sale.material==='string'?M[sale.material]:sale.material;
  const named=referenceGrade(q?.productGrade);
  if(!isMotorFuel(m)){
    if(grade!=='off-spec'&&named&&M[named.material]===m)return named.label;
    return MATERIALS[m]??sale.channel;
  }
  const gasoline=m===M.gasoline,product=gasoline?'gasoline':'diesel';
  const base=gasoline?'Бензин':'ДТ';
  // A failed contract may retain a productGrade on its sample. The actual
  // buyer takes precedence over that target and the design of the tank.
  if(grade==='off-spec'||marketId==='industrialGasoline'||marketId==='industrialDistillate')
    return gasoline?'Пром. бензин':'Пром. дистиллят';
  const unknown=base+' без марки';
  if(marketId!==(gasoline?'roadGasoline':'roadDiesel')||!q||!sampled(sale))return unknown;
  if(named?.product===product)return named.label;
  // Unnamed road sales have passed only the base commercial screen.
  // Show the highest octane supported by available RON/MON or the
  // seasonal estimate, never certify a named grade from an annual average.
  const season=gasoline?undefined:seasonalGrade(q)??'summer';
  const result=screenFuel(product,q,{season});
  if(!result.ecoClass||!(q.densityKgM3>0))return unknown;
  const label=gasoline?(result.grade?'АИ-'+result.grade:null):
    Number.isFinite(q.cetane)?dieselNames[season]:null;
  return label?label+'-'+result.ecoClass.replace('K','К')+' · расч.':unknown;
}

export function shipmentBreakdown(sales){
  const byGrade=new Map();
  for(const s of sales){
    if(!(s.tonnes>0))continue;
    const label=saleGradeLabel(s),key=s.material+'|'+label;
    if(!byGrade.has(key))byGrade.set(key,{label,material:s.material,lots:[]});
    byGrade.get(key).lots.push(s);
  }
  const sum=(rows,get)=>rows.reduce((total,row)=>total+get(row),0);
  return [...byGrade.values()].map(({label,material,lots})=>{
    const tonnes=sum(lots,l=>l.tonnes);
    const measured=get=>lots.every(l=>sampled(l)&&Number.isFinite(get(l.quality)));
    const byVolume=k=>{
      if(!measured(q=>q?.[k])||lots.some(l=>!(l.quality.densityKgM3>0)))return null;
      const volume=l=>l.tonnes/l.quality.densityKgM3;
      return sum(lots,l=>volume(l)*l.quality[k])/sum(lots,volume);
    };
    return {label,material,tonnes,ron:byVolume('ron'),cetane:byVolume('cetane'),
      sulfurMgKg:measured(sulfur)?sum(lots,l=>l.tonnes*sulfur(l.quality))/tonnes:null,
      cfppC:measured(q=>q?.cfppC)?sum(lots,l=>l.tonnes*l.quality.cfppC)/tonnes:null,
      reason:lots.find(l=>l.grade==='off-spec'&&l.reason)?.reason};
  }).sort((a,b)=>Number(isMotorFuel(b.material))-Number(isMotorFuel(a.material))||b.tonnes-a.tonnes);
}

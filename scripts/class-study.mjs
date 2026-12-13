import {gasolineRons} from '../model/fuel-classes.mjs';
import {M} from '../scenario-data.mjs';
import {optimizeGasolinePool} from '../multigrade.mjs';

const sum=(rows,fn)=>rows.reduce((v,r)=>v+fn(r),0);
function programme(lots,grades){
  const {status,total,left,available,estimated,grades:products,lots:usage}=optimizeGasolinePool(lots,{grades});
  if(status!=='optimal'||Math.abs(total+left-available)>.001)throw Error('Не подтверждён баланс распределения компонентов');
  return {total,left,available,estimated,used:usage.map(l=>l.taken),grades:products.map(({ron,ecoClass,max,tonnes,quality})=>({
    ron,ecoClass,cap:Number.isFinite(max)?max:null,tonnes,quality
  }))};
}

// The sole change in the paired comparison is the contract class. Aggregate
// identical ceilings when replacing all classes with K5. No extra purchases,
// no shipment targets in the plant simulation and no transfers between sites.
export function contractGrades(rows,onlyK5){
  const caps=new Map();
  for(const {product,grade,ecoClass:label,kt} of rows){
    if(product!=='gasoline'||!(kt>0)||!/^К[2345]$/.test(label))continue;
    const ron=Number(grade.match(/\d+/)?.[0]);
    // Historical records retain their full volumes. Discontinued grades
    // do not become new contracts or inflate another grade's ceiling.
    if(ron===80||ron===98)continue;
    if(!gasolineRons.includes(ron))throw Error('Неизвестная марка');
    const ecoClass=onlyK5?'K5':label.replace('К','K'),key=ron+ecoClass;
    if(!caps.has(key))caps.set(key,{ron,ecoClass,max:0});
    caps.get(key).max+=kt*1000;
  }
  return [...caps.values()];
}
export function classStudy(run,evidence,{grouped,target}){
  const {lots,excluded}=run.receipts;
  const grades=evidence.grades,gas=grades.filter(g=>g.product==='gasoline');
  const expected=sum(gas,r=>r.kt);
  if(target!=null&&Math.abs(expected-target)>1e-5)throw Error('Не сходятся объёмы по классам в источнике');
  for(const values of Object.values(run.classes))for(const key of ['sulfur','screened','indicative'])
    if(Math.abs(values.totalT-sum(Object.values(values[key]),v=>v))>.001)throw Error('Не сходятся объёмы по классам в расчёте');
  if(Math.abs(run.classes.gasoline.totalT-sum(run.outputs.filter(x=>x.material===M.gasoline),x=>x.value)*1000)>.001)
    throw Error('Не сходится отгрузка бензина по партиям');
  const plan=lots.length?programme(lots):null;
  const limits=contractGrades(grades,false);
  let contracts=null;
  if(!grouped&&limits.length){
    const k5=programme(lots,contractGrades(grades,true));
    const observed=limits.some(x=>x.ecoClass!=='K5')?programme(lots,limits):k5;
    if(observed.total+.001<k5.total)throw Error('Пересмотр класса ухудшил допустимый тоннаж');
    contracts={k5,observed};
  }
  return {...evidence,excludedT:sum(excluded,l=>l.available),plan,contracts};
}

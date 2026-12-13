// Batch screening. Quantities are available tonnes at one instant, never
// rates or cumulative withdrawals. Applying a controller is a separate action.
import {validBlendRatio} from './game-transport-process.mjs';
export {setBlendRatio} from './engine.mjs';
import {M, MATERIALS} from './scenario-data.mjs';
import {inventoryQuality,isNodeOnline} from './engine.mjs';
import {gasolineRons} from './model/fuel-classes.mjs';
import {assessSpecification,screeningLimits} from './model/product-standards.mjs';
import {mixStreams,makeStream} from './model/quality.mjs';

const pools={
  diesel:['diesel','finishedDiesel','sweetDiesel','hydroDiesel','sweetGasOil','paraffinicDiesel','syntheticGasOil'],
  gasoline:['gasoline','isomerate','reformate','alkylate','oligomerGasoline','sweetFccNaphtha','mtbe','toluene','xylenes']
};
// Scenario allowance for separately dosed boosters. Other sources of
// aromatics or oxygen in a preblended stream require laboratory analysis.
const boosters=new Set(['mtbe','toluene','xylenes']);
const boosterShare=.10;
const grades=[
  ['diesel-C','ДТ летнее К5 · сорт C','diesel'],
  ...gasolineRons.map(ron=>['ai-'+ron,'Бензин АИ-'+ron+'-К5','gasoline'])
];
export const blendGrades=grades.map(([id,label,family])=>({
  id,label,family,components:pools[family],limits:screeningLimits(id),
  index:family==='diesel'?'cetane':'ron',indexName:family==='diesel'?'ЦЧ':'ИОЧ'
}));
const getGrade=id=>{
  const grade=blendGrades.find(g=>g.id===id);
  if(!grade)throw new RangeError('Неизвестный продукт смешения');
  return grade;
};
const valid=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
function measured(q,index){
  return valid(q?.sulfurWtPct,0,100)&&valid(q.densityKgM3,1,2500)&&valid(q[index],0,index==='cetane'?120:150);
}
const tankKinds=new Set(['tank','productTank','heatedTank','vessel']);
export function blendTanks(world,id){
  const {components,index}=getGrade(id),lots=[];
  for(const n of world.nodes){
    if(n.process!=='transfer'||!tankKinds.has(n.equipmentType)||!isNodeOnline(world,n))continue;
    for(const key of components){
      const m=M[key],mass=n.stock[m];
      if(!Number.isFinite(mass)||mass<=1e-9||!(n.outputs??[]).includes(m))continue;
      // The transport fallback for a dry port is its nominal assay. Do not
      // silently substitute that assay for an unidentified historical lot.
      const assay=n.quality?.[m]&&inventoryQuality(n,m);
      if(!measured(assay,index))continue;
      lots.push({material:key,label:MATERIALS[m],groupId:n.groupId,nodeId:n.id,nodeKey:n.key,
        tank:n.label,available:mass,quality:{densityKgM3:assay.densityKgM3,sulfurWtPct:assay.sulfurWtPct,[index]:assay[index],...(Number.isFinite(assay.olefinsVolPct)&&{olefinsVolPct:assay.olefinsVolPct})}});
    }
  }
  return lots;
}
function validate(grade,lots){
  const known=new Set();
  for(const l of lots){
    if(!grade.components.includes(l.material))throw new RangeError('Компонент не подходит для выбранного продукта');
    if(l.nodeId){
      const key=l.nodeId+'/'+l.material;
      if(known.has(key))throw new RangeError('Повторная проба из одной ёмкости');
      known.add(key);
    }
    if(!Number.isFinite(l.available)||l.available<0)throw new RangeError('Проверьте запас каждой партии');
    if(!measured(l.quality,grade.index))throw new RangeError('Проверьте серу, плотность и '+grade.indexName+' каждой партии');
  }
}
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const quantity=(lots)=>sum(lots.map(l=>l.available));
export function blendPlan(id,lots,amounts){
  const grade=getGrade(id);
  validate(grade,lots);
  if(lots.length!==amounts.length||lots.some((l,i)=>!valid(amounts[i],0,l.available)))
    throw new RangeError('Отбор должен быть в пределах запаса каждой партии');
  const portions=lots.map((l,i)=>({...l,taken:amounts[i],left:l.available-amounts[i]}));
  const total=sum(amounts),available=quantity(lots),used=portions.filter(p=>p.taken>0);
  const mass={total,available,portions,left:sum(portions.map(p=>p.left)),trial:used.some(l=>l.trial)};
  if(!total)return {...mass,volume:0,sample:null,passed:false,checks:[]};
  // Only common measured properties are projected onto the pool basis. The
  // stream helper gives the same volume mixing rule as the physical model.
  const pool=mixStreams(used.map(p=>makeStream(grade.family,p.taken,{
    sulfurWtPct:p.quality.sulfurWtPct,densityKgM3:p.quality.densityKgM3,[grade.index]:p.quality[grade.index]
  })));
  const sample={sulfurWtPct:pool.sulfurWtPct,densityKgM3:pool.densityKgM3,[grade.index]:pool[grade.index]};
  const {rows}=assessSpecification(id,sample),checks=rows.filter(r=>r.value!=null);
  const share=sum(used.filter(p=>boosters.has(p.material)).map(p=>p.taken))/total;
  if(share)checks.push({key:'booster',value:100*share,limits:{max:100*boosterShare},
    status:share<=boosterShare+1e-10?'within':'outside'});
  const passed=checks.length>=3&&checks.every(r=>r.status==='within');
  return {...mass,volume:1000*total/pool.densityKgM3,sample,checks,passed};
}

// Bounded primal simplex for max sum(x) at A x <= 0, 0 <= x <= supply.
// Empty batch is feasible. Keep only the quality rows in memory even
// with many separate tanks. A variable at its upper bound can enter downwards.
function maxBatch(matrix,supply){
  const n=supply.length,m=matrix.length,size=n+m;
  const basis=matrix.map((_,i)=>n+i);
  const a=matrix.map((row,i)=>{
    const v=new Float64Array(size);
    const scale=row.reduce((s,x)=>Math.max(s,Math.abs(x)),0)||1;
    row.forEach((x,j)=>{v[j]=x/scale;});
    v[n+i]=1;
    return v;
  });
  const upper=[...supply,...matrix.map(()=>Infinity)],x=new Float64Array(size);
  const cost=new Float64Array(size).fill(1,0,n);
  // Bland's ordering avoids cycles when several quality limits bind at zero.
  for(let step=0;step<100*size;step++){
    let enter=-1,sign=0;
    for(let j=0;j<size;j++){
      if(!upper[j]||basis.includes(j))continue;
      const d=x[j]===0?1:-1;
      if(d*cost[j]>1e-11){enter=j;sign=d;break;}
    }
    if(enter<0)return Array.from(x.subarray(0,n));
    let distance=upper[enter],leave=-1;
    for(let i=0;i<m;i++){
      const k=basis[i],q=sign*a[i][enter];
      if(Math.abs(q)<1e-12)continue;
      const limit=q>0?x[k]/q:(x[k]-upper[k])/q;
      if(limit<distance||(limit===distance&&k<(leave<0?enter:basis[leave]))){
        distance=limit;leave=i;
      }
    }
    if(!Number.isFinite(distance))break;
    x[enter]+=sign*distance;
    for(let i=0;i<m;i++){
      const k=basis[i];
      x[k]=Math.min(upper[k],Math.max(0,x[k]-a[i][enter]*sign*distance));
    }
    if(leave<0){x[enter]=sign>0?upper[enter]:0;continue;}
    const k=basis[leave],pivot=a[leave],denominator=pivot[enter];
    x[k]=denominator*sign>0?0:upper[k];
    basis[leave]=enter;
    for(let j=0;j<size;j++)pivot[j]/=denominator;
    for(const row of [...a,cost]){
      if(row===pivot)continue;
      const q=row[enter];
      for(let j=0;j<size;j++)row[j]-=q*pivot[j];
    }
  }
  throw new RangeError('Не удалось устойчиво подобрать пропорции. Проверьте исходные пробы.');
}

export function optimizeBlend(id,lots){
  const grade=getGrade(id),{limits,index}=grade;
  validate(grade,lots);
  const {min,max}=limits.densityKgM3;
  const assay=lots.map(l=>l.quality);
  // Each limit can be made linear by multiplying through by total mass
  // or total reference volume. Density is mass / volume, not arithmetic mean.
  const rows=[
    assay.map(q=>q.sulfurWtPct-limits.sulfurWtPct.max),
    assay.map(q=>(limits[index].min-q[index])/q.densityKgM3),
    assay.map(q=>min/q.densityKgM3-1),assay.map(q=>1-max/q.densityKgM3)
  ];
  if(lots.some(l=>boosters.has(l.material)))rows.push(lots.map(l=>(boosters.has(l.material)?1:0)-boosterShare));
  const amounts=maxBatch(rows,lots.map(l=>l.available));
  const result=blendPlan(id,lots,amounts);
  if(result.total&&!result.passed)throw new RangeError('Погрешность на границе допуска. Проверьте пропорции вручную.');
  return result;
}

export function blendRatio(plan,groupId){
  const ports=plan.portions.filter(p=>p.taken>0);
  const mass=(key,material)=>ports.find(p=>!p.trial&&p.groupId===groupId&&p.nodeKey===key&&p.material===material)?.taken;
  const iso=mass('iso','isomerate'),ref=mass('ref','reformate');
  return ports.length===2&&iso&&ref&&validBlendRatio(iso/ref)?iso/ref:null;
}

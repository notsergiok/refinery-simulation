// Design assays for separate blending components, not measured plant data.
// All calculations use masses in one common unit and additive volumes at 15 °C.
import {solveLP} from './lp-solver.mjs';
import {classLimits,gradeLimits} from './model/fuel-classes.mjs';
import {productStandards} from './model/product-standards.mjs';

const petrol=(densityKgM3,sulfurWtPct,ron,mon,benzeneVolPct,aromaticsVolPct,olefinsVolPct,vaporPressureKPa)=>({
  densityKgM3,sulfurWtPct,ron,mon,benzeneVolPct,aromaticsVolPct,olefinsVolPct,vaporPressureKPa,
  ethanolVolPct:0,ethersVolPct:0,oxygenWtPct:0,monomethylanilineVolPct:0
});
const distillate=(densityKgM3,sulfurWtPct,cetane,cetaneIndex,viscosity40,flashClosedC,t95VolC,
    polyaromaticsWtPct,cfppC,cloudC,lubricityUm)=>({
  densityKgM3,sulfurWtPct,cetane,cetaneIndex,viscosity40,flashClosedC,t95VolC,
  polyaromaticsWtPct,cfppC,cloudC,lubricityUm,fameVolPct:0,waterMgKg:80
});
export const componentAssays={
  isomerate:petrol(693,.00025,89,86,0,0,0,86),
  reformate:petrol(796,.0002,102,91,.85,67,0,32),
  alkylate:petrol(704,.00015,98,95,0,0,0,42),
  sweetFccNaphtha:petrol(752,.0008,93,82,.8,30,17,60),
  mtbe:{...petrol(745,0,116,101,0,0,0,55),ethersVolPct:100,oxygenWtPct:18.15},
  aromaticRaffinate:petrol(740,.0004,74,71,.3,5,0,53),
  sweetDiesel:distillate(838,.0007,53,50,3.25,68,345,4,-8,-3,420),
  diesel:distillate(822,.0004,55,52,2.25,58,316,2,-55,-43,410),
  hydroDiesel:distillate(816,.0003,58,54,2.6,62,323,1,-28,-19,430),
  deSulfurResidue:{densityKgM3:972,sulfurWtPct:.44,viscosity50:320,flashClosedC:109},
  sweetGasOil:{densityKgM3:866,sulfurWtPct:.028,viscosity50:3.6,flashClosedC:73}
};
for(const q of Object.values(componentAssays))Object.freeze(q);
Object.freeze(componentAssays);

const specs=new Map(productStandards.map(p=>[p.id,p.criteria]));
const aviation=[
  {id:'ts1',label:'ТС-1',standard:'ts-1'},
  {id:'jetA1',label:'Jet A-1',standard:'jet-a-1'}
].map(g=>({...g,product:'aviation',material:g.id,rules:specs.get(g.standard)}));
const grades=[
  // The 100/88 contract complements the two GOST grades.
  ...[[92,.22,.60],[95,.18,.58],[100,.015,.07]]
    .map(([ron,minShare,maxShare])=>({
      id:'ai'+ron,label:'АИ-'+ron+'-К5',material:'gasoline',product:'gasoline',ron,minShare,maxShare,
      rules:{...classLimits('gasoline','K5'),...gradeLimits(ron),densityKgM3:{min:725,max:780}}
    })),
  ...[['summer','ДТ-Л-К5 · сорт C','diesel-C',.45,.75],
    ['winter','ДТ-З-К5 · класс 2','diesel-class-2',.18,.37],
    ['arctic','ДТ-А-К5 · класс 4','diesel-class-4',.04,.13]]
    .map(([season,label,standard,minShare,maxShare])=>({
      id:season,label,material:'finishedDiesel',product:'diesel',season,minShare,maxShare,
      rules:{...classLimits('diesel','K5',season),...specs.get(standard)}
    })),
  ...[['vlsfo','VLSFO · S ≤ 0,50 %','imo-global',.65,.7],['ulsfo','ULSFO · S ≤ 0,10 %','imo-eca',.30,.35]]
    .map(([id,label,standard,minShare,maxShare])=>({
      id,label,material:'bunkerFuel',minShare,maxShare,
      rules:{...specs.get(standard),densityKgM3:{max:991},viscosity50:{min:3,max:380},flashClosedC:{min:60}}
    }))
];
const byId=new Map([...grades,...aviation].map(g=>[g.id,g]));
export const referenceGradeIds=Object.freeze([...byId.keys()]);
export const referenceGrade=id=>byId.get(id);
const families={
  gasoline:['isomerate','reformate','alkylate','sweetFccNaphtha','mtbe','aromaticRaffinate'],
  finishedDiesel:['sweetDiesel','diesel','hydroDiesel'],
  bunkerFuel:['deSulfurResidue','sweetGasOil']
};

const massBasis=new Set(['sulfurMgKg','oxygenWtPct','waterMgKg','polyaromaticsWtPct','viscosity40','viscosity50']);
const weight=(key,q)=>massBasis.has(key)?1:1000/q.densityKgM3;
// Scenario screening approximations. Refutas viscosity, the same vapour
// pressure index as multigrade.mjs, and a conservative wax severity index.
// Cold-flow and ignition properties still require batch laboratory tests.
const indices={
  viscosity40:[v=>Math.log(Math.log(v+.8)),v=>Math.exp(Math.exp(v))-.8],
  vaporPressureKPa:[v=>v**1.25,v=>v**.8],
  cfppC:[v=>Math.exp(v/20),v=>20*Math.log(v)]
};
indices.viscosity50=indices.viscosity40;
indices.cloudC=indices.cfppC;
const index=(key,v)=>indices[key]?indices[key][0](v):v;
const decode=(key,v)=>indices[key]?indices[key][1](v):v;
const value=(key,q)=>key==='sulfurMgKg'?q.sulfurWtPct*1e4:q[key];
function assay(name,assays){
  const q=assays[name];
  if(!q)throw new RangeError('Нет анализа компонента '+name);
  const full={...componentAssays[name],...q};
  if(q.sulfurWtPct==null&&Number.isFinite(q.sulfurMgKg))full.sulfurWtPct=q.sulfurMgKg/1e4;
  if(!(full.densityKgM3>0&&Number.isFinite(full.densityKgM3)&&Number.isFinite(full.sulfurWtPct)&&
    full.sulfurWtPct>=0&&full.sulfurWtPct<=100)||
    q.sulfurMgKg!=null&&!(Math.abs(full.sulfurWtPct*1e4-q.sulfurMgKg)<1e-6))
    throw new RangeError('Проверьте плотность и серу компонента '+name);
  return full;
}

export function mixReferenceGrade(id,inputs,assays=componentAssays){
  const grade=referenceGrade(id);
  if(!grade||!families[grade.material])throw new RangeError('Неизвестная марка смешения '+id);
  const parts=[];
  for(const [name,mass] of Object.entries(inputs)){
    if(!Number.isFinite(mass)||mass<0||!families[grade.material].includes(name))
      throw new RangeError('Недопустимый компонент смеси '+name);
    if(mass)parts.push({mass,q:assay(name,assays)});
  }
  if(!parts.length)throw new RangeError('Для смешения нужны компоненты');
  const quality={productGrade:id};
  for(const key in grade.rules){
    let numerator=0,denominator=0;
    for(const {mass,q} of parts){
      const v=value(key,q);
      if(!Number.isFinite(v)||!Number.isFinite(index(key,v)))throw new RangeError('Нет показателя смеси '+key);
      const w=mass*weight(key,q);
      numerator+=w*index(key,v);
      denominator+=w;
    }
    // A light cutter can depress the actual flash point. Never qualify an
    // unsafe light fraction by averaging temperatures with the residue.
    quality[key]=key==='flashClosedC'?Math.min(...parts.map(p=>p.q.flashClosedC)):decode(key,numerator/denominator);
  }
  quality.sulfurWtPct=quality.sulfurMgKg/1e4;
  return quality;
}

// A narrow kerosene draw has a defined cut window. Approximate volume
// recovery by linear interpolation in each populated TBP interval. There
// is no laboratory D86 measurement implied by this estimate.
function keroseneCurve(id,incoming){
  const ts=id==='ts1',f=incoming.tbpFractions;
  if(f?.length!==6||!f.every(v=>Number.isFinite(v)&&v>=0)||Math.abs(f.reduce((a,b)=>a+b)-1)>1e-6)return {};
  // Outside the designed pair of cuts, require a separate distillation
  // analysis. A light TS-1 feed cannot inherit the Jet A-1 finishing assay.
  const first=ts?1:2;
  if(f[first]+f[first+1]<1-1e-6)return {};
  const [lo,split,hi]=ts?[150,180,230]:[180,240,290];
  const volume=i=>f[i]/(incoming.tbpDensityKgM3?.[i]||incoming.densityKgM3);
  const light=volume(first),heavy=volume(first+1);
  if(!(light>=0&&heavy>=0&&light+heavy>0&&Number.isFinite(light+heavy)))return {};
  function recovery(share){
    const target=share*(light+heavy);
    return target<=light?lo+(split-lo)*target/light:split+(hi-split)*(target-light)/heavy;
  }
  return ts?{t10VolC:recovery(.1),t50VolC:recovery(.5),t90VolC:recovery(.9)}:
    {t10VolC:recovery(.1),finalBoilingC:heavy>0?hi:split};
}

// Each grade has its own kerosene draw and treatment train. Retain measured
// density, sulfur and any supplied lab results. The remaining targets are
// design assumptions for the dedicated finishing step.
export function aviationAssay(id,incoming={}){
  const grade=referenceGrade(id);
  if(grade?.product!=='aviation')throw new RangeError('Неизвестная марка авиакеросина '+id);
  const {densityKgM3}=incoming;
  const sulfurWtPct=incoming.sulfurWtPct??(Number.isFinite(incoming.sulfurMgKg)?incoming.sulfurMgKg/1e4:null);
  const sulfurMgKg=Number.isFinite(sulfurWtPct)?sulfurWtPct*1e4:null;
  const defaults=id==='ts1'?
    {density20KgM3:Number.isFinite(densityKgM3)?densityKgM3/(1+.00095*5):null,flashClosedC:34,crystallizationC:-63,viscosity20:1.45}:
    {flashClosedC:46,freezingPointC:-52,viscosityMinus20:4.4,aromaticsVolPct:16,netHeatMjKg:43.1};
  const quality={productGrade:id,densityKgM3,sulfurWtPct,sulfurMgKg,mercaptanSulfurMgKg:sulfurMgKg==null?null:sulfurMgKg*.05,
    ...defaults,...keroseneCurve(id,incoming)};
  for(const k in grade.rules)if(Object.hasOwn(incoming,k))quality[k]=incoming[k];
  return quality;
}

// A grade name is a target, not evidence that the lab constraints passed.
export function gradeDeviations(grade,q){
  const failed=[];
  if(grade.product==='aviation'&&!(Number.isFinite(q.densityKgM3)&&q.densityKgM3>0))failed.push('densityKgM3');
  for(const [key,r] of Object.entries(grade.rules)){
    const v=key==='sulfurMgKg'&&q.sulfurWtPct!=null?q.sulfurWtPct*1e4:q[key];
    if(!Number.isFinite(v)||v<r.min-1e-8||v>r.max+1e-8||v<=r.gt||
      (key==='ron'||key==='mon'||key==='cetane')&&v>150||key.endsWith('C')&&v<=-273.15||
      v<0&&!key.endsWith('C')||key.endsWith('Pct')&&v>100||
      key==='sulfurMgKg'&&q.sulfurMgKg!=null&&!(Math.abs(v-q.sulfurMgKg)<1e-6))failed.push(key);
  }
  if(grade.product==='aviation'){
    if(q.mercaptanSulfurMgKg>(q.sulfurMgKg??q.sulfurWtPct*1e4)+1e-8)failed.push('mercaptanSulfurMgKg');
    const curve=grade.id==='ts1'?['t10VolC','t50VolC','t90VolC']:['t10VolC','finalBoilingC'];
    for(let i=1;i<curve.length;i++)if(q[curve[i-1]]>q[curve[i]])failed.push(curve[i]);
  }
  return [...new Set(failed)];
}

// One variable per component and grade. A single resource row limits all
// recipes together. First fit the target slate. If a missing component
// prevents one grade, re-solve for the feasible subset with no share quota.
function allocate(material,available,withShares=true,seasonal){
  const names=families[material].filter(name=>available[name]>0||seasonal&&name==='diesel');
  const scale=names.reduce((s,k)=>s+available[k],0);
  if(!scale)return [];
  const targets=grades.filter(g=>g.material===material),lots=names.map(name=>componentAssays[name]);
  const j=(g,i)=>g*names.length+i;
  const columns=targets.flatMap((_,g)=>lots.map((q,i)=>({g,i,q})));
  const objective=columns.map(({g,i})=>1+g*.0001+(names[i]==='sweetGasOil'?.00001:0));
  const constraints=[];
  const row=(fn,op,rhs)=>constraints.push({terms:columns.map((c,k)=>[k,fn(c)]),op,rhs});
  if(seasonal){
    // Cold diesel is made from the same hydrotreated pool as summer fuel.
    // One tonne of dewaxed diesel needs 1/0.937 t of that pool. Keep the
    // installed component ports and solve for the largest feasible fraction
    // of the order, then favour the smallest reactor duty.
    const name=c=>names[c.i];
    const produced=c=>name(c)==='diesel'?1/.937:0;
    row(c=>Number(name(c)==='sweetDiesel')+produced(c),'=',available.sweetDiesel/scale);
    row(c=>Number(name(c)==='hydroDiesel'),'=',available.hydroDiesel/scale);
    if(seasonal.reactorLimit)row(produced,'<=',seasonal.reactorLimit/scale);
    row(c=>Number(c.g===0&&name(c)==='diesel'||c.g===2&&name(c)==='hydroDiesel'),'=',0);
    const total=seasonal.winter+seasonal.arctic;
    if(total>0){
      row(c=>c.g===1?seasonal.arctic/total:c.g===2?-seasonal.winter/total:0,'=',0);
      row(c=>Number(c.g!==0),'<=',Math.min(1,total/scale));
    }else row(c=>Number(c.g!==0),'=',0);
    for(const [i,c] of columns.entries())objective[i]=Number(c.g!==0)-.00001*produced(c);
  }else for(const [i,name] of names.entries())row(c=>+(c.i===i),'<=',available[name]/scale);
  if(material==='bunkerFuel')row(()=>1,'<=',(180-1e-10)/scale);
  for(const [g,target] of targets.entries()){
    const limit=fn=>row(c=>c.g===g?fn(c.q,names[c.i]):0,'<=',0);
    if(withShares){
      row(c=>target.minShare-Number(c.g===g),'<=',0);
      row(c=>Number(c.g===g)-target.maxShare,'<=',0);
    }
    // Each rail grade uses at least two distinct components.
    for(const name of names)limit((q,k)=>Number(k===name)-.95);
    if(seasonal&&target.id==='winter'){
      limit((q,k)=>.05-Number(k==='hydroDiesel'));
      limit((q,k)=>.01-Number(k==='sweetDiesel'));
    }
    if(target.ron){
      limit((q,k)=>Number(k==='mtbe')-.10);
      if(target.ron===100)limit((q,k)=>.05-Number(k==='mtbe'));
    }
    if(material==='bunkerFuel'){
      // Keep the global bunker pool residual-rich. Favour the treated cutter
      // in ECA fuel, subject to its stricter sulfur limit.
      const [lo,hi]=target.id==='vlsfo'?[.55,.85]:[.10,.17];
      limit((q,k)=>Number(k==='deSulfurResidue')-hi);
      limit((q,k)=>lo-Number(k==='deSulfurResidue'));
    }
    const rules={...target.rules};
    // Small design margins, including a cap to keep each octane tier distinct.
    if(target.ron){
      rules.ron={min:target.ron+.25,max:({92:94.75,95:99.75})[target.ron]};
      rules.densityKgM3={min:726,max:779};
      rules.aromaticsVolPct={max:34.75};
    }
    if(target.season)rules.cfppC={max:rules.cfppC.max-1};
    for(const [key,{min,max,gt}] of Object.entries(rules)){
      for(const [v,sign] of [[min??(gt!=null?gt+.1:null),-1],[max,1]]){
        if(v==null)continue;
        limit(q=>sign*weight(key,q)*(index(key,value(key,q))-index(key,v)));
      }
    }
  }
  const plan=solveLP({objective,constraints,pivotTolerance:1e-9,scaleByRange:false});
  if(plan.status!=='optimal')throw new Error('Невозможно распределить компоненты '+material+' · '+plan.status);
  if(withShares&&plan.value<1e-9)return allocate(material,available,false);
  const left={...available},products=[];
  if(seasonal)left.diesel=Infinity;
  for(const [g,{id,label}] of targets.entries()){
    const inputs={};
    for(const [i,name] of names.entries()){
      const take=Math.min(left[name],scale*plan.solution[j(g,i)]);
      if(take<1e-10*scale)continue;
      inputs[name]=take;
      left[name]-=take;
    }
    if(!Object.keys(inputs).length)continue;
    const quality=mixReferenceGrade(id,inputs);
    const failed=gradeDeviations(targets[g],quality);
    if(failed.length)throw new Error('Не обеспечено качество '+label+' · '+failed.join(', '));
    products.push({id,label,inputs,material,quality});
  }
  return products;
}

export function seasonalDieselProducts(available,orders){
  const stock={...available,diesel:0};
  // Ignore sub-tonne traces rather than introduce numerically singular
  // component balances for the entire 30 Mt plant. Keep the shortfall in
  // the displayed order. All unused feeds still go to the summer pool.
  const safe={...orders};
  // Even at full conversion an extreme request may give a trace share
  // below LP precision. Exclude it before solving the quality constraints.
  const total=safe.winter+safe.arctic;
  const upper=total>0?Math.min(1,(stock.sweetDiesel+stock.hydroDiesel)/total):1;
  for(const grade of ['winter','arctic'])if(safe[grade]*upper<.001)safe[grade]=0;
  const products=allocate('finishedDiesel',stock,false,safe);
  const tiny=products.filter(p=>p.id!=='summer'&&p.inputs.diesel<.001);
  if(!tiny.length)return products;
  for(const {id} of tiny)safe[id]=0;
  return allocate('finishedDiesel',stock,false,safe);
}

export function referenceProducts(available){
  for(const name in componentAssays)if(available[name]!=null&&!(Number.isFinite(available[name])&&available[name]>=0))
    throw new RangeError('Проверьте запас компонента '+name);
  return Object.keys(families).flatMap(material=>allocate(material,available));
}

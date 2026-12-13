// Reconcile immutable, independently hashed cold runs. All figures in kt.
// Inputs and outputs of the study remain in the private working directory.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {M,MATERIALS} from '../scenario-data.mjs';
import {classStudy} from './class-study.mjs';
import {gasolineStudy} from '../source-review.mjs';

const sum=(rows,fn)=>rows.reduce((s,r)=>s+fn(r),0);
const json=(...p)=>JSON.parse(readFileSync(join(...p)));
const sold=r=>sum(r.outputs.filter(x=>x.material===M.gasoline),x=>x.value);
const close=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<1e-5;

export function gasolineTarget(audit){
  const total=audit.annual?.outputs.find(r=>/^Автобензин-\s*всего/i.test(r.label));
  if(total)return Number.isFinite(total.value)?total.value:null;
  const grades=audit.partial?.outputs.filter(r=>/^АИ-\d+/i.test(r.label))??[];
  return grades.length&&grades.every(r=>Number.isFinite(r.value))?sum(grades,r=>r.value):null;
}
function cold(root,code,folder='dyn'){
  const data=readFileSync(join(root,'final',code+'.json'));
  const run=json(join(root,folder,code+'.json'));
  if(run.day!==360||run.hash!==createHash('sha256').update(data).digest('hex')||
     !Number.isFinite(run.residualT)||Math.abs(run.residualT)>.01||!(run.maxMaterialResidualT<.01))
    throw Error('Неполный прогон, расходится схема или баланс '+code);
  return {run,...JSON.parse(data)};
}

// Compare gross availability with actual mixture charging. Streams without
// a material key stay visible, but never generate a dosing instruction.
export function reconcile(components,imports,measured){
  const rows=new Map();
  const row=(material,external,label)=>{
    const key=(material??label)+'|'+external;
    if(!rows.has(key))rows.set(key,{label:MATERIALS[material]??label,material,external,kt:null,delivered:0});
    return rows.get(key);
  };
  for(const [list,external] of [[components,false],[imports,true]])for(const part of list){
    const entry=row(M[part.material],external,part.label);
    if(Number.isFinite(part.kt))entry.kt=(entry.kt??0)+part.kt;
  }
  for(const part of measured){
    const entry=row(part.material,part.external,part.label);
    Object.assign(entry,part);
  }
  return [...rows.values()].sort((a,b)=>Number(a.external)-Number(b.external)||
    Math.max(b.kt??0,b.delivered)-Math.max(a.kt??0,a.delivered));
}

export function assembleStudy(source,study){
  const audit=json(study,'audit','report.json'),recipes=json(study,'recipes','internal.json');
  const imports=json(study,'evidence','imports.json'),details=[];
  const classes=existsSync(join(study,'evidence','classes.json'))?json(study,'evidence','classes.json'):null;
  const coverage=existsSync(join(study,'recipes','cross.json'))?json(study,'recipes','cross.json'):{};
  mkdirSync(join(study,'calibration'),{recursive:true,mode:0o700});
  for(const {group,sites} of json(study,'index.json')){
    const entry=audit[group],target=gasolineTarget(entry),grouped=sites.length>1;
    const sets=sites.map(({site})=>{
      if(!/^[-A-Za-z0-9]+$/.test(site))throw Error('Код площадки');
      const {run:original}=cold(source,site),{simulation,run,record}=cold(study,site);
      const before=sold(original),after=sold(run),gas=run.gasoline;
      if(!gas||!record.world.calibrationVersion||!close(run.target,original.target))
        throw Error('Нельзя сопоставить прогоны '+site);
      let roadBefore=original.gasoline?.road??(before?null:0);
      if(before&&existsSync(join(study,'before',site+'.json'))){
        const previous=json(study,'before',site+'.json');
        if(previous.day!==360||previous.hash!==original.hash||!close(sold(previous),before))
          throw Error('Исходная отгрузка не воспроизведена '+site);
        roadBefore=previous.gasoline.road;
      }
      const {components,notes}=recipes[site],sourced=imports[site];
      const meters=reconcile(components,sourced,gas.metered);
      const comments=[...notes,...simulation.calibrationNotes??[]];
      if(gas.road+1e-4<after)
        comments.push('Часть смеси реализована промышленным потребителям. Проверяйте качество отдельно от суммарного выхода.');
      if(sourced.some(x=>!Number.isInteger(M[x.material])||x.confidence!=='confirmed'))
        comments.push('Позиции без подходящего аналога или подтверждённого состава исключены из дозирования.');
      if(!simulation.converged)comments.push('Стационарные свойства не сошлись за семь итераций. Для сверки взяты показания годового прогона.');
      if(Math.abs(run.crude-run.target)>.01*run.target)comments.push('Приём первичного сырья отличается от задания более чем на 1 %. Это также влияет на выходы.');
      if(entry.partial)comments.push('Компонентные объёмы не выделены. Проверяется доступная мощность цепочки при собственном сырье.');
      const c={...gas,year:entry.year,scenario:!!entry.partial,target,grouped,before,after,roadBefore,
        components,imports:sourced,metered:meters,notes:[...new Set(comments)],coverage:coverage[group]?.coverage,
        hash:run.hash,baseline:original.hash,site};
      if(classes)c.fuels=classStudy(run,classes[group],{grouped,target});
      return c;
    });
    const totals={groupBefore:sum(sets,c=>c.before),groupAfter:sum(sets,c=>c.after),
      groupRoad:sum(sets,c=>c.road),groupRoadBefore:sets.every(c=>Number.isFinite(c.roadBefore))?sum(sets,c=>c.roadBefore):null};
    for(const c of sets){
      Object.assign(c,totals);
      writeFileSync(join(study,'calibration',c.site+'.json'),JSON.stringify(c),{mode:0o600});
      details.push({summary:{group,site:c.site,gasoline:c}});
    }
  }
  return gasolineStudy(details);
}
if(import.meta.main)for(const {rows,...r} of assembleStudy(...process.argv.slice(2)))console.log(JSON.stringify(r));

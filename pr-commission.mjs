// A job owns its scratch designs. Never transfer the running plant, the
// operating ledger or the controller of a half-built alternative to the UI.
import {displayNumber} from './display-number.mjs';
import {constructionRate,formatConstruction} from './construction.mjs';
import {buildGroup,effectiveGroupOnline,GROUP_TYPES,portMaterials} from './engine.mjs';
import {MATERIALS} from './scenario-data.mjs';
import {intakeMaterial} from './feed-services.mjs';
import {productionPaths} from './pr-paths.mjs';
import {completeOffsites} from './pr-offsites.mjs';
import {terminalPosition} from './game-outlet-repair.mjs';
import {planHookup} from './hookup-plan.mjs';
import {calculateStudy,copyDesign,studyReport} from './annual-study.mjs';
import {massAccount,periodReport} from './game-ledger.mjs';
import {formatPlantCapacity} from './gas-capacity.mjs';
import {updateThermalState} from './thermal.mjs';

const number=displayNumber({maximumFractionDigits:1});
const tonnes=t=>number.format(t)+' т';
function processes(world){
  const ids=new Set(world.nodes.filter(n=>n.recipe&&n.type!=='utility').map(n=>n.groupId));
  return world.groups.filter(g=>ids.has(g.id)&&!g.qualitative);
}
function consumer(world,step){
  const {nodeId,targetType,material,inputMaterial}=step;
  const suitable=n=>n.type===targetType&&intakeMaterial(n,material,portMaterials(n,'inputs'))===inputMaterial;
  const origin=world.nodes.find(n=>n.id===nodeId);
  return origin&&suitable(origin)?origin:world.nodes.find(suitable);
}

function installPaths(world,paths){
  // Walk back from the consumer so that each precursor is on the upstream
  // side of its own customer. The standard site search preserves old lots.
  // Let the routing pass allocate each cut across all consumers after
  // the last unit is placed. A default full-bore pipe can starve a branch.
  for(const step of [...paths].reverse()){
    const target=consumer(world,step)??world.nodes.find(n=>n.id===step.nodeId);
    if(!target)throw Error('Не найден вход для '+MATERIALS[step.inputMaterial]);
    const {type,capacityTph}=step;
    const point=terminalPosition(world,target,GROUP_TYPES[type],-1);
    buildGroup(world,type,point.x,point.y,{capacityTph});
  }
}

function draw(original,paths){
  const design=copyDesign(original);
  design.engineeringMode=true;
  installPaths(design,paths);
  const repair=completeOffsites(design);
  const addedGroups=design.groups.slice(original.groups.length);
  const pipes=design.edges.slice(original.edges.length).filter(e=>!e.groupId);
  if(!addedGroups.length&&!pipes.length)return null;
  delete design.productionUndo;
  updateThermalState(design);
  return {design,addedGroups,pipes,repair,cost:design.construction-original.construction};
}

export function activeProcesses(report){
  return [...new Set(report.streams.filter(r=>r.groupId&&r.direction==='consumed'&&r.tonnes>1e-7).map(r=>r.groupId))];
}

function* forecast(design,frames){
  const run=copyDesign(design);
  for(const batch of calculateStudy(run)){
    frames?.push(...batch.frames);
    yield {message:(frames?'Проверяю работу завода за год':'Сверяю исходную схему')+' · '+batch.day+' из 360 суток'};
  }
  return run;
}

function* verify(candidate){
  const frames=[];
  const run=yield* forecast(candidate.design,frames);
  const year=periodReport(run,'year',0),month=periodReport(run,'month',11);
  if(!year?.closed||year.partial||massAccount(year).state!=='closed')
    throw Error('Материальный баланс за год не сошёлся.');
  if(!year.energy?.account?.closed)throw Error('Не сошёлся тепловой баланс за год.');
  // Disregard initial pipe fill and one-off stock withdrawals. A process
  // must still have measured feed at the end of the model year.
  if(!month?.closed||month.partial)throw Error('Неполные данные за последний месяц.');
  const active=new Set(activeProcesses(month));
  const units=processes(candidate.design);
  const idle=units.filter(g=>!active.has(g.id));
  const verified={day:360,world:studyReport(run),frames};
  const receipts=year.materials.filter(m=>m.received>0).map(m=>m.material);
  return {...candidate,active,idle,units,verified,receipts,sold:year.balance.sold,approximate:!!run.forecastApproximation};
}

function linked(group,detail){
  return {label:group.label+' · '+group.id,groupId:group.id,detail};
}

function result(candidate,reason){
  const {design,verified,units,idle,addedGroups,pipes,repair,cost,sold,approximate}=candidate;
  const installed=new Set(units.map(g=>g.id));
  const newUnits=addedGroups.filter(g=>installed.has(g.id));
  const details=[];
  for(const g of idle){
    const issue=repair.issues?.find(i=>i.groupId===g.id);
    const detail=!effectiveGroupOnline(design,g)?'Остановлена. Проверьте выключатели и зависимости обслуживания.':
      issue?.detail??'Нет подачи в последнем месяце. Проверьте доступное сырьё, отвод продуктов и загрузку.';
    details.push(linked(g,detail));
  }
  if(reason)details.push(reason);
  if(approximate)details.push('Переходный режим не стабилизировался. Годовая оценка приближённая.');
  details.push('Материальный и тепловой балансы за 360 суток сходятся. Работа установок проверена по расходу сырья за последний месяц.');
  if(cost>0)details.push('Строительство по ценам модели · '+formatConstruction(cost,constructionRate(design)));
  const groups=new Map(design.groups.map(g=>[g.id,g]));
  const issues=[...(repair.issues??[]),...(repair.warnings??[])];
  for(const i of issues){
    const group=groups.get(i.groupId);
    if(i.detail&&!details.some(d=>d.groupId===i.groupId&&d.detail===i.detail))
      details.push(group?linked(group,i.detail):i.detail);
  }
  const incoming=new Set(design.nodes.filter(n=>n.process==='source'&&addedGroups.some(g=>g.id===n.groupId)).flatMap(n=>n.outputs));
  const purchases=candidate.receipts.filter(m=>incoming.has(m));
  if(purchases.length)details.push('Новые внешние поставки · '+purchases.map(m=>MATERIALS[m]).join(', ')+'.');
  for(const g of newUnits.reverse())details.push(linked(g,'Добавлена установка'+(g.sizing?' · '+formatPlantCapacity(g.type,g.sizing.capacityTph):'')));
  for(const g of addedGroups)if(!installed.has(g.id))details.push(linked(g,'Добавлен объект ОЗХ'));
  const byNode=new Map(design.nodes.map(n=>[n.id,groups.get(n.groupId)]));
  for(const pipe of pipes){
    const a=byNode.get(pipe.from),b=byNode.get(pipe.to);
    if(a&&b)details.push(linked(b,MATERIALS[pipe.materials[0]]+' от «'+a.label+'» · '+a.id));
  }
  const changes='Новые установки — '+newUnits.length+', объекты ОЗХ — '+(addedGroups.length-newUnits.length)+', линии — '+pipes.length+'.';
  const partial=idle.length>0||repair.issues?.length>0;
  const report={state:partial?'partial':'success',title:'Установки в работе · '+(units.length-idle.length)+' из '+units.length,
    summary:changes+(approximate?' Оценка отгрузки за год · ':' Отгрузка за год · ')+tonnes(sold)+'.',details};
  return {design,verified,report};
}

const unchanged=(title,summary,details=[],state='info')=>({report:{title,summary,details,state}});
export function* commissionJob(original,{activeIds}={}){
  const units=processes(original);
  if(!units.length)return unchanged('Выберите первую установку',
    'Нажмите «Добавить» и поставьте на схему, например, ЭЛОУ-АВТ или установку гидроочистки. Затем нажмите «П.Р.»');
  yield {message:'Проверяю входы, выходы и существующие линии…'};
  const check=planHookup(original);
  if(check.status==='complete'){
    const idle=activeIds?units.filter(g=>!activeIds.includes(g.id)):[];
    if(!idle.length)return unchanged('Схема уже обвязана','Дополнительные объекты и линии не нужны.');
    return unchanged('Схема обвязана, есть простои','Проверьте режимы работы и загрузку оборудования.',
      idle.map(g=>linked(g,'В годовом балансе нет расхода сырья.')),'partial');
  }
  yield {message:'Подбираю цепочки получения сырья…'};
  const paths=productionPaths(original);
  let best,reason,problem;
  const targets=units.filter(g=>effectiveGroupOnline(original,g));
  for(const option of paths.length?[paths,[]]:[[]]){
    yield {message:option.length?'Размещаю недостающие процессы и ОЗХ…':'Проверяю подачу сырья и отгрузку…'};
    try{
      const draft=draw(original,option);
      if(!draft)continue;
      const trial=yield* verify(draft);
      // A click just after placement can race the normal annual forecast.
      // Only pay for a baseline rerun if an existing unit could be lost.
      if(!activeIds&&targets.some(g=>!trial.active.has(g.id))&&original.edges.some(e=>!e.groupId)){
        const before=yield* forecast(original);
        activeIds=activeProcesses(periodReport(before,'month',11));
      }
      const lost=targets.filter(g=>activeIds?.includes(g.id)&&!trial.active.has(g.id));
      if(lost.length)throw Error('Расчёт показал остановку «'+lost[0].label+'».');
      const running=targets.filter(g=>trial.active.has(g.id)).length;
      const idleNew=trial.idle.filter(g=>trial.addedGroups.includes(g));
      if(!running||idleNew.length)throw Error('Не удалось обеспечить постоянную подачу на '+(idleNew[0]??targets[0]??units[0]).label+'.');
      if(!best||running>best.running){
        best={...trial,running};
        if(paths.length&&!option.length)reason='Внутренняя цепочка не обеспечила пуск. Проверен вариант с внешней поставкой.';
      }
      if(running===targets.length)break;
    }catch(error){problem=error.message;}
  }
  if(best)return result(best,reason);
  const issues=check.issues.map(i=>{
    const group=original.groups.find(g=>g.id===i.groupId);
    return group?linked(group,i.detail):i.detail;
  });
  if(problem||issues.length)return unchanged('Схема не изменена',problem??'Проверьте ограничения запуска.',issues,'partial');
  return unchanged('Дополнительная обвязка не нужна','Проверьте режимы и мощности в балансе.');
}

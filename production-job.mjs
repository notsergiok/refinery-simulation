import {displayNumber} from './display-number.mjs';
import {calculateStudy,copyDesign,studyReport} from './annual-study.mjs';
import {massAccount,periodReport} from './game-ledger.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {optimizeNetwork} from './production-network.mjs';
import {applyRecipe,programOptions,searchProgram} from './production-options.mjs';
import {applyProductionControls,restoreProductionControls,snapshotProductionControls} from './production-controls.mjs';
import {setProjectPrices} from './project-prices.mjs';

const amount=displayNumber({maximumFractionDigits:3});
const deviation=displayNumber({maximumFractionDigits:4});

export function evaluateNetwork(world,recipe,settings){
  const study=copyDesign(world);
  applyRecipe(study,recipe);
  if(settings.applyBlends)for(const n of study.nodes)if(n.type==='blend'&&n.key==='mixer')delete n.blendRatio;
  return optimizeNetwork(study,settings);
}

// Only transfer the measured figures required for comparing the production
// alternatives. The full project ledger remains owned by the study thread.
export function annualProgram(forecast,groups=[]){
  const report=periodReport(forecast,'year',0);
  if(!report?.closed||report.partial)throw new Error('Нужен полный годовой расчёт.');
  const {money,balance,sales,materials,energy}=report;
  const purchases=materials.filter(x=>x.received>0).map(({material,received,purchaseRubles})=>({material,tonnes:received,purchaseRubles}));
  // Each consumption posting carries both its equipment ID and group ID.
  // Index them once: large refineries must not replay the whole ledger
  // for every train. Group and equipment IDs are unique in a design.
  const consumed=new Map();
  for(const row of report.streams){
    if(row.direction!=='consumed')continue;
    for(const id of [row.groupId,row.nodeId]){
      if(!id)continue;
      if(!consumed.has(id))consumed.set(id,new Map());
      const totals=consumed.get(id);
      totals.set(row.material,(totals.get(row.material)??0)+row.tonnes);
    }
  }
  const loads=groups.map(({id,label,primary,capacityT})=>{
    const throughputT=consumed.get(id)?.get(primary)??0;
    return {id,label,throughputT,load:capacityT?throughputT/capacityT:0};
  });
  return {money,sales,purchases,groups:loads,mass:massAccount(report),heat:energy?.account?.closed,
    stockChange:balance.closing-balance.opening,approximate:!!forecast.forecastApproximation};
}
// Industrial kerosene still contributes to revenue and total dispatch,
// but cannot satisfy a delivery commitment for either aviation grade.
export function contractedTonnes(sales,material){
  const aviation=material===M.ts1||material===M.jetA1;
  return sales.reduce((sum,s)=>s.material===material&&(!aviation||s.marketId==='aviation')?sum+s.tonnes:sum,0);
}
export function checkProgram(actual,options){
  const issues=[];
  if(actual.mass.state!=='closed')issues.push('Не сошёлся материальный баланс.');
  if(actual.heat===false)issues.push('Не сошёлся тепловой баланс.');
  if(!Number.isFinite(actual.money.operatingResult))issues.push('Проверьте операционный результат.');
  function check(label,value,min,max,unit){
    const eps=unit===' т'?.001:.0001;
    const below=value<min-eps,above=value>max+eps;
    if(!below&&!above)return;
    const limit=below?min:max,reason=below?'ниже минимума':'выше максимума';
    const actualText=amount.format(value),limitText=amount.format(limit);
    // A small violation can otherwise read as “100 т ниже минимума 100 т”.
    const comparison=actualText===limitText?
      reason+' на '+deviation.format(Math.abs(value-limit))+(unit===' %'?' п. п.':unit):
      actualText+unit+' '+reason+' '+limitText+unit;
    issues.push(label+' · '+comparison+'.');
  }
  for(const key of ['sales','purchases']){
    for(const [m,range] of Object.entries(options[key])){
      const total=actual[key].filter(r=>r.material===+m).reduce((s,r)=>s+r.tonnes,0);
      const qualified=key==='sales'?contractedTonnes(actual.sales,+m):total;
      const below=qualified<range.minT-.001;
      const label=key==='purchases'?'Закупка':below&&qualified<total?'Отгрузка по спецификации':'Отгрузка';
      check(label+' · '+MATERIALS[m],below?qualified:total,range.minT,range.maxT,' т');
    }
  }
  for(const [id,r] of Object.entries(options.loads)){
    const unit=actual.groups.find(g=>g.id===id);
    check((unit?.label??'Установка')+' · '+id,(unit?.load??0)*100,r.min*100,r.max*100,' %');
  }
  return issues;
}

function setChoice(world,choice,options){
  applyRecipe(world,choice.recipe);
  const prior=applyProductionControls(world,choice.result.controls,{applyBlends:options.applyBlends});
  const limits={};
  for(const [i,node] of world.nodes.entries()){
    const limit=prior.nodes[i].setting;
    if(node.setting<limit)limits[node.id]={limit,target:node.setting,type:node.type,rate:node.nominalRate};
  }
  if(Object.keys(limits).length)world.programLimits=limits;
}
export function acceptProgram(world,choice,options,actual){
  if(!actual||checkProgram(actual,options).length)throw new Error('Проверьте программу в годовом расчёте.');
  const undo={controls:snapshotProductionControls(world),limits:world.programLimits,prices:world.prices??{}};
  try{setChoice(world,choice,options);}
  catch(error){
    restoreProductionControls(world,undo.controls);
    if(undo.limits)world.programLimits=undo.limits;else delete world.programLimits;
    setProjectPrices(world,undo.prices);
    throw error;
  }
  world.productionUndo=undo;
  // The next alternative would be blended into an already changed basket.
  if(choice.recipe.share>0&&world.programSettings)delete world.programSettings.alt;
}
export function undoProgram(world){
  const before=world.productionUndo;
  if(!before)throw new Error('Нет сохранённых уставок.');
  restoreProductionControls(world,before.controls);
  if(before.limits)world.programLimits=before.limits;else delete world.programLimits;
  setProjectPrices(world,before.prices);
  delete world.productionUndo;
}
export function* productionJob(world,request){
  const options=programOptions(world,request.options);
  if(request.stage==='solve'){
    const calculation=yield* searchProgram(world,options,evaluateNetwork);
    if(!calculation.feasible){
      const relaxed=optimizeNetwork(world,{objective:options.objective});
      if(relaxed.status==='optimal'){
        calculation.conflicts=checkProgram({...relaxed,mass:{state:'closed'}},options);
      }
    }
    return calculation;
  }
  if(request.stage!=='verify')throw new Error('Неизвестная задача.');
  const candidate=copyDesign(world);
  setChoice(candidate,request.choice,options);
  const frames=[];
  for(const batch of calculateStudy(candidate)){
    frames.push(...batch.frames);
    yield {day:batch.day};
  }
  const actual=annualProgram(candidate,request.choice.result.groups);
  const issues=checkProgram(actual,options);
  return {actual,issues,...(issues.length?{}:{verified:{world:studyReport(candidate),frames,day:360}})};
}

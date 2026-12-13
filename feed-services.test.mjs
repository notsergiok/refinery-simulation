import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,connectionOptions,createEmptyWorld,advanceTime,step,setSourceQuality,totals} from './engine.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {GROUP_TYPES} from './plant.mjs';
import {intakeMaterial,substituteFeeds} from './feed-services.mjs';
import {planProcessRoutes,applyProcessRoutes,currentPortDuties} from './process-routing.mjs';
import {possibleRoutes} from './connections-view.mjs';
import {processUses} from './process-uses.mjs';
import {gameAdvice,gamePlanningSnapshot} from './game-advisor.mjs';
import {periodReport} from './game-ledger.mjs';

const near=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<tolerance,`${a} vs ${b}`);
const names=Object.keys(M);
function site(){
  const w=createEmptyWorld();w.cash=1e12;
  let pos=0;
  const build=type=>{const n=pos++;return buildGroup(w,type,n%5*1600,Math.floor(n/5)*850);};
  const at=(g,key)=>w.nodes.find(n=>n.groupId===g.id&&n.key===key);
  return {w,build,at};
}

test('catalogue services are directional and limited to the receiving operation and its physical input',()=>{
  const can=(type,from,to)=>intakeMaterial({type,inputs:[M[to]]},M[from])===M[to];
  for(const [type,from,to] of [
    ['card:2.04','lightGasOil','distillate'],['card:1.07','paraffinicDiesel','hydroDiesel'],
    ['card:1.07','ftKerosene','sweetKerosene'],['card:4.07','sdaPitch','vacuumResidue'],
    ['card:4.05','fccFeed','vgo'],['card:4.01','vgo','fccFeed'],['card:4.04','deasphaltedOil','vgo'],['card:5.03','deasphaltedOil','oilDistillate'],['card:1.08','sweetGasOil','vgo'],['card:2.09','methane','fuelGas'],
    ['card:1.01','deminWater','water'],['card:1.01','syncrude','crude'],['blend','alkylate','isomerate']
  ])assert(can(type,from,to),type+'/'+from);
  for(const [type,from,to] of [
    ['card:2.01','richGas','hydrogen'],['card:2.09','fuelGas','methane'],['header:fccFeed','vgo','fccFeed'],
    ['card:2.07','cokerHeavy','vgo'],['card:2.09','water','deminWater'],['card:2.01','unstableNaphtha','naphtha'],
    ['card:1.07','distillate','sweetDiesel'],['card:2.10','acidGas','sourGas'],['card:4.04','richAmine','leanAmine'],
    ['card:1.05','propane','lpg'],['header:distillate','lightGasOil','distillate'],['dispatch:hydroDiesel','paraffinicDiesel','hydroDiesel']
  ])assert(!can(type,from,to),type+'/'+from);
  let services=0;
  for(const [type,s] of Object.entries(GROUP_TYPES))for(const unit of s.units){
    if(!s.ports?.inputs.includes(unit.key))continue;
    const node={...unit,type},inputs=s.externalMedia?.inputs?.[unit.key]??unit.inputs;
    for(const m of inputs)for(const carried of substituteFeeds(node,m)){
      services++;
      const phase=i=>MATERIAL_PHASES[i]==='heavy'?'liquid':MATERIAL_PHASES[i];
      assert.equal(phase(m),phase(carried));
      assert(inputs.includes(intakeMaterial(node,carried,inputs)));
    }
  }
  assert(services>35);
});

test('the wizard, topology planner, build recommendations and occupied port meter agree on both designations',()=>{
  const {w,build,at}=site(),producer=build('import:lightGasOil'),hds=build('card:2.04');
  const from=at(producer,'buffer'),to=at(hds,'in:0');
  const matches=possibleRoutes(w,hds,true).filter(r=>r.from===from);
  assert(matches.some(r=>r.i===M.lightGasOil && r.inputMaterial===M.distillate && r.to===to));
  assert.deepEqual(connectionOptions(w,from.id,to.id,'liquid'),[M.lightGasOil]);
  assert(processUses(M.lightGasOil).some(r=>r.type==='card:2.04' && r.role.includes('Дистилляты')));
  const advise=gameAdvice(w,hds.id).rows.find(r=>r.action.from===from.id && r.action.to===to.id);
  assert(advise?.reason.includes('Дистилляты'));
  const plan=applyProcessRoutes(w,hds);
  assert.equal(plan.added[0].receivedAs[M.lightGasOil],M.distillate);
  assert(!planProcessRoutes(w,hds).routes.some(r=>r.from===from && r.to===to));
  near(currentPortDuties(w).inlets.find(p=>p.node===to).free,0);
  for(let t=0;t<1500 && !(plan.added[0].deliveryRates?.[0]>1e-5);t+=10)step(w,10);
  const transfer=gamePlanningSnapshot(w).transfers.find(t=>t.from===producer.id && t.to===hds.id);
  assert.equal(transfer.material,'lightGasOil');assert.equal(transfer.inputMaterial,'distillate');
});

test('a nominal grade is preferred when two equally available purchased feeds serve a process inlet',()=>{
  const {w,build}=site();
  build('import:lightGasOil');const hds=build('card:2.04');build('import:distillate');
  const feed=planProcessRoutes(w,hds).routes.filter(r=>r.to.key==='in:0');
  assert.equal(feed.length,1);assert.equal(feed[0].material,M.distillate);
});

test('an accelerated HDS campaign closes both grade books after receiving a cracked gas oil',()=>{
  const {w,build,at}=site(),src=build('import:lightGasOil'),hds=build('card:2.04');
  setSourceQuality(w,at(src,'account').id,{sulfurWtPct:.83,cetane:44,densityKgM3:829});
  build('import:hydrogen');
  for(const [m] of GROUP_TYPES[hds.type].recipe.outputs)build('dispatch:'+names[m]);
  const plan=applyProcessRoutes(w);
  assert(plan.routes.some(r=>r.material===M.lightGasOil && r.inputMaterial===M.distillate));
  const run=advanceTime(w,86400);
  assert(run.projectedSeconds>80000);
  const day=periodReport(w,'day',0),unit=periodReport(w,'day',0,{groupId:hds.id});
  const carried=day.materials.find(r=>r.material===M.lightGasOil),accepted=day.materials.find(r=>r.material===M.distillate);
  near(carried.reclassifiedOut,accepted.reclassifiedIn);
  assert(accepted.consumed>1000 && w.soldByMaterial[M.sweetDiesel]>1000);
  for(const r of day.materials)near(r.residual,0,2e-6);
  near(unit.balance.residual,0,2e-6);near(totals(w).error,0,2e-6);
  const incoming=unit.streams.find(l=>l.carriedMaterial===M.lightGasOil);
  near(incoming.quality.sulfurWtPct,.83);assert.equal(incoming.acceptedMaterial,M.distillate);
});

test('the delayed coker supplies its lighter gas oil cut to the diesel hydrotreater while the heavy cut uses its own destination',()=>{
  const {w,build}=site(),coker=build('card:4.07'),hds=build('card:2.04');
  for(const grade of ['vacuumResidue','water','steam','hydrogen'])build('import:'+grade);
  const sales=new Set([coker,hds].flatMap(g=>GROUP_TYPES[g.type].recipe.outputs.map(([m])=>m)));
  for(const m of sales)if(m!==M.lightGasOil)build('dispatch:'+names[m]);
  const plan=applyProcessRoutes(w);
  const route=plan.routes.find(r=>r.from.groupId===coker.id && r.to.groupId===hds.id && r.inputMaterial===M.distillate);
  assert.equal(route.material,M.lightGasOil);
  assert(!plan.routes.some(r=>r.material===M.cokerHeavy && r.to.groupId===hds.id));
  step(w,3000);
  const line=plan.added.find(l=>l.from===route.from.id && l.to===route.to.id);
  assert(line.deliveryRates[0]*3600>29);
  assert(w.soldByMaterial[M.sweetDiesel]>10 && w.soldByMaterial[M.cokerHeavy]>15);
  near(totals(w).error,0,1e-6);
});

test('суточный расчёт проводит тяжёлый газойль FCC через второй порт гидрокрекинга и возвращает регенерированный амин',()=>{
  const {w,build}=site();
  for(const m of ['vgo','fccHeavyOil','hydrogen','leanAmine','water','steam'])build('import:'+m);
  const h=build('card:4.04:cokerGasOil'),r=build('card:2.10:amine');
  for(const g of [h,r])for(const [i] of GROUP_TYPES[g.type].recipe.outputs)
    if(i!==M.richAmine)build('dispatch:'+names[i]);
  const plan=applyProcessRoutes(w);
  assert(plan.routes.some(p=>p.material===M.fccHeavyOil&&p.inputMaterial===M.cokerHeavy));
  assert(plan.routes.some(p=>p.material===M.richAmine&&p.to.groupId===r.id));
  advanceTime(w,86400);
  const day=periodReport(w,'day',0);
  const row=m=>day.materials.find(v=>v.material===m);
  near(row(M.fccHeavyOil).reclassifiedOut,row(M.cokerHeavy).reclassifiedIn,2e-6);
  assert(row(M.cokerHeavy).consumed>0&&row(M.richAmine).consumed>0);
  near(row(M.cokerHeavy).consumed*4,row(M.vgo).consumed,2e-6);
  assert(w.soldByMaterial[M.hydroDiesel]>0&&row(M.acidGas).offsite>0);
  near(row(M.leanAmine).produced+row(M.acidGas).produced,row(M.richAmine).consumed,2e-6);
  for(const m of day.materials)near(m.residual,0,2e-6);
  near(totals(w).error,0,2e-6);
});

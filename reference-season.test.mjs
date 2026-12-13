import test from 'node:test';
import assert from 'node:assert/strict';
import {createReferenceWorld} from './reference-refinery.mjs';
import {installSeasonalReserve,needsSeasonalReserve,referenceSeasons} from './reference-season.mjs';
import {createEmptyWorld,setGroupOnline} from './engine.mjs';
import {applyProductionControls} from './production-controls.mjs';
import {continuousNetwork,optimizeNetwork} from './production-network.mjs';
import {calculateStudy,studyReport} from './annual-study.mjs';
import {periodReport,massAccount,ledgerScopes} from './game-ledger.mjs';
import {gradeDeviations,referenceGrade} from './reference-products.mjs';
import {siteSummary} from './game-ledger-site-view.mjs';
import {planHookup} from './hookup-plan.mjs';
import {M} from './scenario-data.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';

const near=(actual,expected,eps=.001)=>assert.ok(Math.abs(actual-expected)<eps,actual+' ≠ '+expected);
const sum=(rows,fn)=>rows.reduce((s,x)=>s+fn(x),0);
const plan={months:[1,2,3,11,12],winterT:2400000,arcticT:1100000};
function build(mode){
  const w=createReferenceWorld(mode,{layout:false});
  w.dieselPlan=plan;
  assert.equal(needsSeasonalReserve(w),true);
  assert.ok(installSeasonalReserve(w));
  assert.equal(needsSeasonalReserve(w),false);
  const saved=JSON.stringify({version:SAVE_VERSION,scenario:mode,world:w});
  assert.equal(installSeasonalReserve(w),false);
  assert.ok(JSON.stringify({version:SAVE_VERSION,scenario:mode,world:w})===saved);
  const restored=readSavedWorld(JSON.parse(saved),mode).world;
  assert.deepEqual(restored.dieselPlan,plan);
  assert.equal(needsSeasonalReserve(restored),false);
  return restored;
}

for(const mode of ['island','grid'])test(mode+' · seasonal operations conserve all flows, meet aviation orders and agree with the annual LP',()=>{
  const w=build(mode);
  assert.equal(planHookup(w).status,'complete');
  const before=JSON.stringify(w);
  const lp=optimizeNetwork(w,{objective:'throughput'});
  assert.equal(lp.status,'optimal',lp.reason);
  assert.ok(JSON.stringify(w)===before);
  applyProductionControls(w,lp.controls);
  const reactor=w.nodes.findIndex(n=>n.recipe?.train?.id==='winter');
  const frames=[];
  for(const batch of calculateStudy(w))frames.push(...batch.frames);
  const year=studyReport(w);
  const {months,note}=year.dieselCampaign;
  assert.match(note,/кампании/);
  assert.equal(months.length,12);
  for(const row of months){
    const running=plan.months.includes(row.month);
    assert.equal(row.feedT>0,running);
    assert.equal(row.winterT>0,running);
    assert.equal(row.arcticT>0,running);
    near(row.hydrogenT,.007*row.feedT);
    const inputs=frames[row.month*30].state.nodes[reactor].recipe.inputs;
    assert.ok(inputs.some(([m,q])=>m===M.sweetDiesel&&q===1));
  }
  for(const m of [0,6,11]){
    const site=siteSummary(w,periodReport(w,'month',m));
    assert.deepEqual(site.missing,[]);
    assert.deepEqual(site.idle,[]);
    if(m===6)assert.equal(site.plannedIdle.length,3);
  }
  const r=periodReport(year,'year',0);
  assert.equal(massAccount(r).state,'closed');
  assert.ok(r.energy.account.closed);
  for(const s of ledgerScopes(year,'year',0))
    assert.equal(massAccount(periodReport(year,'year',0,s.id)).state,'closed',s.label);
  near(w.inputByMaterial[M.crude],30e6);
  near(w.soldByMaterial[M.ts1],1.5e6);
  near(w.soldByMaterial[M.jetA1],.5e6);
  near(w.soldByMaterial[M.hydrogen],0);
  if(mode==='island')near(w.inputByMaterial[M.methane],0);
  near(r.money.operatingResult,lp.money.operatingResult,3);
  for(const g of ['winter','arctic','summer']){
    const lots=r.sales.filter(s=>s.quality.productGrade===g);
    const output=sum(months,row=>row[g+'T']);
    near(sum(lots,l=>l.tonnes),output);
    near(sum(lp.sales.filter(s=>s.quality.productGrade===g),l=>l.tonnes),output);
    if(g!=='summer'){
      assert.equal(lots.length,5);
      assert.ok(output>0&&output<plan[g+'T']);
    }
    for(const lot of lots)assert.deepEqual(gradeDeviations(referenceGrade(g),lot.quality),[]);
  }
});

test('six months meet both diesel contracts, zero orders and an offline dewaxer allow summer bypass',()=>{
  assert.equal(needsSeasonalReserve(createEmptyWorld()),false);
  for(const mode of ['island','grid']){
    const w=build(mode);
    w.dieselPlan={...plan,months:[1,2,3,10,11,12]};
    const total=(r,g)=>sum(r.sales.filter(s=>s.quality.productGrade===g),l=>l.tonnes);
    const lp=optimizeNetwork(w,{objective:'throughput'});
    for(const grade of ['winter','arctic'])near(total(lp,grade),plan[grade+'T']);
    w.dieselPlan={...plan,months:[1,2,3,4,5,6,7,8,9,10,11,12],winterT:3,arcticT:1e10};
    const oversubscribed=optimizeNetwork(w,{objective:'throughput'});
    assert.equal(oversubscribed.status,'optimal',oversubscribed.reason);
    near(total(oversubscribed,'winter'),0);
    assert.ok(total(oversubscribed,'arctic')>0);
    for(const scenario of ['zero','outage']){
      w.dieselPlan=scenario==='zero'?{...plan,winterT:0,arcticT:0}:plan;
      if(scenario==='outage')setGroupOnline(w,w.groups.find(g=>g.type==='train:winter').id,false);
      const study=structuredClone(w);
      const r=referenceSeasons(study).apply(true,()=>continuousNetwork(study).programme);
      assert.deepEqual(study.nodes.map(n=>n.setting),w.nodes.map(n=>n.setting));
      near(total(r,'summer'),8738567.94587215);
      near(total(r,'winter')+total(r,'arctic'),0);
      near(sum(r.purchases.filter(p=>p.material===M.crude),p=>p.tonnes),30e6);
    }
  }
});

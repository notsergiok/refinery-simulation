import test from 'node:test';
import assert from 'node:assert/strict';
import {createReferenceWorld} from './reference-refinery.mjs';
import {M} from './scenario-data.mjs';
import {totals,setGroupOnline,setLoad} from './engine.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';
import {calculateStudy,copyDesign,makeDisplay,studyReport,horizons} from './annual-study.mjs';
import {siteSummary} from './game-ledger-site-view.mjs';
import {periodReport,massAccount,ledgerScopes} from './game-ledger.mjs';
import {gradeDeviations,referenceGrade,referenceGradeIds} from './reference-products.mjs';
import {fuelClassBreakdown} from './game-fuel-classes.mjs';
import {plantBoundary} from './game-boundary-view.mjs';
import {fuelBalance,combustionSummary,coveredFuelBalance} from './fuel-balance.mjs';
import {annualSankey} from './sankey.mjs';
import {gasolineReceipts} from './gasoline-receipts.mjs';
import {optimizeGasolinePool} from './multigrade.mjs';
import {gameAdvice} from './game-advisor.mjs';
import {planHookup} from './hookup-plan.mjs';
import {optimizeNetwork} from './production-network.mjs';
import {operatingReadout,qualityReadout} from './game-inspection.mjs';

const near=(a,b,eps=.001)=>assert.ok(Math.abs(a-b)<eps,a+' ≠ '+b);
const sum=(rows,f)=>rows.reduce((s,r)=>s+f(r),0);

const aviation={ts1:1500000,jetA1:500000};

function checkAviation(w,r,days){
  const groupById=new Map(w.groups.map(g=>[g.id,g]));
  const groupAt=new Map(w.nodes.map(n=>[n.id,groupById.get(n.groupId)]));
  const pipes=w.edges.filter(e=>!e.groupId);
  for(const [grade,annualT] of Object.entries(aviation)){
    const expected=annualT*days/360;
    const lots=r.sales.filter(s=>s.material===M[grade]);
    near(sum(lots,s=>s.tonnes),expected);
    assert.ok(lots.every(s=>s.quality.productGrade===grade));
    for(const line of [0,1]){
      const hds=w.groups.find(g=>g.type==='train:jet'+line+'-'+grade);
      const feeds=pipes.filter(e=>groupAt.get(e.to)===hds&&!e.materials.includes(M.hydrogen));
      assert.equal(feeds.length,2);
      assert.ok(feeds.every(e=>groupAt.get(e.from).type==='train:atm'+line));
      const out=pipes.filter(e=>groupAt.get(e.from)===hds&&e.materials.includes(M.sweetKerosene));
      assert.equal(out.length,1);
      assert.equal(groupAt.get(out[0].to).type,'train:blend-'+grade);
      const flows=r.streams.filter(s=>s.groupId===hds.id);
      near(sum(flows.filter(s=>s.material===M.sweetKerosene&&s.direction==='produced'),s=>s.tonnes),expected/2);
      assert.ok(flows.some(s=>s.material===M.hydrogen&&s.direction==='consumed'&&s.tonnes>0));
    }
  }
  assert.ok(!r.sales.some(s=>[M.kerosene,M.sweetKerosene].includes(s.material)));
  const gasoline=r.sales.filter(s=>s.material===M.gasoline);
  assert.deepEqual(new Set(gasoline.map(s=>s.quality.productGrade)),new Set(['ai92','ai95','ai100']));
  assert.ok(gasoline.every(s=>s.quality.ron>=92));
}

for(const mode of ['island','grid'])test(mode+' · saved plant, physical lines, campaigns, grades and utility meters',()=>{
  const scenario='reference-'+mode,design=createReferenceWorld(mode);
  const saved=JSON.parse(JSON.stringify({version:SAVE_VERSION,scenario,world:design}));
  const w=readSavedWorld(saved,scenario).world;
  assert.equal(planHookup(w).status,'complete');
  const sales=Object.fromEntries(Object.entries(aviation).map(([grade,t])=>[M[grade],{minT:t,maxT:t}]));
  const plan=optimizeNetwork(w,{objective:'profit',sales});
  assert.equal(plan.status,'optimal');
  for(const [m,limit] of Object.entries(sales))near(sum(plan.sales.filter(s=>s.material===+m),s=>s.tonnes),limit.minT);
  const frames=[];
  for(const data of calculateStudy(w))frames.push(...data.frames);
  assert.equal(frames.length,361);
  const display=makeDisplay(design);
  display.show(frames.at(-1));
  assert.ok(gameAdvice(design,null,display.view).rows.length);
  const blend=design.groups.find(g=>g.type==='train:blend-ai95');
  assert.ok(gameAdvice(design,blend.id,display.view).rows.some(r=>r.action.kind==='inspect'));
  for(const edge of display.view.edges){
    if(edge.schematic)continue;
    assert.ok(edge.rate>1e-10,edge.id);
    assert.ok(edge.cells.every(c=>c.some(v=>v>0)),edge.id);
    assert.match(qualityReadout(null,edge),/data-quality-grade/);
  }
  for(const n of display.view.nodes){
    assert.ok(n.rate>1e-10,n.label);
    if(n.recipe?.train)assert.match(operatingReadout(display.view,null,[n]),/Выходы/);
  }
  assert.equal(design.time,0);
  near(totals(w).error,0);
  const report=studyReport(w);
  assert.equal(report.studyBasis,'continuous');
  for(const [kind,days] of Object.entries(horizons)){
    const r=periodReport(report,kind,0);
    assert.equal(massAccount(r).state,'closed');
    assert.ok(r.energy.account.closed);
    near(r.money.residual,0,.01);
    checkAviation(w,r,days);
    const a=siteSummary(w,r);
    assert.equal(a.inlets.length,2);
    for(const inlet of a.inlets)near(inlet.received,15e6*days/360);
    near(a.consumed,30e6*days/360);
    near(a.depth,99,1e-7);
    assert.deepEqual(a.idle,[]);
    assert.deepEqual(a.growth,[]);
    assert.deepEqual(a.missing,[]);
    assert.ok(a.products.every(p=>!p.unchecked));
    assert.ok(a.madeH2>0);
    near(a.hydrogen+a.boughtH2+a.steamBought,0);
    const fuel=fuelBalance(w,r);
    const burn=combustionSummary(coveredFuelBalance(w,r)),boundary=plantBoundary(r);
    near(sum(fuel.gasSources,s=>s.airT),boundary.received.air);
    near(sum(fuel.gasSources,s=>s.flueGasT),boundary.offsite.exhaust);
    near(burn.airT+burn.fuelT,burn.flueGasT);
    near(burn.inertAirT,burn.airT*.768);
    near(burn.elementalT,0);
    near(boundary.offsite.co2,0);
    assert.ok(burn.co2T>0&&burn.co2T<burn.flueGasT&&burn.flueGasT<boundary.offsite.exhaust);
    if(kind==='year'){
      const island=mode==='island';
      near(boundary.received.air,island?54911447:33727125,1);
      near(boundary.offsite.exhaust,island?58045060:35605191,1);
      near(burn.co2T,island?8669420:4982339,1);
      near(boundary.sold.co2,island?483680:508650,1);
    }
    near(fuel.h2.producedT,fuel.h2.consumedT);
    assert.equal(fuel.actual.mode,'metered');
    near(sum(fuel.explicitRows,l=>l.energyMWh),fuel.explicitMWh);
    const burned=m=>sum(fuel.explicitRows.filter(l=>l.material===m),l=>l.fuelT);
    if(mode==='island'){
      near(a.methane+a.bought,0);
      near(fuel.actual.totals.grossFuelLossT,fuel.actual.totals.ownFuelLossT);
      assert.ok(a.generated>=a.electricity&&a.electricity>0&&a.steamMade>a.steamSold&&a.steamSold>0);
      assert.ok(burned(M.lpg)>0&&burned(M.fuelGas)>0&&fuel.h2.fuelGasT>0&&fuel.h2.lpgT>0);
      assert.ok(!r.sales.some(s=>[M.lpg,M.fuelGas,M.propane].includes(s.material)));
    }else{
      assert.ok(a.bought>0&&fuel.h2.methaneT>0&&burned(M.methane)>0);
      near(a.methane,fuel.h2.methaneT+burned(M.methane));
    }
  }
  const r=periodReport(report,'year',0);
  for(const s of ledgerScopes(report,'year',0))
    assert.equal(massAccount(periodReport(report,'year',0,s.id)).state,'closed',s.label);
  const {lots,excluded}=gasolineReceipts(w,r);
  assert.deepEqual(excluded,[]);
  near(sum(lots,l=>l.available),w.soldByMaterial[M.gasoline]);
  const trial=optimizeGasolinePool(lots);
  assert.equal(trial.status,'optimal');
  assert.ok(trial.total>10e6);
  for(const id of referenceGradeIds){
    const lots=r.sales.filter(s=>s.quality.productGrade===id);
    assert.equal(lots.length,12,id);
    for(const lot of lots){
      assert.ok(lot.tonnes>0);
      assert.deepEqual(gradeDeviations(referenceGrade(id),lot.quality),[],id);
    }
  }
  for(const p of Object.values(fuelClassBreakdown(r.sales)))near(p.indicative.K5,p.totalT);
  for(const m of [M.electrode,M.bitumen,M.baseOil,M.lubeOil,M.polyethylene,M.polypropylene,M.benzene,M.xylenes,M.toluene,M.sulfur])
    assert.ok(w.soldByMaterial[m]>0);
  assert.ok(w.soldByMaterial[M.sulfur]<15e6*(.0144+.0005));
  assert.ok(!w.groups.some(g=>g.type==='dispatch:hydrogen'));
  for(const m of r.materials.filter(m=>m.offsite>.001))
    assert.ok([M.loss,M.brine,M.flueGas,M.sludge,M.saltConcentrate,M.reactionWater].includes(m.material));
  for(const all of [true,false]){
    const graph=annualSankey(w,w,all);
    near(graph.totals.sold,sum(graph.nodes,n=>n.sold));
    if(all)near(graph.totals.sold,r.balance.sold);
  }
});

test('load, unit outage and restoration change the solved campaign without altering the template',()=>{
  const original=createReferenceWorld('island'),w=copyDesign(original);
  const target=w.groups.find(g=>g.type==='train:dhds');
  const throughput=()=>{
    const plan=optimizeNetwork(w,{objective:'throughput'});
    assert.equal(plan.status,'optimal');
    return sum(plan.purchases.filter(p=>p.material===M.crude),p=>p.tonnes);
  };
  setGroupOnline(w,target.id,false);
  assert.ok(throughput()<30e6-.01);
  setGroupOnline(w,target.id,true);
  near(throughput(),30e6);
  for(const n of w.nodes.filter(n=>n.process==='source'&&n.outputs[0]===M.crude))setLoad(w,n.id,n.setting*.9);
  near(throughput(),27e6);
  calculateStudy(w).next();
  near(w.inputByMaterial[M.crude],27e6/360);
  for(const [grade,t] of Object.entries(aviation))near(w.soldByMaterial[M[grade]],.9*t/360);
  assert.ok(original.groups.every(g=>g.online));
  assert.equal(original.input,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {buildGroup,createEmptyWorld,advanceTime} from './engine.mjs';
import {applyProcessRoutes} from './process-routing.mjs';
import {DAY_SECONDS,resetLedger,periodReport} from './game-ledger.mjs';
import {fuelBalance,combustionSummary,coveredFuelBalance} from './fuel-balance.mjs';
import {dispatchUtilities} from './utility-dispatch.mjs';

const near=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,`${a} vs ${b}`);
const entry=(material,fields)=>({material,...fields});
const meter=(groupId,direction,material,tonnes)=>({groupId,direction,material,tonnes});
const plant=(materials=[],streams=[],energy={})=>({
  scope:{kind:'plant'},materials,streams,
  energy:{fuelKWh:0,explicitFuelKWh:0,electricityKWh:0,generatedKWh:0,...energy},
  balance:{sold:materials.reduce((s,r)=>s+(r.sold??0),0)}
});
const empty={groups:[]};

test('SMR on an actual cold run separates methane feed, burner supply and net heat demand',()=>{
  const w=createEmptyWorld();w.cash=4e10;
  ['import:methane','import:deminWater','import:fuelGas','import:air',
    'card:2.09','dispatch:hydrogen','dispatch:flueGas'].forEach((type,i)=>buildGroup(w,type,i*1300,0));
  assert.equal(applyProcessRoutes(w).added.length,6);
  resetLedger(w);advanceTime(w,DAY_SECONDS);
  const report=periodReport(w,'day',0);
  const r=fuelBalance(w,report);
  const h=r.h2;
  assert.ok(h.steamReformerH2T>0);
  near(h.steamReformerH2T*2,h.methaneT);
  near(h.steamReformerFuelT*4,h.methaneT);
  near(h.steamReformerFuelT*47/3.6,r.explicitMWh);
  const m=r.pools.find(p=>p.material===M.fuelGas);
  near(h.methaneToBurnersT,m.reclassifiedT);
  near(r.explicitOwnT,0);
  near(r.scenarios.imported.externalGasT*50/3.6,r.furnaceMWh);
  assert.equal(r.scenarios.imported.ownFuelLossPct,null);
});

test('domestic gas, LPG and fuel oil are credited only once and no output is created',()=>{
  const report=plant([
    entry(M.crude,{received:1000}),entry(M.loss,{offsite:1}),
    entry(M.fuelGas,{produced:10,offsite:6,sold:4}),
    entry(M.lpg,{produced:15,sold:10,consumed:5}),
    entry(M.atmosphericResidue,{produced:100,sold:50,closing:50})],
    [],{fuelKWh:(47*10+46*10+40*8)*1000/3.6});
  const copy=structuredClone(report);
  const {imported,autonomous}=fuelBalance(empty,report).scenarios;
  near(imported.divertedT,4);
  near(imported.offsiteUsedT,6);
  near(imported.ownFuelLossPct,1.1);
  near(imported.externalGasT,(46*10+40*8)/50);
  near(imported.grossFuelLossPct,2.66);
  near(autonomous.divertedT,22);
  near(autonomous.rows[2].afterT,42);
  near(autonomous.soldAfterT,42);
  near(autonomous.ownFuelLossPct,2.9);
  for(const s of [imported,autonomous]){
    near(s.residualMWh,0);near(s.uncoveredMWh,0);
    near(s.soldAfterT+s.divertedT,report.balance.sold);
  }
  assert.deepEqual(report,copy);
});

test('regenerator coke is carbon gain over air, not all flue gas or merchant coke',()=>{
  const groups=[{id:'fcc',type:'card:4.01'},{id:'oxidation',type:'card:5.02'}];
  const report=plant([entry(M.crude,{received:100}),entry(M.coke,{produced:1,sold:1})],[
    meter('fcc','consumed',M.air,50.6),meter('fcc','produced',M.flueGas,55),
    meter('oxidation','produced',M.flueGas,3)]);
  const r=fuelBalance({groups},report);
  near(r.burnedCokeT,4.4);
  near(r.scenarios.autonomous.ownFuelLossPct,4.4);
  near(r.scenarios.autonomous.soldAfterT,1);
  near(r.scenarios.autonomous.requiredMWh,0);
});

test('actual CHP steam and energy reduce what must be supplied without a second fuel credit',()=>{
  const groups=[{id:'station',type:'card:5.05'}];
  const report=plant([
    entry(M.crude,{received:500}),entry(M.steam,{produced:80,received:20}),
    entry(M.fuelGas,{produced:10,consumed:10})],[
    meter('station','consumed',M.fuelGas,10),meter('station','produced',M.steam,80)],
    {generatedKWh:46000,electricityKWh:53000,explicitFuelKWh:470000/3.6,
      meters:[{groupId:'station',generatedKWh:46000}]});
  const {generation,scenarios,explicitOwnT}=fuelBalance({groups},report);
  near(generation[0].generatedMWh,46);near(generation[0].steamT,80);
  near(explicitOwnT,10);
  near(scenarios.imported.requiredMWh,0);
  const s=scenarios.autonomous;
  near(s.chpMWh,7/.35);near(s.cogeneratedSteamMWh,8);
  near(s.boilerMWh,(15-8)/.9);
  near(s.ownFuelT,10);
  near(s.uncoveredMWh,20+7/.9);near(s.residualMWh,0);
});

test('imported LPG, unsold stock and gas reclassification are not domestic refinery fuel',()=>{
  const report=plant([
    entry(M.crude,{received:100}),entry(M.lpg,{received:50,sold:50}),
    entry(M.visResidue,{produced:25,closing:25}),entry(M.fuelGas,{reclassifiedIn:50,offsite:50})
  ],[],{fuelKWh:100000});
  const s=fuelBalance(empty,report).scenarios.autonomous;
  near(s.uncoveredMWh,100);near(s.ownFuelLossPct,0);near(s.soldAfterT,50);
  report.energy.incomplete=true;
  assert.equal(fuelBalance(empty,report),null);
  report.scope.kind='process';
  assert.throws(()=>fuelBalance(empty,report),/НПЗ/);
});

test('methane delivered to the reformer burners cannot dilute independent refinery fuel gas exports',()=>{
  const groups=[{id:'smr',type:'card:2.09'}];
  const report=plant([
    entry(M.crude,{received:100}),entry(M.methane,{received:25}),
    entry(M.fuelGas,{produced:10,sold:10,reclassifiedIn:5,consumed:5})],[
    {direction:'incoming',toGroupId:'smr',material:M.methane,acceptedMaterial:M.fuelGas,tonnes:5},
    meter('smr','consumed',M.methane,20),meter('smr','consumed',M.fuelGas,5)],
    {fuelKWh:470000/3.6,explicitFuelKWh:235000/3.6});
  const result=fuelBalance({groups},report);
  near(result.explicitOwnT,0);near(result.assignedMethaneT,5);
  near(result.scenarios.imported.divertedT,10);
  near(result.scenarios.imported.externalGasT,0);
  near(result.scenarios.imported.ownFuelLossPct,10);
  near(result.scenarios.imported.grossFuelLossPct,15);
});

test('uncovered heat is expressed as equivalent fuel and never counted as a sale or an actual burn',()=>{
  const r=fuelBalance(empty,plant([entry(M.crude,{received:1000})],[],{fuelKWh:4e5/3.6}));
  const local=r.scenarios.autonomous;
  near(local.shortfallOilT,10);
  near(local.ownFuelLossT,0);
  near(local.soldAfterT,0);
  near(r.scenarios.imported.shortfallOilT,0);
});

test('physical CHP, furnace fuel and bunker blending preserve the two pre-dispatch comparisons',()=>{
  const groups=[{id:'station',type:'card:5.05'},{id:'fcc',type:'card:4.01'}];
  const streams=[meter('station','consumed',M.fuelGas,5),meter('station','produced',M.steam,80),
    meter('fcc','consumed',M.air,10),meter('fcc','produced',M.flueGas,11)];
  const energy={generatedKWh:46000,electricityKWh:53000,explicitFuelKWh:235000/3.6,fuelKWh:20000};
  const before=plant([
    entry(M.crude,{received:1000}),entry(M.steam,{produced:80,received:20,consumed:100}),
    entry(M.fuelGas,{produced:6,consumed:5,offsite:1}),
    entry(M.atmosphericResidue,{produced:10,sold:10}),entry(M.loss,{offsite:2})
  ],streams,energy);
  const baseline=fuelBalance({groups},before);
  assert.equal(baseline.actual,null);
  const utilities=dispatchUtilities({mode:'chp',energy,
    produced:{[M.fuelGas]:6,[M.atmosphericResidue]:10},offsite:{[M.fuelGas]:1},
    received:{[M.steam]:20},consumed:{[M.steam]:100,[M.fuelGas]:5},
    lots:[{id:'residue',material:M.atmosphericResidue,tonnes:10}]});
  const t=utilities.totals;
  const after=plant([
    entry(M.crude,{received:1000}),entry(M.steam,{produced:100,consumed:100}),
    entry(M.fuelGas,{produced:6,consumed:6}),
    entry(M.atmosphericResidue,{produced:10,consumed:5+t.divertedT,sold:5-t.divertedT}),
    entry(M.bunkerFuel,{produced:5,sold:5}),entry(M.loss,{offsite:2})
  ],streams,{...energy,generatedKWh:energy.generatedKWh+t.generatedKWh,fuelKWh:t.fuelKWh});
  after.gate={utilities,pools:[{material:M.bunkerFuel,tonnes:5,inputs:[{material:M.atmosphericResidue,tonnes:5}]}]};
  const copy=structuredClone(after);
  const physical=fuelBalance({groups},after);
  assert.deepEqual(after,copy);
  near(physical.soldT,10-t.divertedT);
  near(physical.steamReceivedT,0);near(physical.generatedMWh,53);near(physical.furnaceMWh,20);
  near(physical.pools.find(p=>p.material===M.bunkerFuel).soldT,5);
  const actual=physical.actual.totals;
  near(actual.ownFuelLossT,5+1+2+t.ownFuelT);
  near(actual.grossFuelLossT,actual.ownFuelLossT);
  near(actual.ownFuelLossPct,actual.ownFuelLossT/10);
  for(const key of ['autonomous','imported']){
    const expected=baseline.scenarios[key],s=physical.scenarios[key];
    near(s.chpMWh,expected.chpMWh);near(s.steamMWh,expected.steamMWh);
    near(s.requiredMWh,expected.requiredMWh);near(s.soldAfterT,expected.soldAfterT);
    near(s.divertedT,expected.divertedT);near(s.offsiteUsedT,expected.offsiteUsedT);
    assert.deepEqual(s.rows.map(p=>p.material),[M.fuelGas,M.atmosphericResidue]);
  }
});

test('gross physical fuel includes extra methane and metered burner gas, excluding SMR feedstock',()=>{
  const groups=[{id:'smr',type:'card:2.09'}];
  const report=plant([entry(M.crude,{received:100}),entry(M.methane,{received:27}),
    entry(M.fuelGas,{consumed:5,reclassifiedIn:5})],[
    {direction:'incoming',toGroupId:'smr',material:M.methane,acceptedMaterial:M.fuelGas,tonnes:5},
    meter('smr','consumed',M.methane,20),meter('smr','consumed',M.fuelGas,5)],
    {fuelKWh:100000/3.6,explicitFuelKWh:235000/3.6});
  report.gate={utilities:dispatchUtilities({mode:'gas',energy:report.energy})};
  const r=fuelBalance({groups},report);
  near(r.gasReceivedT,27);near(r.actual.totals.methaneT,2);
  near(r.actual.totals.grossFuelLossPct,7);
  near(r.actual.totals.ownFuelLossT,0);
  report.materials[0].received=0;
  assert.equal(fuelBalance({groups},report).actual.totals.grossFuelLossPct,null);
});

for(const island of [true,false])test('metered energy train separates '+(island?'dry gas and LPG':'purchased methane')+' reformer feed from fuel',()=>{
  const groups=[{id:'h',type:'train:smr'},{id:'u',type:'train:utilities'}];
  const feed=island?[[M.fuelGas,14],[M.lpg,10]]:[[M.methane,25]];
  const burn=[[M.fuelGas,20],[M.richGas,4],island?[M.lpg,8]:[M.methane,12]];
  const materials=burn.map(([m,t])=>{
    const consumed=t+(feed.find(([i])=>m===i)?.[1]??0);
    return entry(m,{[m===M.methane?'received':'produced']:consumed,consumed});
  });
  const generatedKWh=island?70000:0,thermalMWh=(20*47+4*16+(island?8*46:12*50))/3.6;
  const report=plant([
    entry(M.crude,{received:1000}),entry(M.loss,{offsite:1}),
    entry(M.hydrogen,{produced:10,consumed:10}),entry(M.steam,{produced:70,consumed:57,sold:13}),
    ...materials
  ],[
    ...feed.map(([m,t])=>meter('h','consumed',m,t)),
    meter('h','consumed',M.steam,57),meter('h','produced',M.hydrogen,10),meter('h','produced',M.richGas,4),
    ...burn.map(([m,t])=>meter('u','consumed',m,t)),
    meter('u','incoming',M.fuelGas,20),meter('u','consumed',M.air,800),meter('u','produced',M.flueGas,800+(island?32:36)),
    meter('u','produced',M.steam,70)
  ],{generatedKWh,electricityKWh:70000+(island?1e-9:0),explicitFuelKWh:thermalMWh*1000,
    meters:[{groupId:'u',generatedKWh,heatingKWh:100000}]});
  const snapshot=structuredClone(report);
  const r=fuelBalance({groups},report);
  assert.deepEqual(report,snapshot);
  assert.equal(r.actual.mode,'metered');
  near(r.h2.fuelGasT,island?14:0);near(r.h2.lpgT,island?10:0);near(r.h2.methaneT,island?0:25);
  near(r.h2.steamT,57);near(r.h2.tailGasT,4);near(r.h2.steamReformerH2T,10);near(r.h2.steamReformerFuelT,0);
  near(r.explicitOwnT,island?32:24);near(r.explicitT,island?32:36);
  near(r.explicitRows.reduce((s,row)=>s+row.energyMWh,0),thermalMWh);
  near(r.actual.totals.ownFuelLossPct,island?3.3:2.5);near(r.actual.totals.grossFuelLossPct,island?3.3:3.7);
  assert.equal(r.generation.length,1);
  const [u]=r.generation;
  near(u.fuelT,r.explicitT);near(u.methaneToBurnersT,island?0:12);
  near(u.steamT,70);near(u.generatedMWh,island?70:0);near(u.heatingMWh,100);
  near(r.scenarios.imported.requiredMWh,0);
  assert.equal(r.gridMWh,island?0:70);
  near(r.scenarios.autonomous.requiredMWh,island?0:70/.35);
});

test('a cold distillation unit replaces consumed steam once, leaving buffer fill and the heat account intact',()=>{
  const w=createEmptyWorld();
  w.cash=4e10;
  w.engineeringMode=true;
  w.sitePolicy={mode:'chp',pools:true};
  ['import:desalted','import:steam','card:1.02','dispatch:unstableNaphtha','dispatch:kerosene',
    'dispatch:distillate','dispatch:atmosphericResidue','dispatch:sourWater']
    .forEach((type,i)=>buildGroup(w,type,i*1300,0));
  assert.equal(applyProcessRoutes(w).added.length,7);
  resetLedger(w);
  advanceTime(w,DAY_SECONDS);
  const report=periodReport(w,'day',0),r=fuelBalance(w,report),t=r.actual.totals;
  const material=m=>report.materials.find(row=>row.material===m);
  const burn=combustionSummary(coveredFuelBalance(w,report));
  near(burn.airT,t.airT);
  near(burn.flueGasT,t.flueGasT);
  near(burn.co2T,t.co2T);
  near(burn.ipccT,0);
  assert.equal(r.gasSources.filter(g=>g.id==='site-gate-energy').length,1);
  assert.equal(coveredFuelBalance(w,{...report,scopeCoverage:null}),null);
  assert.equal(combustionSummary(null),null);
  const steam=material(M.steam);
  assert.ok(steam.consumed>0&&steam.closing>0);
  near(steam.produced,steam.consumed);
  near(steam.received,steam.closing);
  near(material(M.deminWater).received,steam.produced);
  near(t.steamT,steam.produced);
  near(t.steamKWh,t.recoveredKWh+t.boilerKWh*.9);
  near(t.fuelKWh,report.energy.fuelKWh);
  near(t.generatedKWh,report.energy.electricityKWh);
  near(r.furnaceMWh,t.furnaceKWh/1000);
  near(r.scenarios.autonomous.steamMWh,(steam.received+steam.consumed)*.75);
  assert.equal(report.energy.account.closed,true);
  near(report.balance.residual,0);
  near(report.money.residual,0,1e-4);
  for(const row of report.materials)near(row.residual,0);
});

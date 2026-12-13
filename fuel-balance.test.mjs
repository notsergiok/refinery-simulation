import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {buildGroup,createEmptyWorld,advanceTime} from './engine.mjs';
import {applyProcessRoutes} from './process-routing.mjs';
import {DAY_SECONDS,resetLedger,periodReport} from './game-ledger.mjs';
import {fuelBalance} from './fuel-balance.mjs';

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

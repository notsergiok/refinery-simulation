import {test} from 'node:test';
import assert from 'node:assert/strict';
import {energyBalance,specificEnergy} from './energy.mjs';
import {processes} from './catalog.mjs';
import {makeStream,transform} from './quality.mjs';

const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
const zeroLoss={heatLossFraction:0,heaterEfficiency:1,heatRecoveryFraction:1};
const base={id:'water-test',primary:'water',utilities:{...zeroLoss,electricityKWhPerT:0,reactionKJPerKg:0}};
const water=(tph,t,p=2)=>makeStream('water',tph,{temperatureC:t,pressureBar:p});
const mode=t=>({temperatureC:t});

test('sensible water duty, external furnace losses and fuel tonnes are independent balances',()=>{
  const e=energyBalance(base,{water:water(3.6,25)},{water:water(3.6,100)},mode(100),{heaterEfficiency:.8});
  near(e.heatingMW,.31427,1e-6);
  near(e.fuelMW,.31427/.8,1e-6);near(e.fuelTph,e.fuelMW*3.6/47);
  near(e.furnaceLossMW,e.fuelMW-e.heatingMW);near(e.coolingMW,0);near(e.residualMW,0);
});

test('exchangers recover only heat available at the required temperature grade',()=>{
  const feed={water:water(10,25)},product={water:water(10,25)};
  const ideal=energyBalance(base,feed,product,mode(100),{minApproachC:0});
  const real=energyBalance(base,feed,product,mode(100),{minApproachC:20});
  const isolated=energyBalance(base,feed,product,mode(100),{heatRecoveryFraction:0});
  near(ideal.heatingMW,0);near(ideal.coolingMW,0);
  assert.ok(real.maximumRecoveryMW<ideal.maximumRecoveryMW && real.recoveredMW>0);
  assert.ok(real.fuelMW>0 && real.fuelMW<isolated.fuelMW);
  for(const e of [ideal,real,isolated]){near(e.residualMW,0);near(e.heatingMW,e.coolingMW);}
});

test('explicit 10 bar steam delivers its latent heat once without an external fuel or steam bill',()=>{
  const t=179.88,s=makeStream('steam',1,{temperatureC:t,pressureBar:10});
  const condensate=makeStream('steamCondensate',1,{temperatureC:t,pressureBar:10});
  const e=energyBalance({...base,primary:'steam'},{steam:s},{steamCondensate:condensate},mode(t));
  near(e.coolingMW,2014.6/3600);
  near(e.boundaryInputMW-e.boundaryOutputMW,e.coolingMW);
  near(e.utilityFlows.materialSteamInTph,1);near(e.residualMW,0);near(e.fuelMW,0);
});

test('cogeneration uses explicit fuel only once, gasifier combustion is limited to its actual feed',()=>{
  for(const [id,fuel,lhv,generation] of [['5.05','fuelGas',47,4.6],['5.06','vacuumResidue',39.5,3.5]]){
    const e=specificEnergy(processes['card:'+id],'normal');
    near(e.explicitFuelByMaterial[fuel].tph,1);
    near(e.explicitFuelMW,lhv/3.6);near(e.generatedMW,generation);
    near(e.electricityMW,0);near(e.fuelMW,0);near(e.residualMW,0);
    assert.ok(e.utilityFlows.materialSteamOutTph>0);
  }
  const reform=specificEnergy(processes['card:2.09'],'normal');
  near(reform.explicitFuelByMaterial.fuelGas.tph,.25);
  near(reform.reactionMW,15800/3600);
  assert.equal(reform.explicitFuelByMaterial.methane,undefined);
});

test('electrolyzer accounts for thermoneutral work, direct heating and cooling separately from fuel',()=>{
  const e=specificEnergy(processes['card:6.07'],'normal');
  near(e.electricityMW,5.05);near(e.electricWorkMW,e.electricityMW);near(e.reactionMW,14180/3600);
  near(e.fuelMW,0);assert.ok(e.coolingMW>0 && e.directHeatingMW>0);near(e.residualMW,0);
});

test('all 57 working variants close the first law in each mode and scale linearly at fixed conditions',()=>{
  assert.equal(Object.keys(processes).length,57);
  for(const process of Object.values(processes))for(const m of Object.values(process.modes)){
    const feeds=Object.fromEntries(Object.entries(process.inputs).map(([id,q])=>[id,makeStream(id,3*q)]));
    const outputs=transform(process,feeds,m).outputs;
    const e=energyBalance(process,feeds,outputs,m),s=specificEnergy(process,m);
    for(const k of ['heatingMW','coolingMW','electricityMW','generatedMW','fuelMW','recoveredMW']){
      assert.ok(Number.isFinite(e[k]) && e[k]>=0,process.id+' '+k);near(e[k],3*s[k],1e-8);
    }
    near(e.residualMW,0,1e-8);
  }
});

test('zero flow is idle and invalid material or utility data are rejected',()=>{
  const e=energyBalance(base,{}, {},mode(50));near(e.fuelMW+e.electricityMW+e.coolingMW,0);
  const a={water:water(1,25)};
  assert.throws(()=>energyBalance(base,a,{water:water(2,25)},mode(50)),/материальные/);
  assert.throws(()=>energyBalance(base,a,a,mode(50),{heaterEfficiency:0}),/КПД/);
  assert.throws(()=>energyBalance(base,a,a,mode(50),{minApproachC:-3}),/напор/);
});

test('equivalent exchanger area uses supplied terminal temperatures, U and correction factor',()=>{
  const feed={water:water(10,25)},product={water:water(10,25)};
  const conditions={hotInC:100,hotOutC:65,coldInC:25,coldOutC:60,overallUWm2K:400,correctionFactor:.9};
  const e=energyBalance(base,feed,product,mode(100),{recoveryExchanger:conditions,coolingWaterFraction:.4});
  near(e.recoveryExchanger.lmtdK,40);
  near(e.recoveryExchanger.areaM2,e.recoveredMW*1e6/(400*.9*40));
  near(e.coolingWaterM3h,.4*e.utilityFlows.coolingWaterEquivalentM3h);
  near(e.utilityFlows.otherCoolingMW+e.utilityFlows.coolingWaterMW,e.coolingMW);
  assert.throws(()=>energyBalance(base,feed,product,mode(100),{recoveryExchanger:{...conditions,coldOutC:99}}),/напор/);
});

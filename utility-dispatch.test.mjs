import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {dispatchUtilities} from './utility-dispatch.mjs';

const near=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,`${a} vs ${b}`);
const sum=(rows,fn)=>rows.reduce((s,r)=>s+fn(r),0);
const heat=gj=>gj*1000/3.6;
const lot=(id,material,tonnes,unitPrice=1000)=>({id,material,tonnes,unitPrice});

function checkedDispatch(request){
  const before=structuredClone(request);
  const result=dispatchUtilities(request);
  assert.deepEqual(request,before);
  const {consumers,withdrawals,purchases,replacements,inputs,outputs,totals:t}=result;
  const mass=r=>r.tonnes,sulfur=r=>r.tonnes*r.quality.sulfurWtPct/100;
  near(sum(inputs,mass),sum(outputs,mass));
  near(sum(inputs,sulfur),sum(outputs,sulfur));
  near(t.so2T,2*sum(inputs,sulfur));
  near(t.airT+t.ownFuelT+t.methaneT,t.flueGasT+t.ashT);
  near(t.ownFuelT,t.offsiteUsedT+t.divertedT);
  near(t.ownFuelT,sum(withdrawals,mass));
  near(t.lostRevenueRubles,sum(withdrawals,r=>r.unitPrice*r.tonnes));
  near(t.purchasedRubles,sum(purchases,r=>r.costRubles));
  near(t.steamCreditRubles,sum(replacements,r=>r.costRubles));
  near(t.fuelKWh,sum(withdrawals,r=>r.energyKWh)+heat(t.methaneT*50));
  for(const key of ['fuelKWh','lossKWh','generatedKWh','steamKWh'])
    near(t[key],sum(consumers,r=>r[key]));
  near(t.residualKWh,0);near(t.heatResidualKWh,0);
  return result;
}

test('furnaces recall domestic offsite gas, then sales and methane, preserving LPG and steam contracts',()=>{
  const request={mode:'gas',energy:{fuelKWh:heat(47*3+50),explicitFuelKWh:heat(47*5),electricityKWh:90000},
    produced:{[M.fuelGas]:8,[M.lpg]:15},consumed:{[M.fuelGas]:5,[M.steam]:10},received:{[M.steam]:10},
    offsite:{[M.fuelGas]:1},offsiteQuality:{[M.fuelGas]:{sulfurWtPct:.2}},
    lots:[lot('lpg',M.lpg,15),{...lot('gas',M.fuelGas,2,350),quality:{sulfurMgKg:15}}],
    prices:{'buy:methane':15000,'buy:air':0}};
  const {totals:t,withdrawals,replacements,purchases}=checkedDispatch(request);
  assert.deepEqual(withdrawals.map(r=>r.from),['offsite','sale']);
  near(t.ownFuelT,3);near(t.methaneT,1);
  near(t.so2T,2*(.002+2*15e-6));
  near(t.purchasedRubles,15000);near(t.lostRevenueRubles,700);
  near(t.generatedKWh,0);near(t.steamT,0);
  assert.deepEqual(replacements,[]);
  assert.deepEqual(purchases.map(r=>r.material),[M.methane,M.air]);
  request.energy.fuelKWh=heat(47*.75);
  const low=checkedDispatch(request).totals;
  near(low.offsiteUsedT,.75);near(low.divertedT,0);near(low.methaneT,0);
});

test('CHP supplies net power, recovers steam once and tops up both steam grades with a boiler',()=>{
  const {totals:t,purchases,replacements,withdrawals}=checkedDispatch({
    mode:'chp',energy:{fuelKWh:heat(47+46+40),generatedKWh:46000,electricityKWh:53000},
    produced:{[M.fuelGas]:1,[M.lpg]:1,[M.atmosphericResidue]:1,[M.steam]:80},
    received:{[M.steam]:10,[M.hpSteam]:12},consumed:{[M.steam]:90,[M.hpSteam]:10},
    lots:[{...lot('oil',M.atmosphericResidue,1),quality:{sulfurWtPct:3}},
      lot('lpg',M.lpg,1),lot('gas',M.fuelGas,1)],
    purchaseRubles:{[M.steam]:12000,[M.hpSteam]:24000},
    prices:{'buy:air':0,'buy:methane':10000,'buy:deminWater':300}});
  assert.deepEqual(withdrawals.map(r=>r.id),['gas','lpg','oil']);
  near(t.ashT,.00097);near(t.ownFuelT,3);
  near(t.generatedKWh,7000);near(t.chpKWh,20000);
  near(t.steamT,20);near(t.steamKWh,15000);near(t.recoveredKWh,8000);
  near(t.boilerKWh,7000/.9);near(t.lossKWh,5000+700/.9);
  near(t.methaneT,(20000+7000/.9)/heat(50));
  near(t.steamCreditRubles,32000);
  near(t.purchasedRubles,10000*t.methaneT+300*20);
  near(purchases.find(p=>p.material===M.deminWater).tonnes,t.steamT);
  assert.deepEqual(replacements.map(r=>[r.material,r.tonnes]),[[M.steam,10],[M.hpSteam,10]]);
});

test('CHP rejects unused heat and leaves power surpluses and steam inventories untouched',()=>{
  const request={mode:'chp',energy:{electricityKWh:3500},received:{[M.steam]:200},
    consumed:{[M.steam]:2},purchaseRubles:{[M.steam]:0}};
  const {totals:t}=checkedDispatch(request);
  near(t.chpKWh,10000);near(t.recoveredKWh,1500);near(t.boilerKWh,0);
  near(t.lossKWh,5000);near(t.steamCreditRubles,0);
  request.energy={electricityKWh:3500,generatedKWh:4000,explicitFuelKWh:12000};
  request.consumed={};
  const idle=checkedDispatch(request);
  near(idle.totals.requiredKWh,0);
  for(const key of ['purchases','withdrawals','replacements','inputs','outputs'])assert.deepEqual(idle[key],[]);
});

test('mixed material origin, explicit methane and imports limit additional domestic fuel',()=>{
  const {withdrawals,totals:t}=checkedDispatch({
    mode:'chp',energy:{fuelKWh:heat(47*2+46*2+40*3+50*2),explicitFuelKWh:heat(47*5)},
    produced:{[M.fuelGas]:2,[M.lpg]:5,[M.visResidue]:4,[M.coke]:200},
    received:{[M.lpg]:3,[M.atmosphericResidue]:40},opening:{[M.lpg]:1},
    reclassifiedIn:{[M.fuelGas]:5,[M.lpg]:1},consumed:{[M.fuelGas]:5},assignedMethaneT:5,
    lots:[lot('gas',M.fuelGas,2),lot('lpg',M.lpg,4),
      {...lot('oil',M.visResidue,4),domesticT:3},lot('import',M.atmosphericResidue,40),
      {...lot('foreign',M.lpg,1),imported:true},lot('coke',M.coke,200)]});
  assert.deepEqual(withdrawals.map(w=>[w.id,w.tonnes]),[['gas',2],['lpg',2],['oil',3]]);
  near(t.methaneT,2);
});

test('missing sulfur is estimated at the reference grade and never read as zero ppm',()=>{
  const {totals:t,withdrawals:[row]}=checkedDispatch({mode:'chp',energy:{fuelKWh:heat(40)},
    produced:{[M.atmosphericResidue]:1},lots:[{...lot('oil',M.atmosphericResidue,1),
      quality:{sulfurWtPct:null,sulfurMgKg:null}}]});
  near(t.estimatedSulfurFuelT,1);near(t.so2T,2*.024);
  near(row.quality.sulfurMgKg,24000);
});

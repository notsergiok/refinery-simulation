import {test} from 'node:test';
import assert from 'node:assert/strict';
import {utilityBoundary,specificEnergy} from './energy.mjs';
import {processes} from './catalog.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} vs ${b}`);

test('one tonne of explicitly specified methane closes C, oxygen, water and wet flue gas mass',()=>{
  const {combustion:c}=utilityBoundary({fuelMW:50/3.6,coolingMW:0},{fuel:'methane',excessAirRatio:1.15});
  near(c.fuelTph,1);near(c.products.co2Tph,2.75);near(c.products.waterVaporTph,2.25);
  near(c.stoichiometricOxygenTph,4);near(c.airTph,4*1.15/.232);near(c.products.oxygenTph,.6);
  near(c.wetFlueTph,c.dryFlueTph+2.25);near(c.massResidualTph,0);near(c.carbonResidualTph,0);
});

test('unknown gaseous fuel has no inferred carbon composition, and declared mixtures obey their own LHV',()=>{
  const power={fuelMW:10,coolingMW:0};
  const u=utilityBoundary(power);assert.equal(u.combustion.products,null);assert.equal(u.wetCooling,null);
  near(u.combustion.fuelTph,36/47);
  const fuel={lhvMJkg:36,carbonWtFraction:.6,hydrogenWtFraction:.2,inertWtFraction:.2};
  const c=utilityBoundary(power,{fuel}).combustion;
  near(c.fuelTph,1);near(c.products.co2Tph,2.2);near(c.products.waterVaporTph,1.8);
  near(c.massResidualTph,0);
  assert.throws(()=>utilityBoundary(power,{fuel:{...fuel,carbonWtFraction:.7}}),/доли/);
  assert.throws(()=>utilityBoundary(power,{fuel,externalFuelLHVMJkg:50}),/две разные/);
});

test('wet cooling estimates makeup, blowdown and drift, including a drift-limited cycle target',()=>{
  const power={fuelMW:0,coolingMW:5};
  const {wetCooling:w}=utilityBoundary(power,{wetCooling:{dutyFraction:.5,concentrationCycles:4}});
  near(w.dutyMW,2.5);near(w.circulatingTph,2.5*3600/(4.18*10));
  near(w.evaporationTph,2.5*.8*3600/2430);
  near(w.blowdownTph+w.driftTph,w.evaporationTph/3);
  near(w.makeupTph,w.blowdownTph+w.driftTph+w.evaporationTph);near(w.massResidualTph,0);near(w.actualCycles,4);
  const high=utilityBoundary(power,{wetCooling:{concentrationCycles:15,driftFraction:.01}}).wetCooling;
  near(high.blowdownTph,0);assert.ok(high.actualCycles<15);
  const idle=utilityBoundary({fuelMW:0,coolingMW:0},{wetCooling:true}).wetCooling;
  near(idle.makeupTph,0);assert.equal(idle.actualCycles,null);
});

test('furnace utility excludes all fuel already inside the process recipe',()=>{
  for(const id of ['2.09','5.05','5.06']){
    const e=specificEnergy(processes['card:'+id],'normal',{utilityBoundary:{fuel:'methane',wetCooling:true}});
    assert.ok(e.explicitFuelMW>0);
    near(e.utilityBoundary.combustion.fuelTph,e.fuelMW*3.6/50);
    near(e.fuelTph,e.utilityBoundary.combustion.fuelTph);
    near(e.utilityBoundary.combustion.massResidualTph,0);
    assert.ok(e.utilityBoundary.wetCooling.makeupTph<e.utilityBoundary.wetCooling.circulatingTph);
    if(id!=='2.09'){near(e.utilityBoundary.combustion.wetFlueTph,0);near(e.utilityBoundary.combustion.airTph,0);}
  }
});

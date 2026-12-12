import test from 'node:test';
import assert from 'node:assert/strict';
import {materials,processes} from './catalog.mjs';
import {enthalpyKJkg,thermalProperties} from './energy-properties.mjs';
import {makeStream,mixStreams,transform,processCharge} from './quality.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)),a+' ≠ '+b);
const plant=id=>processes['card:'+id];
const charge=(p,rate=100)=>Object.fromEntries(Object.entries(p.inputs).map(([m,q])=>[m,makeStream(m,rate*q)]));
const flowS=s=>s.tph*s.sulfurWtPct/100;

test('all catalog grades have a validated reference and every train closes on mass and elemental sulfur at each operating mode',()=>{
  for(const key of Object.keys(materials)) assert.ok(makeStream(key,1).densityKgM3>0,key);
  let count=0;
  for(const p of Object.values(processes))for(const mode of Object.values(p.modes)) {
    const feeds=processCharge(p,{},mode,17.35),r=transform(p,feeds,mode);
    near(r.primaryTph,17.35);near(r.massInTph,r.massOutTph);near(r.sulfurInTph,r.sulfurOutTph);
    for(const s of Object.values(r.outputs)){assert.ok(s.sulfurWtPct>=0&&s.sulfurWtPct<=100);assert.ok(s.tph>=0);}
    count++;
  }
  assert.ok(count>=56*3);
});

test('Urals AT and vacuum tower transfer measured mass bins and the sulfur and specific volume of each cut',()=>{
  const at=plant('1.02'),vt=plant('1.03'), chargeAT=charge(at);
  const a=transform(at,chargeAT).outputs;
  for(const [k,q] of Object.entries({unstableNaphtha:19.2,kerosene:7.8,distillate:22.3,atmosphericResidue:50.7})) near(a[k].tph,q);
  const b=transform(vt,{atmosphericResidue:a.atmosphericResidue,steam:makeStream('steam',1)}).outputs;
  near(b.vgo.tph,28.3);near(b.vacuumResidue.tph,22.4);
  const cuts=[a.unstableNaphtha,a.kerosene,a.distillate,b.vgo,b.vacuumResidue];
  near(cuts.reduce((v,s)=>v+s.tph/s.densityKgM3,0),100/873.5);
  near(cuts.reduce((v,s)=>v+flowS(s),0),1.44);
  assert.ok(b.vacuumResidue.sulfurWtPct>b.vgo.sulfurWtPct);
  const composition=[.12,.18,.1,.2,.1,.3], sulfurByCut=[.05,.14,.23,.7,.95,2];
  const sulfurWtPct=composition.reduce((s,f,i)=>s+f*sulfurByCut[i],0);
  chargeAT.desalted=makeStream('desalted',100,{densityKgM3:900,sulfurWtPct,tbpFractions:composition,tbpSulfurWtPct:sulfurByCut});
  const alternative=transform(at,chargeAT).outputs;
  near(alternative.atmosphericResidue.tph,40);
  const vacuum=transform(vt,{atmosphericResidue:alternative.atmosphericResidue,steam:makeStream('steam',1)}).outputs;
  near(vacuum.vgo.tph,10);near(vacuum.vacuumResidue.tph,30);near(vacuum.vacuumResidue.sulfurWtPct,2);
  assert.ok(transform(at,chargeAT,at.modes.high).outputs.atmosphericResidue.tph<40);
});

test('partial feed, clean and sulfur-rich HDS, and downstream Claus conserve both total mass and sulfur',()=>{
  const p=plant('2.04'),feeds=charge(p);
  feeds.distillate=makeStream('distillate',120,{sulfurWtPct:1.55});
  const low=transform(p,feeds,p.modes.low),high=transform(p,feeds,p.modes.high);
  near(high.consumed.distillate.tph,500/high.hydrotreating.hydrogenKgPerT);
  near(high.remaining.distillate.tph,120-high.primaryTph);
  assert.ok(high.primaryTph<low.primaryTph);
  assert.ok(high.outputs.sweetDiesel.sulfurWtPct<low.outputs.sweetDiesel.sulfurWtPct);
  assert.ok(high.outputs.acidGas.tph/high.primaryTph>low.outputs.acidGas.tph/low.primaryTph);
  near(high.outputs.acidGas.sulfurWtPct,3200/34);
  const claus=plant('2.12'),feed=high.outputs.acidGas;
  const recovery=transform(claus,{acidGas:feed,air:makeStream('air',feed.tph*claus.inputs.air)});
  near(recovery.outputs.sulfur.tph,flowS(feed));near(recovery.outputs.sulfur.sulfurWtPct,100);
  feeds.distillate=makeStream('distillate',120,{sulfurWtPct:0});
  near(transform(p,feeds).outputs.acidGas.tph,0);
  const stopped=transform(p,{distillate:feeds.distillate});
  near(stopped.massOutTph,0);near(stopped.remaining.distillate.tph,120);
});

test('changing feed density and conversion severity changes hydrocracker yields; outlet boundary can be supplied',()=>{
  const p=plant('4.05'),feed=charge(p);
  const low=transform(p,feed,p.modes.low),high=transform(p,feed,p.modes.high);
  assert.ok(high.outputs.hydroDiesel.tph>low.outputs.hydroDiesel.tph);
  const dense={...feed,vgo:makeStream('vgo',100,{densityKgM3:970})};
  assert.ok(transform(p,dense).outputs.hydroDiesel.tph<transform(p,feed).outputs.hydroDiesel.tph);
  const set={...p.modes.normal,outletTemperaturesC:{hydroDiesel:48},outletPressuresBar:{hydroDiesel:2.6}};
  const s=transform(p,feed,set).outputs.hydroDiesel;
  near(s.temperatureC,48);near(s.pressureBar,2.6);
});

test('mass-weighted sulfur and additive reference volume determine blended grades; volume blending of RON is explicit',()=>{
  const a=makeStream('reformate',30,{ron:98,sulfurWtPct:.015,densityKgM3:780});
  const b=makeStream('reformate',70,{ron:104,sulfurWtPct:.002,densityKgM3:806});
  const mix=mixStreams([a,b]);
  near(mix.tph,100);near(mix.sulfurWtPct,(30*.015+70*.002)/100);near(mix.densityKgM3,100/(30/780+70/806));
  near(mix.ron,(98*30/780+104*70/806)/(30/780+70/806));
  near(makeStream(mix.material,1,mix).tph,1);
  const pool=plant('1.06'),feed=charge(pool);
  feed.reformate=makeStream('reformate',100,mix);
  const out=transform(pool,feed).outputs.gasoline;
  const totalV=Object.values(feed).reduce((s,c)=>s+c.tph/c.densityKgM3,0);
  near(out.ron,Object.values(feed).reduce((s,c)=>s+c.ron*c.tph/c.densityKgM3,0)/totalV);
});

test('unphysical or mismatched quality, impurity in pure streams and inconsistent input data are rejected',()=>{
  assert.throws(()=>makeStream('unlisted',1));assert.throws(()=>makeStream('vgo',NaN));
  assert.throws(()=>makeStream('hydrogen',1,{sulfurWtPct:1}));assert.throws(()=>makeStream('crude',-1));
  assert.throws(()=>makeStream('crude',1,{tbpFractions:[1,1,1,1,1,1]}));
  assert.throws(()=>makeStream('crude',1,{sulfurWtPct:2,tbpSulfurWtPct:[1,1,1,1,1,1]}));
  assert.throws(()=>makeStream('vgo',3,{pressureBar:0}));
  assert.throws(()=>mixStreams([makeStream('crude',1),makeStream('steam',1)]));
  const p=plant('2.04');assert.throws(()=>transform(p,{distillate:makeStream('crude',10)}));
});

test('water stripping and hydrogen treatment keep dissolved H2S on the water boundary and adjust actual acid gas production',()=>{
  const hydro=plant('4.04'),stripper=plant('2.11'),water=transform(hydro,charge(hydro)).outputs.sourWater;
  assert.ok(water.sulfurWtPct>0&&water.sulfurWtPct<=.600000001);
  function strip(sulfurWtPct) {
    const feeds=charge(stripper);
    feeds.sourWater=makeStream('sourWater',100,{sulfurWtPct});
    return transform(stripper,feeds);
  }
  const clean=strip(0),dirty=strip(1.6);
  assert.ok(dirty.outputs.stripperAcidGas.tph>clean.outputs.stripperAcidGas.tph);
  near(flowS(dirty.outputs.stripperAcidGas)+flowS(dirty.outputs.sludge),1.6);
  near(clean.outputs.stripperAcidGas.sulfurWtPct,0);
});

test('common enthalpy reference closes in hot/cold mixtures and through multi-grade product blending',()=>{
  const h=s=>s.tph*enthalpyKJkg(thermalProperties(s,materials[s.material].phase),s.temperatureC);
  for(const [k,q1,q2] of [
    ['vgo',{temperatureC:40,densityKgM3:904},{temperatureC:330,densityKgM3:958}],
    ['steam',{temperatureC:184,pressureBar:10},{temperatureC:370,pressureBar:40}],
  ]){
    const streams=[makeStream(k,11,q1),makeStream(k,7,q2)];
    near(h(mixStreams(streams)),streams.reduce((a,s)=>a+h(s),0));
  }
  const blend=plant('1.08'),feeds=charge(blend);
  for(const [k,t] of Object.entries({atmosphericResidue:310,vacuumResidue:260,vgo:150}))
    feeds[k]=makeStream(k,feeds[k].tph,{temperatureC:t});
  near(h(transform(blend,feeds).outputs.bunkerFuel),Object.values(feeds).reduce((a,s)=>a+h(s),0));
});

test('serialized streams retain their declared physical phase through mixing, portions and transformation',()=>{
  const s=makeStream('vacuumResidue',12,{temperatureC:330});
  assert.equal(s.phase,'liquid');
  assert.equal(makeStream('steam',2).phase,'gas');
  assert.equal(makeStream('coke',3).phase,'solid');
  assert.equal(mixStreams([s,makeStream(s.material,6,JSON.parse(JSON.stringify(s)))]).phase,'liquid');
  const p=plant('2.04'),r=transform(p,charge(p));
  assert.equal(r.outputs.sweetDiesel.phase,'liquid');
  assert.equal(r.outputs.acidGas.phase,'gas');
  assert.throws(()=>makeStream('hydrogen',1,{phase:'liquid'}));
});

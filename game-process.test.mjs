import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {processes} from './model/catalog.mjs';
import {makeStream,transform,processCharge} from './model/quality.mjs';
import {SCENARIO_GROUPS} from './scenario-plant.mjs';
import {gameProcessSpec,gameMaterialKey,calculateGameProcess} from './game-process.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)),`${a} ≠ ${b}`);
const sum=values=>values.reduce((a,b)=>a+b,0);
const mass=rows=>sum(rows.map(([,q])=>q));
function check(r,feeds={}){
  near(mass(r.inputs),mass(r.outputs)); near(r.primaryTph,1); near(r.energy.residualMW,0);
  const sIn=sum(r.inputs.map(([i,q])=>q*makeStream(gameMaterialKey(i),q,feeds[i]??feeds[gameMaterialKey(i)]??{}).sulfurWtPct));
  const sOut=sum(r.outputs.map(([i,q])=>q*r.outputQuality[i].sulfurWtPct));
  near(sIn,sOut);
  for(const [i,q] of r.outputs){assert.equal(r.outputQuality[i].material,gameMaterialKey(i)); near(r.outputQuality[i].tph,q);}
}

test('all 62 catalog groups use model-grade yields, stream quality and energy at all three operating modes',()=>{
  assert.equal(Object.keys(processes).length,62);
  for(const [type,p] of Object.entries(processes))for(const mode of ['low','normal','high']){
    const expected=transform(p,processCharge(p,{},p.modes[mode]),p.modes[mode]);
    const r=calculateGameProcess(type,'any-apparatus',{},mode); check(r);
    for(const [i,q] of r.outputs){near(expected.outputs[gameMaterialKey(i)].tph,q);near(expected.outputs[gameMaterialKey(i)].sulfurWtPct,r.outputQuality[i].sulfurWtPct);}
    near(r.energy.electricityMW,p.utilities.electricityKWhPerT/1000);
    near(r.energy.generatedMW,p.utilities.generatedKWhPerT/1000);
  }
});
test('starter conversions expose exactly the live stock grades and conserve sulfur and mass in all operating modes',()=>{
  for(const [type,group] of Object.entries(SCENARIO_GROUPS))for(const n of group.units){
    if(!n.recipe)continue;
    for(const mode of ['low','normal','high']){
      const spec=gameProcessSpec(type,n.key),r=calculateGameProcess(type,n.key,{},mode);assert.ok(spec,`${type}/${n.key}`);check(r);
      assert.deepEqual(new Set(r.inputs.map(([i])=>i)),new Set(n.recipe.inputs.map(([i])=>i)));
      assert.deepEqual(new Set(r.outputs.map(([i])=>i)),new Set(n.recipe.outputs.map(([i])=>i)));
    }
  }
});
test('actual assay passes through desalter, AT and VT and changes the mass in every product header',()=>{
  const feed={crude:{sulfurWtPct:2,densityKgM3:910,tbpFractions:[.03,.12,.08,.17,.25,.35]}};
  const elou=calculateGameProcess('avt','desalter',feed);check(elou,feed);
  const at=calculateGameProcess('avt','tower',elou.outputQuality);check(at,elou.outputQuality);
  const vt=calculateGameProcess('avt','vac',at.outputQuality);check(vt,at.outputQuality);
  near(at.outputQuality[M.naphtha].tph,.15);near(at.outputQuality[M.kerosene].tph,.08);near(at.outputQuality[M.distillate].tph,.17);near(at.outputQuality[M.atmosphericResidue].tph,.6);
  near(vt.outputQuality[M.vacuumResidue].tph*.6,.35);
  assert.ok(calculateGameProcess('avt','tower',elou.outputQuality,'high').outputQuality[M.naphtha].tph>.15);
  const mostlyBottom={desalted:{tbpFractions:[0,0,0,0,0,1]}};
  const bottom=calculateGameProcess('avt','tower',mostlyBottom);check(bottom,mostlyBottom);near(bottom.outputQuality[M.naphtha].tph,0);
  assert.equal(gameProcessSpec('avt','feed'),null);assert.throws(()=>calculateGameProcess('avt','tower',{},'typo'));
});
test('naphtha TBP and RON survive hydrotreating, fractionation, isomerization, reforming and two-component blending',()=>{
  function gasoline(fractions,ron,mode){
    const quality={naphtha:{ron,tbpFractions:fractions,sulfurWtPct:.12}};
    const hds=calculateGameProcess('gasoline','hds',quality,mode);
    const split=calculateGameProcess('gasoline','split',hds.outputQuality,mode);check(split,hds.outputQuality);
    const iso=calculateGameProcess('gasoline','iso',split.outputQuality,mode);
    const ref=calculateGameProcess('gasoline','reform',split.outputQuality,mode);
    const components={...iso.outputQuality,...ref.outputQuality};
    const blend=calculateGameProcess('blend','mixer',components,mode);check(blend,components);
    return {light:split.outputQuality[M.lightNaphtha].tph,ron:blend.outputQuality[M.gasoline].ron};
  }
  const lean=[.24,.76,0,0,0,0],rich=[.56,.44,0,0,0,0];
  assert.ok(gasoline(rich,64,'normal').light>gasoline(lean,64,'normal').light+.25);
  assert.ok(gasoline(lean,68,'normal').ron>gasoline(lean,62,'normal').ron+1);
  assert.ok(gasoline(lean,64,'high').ron>gasoline(lean,64,'low').ron);
});
test('HDS and dewaxing propagate diesel sulfur, cetane and fuel demand into real barrels',()=>{
  const input={distillate:{sulfurWtPct:1.75,cetane:41}};
  function run(mode){
    const h=calculateGameProcess('diesel','hds',input,mode);check(h,input);
    const dw=calculateGameProcess('diesel','dewax',h.outputQuality,mode);check(dw,h.outputQuality);
    return {h,dw,product:dw.outputQuality[M.diesel]};
  }
  const low=run('low'),high=run('high');
  assert.ok(high.product.sulfurWtPct<low.product.sulfurWtPct);
  assert.ok(high.product.tph<low.product.tph);
  assert.notEqual(high.product.cetane,low.product.cetane);
  assert.ok(high.dw.energy.fuelMW>low.dw.energy.fuelMW);
});

test('historical single-node batches retain reference mass and the buildable column processes the supplied assay',()=>{
  const reference=calculateGameProcess('column','column');check(reference);
  near(reference.outputQuality[M.naphtha].tph,.1535);near(reference.outputQuality[M.atmosphericResidue].tph,.3879);
  const feed={crude:{tbpFractions:[.1,.2,.1,.2,.2,.2]}};
  const tower=calculateGameProcess('column','tower',feed);check(tower,feed);
  near(tower.outputQuality[M.atmosphericResidue].tph,.4);
  near(sum([M.fuelGas,M.lpg,M.naphtha].map(i=>tower.outputQuality[i].tph)),.3);
  const vsb=calculateGameProcess('cracker','soaker');check(vsb);near(vsb.outputQuality[M.visResidue].tph,.781);
  assert.ok(calculateGameProcess('cracker','soaker',{},'high').outputQuality[M.visResidue].tph<vsb.outputQuality[M.visResidue].tph);
});

test('starter gasoline manifold doses available blend components and catalog blending recipes retain their design composition',()=>{
  const settings={inputRatios:{[M.reformate]:4,[M.isomerate]:6}};
  const feed={reformate:{ron:101,sulfurWtPct:.0008},isomerate:{ron:85,sulfurWtPct:.0003}};
  const batch=calculateGameProcess('blend','mixer',feed,'normal',settings);check(batch,feed);
  assert.deepEqual(batch.inputs,[[M.reformate,1],[M.isomerate,1.5]]);
  near(batch.outputQuality[M.gasoline].tph,2.5);
  const vRef=1/makeStream('reformate',1).densityKgM3,vIso=1.5/makeStream('isomerate',1).densityKgM3;
  near(batch.outputQuality[M.gasoline].ron,(101*vRef+85*vIso)/(vRef+vIso));
  const catalog=calculateGameProcess('card:1.06',null,{},'normal',settings);
  assert.equal(new Map(catalog.inputs).get(M.isomerate),.5);
  assert.deepEqual(calculateGameProcess('blend','mixer',{},'normal',{inputRatios:{}}).inputs,
    calculateGameProcess('blend','mixer').inputs);
});

test('Product targets distinguish modeled yield changes from a change in conditions at fixed yield',async()=>{
  const {operatingTarget}=await import('./game-operating-targets.mjs');
  for(const spec of [...Object.values(processes),gameProcessSpec('diesel','dewax'),gameProcessSpec('utility','psa')]){
    const cases=['low','normal','high'].map(mode=>operatingTarget(spec,mode));
    assert.equal(new Set(cases.map(c=>c.label)).size,3,spec.id);
    assert.ok(cases.every(c=>c.description.length>30),spec.id);
  }
  for(const mode of ['low','normal','high']){
    const spec=gameProcessSpec('diesel','hds');
    const h=calculateGameProcess('diesel','hds',{},mode);
    assert.ok(operatingTarget(spec,mode).label.includes(String(h.hydrotreating.targetSulfurMgKg)));
  }
});

test('Normal demo diesel reaches road sulfur, cetane and density thresholds after both reactors',async()=>{
  const {createWorld,step,getOperatingCase,inventoryQuality,totals}=await import('./engine.mjs');
  const w=createWorld();
  step(w,1600);
  const unit=key=>w.nodes.find(n=>n.type==='diesel'&&n.key===key);
  const hds=getOperatingCase(w,unit('hds')).hydrotreating;
  assert.ok(hds.targetAchieved);
  const dewax=getOperatingCase(w,unit('dewax')).dewaxing;
  assert.ok(dewax.hydrogenKgPerT>0&&dewax.dieselYieldPct<100);
  const rack=w.nodes.find(n=>n.key==='dieselOut');
  assert.ok(rack.rate>0);
  const product=inventoryQuality(rack,M.diesel);
  assert.ok(product.sulfurWtPct*10000<=10);
  assert.ok(product.cetane>=51);
  assert.ok(product.densityKgM3>=820&&product.densityKgM3<=845);
  near(totals(w).error,0);
});

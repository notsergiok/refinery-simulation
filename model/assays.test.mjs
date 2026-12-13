import test from 'node:test';
import assert from 'node:assert/strict';
import {crudeAssays,crudeCatalog} from './assays.mjs';
import {crudeRegister} from './crude-register.mjs';
import {processes} from './catalog.mjs';
import {makeStream,mixStreams,transform} from './quality.mjs';
import {changingAssay,configureSupply,mixedAssay,sameAssay,supplyQuality} from '../game-transport.mjs';
import {M} from '../scenario-data.mjs';

const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<=tol*Math.max(1,Math.abs(y)),x+' ≠ '+y);
const sum=(a,f)=>a.reduce((t,q)=>t+f(q),0);
const crude=(key,m=100)=>makeStream('crude',m,crudeAssays[key]);
function run(id,feed,mode='normal'){
  const p=processes['card:'+id];
  const inputs=Object.fromEntries(Object.entries(p.inputs).map(([m,k])=>[m,m===p.primary?feed:makeStream(m,k*feed.tph)]));
  const stage=transform(p,inputs,p.modes[mode]);
  near(stage.massInTph,stage.massOutTph);
  near(stage.sulfurInTph,stage.sulfurOutTph);
  return stage.outputs;
}

test('the original register preserves nulls, separate grade samples and explicit scenarios',()=>{
  assert.equal(crudeRegister.length,354);
  assert.equal(crudeRegister.filter(r=>r.tan===null).length,4);
  assert.ok(crudeRegister.filter(r=>r.assayId).length>=81);
  for(const row of crudeRegister.filter(r=>r.assayId))assert.equal(crudeCatalog[row.assayId].measured,true);
  assert.equal(crudeRegister.find(r=>r.label==='Sokol').assayId,'sokol');
  assert.equal(crudeRegister.find(r=>r.label==='ESPO').assayId,null);
  assert.ok(Object.keys(crudeAssays).length>=113);
  for(const [key,s] of Object.entries(crudeCatalog)){
    assert.ok(Object.hasOwn(crudeAssays,key));
    if(s.measured){
      assert.ok(s.apiGravity>0);
      assert.match(s.source,/^https:\/\//);
      assert.ok(s.reference&&s.method&&s.notes);
    }else assert.ok(['light','heavy','eagleFordCondensate'].includes(key));
  }
});

test('published benchmarks survive bin interpolation and source changes',()=>{
  const source={process:'source',outputs:[M.crude]};
  assert.ok(sameAssay(supplyQuality(source),crude('urals')));
  configureSupply(source,crudeAssays.arabLight);
  const first=supplyQuality(source);
  near(first.tbpFractions[0]+first.tbpFractions[1],.217);
  near(first.sulfurWtPct,1.89);
  configureSupply(source,crudeAssays.sokol);
  const second=supplyQuality(source);
  near(second.sulfurWtPct,.28999);
  near(second.densityKgM3,850.13);
  near(second.tbpFractions[3],.25159,1e-5);
  near(second.tbpDensityKgM3[3],873.94,.00001);
  near(second.tbpSulfurWtPct[3],.217194,.00001);
  assert.ok(!sameAssay(first,second));
  configureSupply(source,crudeAssays.wti);
  const third=supplyQuality(source);
  near(third.sulfurWtPct,.48);
  near(third.tbpFractions[0],.09655,1e-5);
  assert.equal(third.tbpDensityKgM3,null);
  assert.equal(first.tbpDensityKgM3,null);
  near(second.densityKgM3,850.13);
  assert.throws(()=>configureSupply(source,{tbpDensityKgM3:[700,800,0,850,900,950]}),/положительной/);
  assert.equal(supplyQuality(source),third);
});

test('all crude samples conserve mass, sulfur and cut volume through the desalter and two towers at every severity',()=>{
  for(const key of Object.keys(crudeAssays)){
    const oil=crude(key);
    const feed=run('1.01',oil).desalted;
    if(oil.tbpDensityKgM3)near(feed.tbpDensityKgM3[4],oil.tbpDensityKgM3[4]);
    for(const mode of ['low','normal','high']){
      const at=run('1.02',feed,mode);
      const vt=run('1.03',at.atmosphericResidue,mode);
      const fractions=[at.unstableNaphtha,at.kerosene,at.distillate,vt.vgo,vt.vacuumResidue];
      near(sum(fractions,s=>s.tph),feed.tph);
      near(sum(fractions,s=>s.tph/s.densityKgM3),feed.tph/feed.densityKgM3);
      near(sum(fractions,s=>s.tph*s.sulfurWtPct),feed.tph*feed.sulfurWtPct);
      if(mode==='normal'){
        near(at.distillate.tph,feed.tph*oil.tbpFractions[3]);
        near(at.distillate.sulfurWtPct,feed.tbpSulfurWtPct[3]);
        if(oil.tbpDensityKgM3)near(at.distillate.densityKgM3,oil.tbpDensityKgM3[3]);
      }
    }
  }
});

test('tanks, pipes and the process model use identical cut volume and sulfur balances for a variable feed',()=>{
  const a=crude('cpcBlend',30),b=crude('basrahHeavy',70);
  const reference=mixStreams([a,b]);
  const tank=mixedAssay(a,a.tph,b,b.tph);
  // The process model solves enthalpy, the pipe uses a temperature average.
  function compareCuts(batch,model){
    for(const field of ['tbpFractions','tbpSulfurWtPct','tbpDensityKgM3'])
      batch[field].forEach((v,i)=>near(v,model[field][i]));
  }
  compareCuts(tank,reference);
  const output=run('1.02',makeStream('desalted',100,tank)).distillate;
  near(output.tph/output.densityKgM3,sum([a,b],s=>s.tph*s.tbpFractions[3]/s.tbpDensityKgM3[3]));
  near(output.tph*output.sulfurWtPct,sum([a,b],s=>s.tph*s.tbpFractions[3]*s.tbpSulfurWtPct[3]));
  const changed=makeStream('crude',30,{...a,tbpDensityKgM3:a.tbpDensityKgM3.map((d,j)=>j===3?d+1:d)});
  assert.ok(!sameAssay(a,changed));
  compareCuts(mixedAssay(a,30,crude('urals'),70),mixStreams([a,crude('urals',70)]));
});

test('the campaign detects changes in a cut even if all bulk properties are unchanged',()=>{
  const feed=crude('sokol');
  const density=feed.tbpDensityKgM3.slice();
  density[3]+=10;
  const sulfur=feed.tbpSulfurWtPct.slice();
  sulfur[3]+=.03;
  sulfur[5]-=.03*feed.tbpFractions[3]/feed.tbpFractions[5];
  assert.ok(changingAssay(feed,makeStream('crude',100,{...feed,tbpDensityKgM3:density})));
  assert.ok(changingAssay(feed,makeStream('crude',100,{...feed,tbpSulfurWtPct:sulfur})));
  assert.ok(!changingAssay(feed,makeStream('crude',100,feed)));
});

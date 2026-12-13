import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {quoteSale} from './game-market.mjs';
import {planProductPools} from './product-pools.mjs';

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-7,`${x} ≠ ${y}`);
const lot=(id,material,tonnes,densityKgM3,sulfurMgKg,extra={})=>({
  id,material,tonnes,quality:{densityKgM3,sulfurMgKg,...extra}
});
const diesel=(id,t,s=8,d=835,c=52,m=M.sweetDiesel)=>lot(id,m,t,d,s,{cetane:c});
const iso=lot('iso',M.isomerate,100,686,5,{ron:86,olefinsVolPct:0});
const reform=lot('ref',M.reformate,100,798,10,{ron:100,olefinsVolPct:0});
const jet=lot('jet',M.sweetKerosene,30,796,26);
const residue=lot('residue',M.vacuumResidue,150,1015,33000);
const cutter=lot('cutter',M.atmosphericResidue,100,968,24000);

test('HDS diesel may qualify directly. Excess sulfur, density, unknown assays and imports remain separate',()=>{
  const good=diesel('good',80,10,845,51);
  const [r]=planProductPools([{...good,domesticT:62}]);
  assert.equal(r.pool,'diesel');
  assert.equal(r.standard,'diesel-C');
  assert.equal(r.material,M.finishedDiesel);
  assert.equal(r.quote.marketId,'roadDiesel');
  assert.deepEqual(r.inputs,[{id:'good',tonnes:62}]);
  near(r.quality.sulfurWtPct,.001);
  near(r.quality.sulfurMgKg,10);
  near(r.deltaRubles,62*(r.quote.pricePerTonne-quoteSale(good.material).pricePerTonne));
  for(const rejected of [
    diesel('s',50,10.01),diesel('rho',50,6,819),diesel('cn',50,6,830,50.9),
    diesel('s',50,null),diesel('cn',50,10,820,null),diesel('rho',50,10,null),
    diesel('raw',50,4,835,52,M.distillate),diesel('dry',0),
    {...good,imported:true},{...good,external:true},{...good,domesticT:0},
    {...good,quality:{...good.quality,sulfurWtPct:0}},
    {...good,quality:{...good.quality,cfppC:15}},
    {...good,quality:{...good.quality,flashClosedC:40}},
    {...good,quality:null},{...good,marketId:'roadDiesel'},
    {...good,grade:'standard'},{...good,unitPrice:1e6}
  ])assert.deepEqual(planProductPools([rejected]),[]);
  const [massPercent]=planProductPools([{...good,quality:{sulfurWtPct:.0010000000000000002,cetane:51,densityKgM3:820}}]);
  near(massPercent.quality.sulfurMgKg,10);
});

test('Marginal off-spec diesel consumes only available sulfur headroom, with volume based density and cetane',()=>{
  const base=diesel('base',45,5,810,58,M.hydroDiesel);
  const bad=diesel('high',80,15,860,46,M.diesel);
  const road=diesel('road',60,1,833,57,M.finishedDiesel);
  const [r]=planProductPools([base,bad,road]);
  near(r.tonnes,90);
  near(r.inputs[1].tonnes,45);
  assert.deepEqual(r.inputs.map(i=>i.id),['base','high']);
  near(r.quality.sulfurMgKg,10);
  const a=45/810,b=45/860;
  near(r.quality.densityKgM3,90/(a+b));
  near(r.quality.cetane,(a*58+b*46)/(a+b));
  assert.ok(r.quote.eligible&&r.deltaRubles>0);
  assert.deepEqual(planProductPools([base,bad],{'sell:finishedDiesel':10}),[]);
});

test('Gasoline requires complementary cuts. Olefins, octane and booster fraction bound the optimal batch',()=>{
  const [r]=planProductPools([iso,reform]);
  assert.equal(r.standard,'ai-92');
  assert.equal(r.quote.marketId,'roadGasoline');
  assert.equal(r.quality.olefinsVolPct,0);
  near(r.tonnes,200);
  near(r.quality.ron,(86/686+100/798)/(1/686+1/798));
  near(r.quality.sulfurMgKg,7.5);
  const base=lot('fcc',M.sweetFccNaphtha,100,740,6,{ron:94,olefinsVolPct:20});
  const mtbe=lot('mtbe',M.mtbe,50,740,0,{ron:116,olefinsVolPct:0});
  const [boosted]=planProductPools([base,mtbe]);
  near(boosted.inputs[1].tonnes/boosted.tonnes,.1);
  near(boosted.quality.olefinsVolPct,18);
  assert.deepEqual(planProductPools([base,{...mtbe,quality:{...mtbe.quality,olefinsVolPct:null}}]),[]);
  const sale=lot('road',M.gasoline,500,740,5,{ron:94});
  const pure=lot('pure',M.alkylate,100,730,5,{ron:96});
  assert.deepEqual(planProductPools([sale,pure,{...pure,id:'second'}],{'sell:gasoline':70000}),[]);
});

test('Kerosene screen preserves component value, requires treated base and separates 15 °C and 20 °C assays',()=>{
  const [r]=planProductPools([{...jet,unitPrice:55000.00000000006}]);
  assert.equal(r.standard,'ts-1');
  assert.equal(r.material,jet.material);
  assert.equal(r.quote.marketId,'jetBlendComponent');
  assert.equal(r.quote.grade,'component');
  assert.equal(r.deltaRubles,0);
  assert.match(r.screening,/20 °C/);
  const raw=lot('raw',M.kerosene,100,800,1800);
  assert.deepEqual(planProductPools([raw]),[]);
  const [blend]=planProductPools([jet,raw]);
  near(blend.tonnes,60);
  near(blend.quality.sulfurMgKg,(26+1800)/2);
  for(const q of [{densityKgM3:null},{density20KgM3:774},{sulfurMgKg:2001},{crystallizationC:-40},{sulfurMgKg:null}]){
    assert.deepEqual(planProductPools([{...jet,quality:{...jet.quality,...q}}]),[]);
  }
});

test('Fuel oil uses a residue and cutter. A sour blend retains its discount and never gains an IMO grade',()=>{
  assert.deepEqual(planProductPools([residue]),[]);
  assert.deepEqual(planProductPools([cutter]),[]);
  assert.deepEqual(planProductPools([residue,lot('sour',M.atmosphericResidue,100,950,35000)]),[]);
  const [r]=planProductPools([residue,cutter]);
  assert.equal(r.standard,'m100');
  assert.equal(r.material,M.bunkerFuel);
  assert.equal(r.quote.marketId,'marineFeed');
  assert.equal(r.quote.eligible,false);
  assert.ok(r.quality.sulfurMgKg<=30000&&r.quality.sulfurMgKg>5000);
  near(r.quality.densityKgM3,991);
  assert.ok(r.deltaRubles>0);
  for(const [s,market] of [[4000,'marineGlobal'],[900,'marineECA']]){
    const [low]=planProductPools([lot('r',M.visResidue,30,1002,s),lot('c',M.atmosphericResidue,70,960,s)]);
    assert.equal(low.quote.marketId,market);
    near(low.tonnes,100);
  }
});

test('Four disjoint pools conserve measured mass and sulfur, respect daily bounds and leave the originals intact',()=>{
  const lots=[iso,reform,diesel('HDS',50),jet,residue,cutter];
  const copy=structuredClone(lots);
  const results=planProductPools(lots);
  assert.deepEqual(lots,copy);
  assert.equal(results.length,4);
  assert.equal(new Set(results.map(r=>r.id)).size,4);
  const seen=new Set();
  for(const r of results){
    let t=0,s=0;
    for(const part of r.inputs){
      assert.ok(!seen.has(part.id));
      seen.add(part.id);
      const src=lots.find(x=>x.id===part.id);
      assert.ok(part.tonnes>0&&part.tonnes<=src.tonnes);
      t+=part.tonnes;s+=part.tonnes*src.quality.sulfurMgKg;
    }
    near(r.tonnes,t);
    near(r.quality.sulfurMgKg*t,s);
    assert.ok(r.deltaRubles>=0);
  }
  assert.deepEqual(planProductPools(lots,{}, {diesel:false}),results.filter(r=>r.pool!=='diesel'));
  assert.throws(()=>planProductPools([jet,jet]),RangeError);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {materialQuality} from './model/quality-properties.mjs';
import {blendTanks} from './blend-planner.mjs';
import {M} from './scenario-data.mjs';
import {optimizeGasolinePool} from './multigrade.mjs';

const near=(v,w)=>assert.ok(Math.abs(v-w)<1e-7*(1+Math.abs(w)),v+' ≠ '+w);
const lot=(available,quality={},material='gasoline')=>({
  material,available,quality:{sulfurWtPct:.0005,densityKgM3:750,ron:100,mon:90,...quality}
});
const single=(lots,options={})=>optimizeGasolinePool(lots,{grades:[{ron:92}],...options});

test('Three contracts share one inventory and the most valuable grades saturate first',()=>{
  const grades=[92,95,100].map(ron=>({ron,price:ron,min:5,max:25}));
  const input=[lot(35),lot(30)],before=structuredClone(input);
  const r=optimizeGasolinePool(input,{grades});
  assert.equal(r.status,'optimal');
  near(r.total,65);near(r.left,0);
  r.grades.forEach((g,i)=>near(g.tonnes,i===0?15:25));
  near(r.value,15*92+25*(95+100));
  for(const [i,l] of r.lots.entries()){
    near(l.taken+l.left,l.available);
    near(r.grades.reduce((s,g)=>s+g.portions[i].taken,0),l.taken);
  }
  assert.deepEqual(input,before);
  assert.equal(optimizeGasolinePool([lot(14)],{grades}).status,'infeasible');
  assert.equal(single([]).total,0);
});

test('Only the active octane slate can be ordered regardless of class or objective',()=>{
  const supply=[lot(100,{ron:98,mon:88})];
  const result=optimizeGasolinePool(supply);
  assert.deepEqual(result.grades.map(g=>[g.ron,g.price]),[[92,1],[95,1.04],[100,1.10]]);
  near(result.grades[1].tonnes,100);
  near(result.grades[2].tonnes,0);
  near(optimizeGasolinePool([lot(100,{ron:91.99})]).total,0);
  for(const ron of [80,98])for(const objective of ['value','volume'])
    assert.throws(()=>optimizeGasolinePool(supply,{grades:[{ron,ecoClass:'K4',price:10}],objective}),/марку/);
});

test('Volume-first and revenue-first programs give different feasible allocations',()=>{
  const grades=[{ron:92,price:1},{ron:100,price:3}];
  const input=[lot(10),lot(10,{ron:84,mon:80})];
  const r=optimizeGasolinePool(input,{grades});
  near(r.total,20);near(r.grades[0].quality.ron,92);near(r.value,20);
  const v=optimizeGasolinePool(input,{grades,objective:'value'});
  near(v.total,10);near(v.grades[1].tonnes,10);near(v.value,30);near(v.left,10);
  assert.equal(v.grades[0].quality,null);
});

test('Ecological class is independent of octane grade and can split a single grade',()=>{
  const input=[lot(90,{sulfurWtPct:.008}),lot(10,{sulfurWtPct:.001})];
  const grades=['K5','K3'].map((ecoClass,i)=>({ecoClass,ron:95,price:10-i}));
  const r=optimizeGasolinePool(input,{grades});
  near(r.grades[0].tonnes,10);near(r.grades[1].tonnes,90);
  near(r.grades[0].quality.sulfurPpm,10);near(r.grades[1].quality.sulfurMgKg,80);
  for(const [i,ecoClass] of ['K5','K4','K3','K2'].entries()){
    near(single([lot(90,{sulfurWtPct:.008})],{ecoClass}).total,i<2?0:90);
  }
});

test('Liquid volume weighting, sulfur mass, RVP index and MON are checked separately',()=>{
  const a=lot(72,{densityKgM3:720,ron:99,mon:90,sulfurWtPct:.0001,vaporPressureKPa:40});
  const b=lot(78,{densityKgM3:780,ron:85,mon:76,sulfurWtPct:.0015,vaporPressureKPa:70});
  const {quality:q}=single([a,b]).grades[0];
  near(q.densityKgM3,750);near(q.ron,92);near(q.mon,83);near(q.sulfurPpm,(72+78*15)/150);
  near(q.rvpKpa,((40**1.25+70**1.25)/2)**.8);
  for(const quality of [{densityKgM3:724},{densityKgM3:781},{ron:91},{mon:82},
    {oxygenWtPct:2.8},{benzeneVolPct:1.1},{aromaticsVolPct:36},{olefinsVolPct:19},
    {vaporPressureKPa:81},{vaporPressureKPa:34},{ethersVolPct:16},{ethanolVolPct:6}]){
    near(single([lot(25,quality)]).total,0);
  }
  near(single([lot(25,{vaporPressureKPa:90})],{season:'winter'}).total,25);
});

test('Scenario estimates are visible, measured values prevail and the dosing limit binds',()=>{
  const input=[lot(90),lot(20,{ron:116,densityKgM3:745},'mtbe')];
  const r=single(input);
  near(r.total,100);near(r.left,10);near(r.grades[0].quality.oxygenWtPct,1.815);
  assert.ok(r.estimated.includes('oxygenWtPct'));
  input[0].quality.oxygenWtPct=2.7;
  near(single(input).total,90);
  assert.ok(!single(input).lots[0].estimated.includes('oxygenWtPct'));
});

test('A tank can only be spent once, with no stock mutation or invented sulfur',()=>{
  const node={equipmentType:'productTank',id:'N1',groupId:'P',process:'transfer',
    outputs:[M.gasoline],stock:{[M.gasoline]:10},quality:{[M.gasoline]:lot(10).quality}};
  const world={groups:[{id:'P'}],nodes:[node]};
  const [tank]=blendTanks(world,'ai-92');
  near(optimizeGasolinePool([tank]).total,10);
  near(node.stock[M.gasoline],10);
  assert.throws(()=>single([tank,tank]),/Повторная/);
  assert.throws(()=>single([lot(5,{sulfurWtPct:null})]),/серу/);
  assert.throws(()=>single([lot(5,{},'diesel')]),/компонент/);
  assert.throws(()=>single([tank],{grades:[{ron:92},{ron:92}]}),/Повторная/);
});

test('Annual net receipts preserve stock, quality and tonnes on a large, degenerate pool',()=>{
  const materials=['reformate','isomerate','alkylate','fccNaphtha','sweetFccNaphtha','oligomerGasoline',
    'mtbe','toluene','xylenes','lightNaphtha','aromaticRaffinate'];
  let seed=42;
  const random=()=>((seed=1664525*seed+1013904223>>>0)/4294967296);
  for(let k=0;k<12;k++){
    const lots=materials.map(material=>({material,available:random()*1e6,quality:materialQuality(material)}));
    const r=optimizeGasolinePool(lots,{ecoClass:['K2','K3','K4','K5'][k%4],objective:k%3?'volume':'value'});
    if(k===0){
      const grades=[92,95,100].flatMap(ron=>['K5','K4','K3','K2'].map((ecoClass,i)=>({
        ron,ecoClass,price:(ron-i)*700
      })));
      const all=optimizeGasolinePool(lots,{grades,objective:'value'});
      assert.equal(all.status,'optimal');
      near(all.total+all.left,all.available);
      assert.ok(all.value>0);
      for(const [i,l] of all.lots.entries())near(all.grades.reduce((s,g)=>s+g.portions[i].taken,0),l.taken);
    }
    assert.equal(r.status,'optimal');
    assert.ok(r.total>0);
    near(r.total+r.left,r.available);
    for(const g of r.grades){
      if(!g.tonnes)continue;
      near(g.portions.reduce((s,p)=>s+p.taken,0),g.tonnes);
      assert.ok(g.quality.ron+1e-6>=g.ron);
      assert.ok(g.quality.sulfurMgKg<=g.limits.sulfurMgKg.max+1e-6);
    }
  }
});

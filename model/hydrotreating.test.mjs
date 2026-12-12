import test from 'node:test';
import assert from 'node:assert/strict';
import {processes} from './catalog.mjs';
import {energyBalance} from './energy.mjs';
import {processCharge,transform} from './quality.mjs';
import {solveFlowsheet} from './flowsheet.mjs';
import {exampleSite} from './examples.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} ≠ ${b}`);
const standard={sulfurWtPct:.86,densityKgM3:840,cetane:47};
const sour={sulfurWtPct:1.8,densityKgM3:860,cetane:45};
function run(id,distillate,mode='normal'){
  const p=processes['card:'+id],m=p.modes[mode];
  const feed=processCharge(p,{distillate},m,100),r=transform(p,feed,m);
  const e=energyBalance(p,r.consumed,r.outputs,m);
  near(e.residualMW,0);
  near(r.primaryTph,100);
  near(r.massInTph,r.massOutTph);near(r.sulfurInTph,r.sulfurOutTph);
  const h=r.hydrotreating;
  near(r.consumed.hydrogen.tph,h.hydrogenKgPerT/10);
  near(h.hydrogenKgPerT,h.sulfurHydrogenKgPerT+h.saturationHydrogenKgPerT);
  near(h.productSulfurMgKg,r.outputs.sweetDiesel.sulfurWtPct*10000);
  return {...h,reactionMW:e.reactionMW};
}

test('Hydrogen demand increases with inlet sulfur and severity, HDS closes on mass, S and heat',()=>{
  for(const id of ['2.04','2.05']){
    const lean=run(id,{...standard,sulfurWtPct:.2});
    const low=run(id,standard,'low'),normal=run(id,standard),high=run(id,standard,'high');
    near(normal.hydrogenKgPerT,1000*processes['card:'+id].inputs.hydrogen);
    near(normal.hydrogenKgPerT-lean.hydrogenKgPerT,.125*(8.6-2));
    assert.ok(low.hydrogenKgPerT<normal.hydrogenKgPerT&&high.hydrogenKgPerT>normal.hydrogenKgPerT);
    assert.ok(Math.abs(normal.reactionMW)>Math.abs(lean.reactionMW));
    assert.ok(low.productSulfurMgKg>10);
    for(const [h,target] of [[low,50],[normal,8],[high,5]]){
      near(h.targetSulfurMgKg,target);
      assert.ok(h.targetAchieved&&h.productSulfurMgKg>0&&h.productSulfurMgKg<=target);
    }
    const severe=run(id,{sulfurWtPct:3,densityKgM3:980,cetane:30});
    assert.equal(severe.targetAchieved,false);
    assert.ok(severe.productSulfurMgKg>10&&severe.productCetane<51);
    assert.match(severe.note,/минимальной загрузке/);
    near(severe.maxLoadFraction,processes['card:'+id].modes.normal.minLoad);
  }
});

function solve(hydrogenTph){
  const result=solveFlowsheet({
    feeds:{oil:{material:'distillate',tph:100,quality:sour},h2:{material:'hydrogen',tph:hydrogenTph}},
    units:[{id:'ГО',process:'card:2.04',capacityTph:100}],
    lines:[{from:'oil',material:'distillate',to:'ГО'},{from:'h2',material:'hydrogen',to:'ГО'}]
  });
  near(result.balance.massResidualTph,0);near(result.balance.sulfurResidualTph,0);
  const [unit]=result.units;
  near((unit.consumed.distillate?.tph??0)+result.boundary.distillate.tph,100);
  return unit;
}
test('Catalyst contact and actual hydrogen restrict throughput without consuming unavailable feeds',()=>{
  const ample=solve(1),h=ample.hydrotreating;
  assert.ok(h.maxLoadFraction<1&&h.contactFactor>1&&h.targetAchieved);
  near(ample.actualTph,h.maxLoadFraction*100);
  assert.deepEqual(ample.limiting,['catalyst-contact']);
  const lean=solve(.45);
  assert.equal(lean.status,'limited');
  assert.ok(lean.limiting.includes('hydrogen'));
  near(lean.actualTph,450/h.hydrogenKgPerT);
  near(lean.consumed.hydrogen.tph,.45);
  for(const supply of [.1,0]){
    const stopped=solve(supply);
    assert.equal(stopped.status,'feed-shortage');
    near(stopped.actualTph,0);assert.deepEqual(stopped.outputs,{});
    assert.ok(stopped.missing.hydrogen>0);
  }
});

test('Full-conversion VGO hydrocracker contributes low-sulfur cuts to the modeled distillate blend',()=>{
  const plant=solveFlowsheet(exampleSite()),byId=id=>plant.units.find(u=>u.id===id);
  const hcu=byId('ГК'),mixer=byId('Смешение-ДТ');
  for(const id of ['hydroDiesel','sweetKerosene']){
    assert.ok(mixer.consumed[id].tph>0);
    assert.ok(hcu.outputs[id].sulfurWtPct>0&&hcu.outputs[id].sulfurWtPct<=.001);
  }
  const blend=mixer.outputs.finishedDiesel;
  assert.ok(blend.tph>0&&blend.sulfurWtPct<=.001&&blend.cetane>=51);
  const sulfur=Object.values(mixer.consumed).reduce((s,x)=>s+x.tph*x.sulfurWtPct,0);
  near(blend.tph*blend.sulfurWtPct,sulfur);
  near(plant.balance.sulfurResidualTph,0);near(plant.balance.massResidualTph,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {processes} from './catalog.mjs';
import {makeStream,processCharge,transform} from './quality.mjs';
import {energyBalance} from './energy.mjs';
import {solveFlowsheet} from './flowsheet.mjs';

const close=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,`${a} ≠ ${b}`);
const sulfur=s=>s.tph*s.sulfurWtPct/100;
const process=processes['card:2.02'];

test('FCC sends sulfur to gas and regenerator as well as gasoline across feed blends and modes',()=>{
  for(const p of Object.values(processes).filter(p=>['4.01','4.02','4.03'].includes(p.cardId))){
    for(const mode of Object.values(p.modes)){
      const charge=processCharge(p,{},mode,75),r=transform(p,charge,mode);
      const {fuelGas,fccNaphtha,flueGas}=r.outputs;
      close(r.sulfurInTph,r.sulfurOutTph);
      close(r.massInTph,r.massOutTph);
      close(sulfur(fccNaphtha),.04*r.sulfurInTph);
      close(sulfur(fuelGas),.45*r.sulfurInTph);
      close(sulfur(flueGas),(p.cardId==='4.02'?.2:.05)*r.sulfurInTph);
      close(energyBalance(p,r.consumed,r.outputs,mode).residualMW,0);
    }
  }
  const p=processes['card:4.01'];
  const feed=sulfurWtPct=>transform(p,processCharge(p,{fccFeed:{sulfurWtPct}})).outputs.fccNaphtha;
  close(feed(0).sulfurWtPct,0);
  close(feed(.18).sulfurWtPct*10000,1800*.04/.443);
  close(feed(1.8).sulfurWtPct,10*feed(.18).sulfurWtPct);
});

function run(mode,quality={}){
  const point=process.modes[mode];
  const feed=processCharge(process,{fccNaphtha:quality},point,100);
  const r=transform(process,feed,point),h=r.hydrotreating;
  const {sweetFccNaphtha:product,sourGas}=r.outputs;
  const e=energyBalance(process,r.consumed,r.outputs,point);
  close(e.residualMW,0);
  close(r.massInTph,r.massOutTph);
  close(r.sulfurInTph,r.sulfurOutTph);
  close(product.sulfurWtPct*10000,h.productSulfurMgKg);
  close(product.olefinsVolPct,h.productOlefinsVolPct);
  close(product.ron,h.productRon);
  close(sulfur(sourGas),h.removedSulfur*r.primaryTph);
  close(sourGas.tph,(h.dryGas+h.carrier)*r.primaryTph);
  close(h.dryGas,h.removedSulfur*34/32);
  close(r.consumed.hydrogen.tph*1000/r.primaryTph,h.hydrogenKgPerT);
  close(h.hydrogenKgPerT,h.sulfurHydrogenKgPerT+h.saturationHydrogenKgPerT+h.lightEndsHydrogenKgPerT);
  return {...h,reactionMW:e.reactionMW};
}

test('selectivity trades lower sulfur against hydrogen, octane and reaction heat',()=>{
  const a=run('low'),b=run('normal'),c=run('high');
  for(const [h,target] of [[a,50],[b,8],[c,5]]){
    close(h.targetSulfurMgKg,target);
    assert.ok(h.targetAchieved&&h.productSulfurMgKg>0&&h.productSulfurMgKg<=target);
    close(h.productRon+h.ronLoss,93);
  }
  for(const k of ['hydrogenKgPerT','saturationFraction','ronLoss','dryGas'])assert.ok(a[k]<b[k]&&b[k]<c[k],k);
  for(const k of ['reactionMW','productRon','productOlefinsVolPct'])assert.ok(a[k]>b[k]&&b[k]>c[k],k);
  const lean=run('normal',{sulfurWtPct:0,olefinsVolPct:0});
  close(lean.ronLoss,0);close(lean.dryGas,0);close(lean.productSulfurMgKg,0);
  assert.ok(lean.hydrogenKgPerT<b.hydrogenKgPerT);
  const saturated=run('normal',{olefinsVolPct:0});
  close(saturated.sulfurHydrogenKgPerT,b.sulfurHydrogenKgPerT);
  close(saturated.saturationHydrogenKgPerT,0);
  assert.throws(()=>makeStream('fccNaphtha',1,{olefinsVolPct:110}),/Олефины/);
});

test('selective HDS throttles heavy feed, discloses off-spec and cannot invent hydrogen',()=>{
  const heavy=run('normal',{densityKgM3:845,sulfurWtPct:.7});
  close(heavy.maxLoadFraction,process.modes.normal.minLoad);
  assert.ok(!heavy.targetAchieved&&heavy.productSulfurMgKg>50);
  assert.match(heavy.note,/минимальной загрузке/);
  const demand=run('normal').hydrogenKgPerT/1000;
  for(const [available,rate] of [[0,0],[.5,0],[.8,.8],[1,run('normal').maxLoadFraction]]){
    const r=solveFlowsheet({
      feeds:{n:{material:'fccNaphtha',tph:100},h:{material:'hydrogen',tph:100*demand*available}},
      units:[{id:'u',process:process.id,capacityTph:100}],
      lines:[{from:'n',material:'fccNaphtha',to:'u'},{from:'h',material:'hydrogen',to:'u'}]
    });
    close(r.balance.massResidualTph,0);close(r.balance.sulfurResidualTph,0);
    const u=r.units[0];
    close(u.actualTph,rate*100);
    close(u.consumed.hydrogen?.tph??0,demand*rate*100);
    if(rate)close(u.outputs.sweetFccNaphtha.sulfurWtPct*10000,u.hydrotreating.productSulfurMgKg);
  }
});

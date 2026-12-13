import assert from 'node:assert/strict';
import test from 'node:test';
import {createEmptyWorld,addNode,connect,advanceTime,step,totals} from './engine.mjs';
import {DAY_SECONDS,periodReport} from './game-ledger.mjs';
import {M} from './scenario-data.mjs';

function longTrain(){
  const w=Object.assign(createEmptyWorld(),{forecastOnly:true,engineeringMode:true});
  let sender=addNode(w,'source',0,0);
  for(const [i,type] of ['tank','tank','market'].entries()){
    const receiver=addNode(w,type,(i+1)*16000,0);
    connect(w,sender.id,receiver.id,'liquid',[M.crude]);
    sender=receiver;
  }
  return w;
}

test('cold forecast waits for a long route before extrapolating a steady shipment',()=>{
  const w=longTrain(),reference=structuredClone(w);
  // Inspect the physical transit before and after line packing. At the old
  // 1800 s cutoff the last line is still filling, not on a repeatable cycle.
  step(reference,1824);
  const early=reference.sold/reference.input;
  assert.ok(early<.2,early);
  step(reference,7200-1824);
  const stock=totals(reference).stored;
  const result=advanceTime(w,DAY_SECONDS);
  assert.ok(result.exactSeconds>1824 && result.exactSeconds<=3616);
  const supply=w.nodes[0].nominalRate*DAY_SECONDS;
  assert.ok(Math.abs(w.input-supply)<.1);
  assert.ok(Math.abs(w.sold-(supply-stock))<2);
  const report=periodReport(w,'day',0);
  assert.ok(Math.abs(report.balance.sold-w.sold)<1e-6);
  assert.ok(Math.abs(report.balance.residual)<1e-6);
  assert.ok(Math.abs(totals(w).error)<1e-6);
});

test('a short stable delivery does not pay the extended startup cost',()=>{
  const w=Object.assign(createEmptyWorld(),{forecastOnly:true,engineeringMode:true});
  const supplier=addNode(w,'source',0,0),buyer=addNode(w,'market',96,0);
  connect(w,supplier.id,buyer.id,'liquid',[M.crude]);
  const result=advanceTime(w,DAY_SECONDS);
  assert.ok(result.exactSeconds<1800);
  assert.ok(Math.abs(w.sold-w.input)<5);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {PERIODS, DURATIONS, timeMode, modelRate, elapsedTime} from './time-control.mjs';

test('each selected real duration completes exactly one entire model period',()=>{
  for(const [period, config] of Object.entries(PERIODS)){
    for(const duration of DURATIONS){
      const mode=timeMode({period,duration:String(duration)});
      assert.equal(modelRate(mode)*duration,config.seconds);
    }
  }
});

test('legacy saves and unsupported settings open at one day per real minute',()=>{
  assert.deepEqual(timeMode({speed:300}),{period:'day',duration:60});
  assert.deepEqual(timeMode({period:'toString',duration:0}),{period:'day',duration:60});
});

test('model clock does not wrap days after a month or a year',()=>{
  assert.deepEqual(elapsedTime(0),{days:0,clock:'00:00:00'});
  assert.deepEqual(elapsedTime(86400*422+86399.99),{days:422,clock:'23:59:59'});
  assert.deepEqual(elapsedTime(86400*423),{days:423,clock:'00:00:00'});
});

test('interactive playback yields during startup and repeats only measured cycles within each monthly report',async()=>{
  const {createEmptyWorld,buildGroup,connect,advancePlaybackSlice,totals}=await import('./engine.mjs');
  const {periodReport,MONTH_SECONDS}=await import('./game-ledger.mjs');
  const {M}=await import('./scenario-data.mjs');
  const w=createEmptyWorld();
  w.cash=1e12;
  const vendor=buildGroup(w,'import:diesel',0,0),rail=buildGroup(w,'dispatch:diesel',1200,0);
  const buffer=w.nodes.find(n=>n.groupId===vendor.id && n.key==='buffer');
  const receiver=w.nodes.find(n=>n.groupId===rail.id && n.inputs.includes(M.diesel));
  connect(w,buffer.id,receiver.id,'liquid',[M.diesel]);
  const start=advancePlaybackSlice(w,MONTH_SECONDS,4);
  assert.equal(start.exactSeconds,4);
  let repeats=0,calls=0;
  while(w.time<MONTH_SECONDS+100 && calls++<2000){
    const part=advancePlaybackSlice(w,MONTH_SECONDS+100-w.time,4,true);
    assert.ok(part.seconds>0 && part.exactSeconds<=4);
    repeats+=part.projectedSeconds;
  }
  assert.equal(w.time,MONTH_SECONDS+100);
  assert.ok(repeats>MONTH_SECONDS*.98);
  const closed=periodReport(w,'month',0),current=periodReport(w,'month',1);
  assert.equal(closed.partial,false);
  assert.ok(current.balance.sold>0);
  assert.ok(Math.abs(closed.balance.sold+current.balance.sold-w.sold)<1e-6);
  assert.ok(Math.abs(totals(w).error)<1e-6);
});

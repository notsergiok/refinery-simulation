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

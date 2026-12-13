import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchPolicy} from './dispatch-study.mjs';

test('documented zero imports and direct LPG use are distinct from unknown supply',()=>{
  for(const ref of [{gas:null},{},{gas:30,fuelLpg:0}])
    assert.deepEqual(dispatchPolicy(ref),{mode:'gas',pools:true});
  for(const ref of [{gas:0},{gas:5,fuelLpg:2}])
    assert.deepEqual(dispatchPolicy(ref),{mode:'own',pools:true});
});

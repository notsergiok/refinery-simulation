import test from 'node:test';
import assert from 'node:assert/strict';
import {GROUP_TYPES} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {CARD_STREAM_PATHS} from './process-heavy-stages.mjs';
import {HEAVY_RECIPES} from './process-recipes-heavy.mjs';

const links=id=>GROUP_TYPES['card:'+id].links;
function actualPath(id,material) {
  return links(id).filter(e=>e.materials?.includes(M[material])).map(e=>[e.from,e.to]);
}
function pathIs(id,material,...segments) {
  assert.deepEqual(actualPath(id,material),segments,id+' '+material);
}

test('every heavy-process balance entry has an explicit physical path and schematic duties carry no mass',()=>{
  for(const [id,recipe] of Object.entries(HEAVY_RECIPES)) {
    const paths=CARD_STREAM_PATHS[id];
    for(const side of ['inputs','outputs'])
      assert.deepEqual(Object.keys(paths[side]).sort(),Object.keys(recipe[side]).sort(),id+' '+side);
    for(const e of links(id)) {
      if(e.schematic || e.streamType==='power') assert.equal(e.materials?.length??0,0,id+' '+e.label);
    }
  }
});

test('combustion air, hydrogen circuits and heaters bear only their own process duties',()=>{
  for(const id of ['4.01','4.02','4.03']) {
    pathIs(id,'air',['in:1','reg']);
    pathIs(id,'flueGas',['reg','out:5']);
  }
  for(const id of ['4.04','4.05']) {
    pathIs(id,'leanAmine',['in:extra:'+M.leanAmine,'a']);
    pathIs(id,'richAmine',['a','out:1']);
    pathIs(id,'water',['in:extra:'+M.water,'s']);
    pathIs(id,'sourWater',['s','out:0']);
    assert.ok(links(id).some(e=>e.streamType==='h2'&&e.schematic));
  }
  for(const id of ['5.04','5.07','5.09'])pathIs(id,'oxygen',['in:1','b']);
  pathIs('5.05','fuelGas',['in:0','a'],['a','c']);
  pathIs('5.05','flueGas',['c','d'],['d','e'],['e','out:1']);
  pathIs('6.08','steam',['in:2','r']);
  pathIs('6.08','steamCondensate',['r','out:1']);
  pathIs('6.08','reactionWater',['c','out:2']);
});

test('wet coke and chemically incompatible watery discharges remain distinct',()=>{
  const coker=HEAVY_RECIPES['4.07'];
  assert.equal(coker.outputs.wetCoke-coker.inputs.water,28);
  assert.equal(coker.inputs.steam,coker.outputs.sourWater);
  pathIs('4.07','water',['in:1','w'],['w','b']);
  pathIs('4.07','sourWater',['g','out:4']);
  pathIs('4.07','wetCoke',['d','out:5']);
  pathIs('5.04','sootSlurry',['d','out:1']);
  pathIs('5.05','saltConcentrate',['e','out:5']);
  pathIs('6.06','chlorideWastewater',['s','out:2']);
  pathIs('6.07','spentElectrolyte',['e','out:extra:'+M.spentElectrolyte]);
  pathIs('6.07','saltConcentrate',['f','out:0']);
  pathIs('6.08','spentAmine',['r','out:extra:'+M.spentAmine]);
});

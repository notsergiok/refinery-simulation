import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareDesign} from './crude-intake.mjs';
import {GROUP_TYPES} from './engine.mjs';

test('opening a site replaces legacy catalogue labels without erasing distinct crude line names',()=>{
  const world={
    groups:[{id:'a',type:'source',label:'Приём Urals и сырьевой парк'},
      {id:'b',type:'source',label:'Линия I · Urals'},{id:'c',type:'source',label:'Линия II · Eagle Ford Condensate'},
      {id:'d',type:'import:crude',label:'Поставка · Нефть Urals'}],
    nodes:[{groupId:'a',key:'inlet',label:'Трубопровод Urals · коммерческий учёт'},
      {groupId:'b',key:'inlet',label:'Линия I · Urals',assayName:'urals'},
      {groupId:'c',key:'inlet',label:'Линия II · Eagle Ford Condensate',assayName:'eagleFordCondensate'}]
  };
  prepareDesign(prepareDesign(world));
  assert.equal(world.groups[0].label,GROUP_TYPES.source.label);
  assert.equal(world.groups[3].label,GROUP_TYPES['import:crude'].label);
  assert.equal(world.nodes[0].label,GROUP_TYPES.source.units.find(n=>n.key==='inlet').label);
  assert.equal(world.nodes[1].label,'Линия I · Urals');
  assert.equal(world.groups[1].label,world.nodes[1].label);
  assert.equal(world.nodes[2].label,'Линия II · Eagle Ford Condensate');
  assert.equal(world.nodes[2].assayName,'eagleFordCondensate');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld, setGroupOnline, totals, step} from './engine.mjs';
import {M, MATERIALS} from './scenario-data.mjs';
import {updateThermalState,thermalRange,pipeTemperature,thermalReadout,temperatureColor} from './thermal.mjs';

test('one column feeds distinct thermal streams and the cooler exports its own outlet temperature',()=>{
  const w=createWorld(), before=totals(w);
  const g=w.groups.find(g=>g.type==='avt');
  const get=key=>w.nodes.find(n=>n.groupId===g.id && n.key===key);
  const line=(from,to)=>w.edges.find(e=>e.from===get(from).id && e.to===get(to).id);
  updateThermalState(w);
  assert.equal(pipeTemperature(line('tower','over')),115);
  assert.equal(pipeTemperature(line('tower','vacHeater')),335);
  assert.equal(Math.round(thermalRange(get('over')).outlet),38);
  assert.equal(thermalReadout(get('heater')),'125 → 355 °C');
  assert.deepEqual(totals(w),before);
  const hot=line('heater','tower');
  setGroupOnline(w,g.id,false);step(w,4);updateThermalState(w);
  assert.equal(Math.round(pipeTemperature(hot,1)),355);
  const restored=JSON.parse(JSON.stringify(w));
  updateThermalState(restored);
  assert.equal(Math.round(pipeTemperature(restored.edges.find(e=>e.id===hot.id),1)),355);
  assert.notEqual(temperatureColor(20),temperatureColor(355));
});

test('thermal view mixes actual inbound flows, leaves empty transport cells uncoloured',()=>{
  const stock=()=>Array(MATERIALS.length).fill(0);
  const endpoint=(id,type,key)=>({id,type,key,equipmentType:'pump',process:'transfer',stock:stock(),outputs:[M.naphtha],rate:1});
  const a=endpoint('A','avt','over'),b=endpoint('B','gasoline','heater'),c=endpoint('C','custom','mix');
  const feed=(from,rate)=>{const cell=stock();cell[M.naphtha]=1;return {from,to:'C',cells:[stock(),cell],flow:[0,rate],materials:[M.naphtha]};};
  const w={nodes:[c,b,a],groups:[],edges:[feed('A',1),feed('B',3)]};
  updateThermalState(w);
  assert.equal(thermalRange(c).inlet,(38+290*3)/4);
  assert.equal(pipeTemperature(w.edges[0],0),null);
  assert.equal(pipeTemperature(w.edges[0],1),38);
});

test('a process card without an outlet temperature keeps its known feed reading and leaves its product uncoloured',()=>{
  const stock=MATERIALS.map((_,i)=>i===M.naphtha?1:0);
  const node=(id,type,key,equipmentType)=>({id,type,key,equipmentType,process:'transfer',stock,outputs:[M.naphtha],rate:1});
  const source=node('A','avt','over','cooler'),unit=node('B','card:2.01','r','reactor'),down=node('C','custom','pump','pump');
  const line=(from,to)=>({from,to,cells:[stock],materials:[M.naphtha],flow:[1]});
  const w={nodes:[source,unit,down],groups:[],edges:[line('A','B'),line('B','C')]};
  updateThermalState(w);
  assert.equal(thermalRange(unit).inlet,38);
  assert.equal(thermalRange(unit).outlet,null);
  assert.equal(pipeTemperature(w.edges[1]),null);
  assert.equal(thermalRange(down).inlet,null);
});

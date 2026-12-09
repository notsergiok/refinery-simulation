import test from 'node:test';
import assert from 'node:assert/strict';
import {boundaryOptions,processBoundaries} from './process-boundaries.mjs';
import {PROCESS_MODELS} from './process-catalog.mjs';
import {M,MATERIAL_PHASES,PRICES} from './scenario-data.mjs';
import {createEmptyWorld,buildGroup,connect,connectionOptions,step,totals} from './engine.mjs';

const options=(mode,material)=>boundaryOptions[mode].find(o=>o.material===material);

test('all required raw materials have procurement, all outputs have grade-specific sale or disposal',()=>{
  const inputs=new Set(Object.values(PROCESS_MODELS).flatMap(m=>m.inputs.map(([i])=>i)));
  const products=new Set(Object.values(PROCESS_MODELS).flatMap(m=>m.outputs.map(([i])=>i)));
  for(const i of inputs)assert.ok(options('import',i));
  for(const i of products)assert.ok(options('dispatch',i));
  for(const mode of ['import','dispatch'])for(const o of boundaryOptions[mode]){
    const spec=processBoundaries[o.type],counter=spec.units.find(n=>n.key==='account');
    assert.deepEqual(counter[mode==='import'?'outputs':'inputs'],[o.material]);
    assert.equal(o.cost,spec.cost);
    if(mode==='import'&&PRICES[o.material]>0)assert.ok(o.unitPrice>PRICES[o.material]);
    else if(counter.process==='sink')assert.equal(o.unitPrice,0);
  }
  assert.equal(processBoundaries['dispatch:propane'].links[0].kind,'liquid');
  assert.equal(processBoundaries['dispatch:propane'].units[0].equipmentType,'sphere');
  assert.equal(processBoundaries['dispatch:bitumen'].units[0].equipmentType,'heatedTank');
  assert.equal(processBoundaries['dispatch:coal'].links[0].kind,'solid');
  assert.match(options('dispatch',M.capturedCO2).infrastructure,/хранение/);
});

test('isolated import and dispatch meters record the selected commodity at its own delivered and sale prices',()=>{
  const world=createEmptyWorld();world.cash=1e9;
  const group=(type,x)=>buildGroup(world,type,x,0);
  const buffer=g=>world.nodes.find(n=>n.groupId===g.id && n.key==='buffer');
  const supply=buffer(group('import:ethanol',0)), terminal=buffer(group('dispatch:ethanol',500));
  const incompatible=buffer(group('dispatch:bitumen',1000));
  const material=M.ethanol;
  assert.deepEqual(connectionOptions(world,supply.id,incompatible.id,'all'),[]);
  connect(world,supply.id,terminal.id,MATERIAL_PHASES[material],[material]);
  step(world,450);
  assert.ok(world.soldByMaterial[material]>0);
  assert.equal(world.inputByMaterial[M.crude],0);
  assert.ok(Math.abs(world.purchases-world.inputByMaterial[material]*options('import',material).unitPrice)<1e-5);
  assert.ok(Math.abs(world.revenue-world.soldByMaterial[material]*PRICES[material])<1e-5);
  assert.ok(Math.abs(totals(world).error)<1e-7);
});

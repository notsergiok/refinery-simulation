import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWorld,createEmptyWorld,buildGroup,step,totals} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {processById} from './process-catalog.mjs';
import {processUses} from './process-uses.mjs';
import {applyProcessRoutes} from './process-routing.mjs';

const keyById=new Map(Object.entries(M).map(([name,id])=>[id,name]));

test('the construction inspector finds downstream users by actual product grade, including co-feeds',()=>{
  const types=(id,origin)=>processUses(id,origin).map(c=>c.type);
  assert.ok(types(M.cokerHeavy,'coker').includes('card:2.07:cokerGasOil'));
  assert.ok(types(M.richGas,'gasoline').includes('utility'));
  assert.ok(types(M.sweetNaphtha,'card:2.01').includes('card:1.04'));
  assert.ok(types(M.heavyNaphtha,'card:1.04').includes('card:3.01'));
  assert.ok(types(M.lightNaphtha,'card:1.04').includes('card:3.03'));
  assert.ok(!types(M.sweetNaphtha,'card:2.01').includes('card:2.02'));
  assert.ok(processUses(M.hydrogen).some(c=>c.type==='card:2.01' && c.role==='Компонент подачи'));
});

test('one site-wide command can feed a new secondary process from VGO already going to rail',()=>{
  const w=createWorld();
  w.cash=1e9;
  const before=totals(w);
  const model=processById('4.05'),unit=buildGroup(w,'card:4.05',7000,0);
  let bay=0;
  for(const [id] of model.inputs)if(id!==M.vgo)buildGroup(w,'import:'+keyById.get(id),7000+530*bay++,-1200);
  bay=0;
  for(const [id] of model.outputs)buildGroup(w,'dispatch:'+keyById.get(id),7000+500*bay++,1450);
  const get=id=>w.nodes.find(n=>n.id===id);
  const originalSales=w.edges.filter(edge=>get(edge.to)?.process==='sale' && edge.materials.includes(M.vgo));
  assert.ok(originalSales.length);
  const cash=w.cash,first=applyProcessRoutes(w,null);
  assert.equal(first.status,'ready');
  assert.equal(cash-w.cash,first.cost);
  assert.ok(first.added.some(e=>get(e.to).groupId===unit.id && e.materials.includes(M.vgo)));
  const count=w.edges.length,after=w.cash;
  const again=applyProcessRoutes(w,null);
  assert.equal(again.added.length,0);
  assert.equal(w.edges.length,count);assert.equal(w.cash,after);
  step(w,4200);
  const prior=w.soldByMaterial.slice();
  step(w,1200);
  assert.ok(w.nodes.some(n=>n.groupId===unit.id && n.processedTonnes>1),'secondary treatment never received its co-feeds');
  // Measure late production, after all receipts and initial pipe hold-up have
  // traversed the site. A startup slug is insufficient to feed a second unit.
  assert.ok((w.soldByMaterial[M.fccFeed]-prior[M.fccFeed])*3>25,'a sustained stream of upgraded feed must reach the terminal');
  const vgoHourly=(w.soldByMaterial[M.vgo]-prior[M.vgo])*3;
  assert.ok(vgoHourly>5 && vgoHourly<145,'a part of former VGO sales must reach the process while the terminal retains its outlet');
  assert.ok(originalSales.every(e=>w.edges.includes(e)),'existing terminal lines were removed');
  assert.ok(Math.abs(totals(w).error-before.error)<1e-6);
});

test('site-wide matching cannot turn a raw material purchase into an automatic sale of that same material',()=>{
  const w=createEmptyWorld();
  buildGroup(w,'import:vgo',0,0);
  buildGroup(w,'dispatch:vgo',600,0);
  assert.equal(applyProcessRoutes(w,null).added.length,0);
});

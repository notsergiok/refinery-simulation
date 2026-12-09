import test from 'node:test';
import assert from 'node:assert/strict';
import { processes, materials } from './catalog.mjs';
import { symbolicReachability } from './symbolic.mjs';
import { traceReachability } from './audit.mjs';
import { DEFAULT_IMPORTS, ALTERNATIVE_IMPORTS } from './boundaries.mjs';

test('Точные счётчики совпадают с независимым явным перебором', () => {
  const sub = Object.fromEntries(['1.01','1.02','1.03','2.04','2.12','4.04','1.07','4.06','4.07','5.04']
    .map(id=>['card:'+id,processes['card:'+id]]));
  const keys = Object.keys(sub), calc = symbolicReachability(sub,materials,DEFAULT_IMPORTS);
  const counts = Object.fromEntries(keys.map(id=>[id,0])), productCounts = {};
  for(let mask=0;mask<2**keys.length;mask++) {
    const installed=keys.filter((_,i)=>mask & (1<<i));
    const direct = traceReachability(sub,DEFAULT_IMPORTS,installed);
    assert.deepEqual(calc.evaluate(installed).processes,direct.reachableProcesses);
    for(const id of direct.reachableProcesses) counts[id]++;
    for(const key of direct.reachableMaterials) productCounts[key]=(productCounts[key]??0)+1;
  }
  for(const id of keys) assert.equal(calc.processCounts[id],String(counts[id]));
  for(const m of Object.keys(materials)) assert.equal(calc.materialCounts[m],String(productCounts[m]??0));
});
test('В полном каталоге оба набора импортов совпадают с прямым расчётом отдельных конфигураций', () => {
  const ids = Object.keys(processes);
  let seed = 314159;
  const random = () => {seed = (Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  for (const supplied of [DEFAULT_IMPORTS,ALTERNATIVE_IMPORTS]) {
    const calc = symbolicReachability(processes,materials,supplied);
    assert.equal(calc.configurations,(1n<<BigInt(ids.length)).toString());
    for (let i=0;i<100;i++) {
      const selection = ids.filter(()=>random() < i/99);
      const direct = traceReachability(processes,supplied,selection);
      assert.deepEqual(calc.evaluate(selection),{processes:direct.reachableProcesses,materials:direct.reachableMaterials});
    }
  }
});

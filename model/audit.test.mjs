import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditNetwork, buildMaterialIndex, enumerateConfigurations, renderRouteReport, traceReachability
} from './audit.mjs';
import {DEFAULT_IMPORTS, ALTERNATIVE_IMPORTS} from './boundaries.mjs';

const grades = (...keys) => Object.fromEntries(keys.map(id => [id, {id, label: id}]));
const unit = (inputs, outputs) => ({inputs, outputs, label:'Тестовая установка'});

test('relations include every shared grade separately, both directions, and self-recycles', () => {
  const processes = {
    A:unit({return:1}, {x:.7,y:.3}), B:unit({y:.4,x:.6},{return:1}), C:unit({x:1},{x:1})
  };
  const report = auditNetwork(processes, grades('return','x','y','unused'), ['return']);
  assert.equal(report.totalPairs, 9);
  assert.equal(report.matchedPairs, 5);
  assert.equal(report.routes.length, 6);
  assert.deepEqual(report.routes.filter(route => route.from === 'A' && route.to === 'B').map(r => r.material), ['x','y']);
  assert.ok(report.routes.some(route => route.from === 'C' && route.to === 'C'));
  assert.deepEqual(report.unusedMaterials, ['unused']);
  assert.deepEqual(report.byMaterial.x.producers, ['A','C']);
});

test('all feeds must precede production and intermediate outputs can feed later stages', () => {
  const processes = { blend:unit({light:.2,heavy:.8},{fuel:1}), split:unit({crude:1},{light:.2,heavy:.8}) };
  const partial = traceReachability(processes, {light:4,crude:0});
  assert.deepEqual(partial.blocked.find(row => row.id === 'blend').missing, ['heavy']);
  const enabled = traceReachability(processes, ['crude']);
  assert.equal(enabled.processLevels.split, 1);
  assert.equal(enabled.processLevels.blend, 2);
  assert.equal(enabled.materialLevels.fuel, 2);
  assert.deepEqual(traceReachability(processes, ['crude'], []).reachableMaterials, ['crude']);
  assert.throws(() => traceReachability(processes, ['crude'], ['absent']), /Unknown process/);
});

test('an unprimed cycle stays blocked and an outside co-feed cannot be synthesized from the loop', () => {
  const processes = {
    first:unit({loop:1,external:1},{recycle:1,product:1}), second:unit({recycle:1},{loop:1})
  };
  const m = grades('loop','external','recycle','product');
  const absent = auditNetwork(processes,m,[]);
  assert.deepEqual(absent.unsourcedInputs, ['external']);
  assert.deepEqual(absent.terminalMaterials, ['product']);
  assert.deepEqual(absent.blockedCycles, [{
    materials:['loop','recycle'], processes:['first','second'], missingOutside:['external'], singleStarters:[]
  }]);
  assert.deepEqual(auditNetwork(processes,m,['external']).blockedCycles[0].singleStarters,['loop','recycle']);
  const primed = auditNetwork(processes,m,['loop','external']);
  assert.deepEqual(primed.blockedCycles, []);
  assert.equal(primed.reachability.materialLevels.product, 1);
  assert.deepEqual(primed.sensitivity.withoutProcesses.first.processes, ['second']);
});

test('exhaustive alternative configurations agree with their explicit boolean formula', () => {
  const processes = {
    left:unit({feed:1},{intermediate:1}), right:unit({alternative:1},{intermediate:1}),
    finish:unit({intermediate:1,hydrogen:.1},{product:1.1}), unused:unit({noise:1},{other:1})
  };
  const available = ['feed','alternative','hydrogen'];
  const experiment = enumerateConfigurations(processes,Object.keys(processes),available,'product');
  assert.equal(experiment.total,16);
  assert.equal(experiment.successes,6);
  assert.deepEqual(experiment.minimal, [['finish','left'], ['finish','right']]);
  for (const row of experiment.cases) {
    assert.equal(row.reachable, row.installed.includes('finish') &&
      (row.installed.includes('left') || row.installed.includes('right')));
  }
  assert.equal(enumerateConfigurations(processes,Object.keys(processes),['feed','alternative'],'product').successes,0);
  assert.deepEqual(enumerateConfigurations(processes,[],['product'],'product').minimal,[[]]);
});

test('the public audit rejects unknown boundary grades, negative flows and missing recipe grades', () => {
  const processes = {a:unit({source:1},{sink:1})}, m = grades('source','sink');
  assert.throws(() => auditNetwork(processes,m,{source:-10}));
  assert.throws(() => auditNetwork(processes,m,['other']), /Unknown external/);
  assert.throws(() => auditNetwork(processes,m), /explicitly/);
  assert.throws(() => buildMaterialIndex({a:unit({absent:1},{sink:1})},m), /Unknown material/);
  assert.throws(() => buildMaterialIndex({a:unit({source:0},{sink:1})},m), /Invalid coefficient/);
  assert.throws(() => buildMaterialIndex({a:unit({},{sink:1})},m), /Empty process material table/);
});

test('production catalogue is fully indexed and two reforming routes satisfy the exact six-variant truth table', async () => {
  const {processes, materials} = await import('./catalog.mjs');
  const audit = auditNetwork(processes, materials, DEFAULT_IMPORTS);
  const extended = auditNetwork(processes, materials, ALTERNATIVE_IMPORTS);
  const ids = Object.keys(processes);
  assert.equal(audit.totalPairs, ids.length ** 2);
  assert.equal(audit.reachability.reachableProcesses.length + audit.reachability.blocked.length, ids.length);
  assert.deepEqual(audit.coldStart.reachableProcesses, []);
  assert.ok(audit.coldStart.cycles.length > 0);
  const routeCount = Object.values(audit.byMaterial).reduce((count, row) => count + row.producers.length * row.consumers.length, 0);
  assert.equal(routeCount, audit.routes.length);
  assert.equal(new Set(audit.routes.map(row => JSON.stringify([row.from,row.to,row.material]))).size, routeCount);
  assert.ok(extended.reachability.reachableProcesses.length > audit.reachability.reachableProcesses.length);
  assert.ok(audit.reachability.reachableProcesses.every(id => extended.reachability.reachableProcesses.includes(id)));
  assert.equal(audit.experiments.length, 3);
  assert.deepEqual(audit.experiments.map(e => [e.total,e.successes]), [[64,6],[64,4],[64,0]]);
  for (const e of audit.experiments) {
    for (const {installed,reachable} of e.cases) {
      const expected = e.imports.includes('hydrogen') && installed.includes('card:2.01') &&
        installed.includes('card:1.04') && installed.includes('card:3.08') &&
        (installed.includes('card:3.01') || (installed.includes('card:3.02') && e.imports.includes('air')));
      assert.equal(reachable, expected, JSON.stringify({installed,external:e.imports}));
    }
  }
  const markdown = renderRouteReport(audit, extended);
  for (const id of ids) assert.ok(markdown.includes('### ' + id + ' · '));
  assert.equal(markdown, renderRouteReport(audit, extended));
});

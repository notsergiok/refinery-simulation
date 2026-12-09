import test from 'node:test';
import assert from 'node:assert/strict';
import { numericCoverage } from './validation.mjs';
import { auditNetwork } from './audit.mjs';
import { processes,materials } from './catalog.mjs';
import { DEFAULT_IMPORTS } from './boundaries.mjs';

test('Для каждого объявленного стыка качество реального продукта принимается следующим расчётом', () => {
  const numeric=numericCoverage();
  const structural=auditNetwork(processes,materials,DEFAULT_IMPORTS);
  const modes=Object.values(processes).reduce((n,p)=>n+Object.keys(p.modes).length,0);
  assert.equal(numeric.modeRuns,modes);
  assert.equal(numeric.portRuns,structural.routes.length);
  assert.equal(numeric.dryPorts?.length??0,0);
  assert.ok(numeric.maxMassResidualTph<1e-8);
  assert.ok(numeric.maxSulfurResidualTph<1e-8);
  assert.ok(numeric.maxEnergyResidualMW<1e-8);
});

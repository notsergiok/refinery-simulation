import { test } from 'node:test';
import assert from 'node:assert/strict';
import { URALS_ASSAY, URALS_CUTS, URALS_QUALITY_REFERENCE } from './urals-assay.mjs';

test('Urals AT/VT cut yields reproduce the source 100 t TBP balance', () => {
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10);
  close(Object.values(URALS_ASSAY.tbpWtPct).reduce((a, b) => a + b), 100);
  close(URALS_CUTS.lightEnds, 0);
  close(100 * URALS_CUTS.naphtha, 19.2);
  close(100 * URALS_CUTS.distillate, 30.1);
  close(100 * (URALS_CUTS.vgo + URALS_CUTS.residue), 50.7);
  close(100 * URALS_CUTS.vgo, 28.3);
  close(100 * URALS_CUTS.residue, 22.4);
  close(Object.values(URALS_CUTS).reduce((a, b) => a + b), 1);
});

test('density carries reference temperature, sulfur carries its own sample citation', () => {
  assert.equal(URALS_ASSAY.densityAt15C_kgM3, 873.5);
  assert.equal(URALS_ASSAY.densityAt20C_kgM3, 870);
  assert.equal(URALS_QUALITY_REFERENCE.sulfurWtPct, 1.44);
  assert.notEqual(URALS_QUALITY_REFERENCE.source, URALS_ASSAY.source);
});

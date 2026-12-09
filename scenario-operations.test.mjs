import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIO_GROUPS } from './scenario-plant.mjs';
import { scenarioOperation } from './scenario-operations.mjs';

test('every recipe in the working train has an inspector mechanism separate from the mass balance', () => {
  for (const [type, block] of Object.entries(SCENARIO_GROUPS)) {
    for (const unit of block.units.filter(stage => stage.recipe)) {
      const mechanism = scenarioOperation({type, key:unit.key});
      assert.ok(typeof mechanism === 'string' && mechanism.trim(), type + '.' + unit.key);
      assert.notEqual(mechanism, unit.recipe.source);
      assert.ok(unit.recipe.inputs.length && unit.recipe.outputs.length && unit.recipe.source);
    }
  }
  assert.equal(scenarioOperation({type:'design', key:'tower'}), undefined);
  assert.match(scenarioOperation({type:'gasoline', key:'hds'}), /H₂S/);
  assert.match(scenarioOperation({type:'utility', key:'psa'}), /адсорбент/);
});

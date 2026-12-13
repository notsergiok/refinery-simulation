import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUP_TYPES, INITIAL_GROUPS, INITIAL_LINKS } from './plant.mjs';
import { M, CRUDE_TPH, OPERATING_HOURS } from './scenario-data.mjs';
import { RECIPES } from './scenario-recipes.mjs';
import { URALS_CUTS } from './urals-assay.mjs';

test('two independent Urals trains close the assay and meet the starter feed rate', () => {
  const trains = INITIAL_GROUPS.filter(([type]) => type === 'avt');
  assert.equal(trains.length, 2);
  assert.notEqual(trains[0][3], trains[1][3]);
  assert.equal(GROUP_TYPES.source.nominalRate * 3600, CRUDE_TPH);
  assert.equal(GROUP_TYPES.avt.nominalRate * 3600 * OPERATING_HOURS, 2.5e6);
  assert.equal(GROUP_TYPES.source.nominalRate, 2*GROUP_TYPES.avt.nominalRate);
  const cdu = new Map(RECIPES.cdu.outputs);
  const vdu = new Map(RECIPES.vdu.outputs);
  const bottom = cdu.get(M.atmosphericResidue);
  assert.equal(cdu.get(M.naphtha), URALS_CUTS.naphtha + URALS_CUTS.lightEnds);
  assert.equal(cdu.get(M.kerosene),.078);
  assert.equal(cdu.get(M.distillate),.223);
  assert.equal(cdu.get(M.distillate)+cdu.get(M.kerosene), URALS_CUTS.distillate);
  assert.ok(Math.abs(bottom*vdu.get(M.vgo)-URALS_CUTS.vgo) < 1e-12);
  assert.ok(Math.abs(bottom*vdu.get(M.vacuumResidue)-URALS_CUTS.residue) < 1e-12);
  for (const recipe of Object.values(RECIPES)) {
    const total = flows => flows.reduce((t,[,a]) => t+a,0);
    assert.ok(Math.abs(total(recipe.inputs)-total(recipe.outputs)) < 1e-10,recipe.source);
  }
});

test('each physical stream has a compatible outlet and all sale points use individual rail routes', () => {
  const groups = new Map(INITIAL_GROUPS.map(([type,,,key=type])=>[key,GROUP_TYPES[type]]));
  const port = (group,key) => groups.get(group).units.find(node=>node.key===key);
  const outlets = new Map();
  function record(group,source,dest,materials) {
    const routed = materials ?? source.outputs.filter(i=>dest.inputs.includes(i));
    assert.ok(routed.length, group+'.'+source.key+' to '+dest.key);
    for(const i of routed) {
      assert.ok(source.outputs.includes(i) && dest.inputs.includes(i));
      const key = group+'.'+source.key;
      if (!outlets.has(key)) outlets.set(key,new Set());
      outlets.get(key).add(i);
    }
  }
  for(const [group,spec] of groups)
    for(const e of spec.links) record(group,port(group,e.from),port(group,e.to),e.materials);
  for(const [up,source,down,dest,,materials] of INITIAL_LINKS)
    record(up,port(up,source),port(down,dest),materials);
  for(const [group,spec] of groups)
    for(const n of spec.units){
      for(const i of n.outputs) assert.ok(outlets.get(group+'.'+n.key)?.has(i),group+'.'+n.key+' material '+i);
      if(n.process==='sale'){
        assert.equal(group,'market');
        assert.equal(n.inputs.length,1);
        assert.ok(['rackLpg','rackLight','rackHot','rackSolid'].includes(n.equipmentType));
      }
    }
});

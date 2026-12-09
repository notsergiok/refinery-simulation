import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld, createEmptyWorld, buildGroup, removeGroup, addNode, connect, setLoad, removeNode, removeEdge, step, totals, TYPES, MATERIAL_PHASES, MATERIALS, setServiceDependency, serviceBlockers, effectiveGroupOnline, setGroupOnline, setNodeOnline, isNodeOnline, fillPercent, connectionCandidates, connectionOptions} from './engine.mjs';

import {M} from './scenario-data.mjs';

function close(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);
}
const mass = a => a.reduce((x, y) => x + y, 0);

test('demo refines and sells products while preserving mass and cash', () => {
  const w = createWorld();
  const cash = w.cash;
  step(w, 3600);
  const t = totals(w);
  close(t.error, 0);
  close(w.cash, cash + t.revenue - t.expenses, 1e-4);
  assert.ok(t.revenue > 0 && t.output > 0 && t.operating > 0);
  assert.ok(w.nodes.some(n => n.recipe && n.rate > 0));
  close(mass(w.inputByMaterial),w.input);
  close(mass(w.offsiteByMaterial),w.offsite);
  assert.ok(w.offsite > 0);
  for (const e of w.edges) {
    for (const c of e.cells) {
      assert.ok(mass(c) <= e.cellCapacity + 1e-10);
      assert.ok(c.every(q => q >= 0));
      for (let i=0; i<c.length; i++) {
        if (c[i] > 0) assert.ok(e.materials.includes(i));
        if (e.kind === 'gas' && MATERIAL_PHASES[i] !== 'gas') assert.equal(c[i],0);
      }
    }
  }
});

test('same simulated time at different update rates and after JSON restore', () => {
  const a = createWorld();
  const b = JSON.parse(JSON.stringify(a));
  for (let i = 0; i < 100; i++) step(a, 0.1);
  step(b, 10);
  close(a.remainder, b.remainder);
  assert.deepEqual(totals(a), totals(b));
  assert.deepEqual(a.edges, b.edges);
  assert.equal(a.time, 10);
});

test('invalid edits are atomic, and removing equipment accounts for all contents', () => {
  const w = createEmptyWorld();
  const source = addNode(w,'source',0,0), column = addNode(w,'tank',150,0), cracker = addNode(w,'cracker',250,0);
  connect(w,source.id,column.id,'liquid');
  const parallel = addNode(w,'tank',150,150);
  connect(w,source.id,parallel.id,'liquid');
  step(w,60);
  const before = JSON.stringify(w);
  for (const invalid of [
    () => connect(w, source.id, cracker.id),
    () => connect(w, source.id, column.id, 'liquid'),
    () => connect(w, column.id, column.id),
    () => connect(w, source.id, column.id, 'gas'),
    () => setLoad(w, source.id, -1), () => step(w, Infinity)
  ]) assert.throws(invalid);
  assert.equal(JSON.stringify(w), before);
  const t = totals(w);
  const attached = w.edges.filter(e => e.to === column.id || e.from === column.id);
  const removedMass = mass(column.stock) + attached.reduce((n, e) => n + mass(e.cells.map(mass)), 0);
  removeNode(w, column.id);
  close(w.recovered, removedMass);
  assert.ok(w.edges.every(e => e.from !== column.id && e.to !== column.id));
  close(totals(w).stored + removedMass, t.stored);
  step(w, 1000);
  close(totals(w).error, 0);
  assert.ok(source.stock[0] <= source.capacity);
  assert.ok(parallel.stock[0] > 0, 'remaining tank continues to receive oil');
});

test('new pipe has transport delay, and build and demolition enter the ledgers', () => {
  const w = createEmptyWorld();
  const paid = w.cash;
  const s = addNode(w, 'source', 200, 520);
  const t = addNode(w, 'tank', 296, 520);
  const e = connect(w, s.id, t.id, 'liquid');
  close(paid - w.cash, totals(w).construction);
  step(w, 4);
  assert.equal(mass(t.stock), 0);
  assert.ok(mass(e.cells[3]) > 0);
  step(w, 1);
  assert.ok(t.stock[0] > 0);
  const removed = e.cells.reduce((n, c) => n + mass(c), 0);
  removeEdge(w, e.id);
  close(w.recovered, removed);
  close(totals(w).error, 0);
});

test('zero load suspends feed, closed tanks back up and cash limits purchases', () => {
  const w = createEmptyWorld();
  const s = addNode(w,'source',0,0);
  setLoad(w, s.id, 0);
  step(w, 20);
  assert.equal(w.input, 0);
  w.cash += 1000000;
  const tank = addNode(w, 'tank', 100, 520);
  const n = addNode(w, 'source', 280, 520);
  connect(w, n.id, tank.id);
  step(w, 1200);
  close(mass(tank.stock), TYPES.tank.capacity);
  close(mass(n.stock), TYPES.source.capacity);
  close(totals(w).error, 0);
  w.cash = 0;
  const before = JSON.stringify(w);
  assert.throws(() => addNode(w, 'column', 300, 520));
  assert.equal(JSON.stringify(w), before);
});

test('motion counters follow local outflow and freeze when each cell is blocked', () => {
  const w = createEmptyWorld();
  const s = addNode(w, 'source', 200, 520);
  const t = addNode(w, 'tank', 296, 520);
  const e = connect(w, s.id, t.id, 'liquid');
  step(w, 1);
  assert.deepEqual(e.flow, [0, 0, 0, 0]);
  step(w, 1);
  close(e.flow[0], TYPES.source.rate);
  close(e.travel[0], 1);
  assert.deepEqual(e.travelRate, [1, 0, 0, 0]);
  // Fill the destination and pipe so no cell can transfer a parcel.
  t.stock[0] = TYPES.tank.capacity;
  for (const cell of e.cells) cell[0] = e.cellCapacity;
  const previous = [...e.travel];
  const srcTravel = s.travel;
  setLoad(w, s.id, 0);
  step(w, 10);
  assert.deepEqual(e.flow, [0, 0, 0, 0]);
  assert.deepEqual(e.travel, previous);
  assert.equal(s.travel, srcTravel);
  assert.equal(s.travelRate, 0);
  const restored = JSON.parse(JSON.stringify(w));
  for (const pipe of restored.edges) {
    delete pipe.travel;
    delete pipe.travelRate;
    delete pipe.flow;
  }
  for (const station of restored.nodes) delete station.travel;
  step(restored, 1);
  assert.ok(restored.edges.every(pipe => pipe.travel.every(Number.isFinite)));
  assert.ok(restored.nodes.every(station => Number.isFinite(station.travel)));
});

test('two parallel atmospheric trains share the 5 Mt/y nameplate basis', () => {
  const w = createWorld();
  const towers = w.nodes.filter(n => n.recipe?.distillation);
  assert.equal(towers.length, 2);
  assert.equal(w.distilledTonnes, 0);
  for (const n of towers) close(n.nominalRate * 3600,312.5);
  step(w,60);
  for (const n of towers) close(n.rate * 3600,312.5,0.5);
  close(w.inputByMaterial[M.crude] * 60,625,0.5);
  close(w.distilledTonnes * 60,625,1);
});

test('isolated 100 t batches reproduce all grouped mass yields in R01 and R11', () => {
  for (const [type, feed, expected] of [
    ['column', 0, [0, 0.1, 15.35, 44.86, 38.79, 0, 0.9]],
    ['cracker', 4, [0, 2.5, 5.9, 13.5, 0, 78.1, 0]]
  ]) {
    const w = createEmptyWorld();
    w.cash = 1e8;
    for (const n of [...w.nodes]) removeNode(w, n.id);
    // Four independent batches keep each vessel within its physical hold-up.
    const accumulated = MATERIALS.map(() => 0);
    for (let i = 0; i < 4; i++) {
      const vessel = addNode(w, type, 0, 0);
      vessel.stock[feed] = 25;
      w.input += 25;
      step(w, 1000);
      vessel.stock.forEach((v, j) => accumulated[j] += v);
      removeNode(w, vessel.id);
    }
    accumulated.forEach((v, j) => close(v, expected[j] ?? 0));
    close(w.distilledTonnes, type === 'column' ? 100 : 0);
    close(totals(w).error, 0);
  }
});

test('primary, conversion and treating units supply segregated finished products to the rail park', () => {
  const w = createWorld();
  step(w,300);
  const worked = w.nodes.filter(n => n.recipe && n.processedTonnes > 0);
  const made = new Set(worked.flatMap(n => n.recipe.outputs.map(([i]) => i)));
  for (const i of [M.desalted,M.vgo,M.vacuumResidue,M.coke,M.sweetNaphtha,M.lightNaphtha,
    M.isomerate,M.reformate,M.hydrogen,M.gasoline,M.sweetDiesel,M.diesel]) {
    assert.ok(made.has(i), 'required production: ' + MATERIALS[i]);
  }
  for (const i of [M.diesel,M.gasoline,M.coke,M.vgo,M.cokerHeavy,M.lpg])
    assert.ok(w.soldByMaterial[i] > 0, 'rail sales: ' + MATERIALS[i]);
  for (const i of [M.fuelGas,M.brine,M.loss,M.acidGas])
    assert.ok(w.offsiteByMaterial[i] > 0, 'offsite consumption: ' + MATERIALS[i]);
  close(mass(w.soldByMaterial),w.sold);
  close(totals(w).error,0);
});

test('isolation blocks inbound, outbound and pipe motion, preserves stock, and restores prior unit states', () => {
  const w = createWorld();
  const tower = w.nodes.find(n => n.recipe?.distillation);
  const group = w.groups.find(g => g.id === tower.groupId);
  const nodes = w.nodes.filter(n => n.groupId === group.id);
  const ids = new Set(nodes.map(n => n.id));
  const affected = w.edges.filter(e => ids.has(e.from) || ids.has(e.to));
  setNodeOnline(w,tower.id,false);
  setGroupOnline(w,group.id,false);
  const stock = structuredClone(nodes.map(n => n.stock));
  const cells = structuredClone(affected.map(e => e.cells));
  const other = w.nodes.find(n => n.recipe?.distillation && n !== tower);
  step(w,90);
  assert.deepEqual(nodes.map(n => n.stock), stock);
  assert.deepEqual(affected.map(e => e.cells),cells);
  assert.ok(nodes.every(n => n.rate === 0 && !isNodeOnline(w,n)));
  assert.ok(other.rate > 0);
  const restored = JSON.parse(JSON.stringify(w));
  setGroupOnline(restored,group.id,true);
  assert.equal(isNodeOnline(restored,tower.id),false);
  setNodeOnline(restored,tower.id,true);
  step(restored,120);
  assert.ok(restored.nodes.find(n => n.id === tower.id).rate > 0);
  close(totals(restored).error,0);
});

test('typed line candidates match connect, carry only the selected product, and preserve stock on invalid edits', () => {
  const w = createEmptyWorld();
  const a = addNode(w,'tank',0,0), b = addNode(w,'tank',96,0);
  assert.ok(connectionCandidates(w,a.id,'gas').some(c => c.nodeId === b.id && c.materials.includes(M.hydrogen)));
  assert.ok(!connectionOptions(w,a.id,b.id,'all').includes(M.coke));
  assert.deepEqual(connectionOptions(w,a.id,b.id,'solid'),MATERIAL_PHASES.flatMap((p,i)=>p==='solid'?[i]:[]));
  const e = connect(w,a.id,b.id,'liquid',[M.gasoline]);
  assert.ok(!connectionOptions(w,a.id,b.id,'liquid').includes(M.gasoline));
  assert.ok(connectionOptions(w,a.id,b.id,'liquid').includes(M.diesel));
  const before = JSON.stringify(w);
  assert.throws(() => connect(w,a.id,b.id,'gas',[M.diesel]));
  assert.equal(JSON.stringify(w),before);
  a.stock[M.gasoline] = 4;
  a.stock[M.diesel] = 4;
  w.initial = 8;
  step(w,12);
  assert.equal(a.stock[M.diesel],4);
  assert.ok(b.stock[M.gasoline] > 0 && e.cells.every(c => c[M.diesel] === 0));
  close(fillPercent(b),mass(b.stock)/b.capacity*100);
  close(totals(w).error,0);
});

test('construction rejects overlapping or unaffordable blocks without partial edits', () => {
  const w = createEmptyWorld();
  const g = buildGroup(w, 'source', 0, 0);
  let snapshot = JSON.stringify(w);
  assert.throws(() => buildGroup(w, 'market', 50, 0));
  assert.equal(JSON.stringify(w), snapshot);
  w.cash = 0;
  snapshot = JSON.stringify(w);
  assert.throws(() => buildGroup(w, 'market', 1000, 0));
  assert.equal(JSON.stringify(w), snapshot);
  const before = totals(w);
  removeGroup(w,g.id);
  assert.equal(w.nodes.length + w.edges.length + w.groups.length, 0);
  close(totals(w).error, before.error);
});

test('group demolition transfers on-site and connected pipe contents to off-site account', () => {
  const w = createWorld();
  const group = w.groups.find(g => w.nodes.some(n => n.groupId === g.id && n.process === 'sale'));
  const ids = new Set(w.nodes.filter(n => n.groupId === group.id).map(n => n.id));
  const before = totals(w);
  const nodes = w.nodes.filter(n => ids.has(n.id));
  const edges = w.edges.filter(e => ids.has(e.from) || ids.has(e.to));
  const removed = nodes.reduce((t,n) => t+mass(n.stock),0)
    + edges.reduce((t,e) => t+mass(e.cells.map(mass)),0);
  removeGroup(w, group.id);
  assert.ok(w.edges.every(e => !ids.has(e.from) && !ids.has(e.to)));
  close(w.recovered, removed);
  close(before.stored - totals(w).stored, removed);
  step(w,100);
  close(totals(w).error, 0);
});

test('coke chambers alternate feed, retention and solids discharge without dropping inventory', () => {
  const w = createWorld();
  const chambers = w.nodes.filter(n => n.drumSlot != null);
  assert.equal(chambers.length,2);
  const seen = chambers.map(() => new Set());
  let held = false, delivered = false;
  for (let t=0; t<360; t++) {
    step(w,1);
    assert.equal(chambers.filter(n => n.drumPhase === 'fill').length,1);
    for (const [k,n] of chambers.entries()) {
      seen[k].add(n.drumPhase);
      const cokeLine = w.edges.find(e => e.from === n.id && e.materials.includes(M.coke));
      if (n.drumPhase === 'unload') delivered ||= cokeLine.rate > 0;
      else {
        assert.equal(cokeLine.rate,0);
        held ||= n.stock[M.coke] > 0;
      }
    }
  }
  assert.ok(held && delivered);
  assert.ok(seen.every(phases => phases.size === 3));
  const n = chambers[0];
  setNodeOnline(w,n.id,false);
  const stock = [...n.stock];
  step(w,180);
  assert.deepEqual(n.stock,stock);
  setNodeOnline(w,n.id,true);
  step(w,360);
  assert.ok(w.soldByMaterial[M.coke] > 0);
  close(totals(w).error,0);
});

test('blend stops when one ingredient is absent and consumes both at the recipe ratio', () => {
  const w = createEmptyWorld();
  const g = buildGroup(w,'blend',0,0);
  const mixer = w.nodes.find(n => n.groupId === g.id && n.process === 'blend');
  for (const edge of [...w.edges]) removeEdge(w,edge.id);
  const [first,second] = mixer.recipe.inputs;
  mixer.stock[first[0]] = first[1];
  w.initial += first[1];
  step(w,20);
  assert.equal(mixer.rate,0);
  assert.equal(mixer.stock[mixer.recipe.outputs[0][0]],0);
  mixer.stock[second[0]] = second[1];
  w.initial += second[1];
  step(w,30);
  const used = first[1] - mixer.stock[first[0]];
  assert.ok(used > 0);
  close(second[1] - mixer.stock[second[0]], used * second[1] / first[1]);
  close(mixer.stock[mixer.recipe.outputs[0][0]], used * mixer.recipe.outputs[0][1] / first[1]);
  close(totals(w).error,0);
});

test('player-defined service dependencies respect manual switches, survive save and are cleaned up on removal', () => {
  const w = createWorld();
  const g = w.groups.find(g => g.type === 'avt');
  const a = buildGroup(w,'offsite:P07',10000,0);
  const b = buildGroup(w,'offsite:P03',14000,0);
  const nodes = w.nodes.filter(n => n.groupId === g.id);
  const initial = totals(w);
  assert.deepEqual(w.serviceDependencies,[]);
  setGroupOnline(w,a.id,false);
  assert.ok(effectiveGroupOnline(w,g));
  setServiceDependency(w,a.id,g.id,true);
  setServiceDependency(w,b.id,g.id,true);
  setServiceDependency(w,b.id,g.id,true);
  assert.equal(w.serviceDependencies.length,2);
  assert.equal(effectiveGroupOnline(w,g),false);
  assert.equal(g.online,true);
  const reserve = nodes.map(n => [...n.stock]);
  step(w,10);
  assert.deepEqual(nodes.map(n => n.stock), reserve);
  setGroupOnline(w,b.id,false);
  const saved = JSON.parse(JSON.stringify(w));
  setGroupOnline(saved,a.id,true);
  assert.deepEqual(serviceBlockers(saved,g.id).map(x => x.id),[b.id]);
  assert.ok(!isNodeOnline(saved,nodes[0].id));
  setGroupOnline(saved,g.id,false);
  removeGroup(saved,b.id);
  assert.equal(serviceBlockers(saved,g.id).length,0);
  assert.ok(!effectiveGroupOnline(saved,g.id));
  setGroupOnline(saved,g.id,true);
  step(saved,10);
  assert.ok(isNodeOnline(saved,nodes[0].id));
  assert.ok(saved.nodes.filter(n => n.groupId === g.id).some(n => n.rate > 0));
  setServiceDependency(saved,a.id,g.id,false);
  assert.equal(saved.serviceDependencies.length,0);
  assert.throws(() => setServiceDependency(saved,g.id,a.id,true));
  close(totals(saved).error, initial.error);
});

test('water follows wash demand and hydrogen make-up closes while recovered gas covers demand', () => {
  const w = createWorld();
  step(w,3600);
  close(w.inputByMaterial[M.water],31.25,1e-5);
  const external = w.nodes.find(n => n.process === 'source' && n.outputs.includes(M.hydrogen));
  const recoveredH2 = w.nodes.find(n => n.recipe?.outputs.some(([i]) => i === M.hydrogen));
  assert.equal(external.rate,0);
  assert.ok(w.offsiteByMaterial[M.hydrogen] > 0);
  setNodeOnline(w,recoveredH2.id,false);
  step(w,5400);
  assert.ok(external.rate > 0);
  assert.ok(w.inputByMaterial[M.hydrogen] > 0);
  close(totals(w).error,0,1e-6);
});

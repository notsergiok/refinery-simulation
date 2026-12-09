import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld, createEmptyWorld, buildGroup, removeGroup, addNode, connect, setLoad, removeNode, removeEdge, step, totals, TYPES} from './engine.mjs';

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
  assert.ok(w.nodes.find(n => n.type === 'cracker').rate > 0);
  for (const e of w.edges) {
    for (const c of e.cells) {
      assert.ok(mass(c) <= e.cellCapacity + 1e-10);
      assert.ok(c.every(q => q >= 0));
      if (e.kind === 'gas') assert.equal(mass(c), c[1]);
      if (e.kind === 'liquid') assert.equal(c[1], 0);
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
  const w = createWorld();
  const source = w.nodes.find(n => n.process === 'source');
  const column = w.nodes.find(n => n.key === 'north');
  const cracker = w.nodes.find(n => n.process === 'visbreak');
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
  assert.ok(source.rate > 0, 'parallel receiving tank continues supplying the plant');
});

test('new pipe has transport delay, and build and demolition enter the ledgers', () => {
  const w = createWorld();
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
  const w = createWorld();
  const s = w.nodes.find(n => n.type === 'source');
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
  const w = createWorld();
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

test('6 Mt/y source preset distinguishes the design rate from operating intake', () => {
  const w = createWorld();
  const inlet = w.nodes.find(n => n.type === 'source');
  close(TYPES.column.rate * 3600, 750);
  close(inlet.setting * TYPES.source.rate * 3600, 675);
  close(TYPES.cracker.rate * 8000 * 3600 / 1e6, 1.20534375);
  assert.equal(w.distilledTonnes, 0);
  step(w, 60);
  close(w.input, 675 * 60 / 3600);
  close(w.distilledTonnes, w.input, 1e-6);
});

test('isolated 100 t batches reproduce all grouped mass yields in R01 and R11', () => {
  for (const [type, feed, expected] of [
    ['column', 0, [0, 0.1, 15.35, 44.86, 38.79, 0, 0.9]],
    ['cracker', 4, [0, 2.5, 5.9, 13.5, 0, 78.1, 0]]
  ]) {
    const w = createWorld();
    w.cash = 1e8;
    for (const n of [...w.nodes]) removeNode(w, n.id);
    // Four independent batches keep each vessel within its physical hold-up.
    const accumulated = expected.map(() => 0);
    for (let i = 0; i < 4; i++) {
      const vessel = addNode(w, type, 0, 0);
      vessel.stock[feed] = 25;
      w.input += 25;
      step(w, 1000);
      vessel.stock.forEach((v, j) => accumulated[j] += v);
      removeNode(w, vessel.id);
    }
    accumulated.forEach((v, j) => close(v, expected[j]));
    close(w.distilledTonnes, type === 'column' ? 100 : 0);
    close(totals(w).error, 0);
  }
});

test('all calibrated processing runs in the detailed apparatus graph and ships segregated grades', () => {
  const w = createWorld();
  assert.equal(w.groups.length, 5);
  for (const group of w.groups) {
    const apparatus = w.nodes.filter(n => n.groupId === group.id);
    assert.ok(apparatus.length >= 4);
    assert.ok(apparatus.every(n => n.equipmentType && n.label));
    assert.ok(apparatus.some(n => mass(n.stock) > 0));
  }
  step(w, 500);
  assert.ok(w.distilledTonnes > 0 && w.sold > 0);
  assert.equal(w.soldByMaterial[0], 0);
  assert.ok(w.soldByMaterial.slice(1).every(t => t > 0));
  close(mass(w.soldByMaterial), w.sold);
  const dock = w.nodes.filter(n => n.process === 'sale');
  assert.equal(dock.length, 6);
  assert.ok(dock.every(n => n.soldTonnes > 0 && n.inputs.length === 1));
  assert.ok(w.nodes.filter(n => n.type === 'tank').every(n => n.inputs.length === 1));
  const lightTank = w.nodes.find(n => n.type === 'tank' && n.key === 'nap');
  const lpgRack = dock.find(n => n.key === 'lpg');
  assert.throws(() => connect(w, lightTank.id, lpgRack.id));
  const hotRack = dock.find(n => n.key === 'heavy');
  assert.throws(() => connect(w, lightTank.id, hotRack.id));
  assert.notEqual(hotRack.equipmentType, lpgRack.equipmentType);
  close(totals(w).error, 0);
});

test('returning reflux and quench are live streams and never re-converted as fresh feed', () => {
  const w = createWorld();
  const ret = w.nodes.filter(n => n.key === 'reflux' || n.key === 'recycle');
  assert.equal(ret.length, 2);
  for (const pump of ret) {
    assert.ok(pump.rate > 0);
    const line = w.edges.find(e => e.from === pump.id);
    assert.ok(line.rate > 0 && line.cells.every(c => c[pump.inputs[0]] > 0));
  }
  step(w, 200);
  close(w.distilledTonnes, w.input, 1e-5);
  assert.ok(w.soldByMaterial[2] > 0 && w.soldByMaterial[3] > 0);
  close(totals(w).error, 0);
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
  const group = w.groups.find(g => g.type === 'tank');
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

import test from 'node:test';
import assert from 'node:assert/strict';
import { cards, offsites, offsiteById } from './catalog.mjs';
import { designGroupSpec, insertBlueprint, isBlueprintType } from './blueprint.mjs';

test('each engineering card places all named apparatus and documented streams inside its boundary', () => {
  for (const card of cards) {
    const world = { groups: [], nodes: [], edges: [], nextId: 1, cash: 0 };
    const group = insertBlueprint(world, card.id, 530, -200);
    assert.equal(group.label, card.name);
    assert.equal(world.cash, 0);
    const spec = designGroupSpec(card.id);
    assert.equal(spec.links.length, card.streams.length);
    assert.equal(world.edges.length, card.streams.length);
    assert.deepEqual(world.nodes.slice(0, card.apparatus.length).map(n => n.description),
      card.apparatus.map(a => a.info));
    const nodes = new Map(world.nodes.map(n => [n.id, n]));
    for (const n of world.nodes) {
      assert.equal(n.groupId, group.id);
      assert.ok(Math.abs(n.x - group.x) < group.width / 2 && Math.abs(n.y - group.y) < group.height / 2);
    }
    world.edges.forEach((edge, i) => {
      const expected = card.streams[i];
      const origin = nodes.get(edge.from), destination = nodes.get(edge.to);
      assert.equal(edge.label, expected.name);
      assert.equal(edge.schematic, true);
      if (expected.a === '+') assert.equal(origin.equipmentType, 'inlet');
      else assert.equal(origin.apparatusId, expected.a);
      if (expected.b === '-') assert.equal(destination.equipmentType, 'outlet');
      else assert.equal(destination.apparatusId, expected.b);
    });
  }
});

test('placing an invalid card or non-finite position leaves the world untouched', () => {
  const world = { groups: [], nodes: [], edges: [], nextId: 1, cash: 0 };
  const initial = structuredClone(world);
  assert.throws(() => insertBlueprint(world, 'unknown', 0, 0));
  assert.throws(() => insertBlueprint(world, '1.03', 0, NaN));
  assert.deepEqual(world, initial);
});

test('all placed diagrams survive a save and have no effect on a running plant ledger', async () => {
  const { buildGroup, createWorld, removeGroup, step, totals } = await import('./engine.mjs');
  const controls = createWorld();
  const expanded = structuredClone(controls);
  const added = cards.map((card, i) => buildGroup(expanded, 'card:' + card.id, 100000 + i * 3000, 0).id);
  const restored = JSON.parse(JSON.stringify(expanded));
  step(controls, 200);
  step(restored, 200);
  assert.deepEqual(totals(restored), totals(controls));
  assert.equal(controls.cash, restored.cash);
  for (const id of added) removeGroup(restored, id);
  assert.deepEqual(restored.nodes, controls.nodes);
  assert.deepEqual(restored.edges, controls.edges);
  assert.deepEqual(restored.groups, controls.groups);
});

test('qualitative tracer colours and motion follow source classes, budget and model time', async () => {
  const { drawReferenceApparatus, drawReferenceStream, QUALITATIVE_COLORS, streamColor } = await import('./qualitative-animation.mjs');
  const { streamLegend } = await import('./catalog.mjs');
  assert.deepEqual(Object.keys(QUALITATIVE_COLORS).sort(), Object.keys(streamLegend).sort());
  const card = cards.find(c => c.apparatus.some(a => a.visuals[0].k !== a.visuals[0].k2));
  const unit = card.apparatus.find(a => a.visuals[0].k !== a.visuals[0].k2);
  const node = { cardId: card.id, apparatusId: unit.id };
  const ctx = { beginPath(){}, closePath(){}, stroke(){}, lineTo(){}, moveTo(){},
    arc(x,y){ this.position = [x,y]; }, fill(){} };
  const a = unit.visuals[0];
  assert.equal(drawReferenceApparatus(ctx, node, 0, 1), 1);
  assert.equal(ctx.fillStyle, streamColor(a.k));
  const initial = ctx.position;
  drawReferenceApparatus(ctx, node, 0, 1);
  assert.deepEqual(ctx.position, initial);
  drawReferenceApparatus(ctx, node, 2, 1);
  assert.notDeepEqual(ctx.position, initial);
  assert.equal(ctx.fillStyle, streamColor(a.k2));
  assert.equal(drawReferenceApparatus(ctx, node, 2, 0), 0);
  assert.equal(drawReferenceApparatus(ctx, {cardId:card.id,apparatusId:'out:0'}, 2, 1), 0);
  const route = {length: 500, spans: [{length:500,end:500,x:0,y:0,ux:1,uy:0}]};
  const edge = {streamType:'h2'};
  assert.equal(drawReferenceStream(ctx, route, edge, 1, 2), 2);
  assert.equal(ctx.fillStyle, streamColor('h2'));
});

test('каждый код ОЗХ размещается по категории и сохраняет проектную доступность', async () => {
  const { buildGroup, createWorld, isNodeOnline, removeGroup, setGroupOnline, step, totals } = await import('./engine.mjs');
  const controls = createWorld();
  const expanded = structuredClone(controls);
  assert.equal(new Set(offsites.map(item => item.groupId)).size, 13);
  assert.equal(offsites.length, 114);
  for (const [index, item] of offsites.entries()) {
    const type = 'offsite:' + item.id;
    assert.ok(isBlueprintType(type));
    const spec = designGroupSpec(type);
    const group = buildGroup(expanded, type, 200000 + index * 1000, -1000);
    const member = expanded.nodes.find(n => n.groupId === group.id);
    assert.deepEqual([member.label, member.description, member.stageName], [item.name, item.service, item.group]);
    assert.equal(spec.offsiteId, group.offsiteId);
    assert.equal(member.offsiteId, item.id);
    assert.ok(group.qualitative && isNodeOnline(expanded, member));
    assert.deepEqual(member.inputs, []);
    assert.deepEqual(member.outputs, []);
    assert.equal(member.nominalRate, 0);
    assert.ok(offsiteById(member.offsiteId).equipment && offsiteById(group.offsiteId).metric);
    setGroupOnline(expanded, group.id, false);
    assert.equal(isNodeOnline(expanded, member), false);
  }
  const restored = JSON.parse(JSON.stringify(expanded));
  const placed = restored.groups.filter(group => group.qualitative && group.offsiteId);
  assert.equal(placed.length, 114);
  for (const group of placed) {
    assert.equal(group.online, false);
    setGroupOnline(restored, group.id, true);
    assert.ok(isNodeOnline(restored, restored.nodes.find(n => n.groupId === group.id)));
  }
  step(controls, 20);
  step(restored, 20);
  assert.deepEqual(totals(restored), totals(controls));
  assert.equal(restored.cash, controls.cash);
  for (const group of placed) removeGroup(restored, group.id);
  assert.deepEqual(restored.groups, controls.groups);
  assert.deepEqual(restored.nodes, controls.nodes);
  assert.deepEqual(restored.edges, controls.edges);
});

test('неизвестный код ОЗХ отклоняется до размещения', () => {
  const world = { groups: [], nodes: [], edges: [], nextId: 1 };
  assert.throws(() => insertBlueprint(world, 'offsite:Z99', 0, 0), /каталоге/);
  assert.deepEqual(world, { groups: [], nodes: [], edges: [], nextId: 1 });
  assert.equal(isBlueprintType('column'), false);
  assert.equal(designGroupSpec('card:1.02'), designGroupSpec('1.02'));
});

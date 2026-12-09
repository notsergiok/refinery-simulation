import { test } from 'node:test';
import assert from 'node:assert/strict';
import source from './docs/sources/NPZ_engineering.json' with { type: 'json' };
import { cards, offsites, cardById, searchCards, searchOffsites, streamLegend } from './catalog.mjs';

test('каждая инженерная карточка содержит все исходные стадии, оборудование и источники', () => {
  const originals = source.iterations.flatMap(iteration => iteration.cards);
  assert.equal(cards.length, 56);
  assert.deepEqual(cards.map(card => card.id), originals.map(card => card.id));
  assert.equal(cards.reduce((count, card) => count + card.stages.length, 0), 269);
  for (const original of originals) {
    const card = cardById(original.id);
    for (const field of ['feed', 'output', 'principle', 'codes', 'variants', 'utilities', 'control', 'game', 'interfaces', 'page']) {
      assert.deepEqual(card[field], original[field], `${card.id} ${field}`);
    }
    assert.deepEqual(card.stages.map(stage => [stage.name, stage.process, stage.equipment]), original.stages);
    assert.deepEqual(card.sources.map(citation => [citation.type, citation.title, citation.url, citation.scope]), original.sources);
  }
});

test('аппараты и потоки каждой учебной схемы связаны внутри своей карточки', () => {
  assert.equal(cards.reduce((count, card) => count + card.apparatus.length, 0), 371);
  assert.equal(cards.reduce((count, card) => count + card.streams.length, 0), 816);
  for (const card of cards) {
    const nodes = new Set(card.apparatus.map(item => item.id));
    assert.equal(nodes.size, card.apparatus.length);
    assert.ok(nodes.size && card.streams.length);
    for (const item of card.apparatus) assert.ok(item.name && item.type && item.info);
    for (const edge of card.streams) {
      assert.ok(edge.a === '+' || nodes.has(edge.a), card.id);
      assert.ok(edge.b === '-' || nodes.has(edge.b), card.id);
      assert.ok(edge.name && streamLegend[edge.k], card.id);
    }
  }
});

test('все ссылки карточек на ОЗХ доступны, а поиск находит оборудование и потоки', () => {
  const offsiteIds = new Set(offsites.map(item => item.id));
  assert.equal(offsiteIds.size, 114);
  for (const card of cards) {
    for (const id of card.interfaces) assert.ok(offsiteIds.has(id), `${card.id} ${id}`);
    assert.ok(searchCards(card.stages[0].equipment).includes(card));
    assert.ok(searchCards(card.apparatus[0].info).includes(card));
    assert.ok(searchCards(card.streams[0].name).includes(card));
  }
  assert.ok(searchCards('АТМОСФЕРНАЯ ПЕРЕГОНКА CDU').includes(cardById('1.02')));
  assert.ok(searchOffsites('прием учет сырья').some(item => item.id === 'P01'));
  assert.equal(searchCards('несуществующийаппарат').length, 0);
});

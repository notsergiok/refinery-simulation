import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {EXAMPLES} from './balance-examples.mjs'

test('all source balance examples retain their original streams, units and reference basis', () => {
  const read = name => JSON.parse(readFileSync(new URL('./docs/sources/'+name+'.json',import.meta.url)))
  const {balances} = read('NPZ_data')
  const ids = new Set(read('NPZ_engineering').iterations.flatMap(it => it.cards.map(c => c.id)))
  assert.equal(EXAMPLES.length,balances.length)
  for (const b of balances) {
    const e = EXAMPLES.find(example => example.id === b.id)
    assert.equal(b.unit,'t')
    assert.deepEqual(e.inputs,b.inputs)
    assert.deepEqual(e.outputs,b.outputs)
    assert.equal(e.basis,b.basis)
    assert.ok(e.cards.length && e.cards.every(id => ids.has(id)))
  }
})

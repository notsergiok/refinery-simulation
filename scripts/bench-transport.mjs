// Measure the actual finite-volume simulation of the pre-filled starter plant.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { createWorld, step, totals } from '../engine.mjs'

const ticks = 101

function measure(model) {
  for (let i = 0; i < 20; i++) model.tick()
  const samples = []
  for (let trial = 0; trial < 7; trial++) {
    const start = performance.now()
    for (let i = 0; i < ticks; i++) model.tick()
    samples.push((performance.now() - start) / ticks)
  }
  return samples.sort((a, b) => a - b)[3]
}

// Repeat the exact, pre-filled starter plant, including its material-specific
// connections. Keep setup and JSON copying outside the timed interval.
const initial = createWorld()
for (const count of [1, 10]) {
  const plants = Array.from({length: count}, () => structuredClone(initial))
  const ms = measure({ tick() { for (const world of plants) step(world, 1) } })
  const ledger = totals(plants[0])
  assert.ok(ledger.sold > 0 && Math.abs(ledger.error) < 1e-5)
  console.log({ plants: count, simulationNodes: count * initial.nodes.length,
    simulationPipes: count * initial.edges.length, simulationMsPerTick: +ms.toFixed(3),
    massErrorTonnesPerPlant: ledger.error })
}

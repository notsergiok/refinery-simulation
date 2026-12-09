// Isolate transport in parallel pipes. Every tick moves the material one section.
// Both kernels use packed typed arrays and start with the same component masses.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { createWorld, step, totals, MATERIALS } from '../engine.mjs'

const pipes = 256
const sections = 4
const components = MATERIALS.length
const ticks = 101

function particles(perSection) {
  const count = pipes * sections * perSection
  const position = new Uint8Array(count)
  const material = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    position[i] = Math.floor(i / perSection) % sections
    material[i] = (i % perSection + position[i]) % components
  }
  return {
    bytes: position.byteLength + material.byteLength,
    tick() {
      for (let i = 0; i < count; i++) position[i] = (position[i] + 1) % sections
    },
    histogram() {
      const result = new Float64Array(pipes * sections * components)
      for (let i = 0; i < count; i++) {
        const pipe = Math.floor(i / (sections * perSection))
        result[(pipe * sections + position[i]) * components + material[i]]++
      }
      return result
    },
  }
}

function sectionsModel(perSection) {
  const masses = new Float64Array(pipes * sections * components)
  let next = new Float64Array(masses.length)
  let current = masses
  for (let i = 0; i < pipes * sections; i++) {
    for (let n = 0; n < perSection; n++) current[i * components + (n + i % sections) % components]++
  }
  return {
    bytes: current.byteLength + next.byteLength,
    tick() {
      for (let p = 0; p < pipes; p++) {
        for (let s = 0; s < sections; s++) {
          const from = (p * sections + s) * components
          const to = (p * sections + (s + 1) % sections) * components
          for (let c = 0; c < components; c++) next[to + c] = current[from + c]
        }
      }
      const scratch = current
      current = next
      next = scratch
    },
    histogram: () => current,
  }
}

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

console.log(`${pipes} pipes, ${sections} sections, ${components} components. Median ms/tick and typed-array bytes.`)
for (const perSection of [4, 64, 256]) {
  const a = particles(perSection)
  const b = sectionsModel(perSection)
  const individual = measure(a)
  const grouped = measure(b)
  assert.deepEqual(a.histogram(), b.histogram())
  console.log({ particles: pipes * sections * perSection, individualMs: +individual.toFixed(4),
    groupedMs: +grouped.toFixed(4), individualBytes: a.bytes, groupedBytes: b.bytes })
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

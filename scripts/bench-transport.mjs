// Isolate transport in parallel pipes. Every tick moves the material one section.
// Both kernels use packed typed arrays and start with the same component masses.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { buildGroup, connect, createWorld, step, totals, MATERIALS } from '../engine.mjs'

import { INITIAL_GROUPS, INITIAL_LINKS } from '../plant.mjs'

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

// Exercise the actual simulation at a larger topology as a separate measurement.
const world = createWorld()
world.cash += 1e10
for (let cluster = 1; cluster <= 9; cluster++) {
  const groups = new Map()
  for (const [type, x, y] of INITIAL_GROUPS) {
    const group = buildGroup(world, type, x + (cluster % 3) * 4000, y + Math.floor(cluster / 3) * 2400)
    const apparatus = world.nodes.filter(n => n.groupId === group.id)
    groups.set(type, new Map(apparatus.map(n => [n.key, n.id])))
  }
  for (const [up, from, down, to, kind] of INITIAL_LINKS) {
    connect(world, groups.get(up).get(from), groups.get(down).get(to), kind)
  }
}
const ms = measure({ tick: () => step(world, 1) })
const ledger = totals(world)
assert.ok(ledger.sold > 0 && Math.abs(ledger.error) < 1e-5)
console.log({ simulationNodes: world.nodes.length, simulationPipes: world.edges.length,
  simulationMsPerTick: +ms.toFixed(3), massErrorTonnes: ledger.error })

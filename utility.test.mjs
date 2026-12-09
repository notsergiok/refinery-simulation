import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { utilityDemand } from './utility.mjs'

test('atmospheric unit resource model agrees with reference card 1.02', () => {
  const { cards } = JSON.parse(readFileSync(new URL('./docs/sources/NPZ_I_data.json', import.meta.url)))
  assert.match(cards['1.02'].energy, /5,8 кВт·ч, 535,9 МДж топлива, 87 кг пара и 1,2 м³ оборотной воды/)
  assert.deepEqual(utilityDemand(1000), {
    electricKWh: 5800, fuelGJ: 535.9, steamTonnes: 87, coolingM3: 1200,
  })
})

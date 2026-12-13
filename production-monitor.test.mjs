import test from 'node:test'
import assert from 'node:assert/strict'
import { beginProductionComparison, productionComparison } from './production-monitor.mjs'
import { M, MATERIALS } from './scenario-data.mjs'

test('outage comparison keeps pre-switch rates and measures later shipments across storage buffers', () => {
  const soldByMaterial = MATERIALS.map(() => 0)
  const w = {time:10, distilledTonnes:200, sold:100, soldByMaterial, nodes:[
    {process:'recipe', rate:0.1, recipe:{distillation:true, inputs:[[M.desalted,1]]}},
    {process:'sale', rate:0.025, inputs:[M.diesel]},
  ]}
  beginProductionComparison(w,'Проверка режима')
  assert.equal(productionComparison(w).rows[2].after,null)
  w.time += 60
  w.sold += 1
  w.soldByMaterial[M.diesel] += 1
  const comparison = productionComparison(structuredClone(w))
  assert.equal(comparison.rows[0].before,360)
  assert.equal(comparison.rows[0].after,0)
  assert.equal(comparison.rows[2].before,90)
  assert.equal(comparison.rows[2].delta,-30)
})

test('diesel comparison includes finished blends and preserves direct-only historic baselines',()=>{
  const w={time:0,distilledTonnes:0,sold:0,soldByMaterial:MATERIALS.map(()=>0),nodes:[
    {process:'sale',rate:1,inputs:[M.diesel]},
    {process:'sale',rate:2,inputs:[M.finishedDiesel]}
  ]}
  beginProductionComparison(w,'Проверка смесей')
  w.time=3600
  w.soldByMaterial[M.diesel]=3500
  w.soldByMaterial[M.finishedDiesel]=7200
  w.sold=10700
  const diesel=productionComparison(w).rows[2]
  assert.equal(diesel.before,10800)
  assert.equal(diesel.after,10700)
  assert.equal(diesel.delta,-100)
  delete w.productionComparison.includesFinishedDiesel
  assert.equal(productionComparison(w).rows[2].after,3500)
})

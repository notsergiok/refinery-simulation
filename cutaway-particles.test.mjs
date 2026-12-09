import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleCutaway, drawPipeParcels } from './cutaway-particles.mjs'

const node = () => ({id:'C-7', equipmentType:'reactor', process:'react', capacity:20,
  stock:[7,1,2], travel:0, travelRate:0, rate:1, recipe:{inputs:[[0,1]],outputs:[[1,.4],[2,.6]]}})
const coordinates = state => [...state.x,...state.y]

test('cutaway advects weighted catalyst-bed feed and product parcels only with model travel', () => {
  const part=node()
  const stock=part.stock.slice()
  const first=sampleCutaway(part,0,{time:0})
  assert.equal(first.mass,10)
  assert.equal(first.level,.5)
  assert.equal(first.count,36)
  assert.deepEqual(new Set(first.feed),new Set([0]))
  assert.deepEqual(new Set(first.product),new Set([1,2]))
  const old=coordinates(first)
  part.travel=1;part.travelRate=1
  const next=sampleCutaway(part,1,{time:1})
  assert.strictEqual(first.x,next.x)
  assert.notDeepEqual(coordinates(next),old)
  const paused=coordinates(next)
  assert.deepEqual(coordinates(sampleCutaway(part,1,{time:1})),paused)
  part.travel=2
  assert.deepEqual(coordinates(sampleCutaway(part,1,{time:2,offline:true})),paused)
  assert.deepEqual(part.stock,stock)
  assert.ok(coordinates(next).every(x=>x>=0 && x<=1))
})

test('inventory at a blocked tank can change without artificial movement', () => {
  const part={...node(),equipmentType:'crudeTank',stock:[0,0,0],rate:0}
  const empty=sampleCutaway(part,0,{time:5})
  assert.equal(empty.count,0)
  const position=coordinates(empty)
  part.stock=[6,0,0]
  const filled=sampleCutaway(part,0,{time:6})
  assert.equal(filled.level,.3)
  assert.equal(filled.mass,6)
  assert.deepEqual(coordinates(filled),position)
  assert.equal(filled.count,36)
})

test('pipe parcels respond to actual local displacement and empty sections have no tracers', () => {
  const route={length:100,spans:[{ux:1,uy:0,x:0,y:0,end:100,length:100}]}
  const edge={cells:[[1,0],[0,0],[.5,0],[0,0]],cellCapacity:1,travel:[0,0,0,0],travelRate:[0,0,0,0]}
  const marks=[]
  const ctx={beginPath(){},stroke(){},lineTo(){},moveTo(x,y){marks.push([x,y])}}
  for(let i=0;i<2;i++){
    drawPipeParcels(ctx,route,edge,0,12)
    assert.ok(marks.every(([x])=> x<25 || x>=48 && x<75))
  }
  const first=marks.slice(0,marks.length/2)
  assert.deepEqual(marks.slice(first.length),first)
  marks.length=0;edge.travel[0]=.5
  const count=drawPipeParcels(ctx,route,edge,0,12)
  assert.ok(count>0 && count<=12)
  assert.notDeepEqual(marks,first)
  assert.deepEqual(marks.filter(([x])=>x>48),first.filter(([x])=>x>48))
})

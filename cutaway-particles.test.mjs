import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleCutaway, samplePipePackets, drawPipeParcels } from './cutaway-particles.mjs'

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

const route={length:100,spans:[{ux:1,uy:0,x:0,y:0,end:100,length:100}]}
const line=()=>({cells:[[1,0],[0,0],[.5,0],[0,0]],cellCapacity:1,travel:[0,0,0,0],travelRate:[0,0,0,0]})
function pipeState(edge,fraction,budget,options={}){
  const points=samplePipePackets(route,edge,fraction,budget,1.8,options)
  return Array.from({length:points.count},(_,i)=>({x:points.x[i],y:points.y[i],cell:points.cell[i],material:points.material[i]}))
}

test('pipe cohorts respond to local transport and sample only the occupied sections',()=>{
  const edge=line()
  const first=pipeState(edge,0,12)
  assert.ok(first.length>1 && first.length<=12)
  assert.ok(first.every(({x,cell})=> (cell===0 || cell===2) && Math.floor(x/25)===cell))
  assert.deepEqual(pipeState(edge,0,12),first)
  edge.travel[0]=.5
  const moving=pipeState(edge,0,12)
  assert.notDeepEqual(moving,first)
  assert.deepEqual(moving.filter(p=>p.cell===2),first.filter(p=>p.cell===2))
  edge.cells.forEach(cell=>cell.fill(0))
  assert.deepEqual(pipeState(edge,0,12),[])
})

test('small overview budgets sample the full line over time and skip texture rasterization',()=>{
  const edge=line(), represented=new Set(),marks=[]
  for(let i=0;i<100;i++) {
    edge.travel[0]+=.17
    const count=drawPipeParcels({fillRect(...box){marks.push(box)}},route,edge,1,1,1.4,{overview:true})
    assert.equal(count,1)
    represented.add(pipeState(edge,1,1)[0].cell)
  }
  assert.deepEqual([...represented].sort(),[0,2])
  assert.equal(marks.length,100)
  for(const budget of [2,3]) assert.equal(pipeState(edge,0,budget).length,budget)
})

test('a magnified pipe samples radial bands, phase segregation and more detail at fixed mass',()=>{
  const n=()=>({cells:Array.from({length:4},()=>[.5,.5]),materials:[0,1],cellCapacity:1,travel:[1,1,1,1],travelRate:[.5,.5,.5,.5]})
  const edge=n(),options={detailed:true,halfWidth:17}
  const detailed=pipeState(edge,.25,72,options),next=pipeState(edge,.26,72,options)
  assert.equal(detailed.length,72)
  assert.ok(detailed.some(p=>p.y < -4) && detailed.some(p=>p.y > 4))
  const gas=detailed.filter(p=>p.material===1), liquid=detailed.filter(p=>p.material===0)
  const mean=group=>group.reduce((sum,p)=>sum+p.y,0)/group.length
  assert.ok(mean(gas)<mean(liquid))
  assert.notDeepEqual(detailed,next)
  assert.deepEqual(next,pipeState(edge,.26,72,options))
})

test('display interpolation moves continuously between fixed contact solver steps and freezes with travel',()=>{
  const part=node();part.travelRate=1;part.travel=1
  const display=(fraction,offline=false)=>{
    const s=sampleCutaway(part,fraction,{time:1,offline})
    return [s.previousX[0]+(s.x[0]-s.previousX[0])*s.fraction,s.previousY[0]+(s.y[0]-s.previousY[0])*s.fraction]
  }
  const p1=display(.10),p2=display(.11),p3=display(.12)
  assert.notDeepEqual(p1,p2)
  assert.notDeepEqual(p2,p3)
  assert.ok(Math.abs((p2[1]-p1[1])-(p3[1]-p2[1]))<1e-6)
  assert.deepEqual(p3,display(.12))
  assert.deepEqual(p3,display(.15,true))
})

test('world bounds exclude offscreen cohorts from drawing and dirty regions',()=>{
  const edge=line(), boxes=[], dirty=[]
  const options={overview:true,bounds:{x0:49,y0:-9,x1:77,y1:9},onDraw:(...region)=>dirty.push(region)}
  const visible=drawPipeParcels({fillRect(...box){boxes.push(box)}},route,edge,.4,12,1.8,options)
  assert.ok(visible>0 && visible<12)
  assert.equal(visible,boxes.length)
  assert.equal(visible,dirty.length)
  assert.ok(dirty.every(([x,y,r])=>x>=50 && x<75 && r>0 && Math.abs(y)<9))
  options.bounds={x0:999,y0:999,x1:1000,y1:1000}
  assert.equal(drawPipeParcels({fillRect(){throw Error('Culled packet was drawn')}},route,edge,.4,12,1.8,options),0)
})

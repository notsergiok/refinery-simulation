import test from 'node:test';
import assert from 'node:assert/strict';
import {addNode,buildGroup,connect,createEmptyWorld,lineCost,step,totals} from './engine.mjs';
import {captureSchemeLayout,applySchemeLayout,optimizeScheme} from './scheme-optimizer.mjs';
import {layoutPipes} from './pipe-routing.mjs';
import {moveGroup,syncDrawing,relocationIssue} from './group-relocation.mjs';
import {SAVE_VERSION,readSavedWorld} from './saved-world.mjs';

function site(){
  const world=createEmptyWorld();
  const feed=buildGroup(world,'source',0,0);
  const outlet=buildGroup(world,'dispatch:crude',1000,0);
  const pump=world.nodes.find(n=>n.groupId===feed.id && n.key==='out');
  const tank=world.nodes.find(n=>n.groupId===outlet.id && n.key==='buffer');
  const pipe=connect(world,pump.id,tank.id,'liquid');
  step(world,90);
  return {world,feed,outlet,pump,tank,pipe};
}

test('manual relocation preserves every internal offset, product lot, route identity and operating cost',()=>{
  const {world,feed,pump,tank,pipe}=site();
  const original=captureSchemeLayout(world),cost=lineCost(pump,tank);
  const before=structuredClone(world),routes=layoutPipes(world);
  assert.ok(pipe.cells.some(cell=>cell.some(q=>q>0)));
  assert.equal(moveGroup(world,feed.id,375,-600),true);
  for(const [i,n] of world.nodes.entries()){
    if(n.groupId===feed.id){
      assert.equal(n.x,before.nodes[i].x+375);
      assert.equal(n.y,before.nodes[i].y-600);
      assert.equal(n.siteX,before.nodes[i].x);
      assert.equal(n.siteY,before.nodes[i].y);
    }else assert.deepEqual(n,before.nodes[i]);
  }
  assert.deepEqual(world.edges,before.edges);
  assert.equal(lineCost(pump,tank),cost);
  const after=layoutPipes(world);
  assert.deepEqual([...after.keys()],[...routes.keys()]);
  assert.notDeepEqual(after.get(pipe.id).points,routes.get(pipe.id).points);
  const restored=readSavedWorld(JSON.parse(JSON.stringify({version:SAVE_VERSION,world,scenario:'move'})),'move').world;
  assert.deepEqual(captureSchemeLayout(restored),captureSchemeLayout(world));
  step(world,120);step(before,120);
  assert.deepEqual(totals(world),totals(before));
  applySchemeLayout(world,original);
  assert.deepEqual(world,before);
});

test('preview and commit reject occupied or invalid positions without touching the drawing',()=>{
  const {world,feed,outlet}=site();
  const detached=addNode(world,'tank',3000,100);
  const old=structuredClone(world);
  for(const [x,y] of [[outlet.x,outlet.y],[detached.x,detached.y],[NaN,10],[0,Infinity]]){
    const issue=relocationIssue(world,feed,x,y);
    assert.ok(issue);
    assert.throws(()=>moveGroup(world,feed.id,x,y),{message:issue});
  }
  assert.throws(()=>moveGroup(world,'missing',10,10),/отсутствует/);
  assert.equal(moveGroup(world,feed.id,feed.x,feed.y),false);
  assert.deepEqual(world,old);
});

test('manual layout after optimization keeps the measured site and playback state separate',async()=>{
  const {world,feed}=site();
  const display=structuredClone(world);
  step(display,30);
  const measurements=totals(display),clock=display.time;
  const result=await optimizeScheme(world);
  assert.ok(result);
  applySchemeLayout(world,result.layout);
  const optimized=captureSchemeLayout(world);
  moveGroup(world,feed.id,-1000,-300);
  syncDrawing(world,display);
  assert.deepEqual(captureSchemeLayout(display),captureSchemeLayout(world));
  assert.equal(display.layoutRouting,'optimized');
  assert.deepEqual(display.nodes.map(n=>[n.siteX,n.siteY]),world.nodes.map(n=>[n.siteX,n.siteY]));
  assert.deepEqual(totals(display),measurements);
  assert.equal(display.time,clock);
  assert.equal(layoutPipes(display).size,world.edges.length);
  applySchemeLayout(world,optimized);
  syncDrawing(world,display);
  assert.deepEqual(captureSchemeLayout(display),optimized);
});

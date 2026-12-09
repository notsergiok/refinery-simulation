import test from 'node:test';
import assert from 'node:assert/strict';
import {addNode, buildGroup, connect, createEmptyWorld, createWorld, lineCost, step, totals} from './engine.mjs';
import {applySchemeLayout, captureSchemeLayout, layoutSignature, optimizeScheme} from './scheme-optimizer.mjs';
import {layoutPipes} from './pipe-routing.mjs';
import {measureLayout, scoreLayout} from './layout-quality.mjs';

test('a visual re-layout is reversible and does not change construction prices, transit or live stocks',async()=>{
  const world=createEmptyWorld();
  const a=addNode(world,'source',0,0),b=addNode(world,'tank',200,0),c=addNode(world,'market',410,70);
  connect(world,a.id,b.id); step(world,90);
  const control=structuredClone(world), original=captureSchemeLayout(world),cost=lineCost(b,c);
  const layout={...original,routing:'optimized',nodes:original.nodes.map(n=>({...n,x:2*n.x+1000,y:-n.y}))};
  applySchemeLayout(world,layout);
  assert.equal(lineCost(b,c),cost);
  const actual=connect(world,b.id,c.id),expected=connect(control,b.id,c.id);
  assert.deepEqual(actual,expected);
  step(world,80);step(control,80);
  assert.deepEqual(totals(world),totals(control));
  applySchemeLayout(world,original);
  assert.deepEqual(world,control);
});

test('the refinery optimizer measures the routed graph, preserves production, and settles on a repeatable layout',async()=>{
  const world=createWorld(), original=structuredClone(world),signature=layoutSignature(world);
  const baseline=captureSchemeLayout(world);
  const result=await optimizeScheme(world);
  assert.ok(result);
  assert.deepEqual(world,original);
  applySchemeLayout(world,result.layout);
  assert.equal(layoutSignature(world),signature);
  assert.deepEqual(world.edges,original.edges);
  assert.deepEqual(measureLayout(world,layoutPipes(world)),result.after);
  assert.ok(result.after.crossings<result.before.crossings);
  assert.equal(result.after.unroutedEdges,0);
  assert.equal(result.after.groupOverlaps,0);
  assert.equal(result.after.nodeOverlaps,0);
  assert.equal(result.after.outsideGroups,0);
  assert.ok(scoreLayout(result.after)<scoreLayout(result.before));
  const saved=JSON.parse(JSON.stringify(world));
  assert.deepEqual(captureSchemeLayout(saved),result.layout);
  assert.equal(await optimizeScheme(saved),null);
  step(original,30);step(world,30);
  assert.deepEqual(totals(world),totals(original));
  applySchemeLayout(world,baseline);
  assert.deepEqual(world,original);
});

test('separate and parallel trains, standalone equipment and return lines keep their identities',async()=>{
  const w=createEmptyWorld();
  const a=addNode(w,'source',150,10),b=addNode(w,'tank',100,20),c=addNode(w,'tank',120,25);
  connect(w,a.id,b.id);connect(w,b.id,c.id);connect(w,c.id,b.id);
  addNode(w,'tank',130,25);
  const isolated=buildGroup(w,'waterSupply',1200,0);
  const r=await optimizeScheme(w);
  assert.ok(r);
  applySchemeLayout(w,r.layout);
  assert.equal(w.groups[0].id,isolated.id);
  assert.equal(r.after.nodeOverlaps,0);
  assert.equal(r.after.outsideGroups,0);
  assert.equal(layoutPipes(w).size,w.edges.length);
});

test('aborted searches and results superseded by construction do not change the drawing',async()=>{
  const w=createEmptyWorld(); assert.equal(await optimizeScheme(w),null);
  const a=addNode(w,'source',0,0),b=addNode(w,'tank',280,0);
  connect(w,a.id,b.id);
  const prev=captureSchemeLayout(w),ctrl=new AbortController();
  const promise=optimizeScheme(w,{signal:ctrl.signal});ctrl.abort();
  assert.equal(await promise,null);assert.deepEqual(captureSchemeLayout(w),prev);
  const second=optimizeScheme(w);addNode(w,'tank',460,0);
  assert.equal(await second,null);
  assert.throws(()=>applySchemeLayout(w,prev),/Состав схемы/);
  assert.equal(w.nodes[0].x,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {apparatusBounds,measureLayout,scoreLayout} from './layout-quality.mjs';

function diagram(lines,nodes=[],groups=[]) {
  const edges=lines.map((l,i)=>({id:String(i),from:l.from??'input'+i,to:l.to??'output'+i}));
  const routes=new Map(lines.map((l,i)=>[String(i),l]));
  return measureLayout({edges,nodes,groups},routes);
}
function near(value,expected) { assert.ok(Math.abs(value-expected)<1e-6,`${value} != ${expected}`); }

test('a bridge is one centerline crossing and adds no length or elbows',()=>{
  const simple={points:[[-30,0],[30,0]]};
  const jump={points:[[0,-30],[0,-5],[3,-3],[4,0],[3,3],[0,5],[0,30]],bridges:[[0,0]]};
  const expected=diagram([simple,{points:[[0,-30],[0,30]]}]);
  assert.equal(expected.crossings,1);
  assert.equal(expected.bends,0);
  assert.equal(expected.length,120);
  assert.deepEqual(diagram([simple,jump]),expected);
  assert.deepEqual(diagram([simple,{...jump,centerline:[[0,-30],[0,30]]}]),expected);
});

test('counts distinct nonparallel intersections even at split vertices and diagonal leads',()=>{
  const s=diagram([{points:[[0,0],[50,50],[100,100]]},{points:[[0,100],[50,50],[100,0]]}]);
  assert.equal(s.crossings,1);
  assert.equal(s.bends,0);
  near(s.length,Math.sqrt(2)*200);
  assert.equal(s.area,10000);
});

test('common nozzles are exempt but an intersection further along the same two branches counts',()=>{
  const source={id:'A',x:0,y:0};
  const result=diagram([
    {from:'A',points:[[0,0],[120,0],[120,120],[240,120]]},
    {from:'A',points:[[0,0],[0,70],[180,70]]}
  ],[source]);
  assert.equal(result.crossings,1);
  assert.equal(result.intrusions,0);
  const overlap=diagram([{from:'A',points:[[0,0],[150,0]]},{from:'A',points:[[0,0],[100,0]]}],[source]);
  near(overlap.overlaps,54);
});

test('measures coincident track length and excludes separated parallel lines',()=>{
  const a={points:[[0,0],[100,100]]};
  const b={points:[[60,60],[20,20]]};
  const result=diagram([a,b,{points:[[0,5],[100,105]]}]);
  near(result.overlaps,40*Math.sqrt(2));
  assert.equal(result.crossings,0);
});

test('measures length inside foreign equipment without counting a wall tangent or its own apparatus',()=>{
  const apparatus={id:'vessel',x:0,y:0};
  assert.deepEqual(apparatusBounds(apparatus),{left:-46,right:46,top:-76,bottom:19});
  assert.deepEqual(apparatusBounds({...apparatus,equipmentType:'inlet'}),{left:-16,right:16,top:-19,bottom:15});
  const result=diagram([
    {points:[[-200,-10],[200,-10],[200,0],[-200,0]]},
    {points:[[-200,19],[200,19]]},
    {from:'vessel',points:[[0,0],[-150,50]]}
  ],[apparatus]);
  assert.equal(result.intrusions,1);
  near(result.intrusionLength,184);
});

test('totals group and apparatus conflicts, footprint outside owner and missing routes',()=>{
  const groups=[{id:'p',x:0,y:0,width:100,height:100},{id:'r',x:60,y:20,width:100,height:100}];
  const result=diagram([{}],[{id:'a',groupId:'p',x:0,y:0},{id:'b',x:40,y:0}],groups);
  assert.equal(result.groupOverlaps,1); near(result.groupOverlapArea,3200);
  assert.equal(result.nodeOverlaps,1); near(result.nodeOverlapArea,52*95);
  assert.equal(result.outsideGroups,1); near(result.outsideGroupArea,26*92);
  assert.equal(result.unroutedEdges,1);
  assert.equal(result.crossings,0);
});

test('prefers left-to-right material flow and gives return paths a smaller penalty',()=>{
  const nodes=[{id:'a',x:0,y:0},{id:'b',x:200,y:0}];
  const fwd={from:'a',to:'b',points:[[0,0],[200,0]]};
  const back={from:'b',to:'a',points:[[200,0],[0,0]]};
  const leftToRight=diagram([fwd],nodes),rightToLeft=diagram([back],nodes);
  assert.equal(leftToRight.backwards,0);
  assert.equal(rightToLeft.backwards,1);
  assert.ok(scoreLayout(leftToRight)<scoreLayout(rightToLeft));
  const cycle=diagram([fwd,back],nodes);
  assert.equal(cycle.backwards,1);
  assert.equal(cycle.backwardWeight,.25);
  assert.ok(scoreLayout({...leftToRight,area:leftToRight.area*2})>scoreLayout(leftToRight));
});

test('an empty diagram has zero score and zero occupied area',()=>{
  const m=diagram([]);
  assert.equal(m.area,0);
  assert.equal(scoreLayout(m),0);
});

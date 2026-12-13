import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {advancePlaybackSlice,advanceTime,buildGroup,createEmptyWorld,createWorld,removeEdge,setGroupOnline,step,totals} from './engine.mjs';
import {DAY_SECONDS,periodReport} from './game-ledger.mjs';

const near=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<=tol,`${x} ≠ ${y}`);
function checkRows(report) {
  assert.ok(report.materials.length>0);
  for(const row of report.materials){
    near(row.opening+row.incoming+row.received+row.produced+row.reclassifiedIn-row.reclassifiedOut-row.outgoing-row.consumed-row.sold-row.offsite-row.removed-row.closing,0);
    near(row.residual,0);
  }
}

test('one operating day reconciles every running apparatus and gives distinct physical pipe histories',()=>{
  const world=createWorld();
  const elapsed=advanceTime(world,DAY_SECONDS);
  assert.ok(elapsed.projectedSeconds>DAY_SECONDS*.9);
  near(totals(world).error,0);
  const train=world.groups.find(g=>g.type==='avt');
  const scope=target=>periodReport(world,'day',0,target);
  const report=scope('group:'+train.id);
  checkRows(report);
  const returned=report.materials.find(r=>r.material===M.kerosene).reclassifiedOut;
  near(returned,312.5*.078*24,.01);
  near(report.materials.find(r=>r.material===M.distillate).reclassifiedIn,returned);
  const items=world.nodes.filter(n=>n.groupId===train.id);
  for(const n of items)checkRows(scope('process:'+n.id));
  const desalter=items.find(n=>n.key==='desalter');
  const desalt=scope('process:'+desalter.id);
  const wet=desalt.streams.find(s=>s.material===M.water && s.direction==='incoming');
  const raw=desalt.streams.find(s=>s.material===M.crude && s.direction==='incoming');
  assert.ok(wet?.edgeId && raw?.edgeId && wet.edgeId!==raw.edgeId);
  assert.ok(wet.tonnes>300 && raw.tonnes>7000);
  near(raw.quality.sulfurWtPct,1.44,.0001);
  assert.ok(raw.quality.densityKgM3>870);
  const outlet=desalt.streams.find(s=>s.material===M.desalted && s.direction==='outgoing');
  assert.ok(outlet?.tonnes>7000);
  const next=scope('process:'+world.edges.find(e=>e.id===outlet.edgeId).to);
  const reached=next.streams.find(s=>s.edgeId===outlet.edgeId && s.direction==='incoming');
  assert.ok(reached?.tonnes>7000);

  const edge=world.edges.find(e=>e.id===outlet.edgeId);
  const closing=edge.cells.reduce((t,c)=>t+c[M.desalted],0);
  // This line was already flowing when the starter world was handed over.
  assert.ok(Math.abs(outlet.tonnes-reached.tonnes)<=edge.cellCapacity*edge.cells.length+.000001);
  assert.ok(closing>0);
  setGroupOnline(world,train.id,false);
  advanceTime(world,600);
  const stopped=periodReport(world,'day',1,'process:'+desalter.id);
  checkRows(stopped);
  assert.ok(!stopped.streams.some(s=>s.tonnes>1e-8));
});

test('interactive playback stops at the daily close with a fractional clock and preserves queued model time',()=>{
  const world=createEmptyWorld();
  world.time=DAY_SECONDS-4;world.remainder=.25;
  const first=advancePlaybackSlice(world,10,16,true);
  near(first.seconds,3.75);assert.equal(world.time,DAY_SECONDS);
  const closed=periodReport(world,'day',0);assert.ok(closed.closed);
  const next=advancePlaybackSlice(world,10-first.seconds,16,true);
  near(next.seconds,6.25);assert.equal(world.time,DAY_SECONDS+6);near(world.remainder,.25);
});

test('removing a charged internal line records its grade and closes the owner group balance',()=>{
  const world=createEmptyWorld(),group=buildGroup(world,'source',0,0);
  step(world,45);
  const line=world.edges.find(e=>e.groupId===group.id && e.cells.some(c=>c[M.crude]>0));
  const held=line.cells.reduce((v,c)=>v+c[M.crude],0);
  removeEdge(world,line.id);
  const r=periodReport(world,'day',0,'group:'+group.id);
  checkRows(r);
  const removed=r.streams.find(s=>s.direction==='removed' && s.edgeId===line.id && s.material===M.crude);
  assert.ok(removed);near(removed.tonnes,held);near(removed.quality.sulfurWtPct,1.44,.0001);
});

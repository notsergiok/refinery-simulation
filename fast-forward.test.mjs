import test from 'node:test';
import assert from 'node:assert/strict';
import {addNode, advanceTime, buildGroup, connect, createEmptyWorld, createWorld,
  setGroupOnline, setLoad, step, totals} from './engine.mjs';
import {M} from './scenario-data.mjs';

const day=86400, month=30*day;
function near(actual,expected,tol) {
  assert.ok(Math.abs(actual-expected)<=tol,`${actual} vs ${expected} (±${tol})`);
}
function checkWorld(w) {
  near(totals(w).error,0,1e-5);
  for(const n of w.nodes) {
    assert.ok(n.stock.every(x=>x>=-1e-10));
    assert.ok(n.stock.reduce((a,b)=>a+b,0)<=n.capacity+1e-7);
  }
  for(const e of w.edges) for(const c of e.cells) {
    assert.ok(c.every(x=>x>=-1e-10));
    assert.ok(c.reduce((a,b)=>a+b,0)<=e.cellCapacity+1e-7);
  }
  assert.ok(w.cash >= -1e-8);
}

test('calendar time on a blank site needs no running services or physical transactions',()=>{
  const w=createEmptyWorld(), initial=w.cash;
  const r=advanceTime(w,month+.6);
  assert.equal(w.time,month); near(w.remainder,.6,1e-9);
  assert.ok(r.projectedSeconds>month*.95);
  advanceTime(w,.4);
  assert.equal(w.time,month+1);
  assert.equal(w.input,0); assert.equal(w.sold,0); assert.equal(w.cash,initial);
});

test('both capacity exhaustion and working-capital exhaustion stop month-long feed purchases',()=>{
  for(const limitedCash of [true,false]){
    const w=createEmptyWorld(), inlet=addNode(w,'source',0,0), reservoir=addNode(w,'tank',160,0);
    connect(w,inlet.id,reservoir.id,'liquid');
    if(limitedCash) w.cash=7*28000;
    const exact=structuredClone(w); step(exact,3600);
    const r=advanceTime(w,month);
    assert.ok(r.exactSeconds<10000);
    near(w.input,exact.input,1e-8); near(w.cash,exact.cash,1e-5);
    near(w.nodes[1].stock[0],exact.nodes[1].stock[0],1e-8);
    checkWorld(w);
  }
});

test('short, disconnected networks never supply an unconnected buyer with the same material',()=>{
  const w=createEmptyWorld();
  const inlet=addNode(w,'source',0,0),a=addNode(w,'tank',120,0);
  const b=addNode(w,'tank',500,0),sale=addNode(w,'market',640,0);
  connect(w,inlet.id,a.id,'liquid'); connect(w,b.id,sale.id,'liquid');
  b.stock[0]=10; w.initial=10;
  advanceTime(w,month);
  near(w.sold,10,1e-8); checkWorld(w);
});

test('campaign production, per-product sales, and earnings agree with a metered reference shift',()=>{
  const w=createWorld(), exact=structuredClone(w);
  step(exact,7200);
  let exactSeconds=0;
  for(let i=0;i<100;i++) exactSeconds+=advanceTime(w,month/100).exactSeconds;
  assert.equal(w.time,month);
  assert.ok(exactSeconds<month*.05);
  near(w.distilledTonnes,625*24*30,625*24*30*.005);
  near(w.distilledTonnes/month,exact.distilledTonnes/7200,.001);
  for(const i of [M.gasoline,M.diesel,M.lpg,M.coke,M.vgo,M.cokerHeavy]){
    const expected=exact.soldByMaterial[i]*month/7200;
    near(w.soldByMaterial[i],expected,expected*.02);
  }
  const earnings=(exact.revenue-exact.operating-exact.purchases)*month/7200;
  near(w.cash-5e6,earnings,earnings*.02);
  near(w.cash,5e6+w.revenue-w.operating-w.purchases-w.construction,.01);
  checkWorld(w);
});

test('edits and unit or group switches immediately invalidate calendar projections',()=>{
  const w=createEmptyWorld(), inlet=addNode(w,'source',0,0),sale=addNode(w,'market',96,0);
  connect(w,inlet.id,sale.id);
  advanceTime(w,day);
  setLoad(w,inlet.id,0);
  const before=w.input;
  advanceTime(w,day); assert.equal(w.input,before);
  const receipt=buildGroup(w,'source',400,0);
  const groupIn=w.nodes.find(n=>n.groupId===receipt.id && n.process==='source');
  setGroupOnline(w,receipt.id,false);
  advanceTime(w,day); assert.equal(w.input,before);
  setGroupOnline(w,receipt.id,true);
  advanceTime(w,day); assert.ok(w.input>before && groupIn.stock[0]>0);checkWorld(w);
});

test('fixed steps and rolling calendar steps each honor the simulation time and coke chamber phase',()=>{
  const w=createWorld(), before=w.groups.find(g=>g.type==='coker').cycleSeconds;
  advanceTime(w,day+57);
  step(w,9);
  advanceTime(w,day+.25);
  assert.equal(w.time,day*2+66);
  near(w.remainder,.25,1e-8);
  assert.equal(w.groups.find(g=>g.type==='coker').cycleSeconds,(before+w.time)%360);
  checkWorld(w);
});

test('a pipe that points away from a buyer cannot sustain fictitious sales from another branch',()=>{
  const w=createEmptyWorld(), a=addNode(w,'source',0,0),b=addNode(w,'tank',96,0);
  const c=addNode(w,'tank',300,0),buyer=addNode(w,'market',396,0);
  connect(w,a.id,b.id);connect(w,c.id,b.id);connect(w,c.id,buyer.id);
  c.stock[0]=10;w.initial=10;
  advanceTime(w,month);
  assert.ok(w.sold<=10+1e-8);
  assert.ok(b.stock[0]>100 && buyer.soldTonnes>0);
  checkWorld(w);
  assert.ok([...w.nodes.map(n=>n.stock),...w.edges.flatMap(e=>e.cells)].every(a=>a.every(x=>x>=0)));
});

test('zero working capital never initiates purchases or operating expenditure in an empty installation',()=>{
  const w=createEmptyWorld(), src=addNode(w,'source',0,0), cdu=addNode(w,'column',100,0);
  connect(w,src.id,cdu.id);w.cash=0;
  advanceTime(w,month);
  assert.equal(w.input+w.operating+w.purchases+w.cash,0);
  checkWorld(w);
});

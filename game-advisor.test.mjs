import test from 'node:test';
import assert from 'node:assert/strict';
import {GROUP_TYPES,createEmptyWorld,createWorld,buildGroup,connect,connectionOptions,step,setGroupOnline,setSourceQuality} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {gameAdvice,gamePlanningSnapshot} from './game-advisor.mjs';

test('empty site offers a buildable primary train and all its real feeds',()=>{
  const world=createEmptyWorld(),suggest=gameAdvice(world).rows;
  assert.equal(suggest[0].action.type,'card:1.01');
  for(const type of ['import:crude','import:water','import:demulsifier'])assert.ok(suggest.some(r=>r.action.type===type));
  assert.ok(suggest.every(r=>GROUP_TYPES[r.action.type]&&r.cost<=world.cash));
  assert.deepEqual(suggest,gameAdvice(world).rows);
  world.cash=0;
  assert.deepEqual(gameAdvice(world).rows,[]);
});
test('idle oil inventory alone never becomes a continuous external supply',()=>{
  const w=createEmptyWorld(),g=buildGroup(w,'primaryStorage',0,0);
  w.nodes.find(n=>n.groupId===g.id&&n.key==='vgo').stock[M.vgo]=50;
  assert.equal(gamePlanningSnapshot(w).state.surplus.vgo??0,0);
});
test('measured accumulation is net of existing pipe injection, with separate physical assays',()=>{
  const w=createEmptyWorld();w.cash=1e9;
  for(const [j,sulfur] of [[0,.1],[1,.0005]]){
    const g=buildGroup(w,'import:diesel',j*700,0),source=w.nodes.find(n=>n.groupId===g.id&&n.process==='source');
    setSourceQuality(w,source.id,{sulfurWtPct:sulfur,cetane:53});
  }
  step(w,100);
  const s=gamePlanningSnapshot(w),rows=s.lots.filter(l=>l.stream.material==='diesel');
  assert.equal(rows.length,2);
  assert.ok(rows.some(l=>l.stream.sulfurWtPct>.05));
  assert.ok(rows.some(l=>l.stream.sulfurWtPct<.001));
  assert.ok(Math.abs(rows.reduce((q,l)=>q+l.stream.tph,0)-s.state.surplus.diesel)<1e-8);
  assert.equal(s.state.surplus.finishedDiesel??0,0);
});
test('live starter includes both crude trains and one alternating coker train; existing sales remain occupied',()=>{
  const w=createWorld(),snapshot=gamePlanningSnapshot(w);
  assert.equal(snapshot.state.units.filter(u=>u.type==='avt'&&u.key==='tower').length,2);
  assert.equal(snapshot.state.units.filter(u=>u.type==='coker').length,1);
  assert.ok(snapshot.sales.some(l=>l.stream.material==='vgo' && l.stream.tph>100));
  assert.ok((snapshot.state.surplus.vgo??0)<1);
  assert.ok(snapshot.state.units.every(u=>u.actualTph<=u.capacityTph+1e-9));
  const rows=gameAdvice(w).rows;
  const diversion=rows.find(r=>r.origin==='Вариант перераспределения');
  assert.ok(diversion);
  assert.ok(GROUP_TYPES[diversion.action.type]);
  assert.match(diversion.reason,/текущей отгрузки/);
  const diesel=w.groups.find(g=>g.type==='diesel');
  const current=gameAdvice(w,diesel.id).rows.find(r=>r.material==='diesel'&&r.origin==='Действующая подача');
  assert.ok(current);assert.match(current.reason,/мг\/кг серы/);
});
test('after placement a work order selects exact legal ports and grade; confirmed line disappears from advice',()=>{
  const w=createEmptyWorld();w.cash=1e9;
  buildGroup(w,'import:crude',0,0);
  const target=buildGroup(w,'card:1.01',1500,0);
  const suggestions=gameAdvice(w,target.id).rows;
  const route=suggestions.find(r=>r.action.kind==='connect' && r.action.material===M.crude).action;
  assert.equal(route.groupId,target.id);
  assert.ok(connectionOptions(w,route.from,route.to,route.routeKind).includes(M.crude));
  assert.equal(suggestions.some(r=>r.action.type==='import:crude'),false);
  assert.ok(suggestions.some(r=>r.action.type==='import:water'));
  connect(w,route.from,route.to,route.routeKind,[route.material]);
  assert.ok(!gameAdvice(w,target.id).rows.some(r=>r.action.from===route.from&&r.action.to===route.to));
  setGroupOnline(w,target.id,false);
  assert.match(gameAdvice(w,target.id).note,/остановлена/);
});

test('after buying the first feed terminal the idle site still suggests its first consuming unit',()=>{
  const w=createEmptyWorld();buildGroup(w,'import:crude',0,0);
  const rows=gameAdvice(w).rows;
  assert.ok(rows.some(r=>r.action.type==='card:1.01'));
  assert.ok(!rows.some(r=>r.action.type==='import:crude'));
});

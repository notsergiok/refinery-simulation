import test from 'node:test';
import assert from 'node:assert/strict';
import {GROUP_TYPES,createEmptyWorld,createWorld,buildGroup,connect,connectionOptions,step,setGroupOnline,setSourceQuality} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {constructionQuote} from './construction.mjs';
import {gameAdvice,gamePlanningSnapshot} from './game-advisor.mjs';

import {processes} from './model/catalog.mjs';
import {applyAdvisedRoute,applyProcessRoutes,planProcessRoutes} from './process-routing.mjs';
import {renderProcessUses} from './process-uses.mjs';
import {applyOutletRepair} from './game-outlet-repair.mjs';

test('empty site offers a buildable primary train and all its real feeds',()=>{
  const world=createEmptyWorld(),suggest=gameAdvice(world).rows;
  assert.equal(suggest[0].action.type,'card:1.01');
  for(const type of ['import:crude','import:water','import:demulsifier'])assert.ok(suggest.some(r=>r.action.type===type));
  assert.ok(suggest.every(r=>GROUP_TYPES[r.action.type]&&r.cost<=world.cash));
  assert.deepEqual(suggest,gameAdvice(world).rows);
  world.cash=0;
  assert.deepEqual(gameAdvice(world).rows,[]);
});
test('advisor quotes initial, fixed-price and sized process choices at the current site rate',()=>{
  for(const world of [createEmptyWorld(),createWorld()]){
    world.engineeringMode=true;
    for(const rate of [71.55,93.2]){
      world.capitalFx={rate};
      const builds=gameAdvice(world).rows.filter(row=>row.action.kind==='build');
      assert.ok(builds.length);
      for(const {cost,action:{type,capacityTph}} of builds){
        const quote=constructionQuote(type,capacityTph);
        assert.equal(cost,Math.round(quote.usdMillion*1e6*rate),type);
      }
    }
  }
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

const fixture=(...types)=>{
  const w=createEmptyWorld();w.engineeringMode=true;
  for(const type of types)buildGroup(w,type,w.groups.length*1800,0);
  return w;
};
const recommendations=(world,group)=>gameAdvice(world,group?.id).rows.map(r=>r.action);
const builds=actions=>actions.filter(a=>a.kind==='build').map(a=>a.type);

test('every catalogue card is proposed from its real feeds, can be wired at the proposed size and is not bought again',()=>{
  for(const spec of Object.values(processes)){
    const w=fixture(...Object.keys(spec.inputs).map(m=>'import:'+m));
    const before=[w.cash,w.nextId,w.groups.length,w.nodes.length,w.edges.length];
    const suggestions=recommendations(w);
    const candidate=suggestions.find(a=>a.type===spec.id);
    assert.ok(candidate?.capacityTph>0,spec.id);
    assert.equal(builds(suggestions).length,new Set(builds(suggestions)).size);
    assert.deepEqual([w.cash,w.nextId,w.groups.length,w.nodes.length,w.edges.length],before);
    const g=buildGroup(w,spec.id,-1800,0,{capacityTph:candidate.capacityTph});
    const check=()=>{
      const proposed=builds(recommendations(w,g));
      assert.ok(!proposed.includes(spec.id),spec.id);
      assert.ok(!proposed.some(t=>t.startsWith('import:')),spec.id+' · '+proposed);
    };
    check();
    const result=applyProcessRoutes(w,g);
    assert.equal(result.status,'ready',spec.id);
    assert.ok(result.routes.some(r=>r.inputMaterial===M[spec.primary]),spec.id);
    assert.equal(result.missingInputs.length,0,spec.id);
    assert.equal(applyProcessRoutes(w,g).added.length,0,spec.id);
    check();
  }
});

test('an alias satisfies the intended inlet, a single repair clears stranded products and destinations prefer the installed unit',()=>{
  const w=fixture('import:lightGasOil','card:2.04','import:hydrogen');
  const [source,unit]=w.groups;
  const view=()=>renderProcessUses(source,w.nodes.filter(n=>n.groupId===source.id),w);
  assert.ok(view().includes('data-object="'+unit.id+'"'));
  assert.ok(!view().includes('data-build-process="card:2.04"'));
  applyProcessRoutes(w);
  const actions=recommendations(w,unit);
  assert.equal(actions.filter(a=>a.kind==='repair').length,1);
  assert.ok(!builds(actions).includes('import:distillate'));
  assert.ok(view().includes('Подключено'));
  assert.equal(applyOutletRepair(w,unit).status,'ready');
  assert.ok(!recommendations(w,unit).some(a=>a.kind==='repair'));
});

test('a disabled source is inspected, idle tank stock never justifies a new process',()=>{
  const w=fixture('import:hydrogen','card:2.04','primaryStorage');
  const [source,unit,tank]=w.groups;
  setGroupOnline(w,source.id,false);
  const actions=recommendations(w,unit);
  assert.ok(!builds(actions).includes('import:hydrogen'));
  assert.ok(actions.some(a=>a.kind==='inspect'&&a.groupId===source.id));
  w.nodes.find(n=>n.groupId===tank.id&&n.key==='vgo').stock[M.vgo]=500;
  assert.deepEqual(builds(recommendations(w,tank)),[]);
});

test('confirming a single advised VGO branch keeps the same allocation as automatic wiring, and cannot repeat',()=>{
  const w=createWorld();w.engineeringMode=true;
  const candidate=recommendations(w).find(a=>a.type==='card:2.07');
  assert.equal(candidate.capacityTph,141.5);
  const unit=buildGroup(w,candidate.type,6500,0,{capacityTph:candidate.capacityTph});
  const line=recommendations(w,unit).find(a=>a.kind==='connect'&&a.material===M.vgo);
  const plan=planProcessRoutes(w,unit);
  const path=plan.routes.find(r=>r.material===M.vgo);
  const apply=()=>applyAdvisedRoute(w,unit.id,{from:path.from,to:path.to,i:line.material},line.planned);
  const edge=apply();
  assert.equal(edge.throughput,path.throughput);
  assert.equal(edge.priority,'branch');
  assert.ok(w.edges.some(e=>e.from===line.from&&plan.diversions.includes(e.id)&&e.priority==='surplus'));
  const before=[w.edges.length,w.cash,w.nextId];
  assert.throws(apply,/Маршрут изменился/);
  assert.deepEqual([w.edges.length,w.cash,w.nextId],before);
});

test('two parallel crude consumers share one sized supply offer',()=>{
  const w=fixture('card:1.01','card:1.01');
  const rows=gameAdvice(w).rows.filter(r=>r.action.type==='import:crude');
  assert.equal(rows.length,1);
  assert.equal(rows[0].action.capacityTph,625);
  assert.match(rows[0].reason,/т\/сут/);
  assert.match(rows[0].reason,/5\s000 ттг · 15\s000 т\/сут/);
  for(const g of w.groups)assert.ok(rows[0].reason.includes(g.id));
  buildGroup(w,'import:crude',-1800,0,{capacityTph:625});
  const lines=gameAdvice(w).rows.filter(r=>r.action.kind==='connect'&&r.action.material===M.crude);
  assert.equal(lines.length,2);
  assert.notEqual(lines[0].reason,lines[1].reason);
  for(const r of lines)assert.ok(r.reason.includes(r.action.to));
});

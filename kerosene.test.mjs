import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,createEmptyWorld,createWorld,connectionOptions,inventoryQuality,step,totals,setGroupOnline,validReceiptMapping} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {planHookup,applyHookup} from './hookup-plan.mjs';
import {periodReport} from './game-ledger.mjs';
import {optimizeNetwork} from './production-network.mjs';
import {gameAdvice} from './game-advisor.mjs';
import {feedRegister} from './feed-register.mjs';
import {URALS_SULFUR} from './urals-assay.mjs';
import {currentPortDuties} from './process-routing.mjs';

const near=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);
const setup=()=>Object.assign(createEmptyWorld(),{engineeringMode:true});
const local=(w,g,key)=>w.nodes.find(n=>n.groupId===g.id&&n.key===key);
const input=(p,id,m)=>p.routes.filter(r=>r.toGroup===id&&r.material===m).reduce((s,r)=>s+r.rateTph,0);
const noImports=p=>assert.deepEqual(p.builds.filter(b=>['import:kerosene','import:distillate'].includes(b.type)),[]);
function checkMass(w){
  near(totals(w).error,0);
  for(const id of ['plant',...w.groups.map(g=>'group:'+g.id)]){
    const report=periodReport(w,'day',0,id);
    for(const r of report.materials)near(r.residual,0);
  }
}

test('all atmospheric layouts offer the measured 180–240 cut without accepting the broad diesel pool as kerosene',()=>{
  for(const type of ['at','elouAt','avt','column']){
    assert.ok(feedRegister[M.kerosene].producers.some(p=>p.type===type));
    const w=setup(),train=buildGroup(w,type,0,0),go=buildGroup(w,'card:2.03',2000,0);
    const p=planHookup(w);
    noImports(p);
    const line=p.routes.find(r=>r.toGroup===go.id&&r.material===M.kerosene);
    assert.equal(line.from,local(w,train,'kero').id);
    assert.deepEqual(connectionOptions(w,local(w,train,'strip').id,line.to),[]);
    assert.deepEqual(connectionOptions(w,line.from,line.to),[M.kerosene]);
    const fallback=w.edges.find(e=>e.from===line.from&&e.groupId===train.id);
    const ends=[local(w,train,'kero'),local(w,train,'strip')];
    assert.ok(validReceiptMapping(fallback,...ends));
    assert.ok(!validReceiptMapping({...fallback,receivedAs:{[M.kerosene]:M.crude}},...ends));
    assert.ok(!validReceiptMapping({...fallback,receivedAs:undefined},...ends));
  }
});

test('both default CDUs can run kerosene hydrotreating without purchases, with closed grade balances after shutdown',()=>{
  const w=createWorld();w.engineeringMode=true;
  const avts=w.groups.filter(g=>g.type==='avt');
  const plant=buildGroup(w,'card:2.03',0,1900,{capacityTph:48.75});
  const p=planHookup(w,plant.id,{imports:false});
  noImports(p);
  assert.deepEqual(p.issues,[]);
  assert.deepEqual(p.routes.filter(r=>r.material===M.kerosene).map(r=>r.fromGroup).sort(),avts.map(g=>g.id).sort());
  near(input(p,plant.id,M.kerosene),48.75);
  applyHookup(w,p);
  assert.equal(planHookup(w).status,'complete');
  const result=optimizeNetwork(w,{sales:{[M.sweetKerosene]:{minT:417000}}});
  assert.equal(result.status,'optimal');
  assert.ok(!result.purchases.some(r=>r.material===M.kerosene&&r.tonnes>0));
  step(w,1300);
  const reactor=local(w,plant,'r');
  near(reactor.rate*3600,48.75,.05);
  assert.ok(w.soldByMaterial[M.sweetKerosene]>0);
  for(const train of avts){
    const quality=inventoryQuality(local(w,train,'kero'),M.kerosene);
    near(quality.sulfurWtPct,URALS_SULFUR[2]);
    near(quality.tbpFractions[2],1);
    near(local(w,train,'strip').rate*3600,312.5*.223,.03);
  }
  setGroupOnline(w,plant.id,false);
  step(w,440);
  for(const train of avts)near(local(w,train,'strip').rate*3600,312.5*.301,.03);
  assert.equal(w.inputByMaterial[M.kerosene],0);
  checkMass(w);
});

test('2.05 on the demo proposes an explicit metered branch rather than two new imports',()=>{
  const w=createWorld();w.engineeringMode=true;
  const g=buildGroup(w,'card:2.05',0,1900,{capacityTph:48.75});
  const advice=gameAdvice(w,g.id).rows;
  assert.ok(advice.some(r=>r.action.kind==='hookup'));
  assert.ok(!advice.some(r=>r.action.type==='import:distillate'));
  const p=planHookup(w,g.id);
  noImports(p);
  assert.deepEqual(p.issues,[]);
  assert.ok(p.warnings.some(r=>r.code==='split-feed'));
  near(input(p,g.id,M.kerosene),input(p,g.id,M.distillate)/4);
  applyHookup(w,p);
  assert.equal(planHookup(w,g.id).status,'complete');
  step(w,1200);
  assert.ok(local(w,g,'r').rate*3600>40);
  assert.ok(w.nodes.find(n=>n.type==='diesel'&&n.key==='hds').rate>0);
  assert.ok(w.soldByMaterial[M.sweetKerosene]>0);
  checkMass(w);
});

test('co-treatment leaves an outlet for unused kerosene on both simple and full atmospheric layouts',()=>{
  for(const type of ['avt','card:1.02']){
    const w=setup(),train=buildGroup(w,type,0,0),g=buildGroup(w,'card:2.05',2000,0);
    const p=planHookup(w);
    noImports(p);
    near(input(p,g.id,M.kerosene),input(p,g.id,M.distillate)/4);
    assert.equal(p.builds.some(b=>b.type==='dispatch:kerosene'),type==='card:1.02');
    applyHookup(w,p);
    const lp=optimizeNetwork(w,{objective:'throughput'});
    assert.equal(lp.status,'optimal');
    assert.ok(lp.groups.find(b=>b.id===train.id).load>.7);
    near(lp.groups.find(b=>b.id===g.id).throughputT/8640,input(p,g.id,M.distillate),1e-4);
    const ports=currentPortDuties(w).outlets.filter(p=>p.node.groupId===train.id);
    if(type==='avt')near(ports.find(p=>p.material===M.distillate).rate*3600,75.25,1e-4);
    assert.equal(planHookup(w).status,'complete');
  }
});

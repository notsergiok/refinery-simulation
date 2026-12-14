import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,createEmptyWorld,createWorld,setGroupOnline} from './engine.mjs';
import {M,OPERATING_HOURS} from './scenario-data.mjs';
import {ratedProduct} from './gas-capacity.mjs';
import {createReferenceWorld} from './reference-refinery.mjs';
import {periodReport,massAccount} from './game-ledger.mjs';
import {activeProcesses,commissionJob} from './pr-commission.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';
import {withSitePolicy} from './site-policy-view.mjs';
import {currentPortDuties} from './process-routing.mjs';

function plant(...types){
  const w=withSitePolicy(createEmptyWorld());
  w.engineeringMode=true;
  for(const [i,type] of types.entries())buildGroup(w,type,2000*i,0);
  return w;
}

function run(w,activeIds){
  const original=structuredClone(w);
  const job=commissionJob(w,{activeIds});
  for(;;){
    const step=job.next();
    if(!step.done){
      assert.ok(step.value.message);
      continue;
    }
    assert.deepEqual(w,original);
    return step.value;
  }
}

function verify(w,product,destination='sold'){
  const {design,verified,report}=run(w);
  assert.ok(design,report.summary);
  assert.equal(report.state,'success',JSON.stringify(report.details));
  assert.equal(verified.frames.length,361);
  assert.deepEqual(design.groups.slice(0,w.groups.length),w.groups);
  const year=periodReport({...design,...verified.world},'year',0);
  assert.equal(massAccount(year).state,'closed');
  assert.equal(year.energy.account.closed,true);
  const active=activeProcesses(year);
  for(const g of w.groups)assert.ok(active.includes(g.id),g.type);
  assert.ok(year.materials.some(m=>m.material===product&&m[destination]>1));
  const keys=design.edges.filter(e=>!e.groupId).flatMap(e=>e.materials.map(m=>[e.from,e.to,m].join('/')));
  assert.equal(new Set(keys).size,keys.length);
  for(const [i,a] of design.groups.entries())for(const b of design.groups.slice(i+1)){
    assert.ok(2*Math.abs(a.x-b.x)>=a.width+b.width||2*Math.abs(a.y-b.y)>=a.height+b.height,a.type+' / '+b.type);
  }
  const record=JSON.parse(JSON.stringify({scenario:'empty',version:SAVE_VERSION,world:design}));
  assert.ok(readSavedWorld(record,'empty'));
  const again=run(design,active);
  assert.equal(again.report.state,'info',again.report.summary);
  assert.equal(again.design,undefined);
  return design.groups.map(g=>g.type);
}

test('P.R. cannot replace an empty site or override an intentional shutdown',()=>{
  for(const w of [plant(),plant('source')])assert.equal(run(w).design,undefined);
  const w=plant('card:3.03');
  setGroupOnline(w,w.groups[0].id,false);
  const stopped=run(w);
  assert.equal(stopped.design,undefined);
  assert.equal(stopped.report.state,'partial');
  assert.ok(stopped.report.details.some(d=>d.groupId===w.groups[0].id));
});

test('P.R. leaves the starter and both 30 Mt/y references unchanged',()=>{
  for(const w of [createWorld(),createReferenceWorld('grid'),createReferenceWorld('island')]){
    const out=run(withSitePolicy(w));
    assert.equal(out.report.state,'info');
    assert.equal(out.design,undefined);
  }
});

test('P.R. supplies two isomerization units with one shared train from crude to dispatch',()=>{
  const types=verify(plant('card:3.03','card:3.03'),M.isomerate);
  for(const type of ['source','card:1.04','card:2.01'])assert.equal(types.filter(t=>t===type).length,1);
  assert.equal(types.filter(t=>['avt','elouAt','at','card:1.02'].includes(t)).length,1);
  assert.ok(!types.some(t=>['import:naphtha','import:sweetNaphtha','import:lightNaphtha','dispatch:hydrogen'].includes(t)));
});

test('P.R. splits residue between the marine fuel mixer and its own visbreaker without a late stall',()=>{
  const types=verify(plant('card:1.08'),M.bunkerFuel);
  assert.ok(types.includes('card:4.10'));
  assert.ok(!types.includes('import:visResidue'));
});

test('P.R. uses the existing atmospheric section to feed kerosene HDS',()=>{
  const types=verify(plant('avt','card:2.03'),M.sweetKerosene);
  assert.ok(!types.includes('import:kerosene'));
  assert.equal(types.filter(t=>['avt','elouAt','at','card:1.02'].includes(t)).length,1);
});

test('The routing estimate includes the mass of air carried through flue gas exchangers',()=>{
  for(const [type,ratio] of [['card:5.05',18.25],['card:5.06',16.69]]){
    const w=plant();
    buildGroup(w,type,0,0,{capacityTph:100});
    const gas=currentPortDuties(w).outlets.find(p=>p.material===M.flueGas);
    assert.ok(Math.abs(gas.capacity*3600-ratio*100)<1e-6);
  }
});

test('Cancelling during construction leaves even the inlet quotas of new reactors untouched',()=>{
  const w=plant('avt','gasoline','blend','diesel');
  const original=structuredClone(w);
  const job=commissionJob(w);
  let next;
  do{next=job.next();}while(!next.done&&!next.value.message.includes('360 суток'));
  assert.equal(next.done,false);
  job.return();
  assert.deepEqual(w,original);
});

test('A boiler supplies gas and steam to capture, on condensate make-up from a cold start',()=>{
  const types=verify(plant('card:6.08'),M.capturedCO2,'offsite');
  assert.ok(types.includes('card:5.05'));
  assert.ok(types.includes('import:steamCondensate'));
  assert.ok(!types.includes('import:flueGas'));
});

test('P.R. keeps dedicated hydrogen and sulfur plants supplied through both diesel seasons',()=>{
  const w=plant();
  const annual=[['avt',3000],['gasoline',560],['blend',320],['diesel',1000],['card:2.09',10],['card:2.12',9.4]];
  for(const [i,[type,kt]] of annual.entries()){
    const capacityTph=kt*1000/OPERATING_HOURS/(ratedProduct(type)?.yieldPerT??1);
    buildGroup(w,type,2200*i,0,{capacityTph});
  }
  const {report,design,verified}=run(w);
  assert.equal(report.state,'success',JSON.stringify(report.details));
  assert.deepEqual(design.groups.slice(0,w.groups.length),w.groups);
  for(const type of ['card:2.09','card:2.12'])assert.equal(design.groups.filter(g=>g.type===type).length,1);
  assert.ok(!design.groups.some(g=>['import:hydrogen','import:acidGas','dispatch:hydrogen','dispatch:acidGas'].includes(g.type)));
  const year=periodReport({...design,...verified.world},'year',0);
  const row=m=>year.materials.find(s=>s.material===m);
  assert.equal(massAccount(year).state,'closed');
  assert.ok(year.energy.account.closed);
  assert.ok(row(M.crude).received>3e6);
  assert.ok(year.balance.sold>3e6);
  assert.ok(row(M.hydrogen).consumed>6000);
  assert.equal(row(M.hydrogen).sold,0);
  assert.equal(row(M.acidGas).offsite,0);
  assert.ok(row(M.acidGas).consumed>9000);
  assert.ok(row(M.sulfur).sold>8500);
  assert.equal(run(design,activeProcesses(year)).report.state,'info');
});

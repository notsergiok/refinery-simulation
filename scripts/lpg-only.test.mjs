import assert from 'node:assert/strict';
import test from 'node:test';
import {buildGroup,connect,createEmptyWorld,portMaterials} from '../engine.mjs';
import {M,MATERIAL_PHASES} from '../scenario-data.mjs';
import {applyHookup,planHookup} from '../hookup-plan.mjs';
import {optimizeNetwork} from '../production-network.mjs';
import {readSavedWorld,SAVE_VERSION} from '../saved-world.mjs';
import {fractionationReport} from '../game-ledger-fractionation-view.mjs';
import {recordProcessing,periodReport,resetLedger} from '../game-ledger.mjs';
import {useLpgOnly} from './lpg-only.mjs';

const combined='card:1.05',lpg='card:1.05:lpg';
const world=()=>Object.assign(createEmptyWorld(),{engineeringMode:true});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' ≠ '+b);

test('LPG-only train fits 100 t feed and exports all four cuts without a stabilizer cofeed',()=>{
  const w=world(),g=buildGroup(w,lpg,0,0);
  applyHookup(w,planHookup(w));
  const r=optimizeNetwork(w,{purchases:{[M.lpg]:{minT:100,maxT:100}}});
  assert.equal(r.status,'optimal');
  near(r.residualT,0);
  assert.deepEqual(r.purchases.map(p=>p.material),[M.lpg]);
  const expected={[M.propane]:42,[M.naturalGasoline]:2,[M.iButane]:18,[M.nButane]:38};
  assert.equal(r.sales.length,4);
  resetLedger(w);
  for(const n of w.nodes.filter(n=>n.groupId===g.id&&n.recipe))recordProcessing(w,n,100);
  const report=fractionationReport(periodReport(w,'year').streams,w.groups);
  near(report.inputT,100);
  near(report.outputT,100);
  near(report.cutsT,100);
  for(const [m,t] of Object.entries(expected)){
    near(r.sales.find(s=>s.material===+m).tonnes,t);
    near(report.output[m],t);
  }
});

function link(w,src,dst,m){
  const from=w.nodes.find(n=>n.type===src&&portMaterials(n,'outputs').includes(m));
  const to=w.nodes.find(n=>n.type===dst&&portMaterials(n,'inputs').includes(m));
  return connect(w,from.id,to.id,MATERIAL_PHASES[m],[m]);
}

function site(){
  const w=world();
  const g=buildGroup(w,combined,0,0,{capacityTph:30});
  const producer=buildGroup(w,'card:3.01',-4500,0);
  buildGroup(w,'dispatch:iButane',4500,0);
  link(w,'card:3.01',combined,M.lpg);
  link(w,combined,'dispatch:iButane',M.iButane);
  const mapping={units:[{groupId:g.id,type:combined}]};
  const groups=[{id:g.id,load:0},{id:producer.id,load:0.7}];
  return {w,g,mapping,groups};
}

test('offline conversion preserves existing LPG supply, product outlets, IDs, installed rate and save format',()=>{
  const {w,g,mapping,groups}=site(),notes=[];
  const lines=structuredClone(w.edges.filter(e=>!e.groupId));
  const nodes=w.nodes.map(n=>n.id);
  assert.deepEqual(useLpgOnly(w,mapping,notes,{groups}),[g.id]);
  assert.deepEqual(w.edges.filter(e=>!e.groupId),lines);
  assert.deepEqual(w.nodes.map(n=>n.id),nodes);
  assert.equal(g.type,lpg);
  assert.equal(g.sizing.capacityTph,30);
  assert.equal(mapping.units[0].type,lpg);
  assert.equal(notes.length,1);
  assert.deepEqual(useLpgOnly(w,mapping,notes,{groups}),[]);
  const saved=JSON.parse(JSON.stringify({scenario:'sample',version:SAVE_VERSION,world:w}));
  const restored=readSavedWorld(saved,'sample');
  assert.equal(restored.world.groups.find(r=>r.id===g.id).type,lpg);
});

test('repair respects review exclusions, active plans, nonempty sites and existing stabilizer connections',()=>{
  const {w,g,mapping,groups}=site();
  const repair=options=>useLpgOnly(w,mapping,[],{groups,...options});
  assert.deepEqual(repair({lpgOnly:false}),[]);
  assert.deepEqual(repair({lpgOnly:['other']}),[]);
  assert.deepEqual(repair({groups:[{id:g.id,load:0.5},groups[1]]}),[]);
  assert.deepEqual(repair({groups:[groups[0],{id:groups[1].id,load:0}]}),[]);
  w.time=1;
  assert.throws(()=>repair(),/пустая схема/);
  w.time=0;
  buildGroup(w,'import:unstableNaphtha',0,4500);
  link(w,'import:unstableNaphtha',combined,M.unstableNaphtha);
  assert.deepEqual(repair(),[]);
  assert.equal(g.type,combined);
});

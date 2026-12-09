import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyWorld, buildGroup, connect, redirectMaterial, connectionOptions, lineCost, step, totals,
} from './engine.mjs';
import { possibleRoutes, unambiguousRoutes } from './connections-view.mjs';
import { M, MATERIAL_PHASES } from './scenario-data.mjs';

const near=(actual,expected,tol=1e-7)=>assert.ok(Math.abs(actual-expected)<tol,`${actual} ≠ ${expected}`);
const positions={source:[-1250,0],waterSupply:[-900,-380],wastewater:[-320,-420],
  train:[-320,0],primaryStorage:[580,0],primaryRail:[1220,0],coker:[600,810]};

function buildFirstStage(type) {
  const w=createEmptyWorld(), groups={};
  function build(name,key=name) {
    return groups[name]=buildGroup(w,key,...positions[name]);
  }
  build('source');
  if(type!=='at'){build('waterSupply');build('wastewater');}
  build('train',type);build('primaryStorage');build('primaryRail');
  function wire(source,sourcePort,destination,destPort,material) {
    const group=groups[source];
    const route=possibleRoutes(w,group,false).find(r=>r.a.key===sourcePort&&r.b.groupId===groups[destination].id&&r.b.key===destPort&&r.i===M[material]);
    assert.ok(route,`${source}.${sourcePort} → ${destination}.${destPort} · ${material}`);
    assert.equal(route.kind,MATERIAL_PHASES[M[material]]);
    return connect(w,route.from.id,route.to.id,route.kind,[route.i]);
  }
  wire('source','out','train','feed','crude');
  if(type!=='at'){
    wire('waterSupply','water','train','water','water');
    wire('train','desalter','wastewater','brine','brine');
  }
  const grades=type==='avt'?{naphtha:'over',distillate:'strip',vgo:'vac',vacuumResidue:'vac'}:
    {naphtha:'over',distillate:'strip',atmosphericResidue:'bottom'};
  for(const [grade,port] of Object.entries(grades)){
    wire('train',port,'primaryStorage',grade,grade);
    wire('primaryStorage',grade+'Out','primaryRail',grade+'In',grade);
  }
  return {w,groups,wire,build,grades};
}

for(const type of ['at','elouAt','avt']) test(`empty site can run a ${type} train and sell all its primary fractions`,()=>{
  const {w,grades}=buildFirstStage(type);
  step(w,900);
  near(totals(w).error,0);
  assert.ok(w.distilledTonnes>1);
  assert.ok(Object.keys(grades).every(k=>w.soldByMaterial[M[k]]>0));
  assert.equal(w.inputByMaterial[M.water]>0,type!=='at');
  assert.equal(w.offsiteByMaterial[M.brine]>0,type!=='at');
});

test('filled primary-fraction route can be replaced without splitting, double spending or losing mass',()=>{
  const {w,build}=buildFirstStage('avt');
  step(w,900);
  const old=w.edges.find(e=>e.groupId===null && e.materials.includes(M.vacuumResidue) &&
    w.nodes.find(n=>n.id===e.to)?.type==='primaryRail');
  const group=build('coker');
  const feed=w.nodes.find(n=>n.groupId===group.id && n.key==='feed');
  const source=w.nodes.find(n=>n.id===old.from);
  const held=old.cells.reduce((v,c)=>v+c[M.vacuumResidue],0);
  const sale=w.soldByMaterial[M.vacuumResidue], recovered=w.recovered;
  assert.ok(held>0);
  const cash=w.cash,cost=lineCost(source,feed);
  w.cash=cost-1;
  assert.throws(()=>redirectMaterial(w,old.id,M.vacuumResidue,feed.id,'heavy'));
  assert.ok(w.edges.includes(old));assert.equal(w.recovered,recovered);
  w.cash=cash;
  const replacement=redirectMaterial(w,old.id,M.vacuumResidue,feed.id,'heavy');
  assert.equal(w.edges.includes(old),false);assert.equal(replacement.to,feed.id);
  near(w.recovered,recovered+held);near(w.cash,cash-cost);
  step(w,200);
  assert.ok(w.soldByMaterial[M.vacuumResidue]>=sale);
  assert.ok(w.nodes.some(n=>n.type==='coker' && n.processedTonnes>0));
  near(totals(w).error,0);
});

test('wizard exposes only material streams crossing real group boundaries',()=>{
  const w=createEmptyWorld();
  const a=buildGroup(w,'avt',0,0),b=buildGroup(w,'avt',1400,0);
  const get=(group,key)=>w.nodes.find(n=>n.groupId===group.id && n.key===key).id;
  // Desalted crude leaves the desalter only along an internal line.
  assert.deepEqual(connectionOptions(w,get(a,'desalter'),get(b,'heater'),'liquid'),[]);
});

test('batch wiring offers independent products to one neighbour and excludes an existing outlet branch',()=>{
  const w=createEmptyWorld(), upstream=buildGroup(w,'avt',0,0);
  const a=buildGroup(w,'primaryStorage',1500,0),b=buildGroup(w,'primaryStorage',1500,900);
  let routes=possibleRoutes(w,upstream,false);
  const bulk=unambiguousRoutes(w,routes,a.id);
  assert.deepEqual(bulk.map(r=>r.i).sort((x,y)=>x-y),[M.naphtha,M.distillate,M.vgo,M.vacuumResidue].sort((x,y)=>x-y));
  const other=routes.find(r=>r.i===M.vgo && r.b.groupId===b.id);
  connect(w,other.from.id,other.to.id,other.kind,[other.i]);
  routes=possibleRoutes(w,upstream,false);
  assert.ok(routes.some(r=>r.i===M.vgo && r.b.groupId===a.id));
  assert.ok(!unambiguousRoutes(w,routes,a.id).some(r=>r.i===M.vgo));
});

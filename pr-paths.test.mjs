import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,createEmptyWorld,setGroupOnline} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {applyHookup,planHookup} from './hookup-plan.mjs';
import {optimizeNetwork} from './production-network.mjs';
import {productionPaths} from './pr-paths.mjs';

function site(...entries){
  const world=createEmptyWorld();
  world.engineeringMode=true;
  for(const [i,entry] of entries.entries()){
    const [type,capacityTph]=Array.isArray(entry)?entry:[entry];
    buildGroup(world,type,2000*i,0,capacityTph?{capacityTph}:{});
  }
  return world;
}
const types=paths=>paths.map(p=>p.type);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b);

test('P.R. shares the two cuts of hydrotreated naphtha without doubling the CDU',()=>{
  const w=site(['card:3.03',42],['card:3.01',58],'blend');
  const saved=structuredClone(w);
  const paths=productionPaths(w);
  assert.deepEqual(w,saved);
  assert.deepEqual(productionPaths(w),paths);
  assert.deepEqual(types(paths),['elouAt','card:2.01','card:1.04']);
  const [column,hds,splitter]=paths;
  near(splitter.capacityTph,100);
  near(hds.capacityTph,100/.997);
  near(column.capacityTph,100/.997/.192);
  assert.equal(column.targetType,hds.type);
  assert.equal(hds.targetType,splitter.type);
  assert.equal(splitter.targetType,'card:3.03');
  for(const p of paths){
    assert.equal(p.origin,w.groups[0].id);
    assert.equal(w.nodes.find(n=>n.id===p.nodeId).groupId,p.origin);
    buildGroup(w,p.type,2000*w.groups.length,0,{capacityTph:p.capacityTph});
  }
  const plan=applyHookup(w,planHookup(w));
  assert.deepEqual(plan.issues,[]);
  assert.deepEqual(new Set(plan.builds.filter(b=>b.type.startsWith('import:')).map(b=>b.type)),
    new Set(['import:hydrogen','import:crude','import:water']));
  const run=optimizeNetwork(w,{objective:'throughput'});
  assert.equal(run.status,'optimal');
  assert.equal(run.groups.length,6);
  for(const g of run.groups)assert.ok(g.throughputT>0,g.type);
  assert.deepEqual(productionPaths(w),[]);
});

test('P.R. adds parallel consumers but respects installed supply and the primary lock',()=>{
  const iso=['card:3.03',21];
  const parallel=productionPaths(site(iso,iso));
  near(parallel.at(-1).capacityTph,100);
  assert.deepEqual(productionPaths(site(iso),{allowPrimary:false}),[]);
  const limited=productionPaths(site(['avt',100],['avt',100],iso),{allowPrimary:false});
  assert.deepEqual(types(limited),['card:2.01','card:1.04']);
  near(limited[0].capacityTph,.192*200);
  near(limited[1].capacityTph,.192*200*.997);
});

test('P.R. respects a stopped upstream plant and accepts a qualified gasoil substitute',()=>{
  const w=site('avt','card:2.04');
  setGroupOnline(w,w.groups[0].id,false);
  assert.deepEqual(productionPaths(w),[]);
  assert.deepEqual(productionPaths(site('import:lightGasOil','card:2.04')),[]);
  const fresh=productionPaths(site(['card:2.04',100]));
  assert.deepEqual(types(fresh),['elouAt']);
  near(fresh[0].capacityTph,100/.301);
  const simultaneous=productionPaths(site(['card:2.05',100]));
  near(simultaneous[0].capacityTph,125/.301);
});

test('P.R. sizes the separately metered 20% coker cut alongside virgin VGO',()=>{
  const paths=productionPaths(site(['card:2.07:cokerGasOil',100]));
  assert.deepEqual(types(paths),['avt','card:4.07']);
  assert.equal(paths[0].material,M.vgo);
  assert.equal(paths[1].material,M.cokerHeavy);
  near(paths[1].requiredTph,25);
  near(paths[1].capacityTph,25/.2905);
  assert.ok(paths[0].capacityTph*.283>=100);
  near(paths[0].capacityTph*.224,paths[1].capacityTph);
});

test('P.R. reuses atmospheric residue for bitumen and preserves the grade of oil feed',()=>{
  const bitumen=productionPaths(site('at','card:5.02'),{allowPrimary:false});
  assert.deepEqual(types(bitumen),['card:1.03','card:4.10']);
  assert.deepEqual(bitumen.map(s=>s.inputMaterial),[M.vacuumResidue,M.visResidue]);
  const oil=productionPaths(site('card:5.03')).at(-1);
  assert.equal(oil.type,'card:5.01');
  assert.equal(oil.material,M.deasphaltedOil);
  assert.equal(oil.inputMaterial,M.oilDistillate);
});

test('P.R. distinguishes refinery gas, gas fractionation, polymer pyrolysis and flue gas',()=>{
  assert.deepEqual(types(productionPaths(site('psa'))),['elouAt','gasoline']);
  assert.deepEqual(types(productionPaths(site('card:3.04'))),['elouAt','card:4.07','card:1.05:lpg']);
  assert.deepEqual(types(productionPaths(site('import:lpg','card:3.04'))),['card:1.05:lpg']);
  assert.deepEqual(types(productionPaths(site('card:6.06'))),['card:6.05']);
  assert.deepEqual(types(productionPaths(site('card:6.08'))),['card:5.05']);
  assert.deepEqual(productionPaths(site('card:5.05')),[]);
  assert.deepEqual(productionPaths(site('card:6.06'),{exclude:['card:6.05']}),[]);
});

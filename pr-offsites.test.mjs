import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,connect,createEmptyWorld,portMaterials,step,totals} from './engine.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {planHookup} from './hookup-plan.mjs';
import {completeOffsites} from './pr-offsites.mjs';

function plant(...types){
  const w=createEmptyWorld();
  w.engineeringMode=true;
  for(const [i,item] of types.entries()){
    const [type,capacityTph]=Array.isArray(item)?item:[item];
    buildGroup(w,type,1800*i,0,{capacityTph});
  }
  return w;
}
const groups=w=>w.groups.map(g=>g.type);
const line=(w,a,b,m)=>w.edges.find(e=>!e.groupId&&e.materials.includes(m)&&
  w.nodes.find(n=>n.id===e.from).type===a&&w.nodes.find(n=>n.id===e.to).type===b);

function commission(w){
  const before=structuredClone(w);
  const result=completeOffsites(w);
  assert.deepEqual(result.issues,[]);
  assert.deepEqual(result.addedGroups,w.groups.slice(before.groups.length).map(g=>g.id));
  assert.deepEqual(result.addedEdges,w.edges.slice(before.edges.length).filter(e=>!e.groupId).map(e=>e.id));
  assert.equal(result.cost,w.construction-before.construction);
  assert.deepEqual(w.groups.slice(0,before.groups.length),before.groups);
  // The solver reserves product hold-up in hydrogen reactors on first use.
  const settings=({id,setting,capacity,nominalRate,online})=>({id,setting,capacity,nominalRate,online});
  assert.deepEqual(w.nodes.slice(0,before.nodes.length).map(settings),before.nodes.map(settings));
  const installed=structuredClone(w);
  assert.equal(planHookup(w).status,'complete');
  assert.equal(completeOffsites(w).cost,0);
  assert.deepEqual(w,installed);
  return result;
}

test('P.R. builds one shared crude park, water supply, treatment and grade-separated rail lanes for large trains',()=>{
  const w=plant(['avt',3750],['avt',3750]);
  commission(w);
  assert.deepEqual(groups(w).slice(2).sort(),['source','import:water','wastewater','primaryStorage','primaryRail'].sort());
  assert.ok(Math.abs(w.groups.find(g=>g.type==='source').sizing.capacityTph-7500)<1e-6);
  for(const m of [M.naphtha,M.distillate,M.vgo,M.vacuumResidue]){
    assert.ok(line(w,'avt','primaryStorage',m));
    assert.ok(line(w,'primaryStorage','primaryRail',m));
  }
  assert.ok(w.nodes.some(n=>n.type==='primaryRail'&&n.equipmentCount>1));
  step(w,1200);
  assert.ok(w.offsite>0&&w.soldByMaterial[M.naphtha]>0&&w.soldByMaterial[M.vgo]>0);
  assert.ok(Math.abs(totals(w).error)<1e-7);
});

test('P.R. preserves a manual crude line and shares the available supply before buying more',()=>{
  const w=plant(['source',150],'avt','avt','primaryStorage','primaryRail');
  const from=w.nodes.find(n=>n.type==='source'&&portMaterials(n,'outputs').includes(M.crude));
  const to=w.nodes.find(n=>n.type==='avt'&&portMaterials(n,'inputs').includes(M.crude));
  const e=connect(w,from.id,to.id,MATERIAL_PHASES[M.crude],[M.crude]);
  const saved=structuredClone(e);
  const result=commission(w);
  assert.deepEqual(e,saved);
  assert.ok(result.warnings.some(i=>i.code==='split-feed'&&i.material===M.crude));
  assert.deepEqual(groups(w).slice(5).sort(),['import:water','wastewater']);
  assert.equal(w.edges.filter(e=>e.from===from.id).length,2);
});

test('P.R. routes refinery products via the final park and rail without purchases of available cuts',()=>{
  const w=plant('avt','gasoline','blend','diesel');
  commission(w);
  for(const m of [M.gasoline,M.diesel])assert.ok(line(w,'tank','market',m));
  assert.ok(line(w,'avt','gasoline',M.naphtha)&&line(w,'avt','diesel',M.distillate));
  assert.deepEqual(groups(w).filter(t=>t.startsWith('import:')).sort(),['import:hydrogen','import:water']);
  step(w,1500);
  assert.ok(w.soldByMaterial[M.diesel]>0&&w.soldByMaterial[M.gasoline]>0);
  assert.ok(Math.abs(totals(w).error)<1e-7);
});

test('P.R. leaves cold-start steam as reserve after the internal recycle becomes available',()=>{
  const w=plant('card:1.03','card:5.06');
  commission(w);
  const reserve=line(w,'import:steam','card:1.03',M.steam);
  assert.equal(reserve.headerInletPriority,'surplus');
  step(w,1200);
  assert.ok(reserve.rate<1e-8);
  assert.ok(line(w,'card:5.06','card:1.03',M.steam).rate>0);
  assert.ok(Math.abs(totals(w).error)<1e-7);
});

test('P.R. recovers surplus hydrogen on site even if a vacant export terminal is closer',()=>{
  const w=plant('card:2.09','dispatch:hydrogen');
  commission(w);
  assert.ok(!line(w,'card:2.09','dispatch:hydrogen',M.hydrogen));
  assert.ok(line(w,'card:2.09','offsites',M.hydrogen));
  step(w,900);
  assert.ok(w.offsiteByMaterial[M.hydrogen]>0);
  assert.equal(w.soldByMaterial[M.hydrogen],0);
  assert.ok(Math.abs(totals(w).error)<1e-7);
});

test('P.R. honours the power source restrictions on the reference sites',()=>{
  for(const mode of ['grid','island']){
    const w=plant('card:2.09');
    w.reference={mode};
    const {issues}=completeOffsites(w);
    assert.ok(!groups(w).includes('dispatch:hydrogen'));
    assert.equal(groups(w).includes('import:methane'),mode==='grid');
    if(mode==='grid')assert.ok(line(w,'card:2.09','offsites',M.hydrogen));
    else assert.ok(issues.some(i=>i.material===M.methane&&i.code==='missing'));
  }
});

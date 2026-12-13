import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {buildGroup,createEmptyWorld} from './engine.mjs';
import {hiddenUtilities,isUtilityStream} from './map-streams.mjs';
import {layoutPipes,visiblePipeRoutes} from './pipe-routing.mjs';
import {markUnderpasses} from './map-flow.mjs';

test('service visibility follows the physical line and keeps the full mixed product stream',()=>{
  for(const m of [M.water,M.steam,M.hpSteam,M.deminWater,M.air,M.oxygen,M.hydrogen,M.brine,M.reactionWater,M.steamCondensate,M.spentCatalyst,M.loss])
    assert.equal(isUtilityStream({materials:[m],cells:[]}),true);
  for(const m of [M.crude,M.desalted,M.vgo,M.sweetDiesel,M.diesel,M.finishedDiesel,M.ethanol,M.mtbe,M.lipidFeed,M.methane,M.fuelGas,M.lpg,M.coke,M.ts1,M.jetA1,M.sulfur,M.polyethylene,M.electrode])
    assert.equal(isUtilityStream({materials:[m],label:'Вода'}),false);
  assert.equal(isUtilityStream({materials:[M.water,M.steam]}),true);
  assert.equal(isUtilityStream({materials:[M.water,M.crude],cells:[{[M.water]:1}]}),false);
  assert.equal(isUtilityStream({materials:[M.vgo,M.hydrogen]}),false);
  assert.equal(isUtilityStream({schematic:true,streamType:'steam',label:'Этилен и водяной пар'}),false);
  assert.equal(isUtilityStream({schematic:true,streamType:'power'}),true);
});

test('hide service links and dedicated ports without hiding shared equipment or mutating the site',()=>{
  const w=createEmptyWorld();
  w.engineeringMode=true;
  buildGroup(w,'card:1.02',0,0);
  buildGroup(w,'card:1.01',-1800,0);
  buildGroup(w,'card:5.06',1800,0);
  const before=structuredClone(w);
  const hidden=hiddenUtilities(w);
  const steam=w.edges.find(e=>e.schematic&&e.label==='Пар к дизелю');
  const water=w.edges.find(e=>e.materials?.length===1&&e.materials[0]===M.water);
  const air=w.edges.find(e=>e.schematic&&e.label==='Воздух для горения');
  for(const e of [steam,water,air]){
    assert.ok(hidden.has(e.id));
    assert.ok(hidden.has(e.from));
    assert.ok(!hidden.has(e.to));
  }
  const mixed=w.edges.find(e=>e.materials?.includes(M.crude)&&e.materials.includes(M.water));
  assert.ok(!hidden.has(mixed.id));
  assert.deepEqual(w,before);
  w.edges.push({id:'aux',from:steam.from,to:water.to,materials:[M.crude]});
  assert.ok(!hiddenUtilities(w).has(steam.from));
});

test('display filtering removes crossing gaps and humps only at hidden intersections',()=>{
  const routes=new Map([
    ['bottom',{centerline:[[0,0],[200,0]]}],
    ['middle',{centerline:[[40,-30],[40,30]]}],
    ['top',{centerline:[[100,-30],[100,30]]}]
  ]);
  const full=visiblePipeRoutes(routes,new Set());
  markUnderpasses(full);
  const before=structuredClone(full);
  const visible=visiblePipeRoutes(full,new Set(['middle']));
  markUnderpasses(visible);
  assert.deepEqual(visible.get('bottom').spans[0].gaps,[100]);
  assert.deepEqual(visible.get('top').bridges,[[100,0]]);
  const noLower=visiblePipeRoutes(full,new Set(['bottom']));
  assert.deepEqual(noLower.get('middle').bridges,[]);
  assert.deepEqual(noLower.get('top').bridges,[]);
  assert.deepEqual(full,before);
});

test('both layout modes preserve all remaining sockets and lanes when a utility is hidden',()=>{
  const nodes=['a','b','c'].map((id,i)=>({id,x:i*300,y:0}));
  const edges=[{id:'water',from:'a',to:'b',materials:[M.water]},
    {id:'oil',from:'a',to:'b',materials:[M.crude]},
    {id:'residue',from:'b',to:'c',materials:[M.vacuumResidue]}];
  const site={nodes,edges,groups:[]};
  for(const mode of [undefined,'optimized']){
    const full=layoutPipes(site,{mode});
    const filtered=visiblePipeRoutes(full,hiddenUtilities(site));
    assert.deepEqual([...filtered.keys()],['oil','residue']);
    for(const [id,r] of filtered)assert.deepEqual(r.centerline,full.get(id).centerline);
  }
});

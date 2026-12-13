import {test} from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {createWorld, createEmptyWorld, addNode, buildGroup, connect, step, totals, MATERIALS} from './engine.mjs';
import {insertBlueprint} from './blueprint.mjs';
import {readSavedWorld, SAVE_VERSION} from './saved-world.mjs';
import {snapshotProductionControls,restoreProductionControls} from './production-controls.mjs';
import {layoutCandidates} from './auto-layout.mjs';
import {applySchemeLayout} from './scheme-optimizer.mjs';

const scenario='urals-dual-avt-5mt-v1';
// Old starts have the full middle cut in the diesel line. Keep every
// tonne, including the kerosene currently held by the two new pipes.
function pooledWorld(world){
  const w=structuredClone(world);
  for(const side of w.nodes.filter(n=>n.key==='kero')){
    const unit=key=>w.nodes.find(n=>n.groupId===side.groupId&&n.key===key);
    const tower=unit('tower'),strip=unit('strip');
    let held=side.stock[M.kerosene];
    for(const e of w.edges)if(e.from===side.id||e.to===side.id)
      for(const cell of e.cells)held+=cell[M.kerosene];
    tower.stock[M.distillate]+=tower.stock[M.kerosene]+held;
    tower.stock[M.kerosene]=0;
    const cuts=new Map(tower.recipe.outputs);
    cuts.set(M.distillate,cuts.get(M.kerosene)+cuts.get(M.distillate));
    cuts.delete(M.kerosene);
    tower.recipe={...tower.recipe,outputs:[...cuts]};
    tower.outputs=tower.outputs.filter(m=>m!==M.kerosene);
    strip.inputs=[M.distillate];
    w.nodes=w.nodes.filter(n=>n!==side);
    w.edges=w.edges.filter(e=>e.from!==side.id&&e.to!==side.id);
    const group=w.groups.find(g=>g.id===side.groupId);
    if(group.sizing)group.sizing.equipment=group.sizing.equipment.filter(n=>n.key!=='kero');
  }
  assert.ok(Math.abs(totals(w).stored-totals(world).stored)<1e-10);
  return w;
}

function legacyRecord(world) {
  const w=pooledWorld(world);
  const vectors=[w.inputByMaterial,w.offsiteByMaterial,w.soldByMaterial];
  for(const n of w.nodes)vectors.push(n.stock,n.finished,n.boundaryByMaterial);
  for(const e of w.edges)vectors.push(...e.cells);
  for(const a of vectors)if(a)a.length=26;
  return {version:4,scenario,world:w,paused:true};
}

test('existing plant keeps stock in every pipe, accumulated sales and the current operating point after upgrade',()=>{
  const record=legacyRecord(createWorld()), before=structuredClone(record.world);
  const loaded=readSavedWorld(record,scenario);
  assert.equal(loaded.version,SAVE_VERSION);
  const w=loaded.world;
  assert.deepEqual(totals(w),totals(before));
  for (const [j,old] of before.nodes.entries()){
    const n=w.nodes[j];
    assert.equal(n.id,old.id);
    for (const key of ['stock','finished','boundaryByMaterial'])if(n[key]){
      assert.deepEqual(n[key].slice(0,26),old[key]);
      assert.equal(n[key].length,MATERIALS.length);
      assert.ok(n[key].slice(26).every(x=>x===0));
    }
  }
  for(const [j,old] of before.edges.entries())for(const [k,c] of w.edges[j].cells.entries()){
    assert.equal(w.edges[j].id,old.id);
    assert.equal(c.length,MATERIALS.length);
    assert.deepEqual(c.slice(0,26),old.cells[k]);
  }
  assert.equal(w.nodes.filter(n=>n.key==='kero').length,2);
  step(w,10);
  assert.ok(w.sold>before.sold);
  assert.ok(Math.abs(totals(w).error)<1e-6);
  assert.ok(readSavedWorld(JSON.parse(JSON.stringify(loaded)),scenario));
});

test('legacy process diagrams become working groups once and retain selection, money and site location',()=>{
  const world=createEmptyWorld();
  const old=insertBlueprint(world,'2.01',3020,-900,26);
  const id=old.id, selected=world.nodes[0].id;
  const record=legacyRecord(world);
  record.selected=selected;
  const balance=totals(record.world);
  const result=readSavedWorld(record,scenario);
  const group=result.world.groups.find(g=>g.id===id);
  assert.equal(group.type,'card:2.01');
  assert.equal(group.x,3020);assert.equal(group.y,-900);
  assert.ok(result.world.nodes.some(n=>n.id===result.selected));
  assert.ok(result.world.nodes.some(n=>n.groupId===id && n.recipe));
  assert.deepEqual(totals(result.world),balance);
  const next=JSON.parse(JSON.stringify(result));
  assert.deepEqual(readSavedWorld(next,scenario),result);
});

test('mismatched and incomplete saves are rejected before material vectors get extended',()=>{
  const record=legacyRecord(createEmptyWorld());
  assert.equal(readSavedWorld(record,'different-site'),null);
  record.world.soldByMaterial.pop();
  assert.equal(readSavedWorld(record,scenario),null);
  assert.equal(record.world.inputByMaterial.length,26);
});

test('old universal detached terminals accept the expanded catalogue while a dedicated receiver keeps its grade',()=>{
  const w=createEmptyWorld();
  const tank=addNode(w,'tank',0,0),sell=addNode(w,'market',400,0);
  tank.inputs=tank.inputs.slice(0,26);tank.outputs=tank.outputs.slice(0,26);
  sell.inputs=[2];
  const loaded=readSavedWorld(legacyRecord(w),scenario).world;
  assert.equal(loaded.nodes[0].inputs.length,MATERIALS.length);
  assert.equal(loaded.nodes[0].outputs.length,MATERIALS.length);
  assert.deepEqual(loaded.nodes[1].inputs,[2]);
});

test('version 5 keeps the in-transit diesel and wires its segregated industrial outlet to the existing rail terminal',()=>{
  const w=createEmptyWorld();w.cash=1e9;
  const park=buildGroup(w,'tank',0,0),rail=buildGroup(w,'market',1500,0);
  const part=(group,key)=>w.nodes.find(n=>n.groupId===group.id && n.key===key);
  const meter=part(park,'diesel'),pump=part(park,'dieselOut');
  const removed=new Set(['dieselA','dieselB','dieselMix','dieselIndustrialOut','dieselIndustrialIn','dieselIndustrial']);
  const oldBranch=w.edges.find(e=>e.from===part(park,'dieselA').id && e.to===pump.id);
  oldBranch.from=meter.id;oldBranch.cells[0][M.diesel]=.002;
  meter.stock[M.diesel]=.5;
  w.nodes=w.nodes.filter(n=>!removed.has(n.key));
  const ids=new Set(w.nodes.map(n=>n.id));
  w.edges=w.edges.filter(e=>ids.has(e.from)&&ids.has(e.to));
  connect(w,pump.id,part(rail,'dieselIn').id,'liquid',[M.diesel]);
  const before=totals(w),cash=w.cash;
  const record=readSavedWorld({version:5,scenario,world:w},scenario);
  assert.equal(record.version,SAVE_VERSION);
  assert.deepEqual(totals(w),before);
  assert.equal(w.cash,cash);
  assert.equal(oldBranch.cells[0][M.diesel],.002);
  assert.equal(oldBranch.from,part(park,'dieselA').id);
  assert.ok(w.edges.some(e=>e.from===part(park,'dieselIndustrialOut').id && e.to===part(rail,'dieselIndustrialIn').id));
  const saved=JSON.parse(JSON.stringify(record));
  assert.deepEqual(readSavedWorld(structuredClone(saved),scenario),saved);
});

test('version 6 adds the side draw once to sized, rearranged atmospheric trains and preserves plan undo',()=>{
  const model=Object.assign(createEmptyWorld(),{engineeringMode:true});
  for(const [i,type] of ['avt','elouAt','at','column'].entries())buildGroup(model,type,2000*i,0,{capacityTph:600});
  const w=pooledWorld(model);
  applySchemeLayout(w,layoutCandidates(w)[0]);
  w.productionUndo={controls:snapshotProductionControls(w),prices:{}};
  const tower=w.nodes.find(n=>n.key==='tower'),prior=tower.setting;
  tower.setting=prior/2;
  const oldLine=w.edges.find(e=>e.from===tower.id&&e.materials.includes(M.distillate));
  oldLine.cells[1][M.distillate]=.05;
  delete oldLine.materials;
  const before=totals(w),cash=w.cash;
  const record=readSavedWorld({version:6,scenario,world:w},scenario);
  assert.equal(record.version,SAVE_VERSION);
  assert.deepEqual(totals(w),before);
  assert.equal(w.cash,cash);
  assert.equal(tower.setting,prior/2);
  assert.deepEqual(oldLine.materials,[M.distillate]);
  assert.equal(oldLine.cells[1][M.distillate],.05);
  for(const g of w.groups){
    const nodes=w.nodes.filter(n=>n.groupId===g.id);
    const side=nodes.find(n=>n.key==='kero'),fresh=model.nodes.find(n=>n.groupId===g.id&&n.key==='kero');
    assert.equal(side.nominalRate,fresh.nominalRate);
    assert.equal(side.equipmentCount,fresh.equipmentCount);
    assert.equal(g.sizing.equipment.filter(e=>e.key==='kero').length,1);
    assert.deepEqual([side.siteX,side.siteY],[fresh.x,fresh.y]);
    assert.ok(nodes.every(n=>n===side||Math.abs(n.x-side.x)>=92||Math.abs(n.y-side.y)>=95));
    assert.equal(w.edges.find(e=>e.to===side.id).from,nodes.find(n=>n.key==='tower').id);
    const bypass=w.edges.find(e=>e.from===side.id);
    assert.equal(bypass.to,nodes.find(n=>n.key==='strip').id);
    assert.equal(bypass.receivedAs[M.kerosene],M.distillate);
    assert.equal(bypass.priority,'surplus');
  }
  const saved=JSON.parse(JSON.stringify(record));
  const second=readSavedWorld(structuredClone(saved),scenario);
  assert.deepEqual(second,saved);
  restoreProductionControls(second.world,second.world.productionUndo.controls);
  assert.equal(second.world.nodes.find(n=>n.id===tower.id).setting,prior);
});

for(const {versions,width,last,next} of [
  {versions:[5,6,7],width:118,last:'reactionWater',next:'calcinedCoke'},
  {versions:[8],width:128,last:'oilAdditive',next:'ts1'}
])test('saves v'+versions.join(',')+' retain '+last+' and extend every inventory and universal port',()=>{
  const w=createEmptyWorld();
  const group=buildGroup(w,'dispatch:'+last,120,40);
  const meter=w.nodes.find(n=>n.groupId===group.id&&n.key==='account');
  const tank=addNode(w,'tank',720,40),sale=addNode(w,'market',1160,40);
  assert.equal(M[last],width-1);
  assert.equal(M[next],width);
  tank.inputs.length=tank.outputs.length=sale.inputs.length=width;
  meter.stock[M[last]]=.05;
  w.edges[0].cells[1][M[last]]=.3;
  meter.boundaryByMaterial=Array(width).fill(0);
  meter.boundaryByMaterial[M[last]]=2;
  const field=meter.process==='sale'?'sold':'offsite';
  w[field]=w[field+'ByMaterial'][M[last]]=2;
  w.input=w.inputByMaterial[M[last]]=2.35;
  const vectors=world=>[world.inputByMaterial,world.offsiteByMaterial,world.soldByMaterial,
    ...world.nodes.flatMap(n=>[n.stock,n.finished,n.boundaryByMaterial]).filter(Boolean),
    ...world.edges.flatMap(e=>e.cells)];
  for(const v of vectors(w))v.length=width;
  const balance=totals(w);
  for(const version of versions){
    const record={version,scenario,world:structuredClone(w)};
    const loaded=readSavedWorld(record,scenario);
    assert.equal(loaded.version,SAVE_VERSION);
    assert.deepEqual(totals(loaded.world),balance);
    assert.deepEqual(loaded.world.edges[0].materials,[M[last]]);
    assert.deepEqual(loaded.world.nodes.find(n=>n.id===meter.id).inputs,[M[last]]);
    assert.equal(loaded.world.nodes.find(n=>n.id===sale.id).inputs.length,MATERIALS.length);
    assert.equal(loaded.world.nodes.find(n=>n.id===tank.id).outputs.length,MATERIALS.length);
    const original=vectors(w);
    for(const [index,v] of vectors(loaded.world).entries()){
      assert.equal(v.length,MATERIALS.length);
      assert.deepEqual(v.slice(0,width),original[index]);
      assert.ok(v.slice(width).every(x=>x===0));
    }
    const second=JSON.parse(JSON.stringify(loaded));
    assert.deepEqual(readSavedWorld(structuredClone(second),scenario),second);
    step(loaded.world,20);
    assert.ok(Math.abs(totals(loaded.world).error)<1e-8);
  }
  const malformed=structuredClone(w);
  malformed.edges[0].cells[0].pop();
  assert.equal(readSavedWorld({version:versions.at(-1),scenario,world:malformed},scenario),null);
  assert.equal(malformed.inputByMaterial.length,width);
  assert.equal(readSavedWorld({version:SAVE_VERSION,scenario,world:w},scenario),null);
});

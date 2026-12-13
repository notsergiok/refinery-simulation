import assert from 'node:assert/strict';
import test from 'node:test';
import {buildGroup,connect,createEmptyWorld,portMaterials,validReceiptMapping} from '../engine.mjs';
import {M,MATERIAL_PHASES} from '../scenario-data.mjs';
import {auditConnections,repairConnections} from './repair-connections.mjs';

function site(...types){
  const w=Object.assign(createEmptyWorld(),{engineeringMode:true});
  for(const [i,type] of types.entries())buildGroup(w,type,i*4000,0);
  return w;
}
function link(w,src,dst,grade,accepted=grade){
  const from=w.nodes.find(n=>n.type===src&&portMaterials(n,'outputs').includes(grade));
  const to=w.nodes.find(n=>n.type===dst&&portMaterials(n,'inputs').includes(accepted));
  return connect(w,from.id,to.id,MATERIAL_PHASES[grade],[grade]);
}

test('audit separates missing inlet, unreachable upstream and missing discharge',()=>{
  const w=site('card:1.04','card:2.01','import:hydrogen','import:naphtha');
  link(w,'card:2.01','card:1.04',M.sweetNaphtha);
  link(w,'import:hydrogen','card:2.01',M.hydrogen);
  const [split,hydro]=auditConnections(w);
  assert.equal(split.missing.length,0);
  assert.deepEqual(split.blocked.map(p=>p.material),[M.sweetNaphtha]);
  assert.equal(split.stranded.length,2);
  assert.deepEqual(hydro.missing.map(p=>p.material),[M.naphtha]);
  const {after,added}=repairConnections(w);
  assert.equal(added.length,1);
  assert.equal(after[0].blocked.length,0);
  assert.equal(after[0].stranded.length,2);
  assert.equal(after[1].reachable,false);
});

test('all cofeeds must be locally available before adding a branch, including on downstream units',()=>{
  const w=site('card:5.02','card:4.10','import:distillate','import:vacuumResidue');
  const n=w.groups.length;
  const {added}=repairConnections(w);
  assert.equal(added.length,2);
  assert(added.every(x=>x.toGroupId===w.groups[1].id));
  assert.equal(w.groups.length,n);
  buildGroup(w,'import:air',18000,0);
  const pass=repairConnections(w);
  assert(pass.added.some(x=>x.material===M.visResidue&&x.fromGroupId===w.groups[1].id));
  assert.equal(pass.after[0].missing.length,0);
  assert.equal(repairConnections(w).added.length,0);
});

test('repair keeps the original VGO assay on a declared substitute and preserves existing setpoints',()=>{
  const w=site('import:vgo','card:4.01','import:air','import:steam','dispatch:vgo');
  const sale=link(w,'import:vgo','dispatch:vgo',M.vgo);
  sale.productionTargets={[M.vgo]:2};
  const {added}=repairConnections(w);
  const branch=added.find(x=>x.material===M.vgo);
  assert.equal(branch.acceptedMaterial,M.fccFeed);
  const pipe=w.edges.find(e=>e.id===branch.id);
  assert.equal(pipe.priority,'branch');
  assert.equal(pipe.productionTargets[M.vgo],0);
  assert.equal(sale.productionTargets[M.vgo],2);
  assert(validReceiptMapping(pipe,w.nodes.find(n=>n.id===pipe.from),w.nodes.find(n=>n.id===pipe.to)));
});

test('internal kerosene return counts only when the distillate route reaches a terminal',()=>{
  const w=site('import:crude','at','dispatch:naphtha','dispatch:atmosphericResidue','dispatch:distillate');
  link(w,'at','dispatch:naphtha',M.naphtha);
  link(w,'at','dispatch:atmosphericResidue',M.atmosphericResidue);
  const {after}=repairConnections(w);
  assert.deepEqual(after[0].stranded.map(x=>x.material).sort(),[M.kerosene,M.distillate].sort());
  link(w,'at','dispatch:distillate',M.distillate);
  assert.equal(auditConnections(w)[0].reachable,true);
});

test('size a missing primary branch at the smaller installed duty, never the residual of another branch',()=>{
  const w=site();
  buildGroup(w,'import:crude',0,0,{capacityTph:475});
  buildGroup(w,'at',4000,0,{capacityTph:420});
  buildGroup(w,'at',8000,0,{capacityTph:500});
  const result=repairConnections(w);
  assert.deepEqual(result.added.map(x=>Math.round(w.edges.find(e=>e.id===x.id).throughput*3600)),[420,475]);
  w.time=1;
  assert.throws(()=>repairConnections(w),/без начальных запасов/);
});

test('a cold butane recycle needs a path from outside the loop to supply both plants',()=>{
  const w=site('card:3.04','card:3.05','import:hydrogen','import:c4OlefinCut','import:acidMakeup');
  link(w,'card:3.04','card:3.05',M.iButane);
  link(w,'card:3.05','card:3.04',M.nButane);
  link(w,'import:hydrogen','card:3.04',M.hydrogen);
  link(w,'import:c4OlefinCut','card:3.05',M.c4OlefinCut);
  link(w,'import:acidMakeup','card:3.05',M.acidMakeup);
  const cold=repairConnections(w);
  assert.equal(cold.added.length,0);
  assert.deepEqual(cold.after.flatMap(g=>g.blocked.map(p=>p.material)),[M.nButane,M.iButane]);
  buildGroup(w,'import:iButane',24000,0);
  const supplied=repairConnections(w);
  assert.deepEqual(supplied.added.map(x=>x.material),[M.iButane]);
  assert(supplied.after.every(g=>!g.blocked.length));
});

test('a documented second train can feed a common vacuum unit even with one working inlet',()=>{
  const w=site('import:crude','at','at','card:1.03','import:steam');
  link(w,'at','card:1.03',M.atmosphericResidue);
  const line={fromGroup:w.groups[2].id,outlet:'bottom',toGroup:w.groups[3].id,
    inlet:'in:0',material:'atmosphericResidue',ref:'sheet A'};
  const {added}=repairConnections(w,[line]);
  assert.equal(added.filter(x=>x.ref===line.ref).length,1);
  assert.equal(repairConnections(w,[line]).added.length,0);
  assert.throws(()=>repairConnections(w,[{...line,material:'vgo'}]),/Несовместимые/);
});

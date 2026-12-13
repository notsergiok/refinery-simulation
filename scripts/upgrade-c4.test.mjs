import assert from 'node:assert/strict';
import test from 'node:test';
import {buildGroup,createEmptyWorld,validReceiptMapping} from '../engine.mjs';
import {M} from '../scenario-data.mjs';
import {planHookup,applyHookup} from '../hookup-plan.mjs';
import {calibrateNetwork} from '../production-network.mjs';
import {connectAlkylation} from './c4-recovery.mjs';
import {solveLP} from '../lp-solver.mjs';
import {upgradeC4,constrainC4Startup,freshC4Rates} from './upgrade-c4.mjs';

function solve(problem){
  constrainC4Startup(problem);
  return solveLP(problem.model);
}

function site(ether=false){
  const w=Object.assign(createEmptyWorld(),{engineeringMode:true});
  const types=['avt','gasoline','card:4.01','card:3.05'];
  if(ether)types.push('card:3.06');
  const mapping={units:types.map((type,i)=>({type,groupId:buildGroup(w,type,i*3000,0).id}))};
  const services=[M.crude,M.water,M.hydrogen,M.air,M.steam,M.deminWater];
  applyHookup(w,planHookup(w,null,{allowedImports:services}));
  connectAlkylation(w,mapping,[]);
  return {w,mapping};
}
for(const ether of [false,true]){
  test('C4 recycle on '+(ether?'ether raffinate':'direct FCC olefins')+' closes without extra purchases',()=>{
    const {w,mapping}=site(ether);
    const imports=()=>w.groups.filter(g=>g.type.startsWith('import:')).map(g=>g.type);
    const original=imports();
    upgradeC4(w,mapping,[]);
    const before=[w.groups.length,w.edges.length,mapping.units.length];
    upgradeC4(w,mapping,[]);
    assert.deepEqual([w.groups.length,w.edges.length,mapping.units.length],before);
    assert.deepEqual(imports(),original);
    const iso=mapping.units.find(u=>u.type==='card:3.04');
    assert(iso?.inferred);
    const plan=calibrateNetwork(w,{sales:{alkylate:{minT:10},nButane:{maxT:0}}},solve);
    assert.equal(plan.status,'optimal',plan.reason);
    assert(Math.abs(plan.residualT)<1e-5);
    const type=id=>w.nodes.find(n=>n.id===id).type;
    const flow=(a,b,m)=>plan.edges.filter(e=>(!a||type(e.from)===a)&&type(e.to)===b&&e.material===m&&type(e.from)!==b)
      .reduce((q,e)=>q+e.tonnes,0);
    const alk=ether?'card:3.05:raffinate':'card:3.05';
    const recycled=flow(alk,iso.type,M.nButane),fresh=flow('card:1.05',iso.type,M.nButane);
    const hydrogen=flow(null,iso.type,M.hydrogen),converted=flow(iso.type,alk,M.iButane)+flow(iso.type,'dispatch:iButane',M.iButane);
    assert(recycled>0&&hydrogen>0&&converted>0&&fresh>0);
    const charge=flow(null,alk,M.iButane);
    assert(charge>0&&flow('card:1.05',alk,M.iButane)>=.02*charge-1e-5);
    assert(Math.abs(converted-(fresh+recycled)*.997)<1e-5);
    assert(Math.abs(hydrogen-(fresh+recycled)*.0003)<1e-5);
  });
}

test('empty MTBE raffinate train cannot start from its own butane return',()=>{
  const {w,mapping}=site(true);
  upgradeC4(w,mapping,[]);
  const gfu=w.groups.find(g=>g.type==='card:1.05');
  const plan=calibrateNetwork(w,{loads:{[gfu.id]:{max:0}},sales:{alkylate:{minT:10}}},solve);
  assert.equal(plan.status,'infeasible');
});

test('do not infer isomerization when disabled or replace missing olefins with LPG',()=>{
  const {w,mapping}=site();
  const before=w.groups.length;
  upgradeC4(w,mapping,[],{inferIsomerization:false});
  assert.equal(w.groups.length,before);
  w.edges=w.edges.filter(e=>e.groupId||!e.materials.includes(M.c4OlefinCut));
  const notes=[];
  upgradeC4(w,mapping,notes);
  assert.equal(w.groups.length,before);
  assert.match(notes[0],/ББФ/);
});

test('the inferred train is not a new market supply and prior fresh make-up scales with load',()=>{
  const {w,mapping}=site(true);
  const node=id=>w.nodes.find(n=>n.id===id);
  const route=w.edges.find(e=>!e.groupId&&e.materials.includes(M.iButane)&&node(e.to).type==='card:3.05:raffinate');
  route.productionTargets={[M.iButane]:10};
  const previous=freshC4Rates(w);
  assert.equal(previous.get(node(route.to).groupId),10);
  upgradeC4(w,mapping,[]);
  const {groupId}=mapping.units.find(u=>u.type==='card:3.04');
  const plan=calibrateNetwork(w,{sales:{alkylate:{minT:10}}},problem=>{
    constrainC4Startup(problem,{previous,inferred:new Set([groupId])});
    return solveLP(problem.model);
  });
  assert.equal(plan.status,'optimal',plan.reason);
  const feed=plan.edges.filter(e=>e.material===M.iButane&&node(e.to).type==='card:3.05:raffinate'&&node(e.from).type!==node(e.to).type);
  const fresh=feed.find(e=>e.from===route.from)?.tonnes??0;
  assert(fresh>0&&fresh>=.2*feed.reduce((s,e)=>s+e.tonnes,0)-1e-5);
  assert(!plan.edges.some(e=>node(e.from).groupId===groupId&&node(e.to).type==='dispatch:iButane'&&e.tonnes>1e-8));
});

test('local vacuum gas oil can supply a cracker without a feed line',()=>{
  const {w,mapping}=site();
  const node=id=>w.nodes.find(n=>n.id===id);
  w.edges=w.edges.filter(e=>e.groupId||node(e.to).type!=='card:4.01'||!e.materials.some(m=>(e.receivedAs?.[m]??m)===M.fccFeed));
  buildGroup(w,'card:1.03',80000,0);
  const notes=[];
  upgradeC4(w,mapping,notes,{connectVacuumGasOil:false});
  assert(notes.some(note=>note.includes('без подачи ВГО')));
  assert(!w.edges.some(e=>e.receivedAs?.[M.vgo]===M.fccFeed));
  upgradeC4(w,mapping,[]);
  const line=w.edges.find(e=>e.receivedAs?.[M.vgo]===M.fccFeed&&node(e.from).type==='card:1.03');
  assert(line&&validReceiptMapping(line,node(line.from),node(line.to)));
});

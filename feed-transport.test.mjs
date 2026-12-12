import test from 'node:test';
import assert from 'node:assert/strict';
import {addNode,buildGroup,connect,connectionOptions,createEmptyWorld,inventoryQuality,removeEdge,setGroupOnline,setLoad,setSourceQuality,step,totals} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {periodReport,resetLedger} from './game-ledger.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';

const near=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<tolerance,`${a} vs ${b}`);
const stage=(w,g,key)=>w.nodes.find(n=>n.groupId===g.id && n.key===key);
function site(){
  const w=createEmptyWorld();w.cash=1e9;
  const src=buildGroup(w,'import:lightGasOil',-1350,0),hydro=buildGroup(w,'card:2.04',0,0);
  const from=stage(w,src,'buffer'),to=stage(w,hydro,'in:0'),account=stage(w,src,'account');
  const q=setSourceQuality(w,account.id,{temperatureC:32,pressureBar:2.5,sulfurWtPct:.83,densityKgM3:829,cetane:44});
  const e=connect(w,from.id,to.id,'liquid',[M.lightGasOil]);
  return {w,src,hydro,to,from,e,q};
}
test('the hydrotreating inlet accepts a gas oil under its feed designation only on delivery, retaining batch properties and both histories',()=>{
  const {w,hydro,from,to,e,q}=site();
  assert.equal(e.receivedAs[M.lightGasOil],M.distillate);
  assert(!connectionOptions(w,from.id,to.id,'liquid').includes(M.lightGasOil));
  assert(!connectionOptions(w,from.id,stage(w,hydro,'in:1').id,'all').includes(M.lightGasOil));
  step(w,1800);
  assert(e.cells.some(c=>c[M.lightGasOil]>0));
  assert(e.cells.every(c=>c[M.distillate]===0));
  assert(to.stock[M.distillate]>.1 && to.stock[M.lightGasOil]===0);
  assert.deepEqual(inventoryQuality(to,M.distillate),{...q,material:'distillate'});
  assert.equal(inventoryQuality(e,M.lightGasOil,3).material,'lightGasOil');
  const expectedIncoming=w.nodes.filter(n=>n.groupId===hydro.id).reduce((v,n)=>v+n.stock[M.distillate],0)+
    w.edges.filter(p=>p.groupId===hydro.id&&!p.schematic).reduce((v,p)=>v+p.cells.reduce((s,c)=>s+c[M.distillate],0),0);
  const overall=periodReport(w,'day',0),r=overall.materials.find(r=>r.material===M.distillate),s=overall.materials.find(r=>r.material===M.lightGasOil);
  near(r.reclassifiedIn,expectedIncoming);near(s.reclassifiedOut,expectedIncoming);near(r.residual,0);near(s.residual,0);
  near(r.produced,0);near(s.consumed,0);
  const local=periodReport(w,'day',0,{groupId:hydro.id}),line=local.streams.find(l=>l.edgeId===e.id);
  near(local.materials.find(m=>m.material===M.distillate).incoming,expectedIncoming);
  assert.equal(line.material,M.distillate);assert.equal(line.carriedMaterial,M.lightGasOil);
  assert.equal(line.acceptedMaterial,M.distillate);near(line.quality.sulfurWtPct,.83);near(local.balance.residual,0);
  assert.equal(overall.streams.find(l=>l.edgeId===e.id && l.direction==='incoming').material,M.lightGasOil);
  setGroupOnline(w,hydro.id,false);
  const hold=structuredClone(e.cells);
  step(w,50);assert.deepEqual(e.cells,hold);
  removeEdge(w,e.id);
  for(const row of periodReport(w,'day',0).materials)near(row.residual,0);
  near(totals(w).error,0);
});

test('saved substituted and exact feed lines retain the agreed service, invalid remappings are rejected',()=>{
  const {w,e,hydro}=site();
  const exact=buildGroup(w,'import:hydrogen',-1350,450);
  const line=connect(w,stage(w,exact,'buffer').id,stage(w,hydro,'in:1').id,'gas',[M.hydrogen]);
  assert.equal(line.receivedAs,undefined);step(w,110);
  const save={version:SAVE_VERSION,scenario:'test',world:w};
  const restored=readSavedWorld(JSON.parse(JSON.stringify(save)),'test');
  assert.ok(restored);step(restored.world,180);
  for(const row of periodReport(restored.world,'day',0).materials)near(row.residual,0);
  const broken=JSON.parse(JSON.stringify(save));broken.world.edges.find(p=>p.id===e.id).receivedAs[M.lightGasOil]=M.hydrogen;
  assert.equal(readSavedWorld(broken,'test'),null);
  delete broken.world.edges.find(p=>p.id===e.id).receivedAs;
  assert.equal(readSavedWorld(broken,'test'),null);
});

test('a substitute gas oil and a straight-run reserve share a hydrotreater feed limit; the reserve takes over after a trip',()=>{
  const {w,e,hydro,src,to}=site(),other=buildGroup(w,'import:distillate',-1350,420);
  const second=connect(w,stage(w,other,'buffer').id,to.id,'liquid',[M.distillate],{receiptPriority:'surplus'});
  setSourceQuality(w,stage(w,other,'account').id,{sulfurWtPct:.4});
  const hydrogen=buildGroup(w,'import:hydrogen',-1350,850);
  connect(w,stage(w,hydrogen,'buffer').id,stage(w,hydro,'in:1').id,'gas',[M.hydrogen]);
  const products=['sweetDiesel','naphtha','acidGas','fuelGas','loss'];
  for(const [k,name] of products.entries()){
    const sink=buildGroup(w,'dispatch:'+name,1750,k*320);
    const port=w.nodes.find(n=>n.groupId===hydro.id && n.key.startsWith('out:') && n.outputs.includes(M[name]));
    connect(w,port.id,stage(w,sink,'buffer').id,'all',[M[name]]);
  }
  step(w,2200);
  assert(e.deliveryRates[0]*3600>180);near(second.deliveryRates[0],0);
  assert(to.stock[M.distillate]<=to.capacity+1e-9);
  assert(to.stock[M.lightGasOil]===0);
  assert(w.soldByMaterial[M.sweetDiesel]>5);
  setGroupOnline(w,src.id,false);step(w,1300);
  near(e.deliveryRates[0],0);assert(second.deliveryRates[0]*3600>180);
  near(inventoryQuality(to,M.distillate).sulfurWtPct,.4);
  near(totals(w).error,0);
  for(const r of periodReport(w,'day',0,{groupId:hydro.id}).materials)near(r.residual,0);
});

test('two carried blendstocks on one physical line consume one combined feed compartment',()=>{
  const w=createEmptyWorld();w.cash=1e8;
  const supply=addNode(w,'tank',-900,0),blend=buildGroup(w,'blend',0,0),port=stage(w,blend,'ref');
  const carried=[M.oligomerGasoline,M.sweetFccNaphtha];
  for(const m of carried)supply.stock[m]=.5;
  w.initial=1;resetLedger(w);setLoad(w,port.id,0);
  port.feedLimits=[[M.reformate,.025]];
  const e=connect(w,supply.id,port.id,'liquid',carried);
  step(w,180);
  near(port.stock[M.reformate],.025);
  for(const m of carried){
    assert(e.cells.some(c=>c[m]>0));near(port.stock[m],0);
    assert.equal(e.receivedAs[m],M.reformate);
  }
  const report=periodReport(w,'day',0);
  near(report.materials.find(r=>r.material===M.reformate).reclassifiedIn,.025);
  for(const r of report.materials)near(r.residual,0);
  near(totals(w).error,0);
});

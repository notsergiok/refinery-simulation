import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,connect,createEmptyWorld,getOperatingCase,step,totals} from './engine.mjs';
import {calculateGameProcess} from './game-process.mjs';
import {calculateStudy} from './annual-study.mjs';
import {periodReport} from './game-ledger.mjs';
import {operatingControls} from './game-inspection.mjs';
import {M} from './scenario-data.mjs';
import {optimizeNetwork} from './production-network.mjs';
import {setEtherShare,snapshotProductionControls,restoreProductionControls,applyProductionControls} from './production-controls.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';
import {feedRegister} from './feed-register.mjs';

const near=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<tolerance,`${a} vs ${b}`);
function makeSkid(withEther=true){
  const w=createEmptyWorld();w.engineeringMode=true;
  const g=buildGroup(w,'etherDosing',0,0,{capacityTph:720});
  buildGroup(w,'import:gasoline',-900,0);
  if(withEther)buildGroup(w,'import:mtbe',-900,500);
  buildGroup(w,'dispatch:gasoline',900,0);
  const n=(type,key)=>w.nodes.find(a=>a.type===type&&a.key===key);
  const supply=(material,port)=>connect(w,n('import:'+material,'buffer').id,n(g.type,port).id,'liquid',[M[material]]);
  supply('gasoline','base');
  if(withEther)supply('mtbe','ether');
  connect(w,n(g.type,'meter').id,n('dispatch:gasoline','buffer').id,'liquid',[M.gasoline]);
  return {w,g,mixer:n(g.type,'mixer')};
}

test('the dose is defined on the final batch, retaining sulfur mass and octane by volume',()=>{
  const inputs={gasoline:{ron:90,densityKgM3:780,sulfurWtPct:.002},mtbe:{ron:116,densityKgM3:745,sulfurWtPct:0}};
  const r=calculateGameProcess('etherDosing','mixer',inputs,'normal',{etherShare:.10});
  near(r.outputs[0][1],10/9);near(r.inputs[1][1],1/9);
  const q=r.outputQuality[M.gasoline],v1=.9/780,v2=.1/745;
  near(q.ron,(90*v1+116*v2)/(v1+v2));
  near(q.sulfurWtPct,.0018);near(q.densityKgM3,1/(v1+v2));
  near(r.energy.residualMW,0);near(r.energy.electricityMW,.5*(v1+v2)/.9);
  for(const m of [M.gasoline,M.mtbe])assert.ok(feedRegister[m].consumers.some(x=>x.type==='etherDosing'));
});

test('no gasoline can bypass a doser with no ether supply',()=>{
  const {w,mixer}=makeSkid(false);
  step(w,900);
  assert.ok(mixer.stock[M.gasoline]>0);
  assert.equal(mixer.finished[M.gasoline],0);
  assert.equal(w.soldByMaterial[M.gasoline],0);
  const lp=optimizeNetwork(w,{objective:'throughput'});
  assert.equal(lp.status,'optimal');assert.equal(lp.sales.length,0);
});

test('the inspector, operating point, undo and save all retain the configured mass fraction',()=>{
  const {w,g,mixer}=makeSkid();
  const amount=()=>getOperatingCase(w,mixer).inputs[1][1];
  near(amount(),.05/.95);
  setEtherShare(w,g.id,.075);
  near(amount(),.075/.925);
  assert.match(operatingControls(g,[mixer]),/id="ether-percent".*value="7,5"/);
  const snapshot=snapshotProductionControls(w);
  setEtherShare(w,g.id,.1);near(amount(),.1/.9);
  restoreProductionControls(w,snapshot);near(amount(),.075/.925);
  for(const value of [NaN,0,-1,.10001])assert.throws(()=>setEtherShare(w,g.id,value));
  const reload=()=>readSavedWorld(JSON.parse(JSON.stringify({world:w,version:SAVE_VERSION,scenario:'sample'})),'sample');
  assert.equal(reload().world.nodes.find(n=>n.id===mixer.id).etherShare,.075);
  mixer.etherShare=.5;assert.equal(reload(),null);
});

test('the LP and annual campaign both require one tonne of base plus the metered additive',()=>{
  const {w,g,mixer}=makeSkid();
  setEtherShare(w,g.id,.08);
  const lp=optimizeNetwork(w,{hours:1,objective:'throughput'});
  assert.equal(lp.status,'optimal');near(lp.sales[0].tonnes,250);
  const purchase=m=>lp.purchases.find(r=>r.material===m).tonnes;
  near(purchase(M.gasoline),230);near(purchase(M.mtbe),20);
  for(const frame of calculateStudy(w))if(frame.day===360)break;
  const report=periodReport(w,'year',0);
  const rows=m=>report.materials.find(r=>r.material===m);
  const gas=rows(M.gasoline),ether=rows(M.mtbe);
  near(ether.consumed/gas.produced,.08);
  near(gas.consumed/gas.produced,.92);
  near(gas.produced,mixer.processedTonnes,1e-5);
  near(gas.produced,gas.sold,80);
  assert.ok(gas.sold>2e6);
  near(ether.residual,0,1e-5);near(gas.residual,0,1e-5);
  near(totals(w).error,0,1e-5);
  near(periodReport(w,'year',0,{groupId:g.id}).balance.residual,0,1e-5);
});

test('a limited ether delivery can finish a partial lot while surplus gasoline bypasses the skid',()=>{
  const {w,g}=makeSkid();
  setEtherShare(w,g.id,.08);
  const at=(type,key='buffer')=>w.nodes.find(n=>n.type===type&&n.key===key);
  at('import:mtbe','account').setting=.02;
  connect(w,at('import:gasoline').id,at('dispatch:gasoline').id,'liquid',[M.gasoline],{priority:'surplus'});
  const lp=optimizeNetwork(w,{hours:8640,objective:'throughput',
    purchases:{mtbe:{minT:43200,maxT:43200}}});
  assert.equal(lp.status,'optimal');
  applyProductionControls(w,lp.controls);
  for(const frame of calculateStudy(w))if(frame.day===360)break;
  const r=periodReport(w,'year',0);
  const gas=r.materials.find(x=>x.material===M.gasoline),ether=r.materials.find(x=>x.material===M.mtbe);
  near(ether.consumed/gas.produced,.08);near(ether.received,43200,10);
  near(gas.produced,540000,40);
  near(gas.sold,2160000,40);
  near(r.balance.residual,0,1e-5);
});

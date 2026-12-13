import assert from 'node:assert/strict';
import test from 'node:test';
import {advanceTime,buildGroup,connect,createEmptyWorld,portMaterials,setLoad,step,totals} from './engine.mjs';
import {DAY_SECONDS,periodReport,massAccount} from './game-ledger.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {boundaryOptions} from './process-boundaries.mjs';
import {repriceReport} from './project-prices.mjs';
import {startupPurchases} from './startup-feed.mjs';

function site(){
  const w=Object.assign(createEmptyWorld(),{engineeringMode:true});
  const add=(type,opts)=>buildGroup(w,type,(w.groups.length%4)*2200,Math.floor(w.groups.length/4)*1900,opts);
  const port=(g,d,m)=>w.nodes.find(n=>n.groupId===g.id&&portMaterials(n,d).includes(m));
  function link(a,b,name,options){
    const m=M[name],from=port(a,'outputs',m),to=port(b,'inputs',m);
    return connect(w,from.id,to.id,MATERIAL_PHASES[m],[m],options);
  }
  function sell(a,...names){for(const m of names)link(a,add('dispatch:'+m),m);}
  return {w,add,link,sell};
}

function circuit({external=0,returnLine=true,standalone=false}={}){
  const {w,add,link,sell}=site();
  const naphtha=add('import:naphtha'),hydro=add('card:2.01',standalone?{capacityTph:260}:undefined),split=add('card:1.04'),reform=add('card:3.01'),psa=add(standalone?'psa':'utility');
  if(!standalone){
    setLoad(w,w.nodes.find(n=>n.key==='h2in').id,external);
    setLoad(w,w.nodes.find(n=>n.type==='utility'&&n.key==='water').id,0);
  }
  link(naphtha,hydro,'naphtha');
  link(hydro,split,'sweetNaphtha');
  link(split,reform,'heavyNaphtha');
  const toRecovery=returnLine&&link(reform,psa,'richGas');
  const recycle=link(psa,hydro,'hydrogen');
  sell(hydro,'fuelGas','loss','acidGas');
  sell(split,'lightNaphtha');
  sell(reform,'reformate','fuelGas','lpg','loss');
  sell(psa,'fuelGas');
  link(psa,add('dispatch:hydrogen'),'hydrogen',{spillAbove:.65});
  return {w,hydro,psa,reform,toRecovery,recycle,add,link};
}

test('a single metered hydrogen delivery starts the empty naphtha HDS, splitter, reformer and PSA loop',()=>{
  const {w,hydro,psa}=circuit();
  w.prices={'buy:hydrogen':170000};
  const lots=startupPurchases(w);
  assert.equal(lots.length,1);
  const [r]=lots;
  assert.equal(r.material,M.hydrogen);
  assert.equal(r.groupId,hydro.id);
  assert.equal(r.producerGroupId,psa.id);
  assert.equal(r.pricePerTonne,170000);
  assert.ok(r.tonnes>0&&r.tonnes<=.0065);
  step(w,.5);
  assert.equal(w.input,0);
  step(w,1800);
  assert.deepEqual(w.startupPurchases,lots);
  assert.ok(w.soldByMaterial[M.reformate]>1);
  assert.ok(w.nodes.find(n=>n.key==='psa').reactionExtent>r.tonnes);
  assert.equal(w.inputByMaterial[M.hydrogen],r.tonnes);
  const report=periodReport(w,'day',0);
  const h2=report.materials.find(x=>x.material===M.hydrogen);
  assert.equal(h2.received,r.tonnes);
  assert.equal(h2.purchaseRubles,r.costRubles);
  const delivered=boundaryOptions.import.find(x=>x.material===M.hydrogen).unitPrice;
  const reset=repriceReport(w,report);
  assert.ok(Math.abs(reset.purchases-report.money.purchases-(delivered-r.pricePerTonne)*r.tonnes)<1e-6);
  assert.ok(h2.consumed>r.tonnes);
  const receipt=report.streams.find(x=>x.direction==='received'&&x.material===M.hydrogen);
  assert.equal(receipt.nodeId,r.nodeId);
  const unit=periodReport(w,'day',0,'group:'+hydro.id);
  assert.equal(unit.materials.find(x=>x.material===M.hydrogen).received,r.tonnes);
  assert.equal(massAccount(unit).state,'closed');
  assert.ok(receipt.quality.densityKgM3>0);
  assert.equal(massAccount(report).state,'closed');
  assert.ok(Math.abs(report.money.residual)<1e-5);
});

test('a disconnected producer, active make-up and an empty ring without independent feed do not trigger orders',()=>{
  assert.deepEqual(startupPurchases(circuit({external:1}).w),[]);
  const {w}=circuit({returnLine:false});
  step(w,180);
  assert.equal(w.inputByMaterial[M.hydrogen],0);
  assert.equal(w.soldByMaterial[M.reformate],0);
  const empty=circuit().w;
  setLoad(empty,empty.nodes.find(n=>n.type==='import:naphtha'&&n.process==='source').id,0);
  assert.deepEqual(startupPurchases(empty),[]);
});

test('a zero branch nomination to HDS is not a continuous hydrogen supply',()=>{
  const {w,hydro,add,link}=circuit();
  const supplier=add('import:hydrogen'),other=add('card:2.04');
  link(supplier,hydro,'hydrogen').productionTargets={[M.hydrogen]:0};
  link(supplier,other,'hydrogen').productionTargets={[M.hydrogen]:.8};
  assert.equal(startupPurchases(w)[0].material,M.hydrogen);
});

test('the projection never repeats the commissioning lot in a later period',()=>{
  const {w}=circuit();
  w.forecastOnly=true;
  const run=advanceTime(w,DAY_SECONDS*2);
  assert.ok(run.projectedSeconds>0);
  assert.equal(w.inputByMaterial[M.hydrogen],w.startupPurchases[0].tonnes);
  assert.ok(w.soldByMaterial[M.reformate]>1000);
  for(const i of [0,1]){
    const r=periodReport(w,'day',i),h=r.materials.find(x=>x.material===M.hydrogen);
    assert.equal(h.received,i?0:w.startupPurchases[0].tonnes);
    assert.equal(massAccount(r).state,'closed');
  }
  assert.ok(Math.abs(totals(w).error)<1e-5);
});

test('the same mechanism commissions a C4 recycle with local return and external raffinate',()=>{
  const {w,add,link,sell}=site();
  const iso=add('card:3.04'),alk=add('card:3.05:raffinate');
  link(add('import:c4Raffinate'),alk,'c4Raffinate');
  link(add('import:hydrogen'),iso,'hydrogen');
  link(add('import:acidMakeup'),alk,'acidMakeup');
  link(iso,alk,'iButane');
  link(alk,iso,'nButane');
  sell(iso,'fuelGas');sell(alk,'spentAcid','alkylate');
  const [seed]=startupPurchases(w);
  assert.ok(seed.material===M.nButane||seed.material===M.iButane);
  step(w,2400);
  assert.ok(w.soldByMaterial[M.alkylate]>seed.tonnes);
  assert.equal(w.inputByMaterial[seed.material],seed.tonnes);
  assert.ok(Math.abs(totals(w).error)<1e-7);
});

test('a separate PSA can start a larger hydrotreater with a single lot in its receiving compartment',()=>{
  const {w}=circuit({standalone:true});
  assert.ok(!w.nodes.some(n=>n.process==='source'&&n.outputs.includes(M.hydrogen)));
  const [lot]=startupPurchases(w);
  assert.ok(lot.tonnes>0&&lot.tonnes<=.013);
  step(w,2400);
  const h2=periodReport(w,'day',0).materials.find(x=>x.material===M.hydrogen);
  assert.equal(h2.received,lot.tonnes);
  assert.ok(h2.produced>lot.tonnes&&h2.consumed>lot.tonnes);
  assert.ok(w.soldByMaterial[M.reformate]>1);
});

test('the refinery keeps its own hydrogen loop running while other nominated users still receive surplus',()=>{
  const {w,psa,reform,toRecovery,recycle,add,link}=circuit({standalone:true});
  toRecovery.productionTargets={[M.richGas]:4};
  recycle.productionTargets={[M.hydrogen]:.2};
  const buyer=link(psa,add('dispatch:hydrogen'),'hydrogen');
  buyer.productionTargets={[M.hydrogen]:1.8};
  const flare=link(reform,add('dispatch:richGas'),'richGas');
  flare.productionTargets={[M.richGas]:3};
  step(w,2400);
  const r=periodReport(w,'day',0),h=r.materials.find(x=>x.material===M.hydrogen);
  const delivered=e=>r.streams.find(x=>x.direction==='incoming'&&x.edgeId===e.id)?.tonnes??0;
  assert.equal(h.received,w.startupPurchases[0].tonnes);
  assert.ok(h.consumed>6*h.received&&h.produced>30*h.received);
  assert.ok(delivered(recycle)>0&&delivered(recycle)<=.2*2400/3600);
  assert.ok(delivered(buyer)>delivered(recycle));
  assert.ok(delivered(toRecovery)>delivered(flare)&&delivered(flare)>0);
  assert.equal(massAccount(r).state,'closed');
});

test('a physical PSA return remains usable without a competing allocation, even with standby import in parallel',()=>{
  const {w,hydro,psa,add,link}=circuit({standalone:true});
  const supplier=add('import:hydrogen');
  const returns=w.edges.find(e=>e.materials?.includes(M.hydrogen)&&w.nodes.some(n=>n.id===e.from&&n.groupId===psa.id)&&!e.groupId&&!e.spillAbove);
  returns.productionTargets={[M.hydrogen]:0};
  link(supplier,hydro,'hydrogen').productionTargets={[M.hydrogen]:0};
  setLoad(w,w.nodes.find(n=>n.groupId===supplier.id&&n.process==='source').id,0);
  const [lot]=startupPurchases(w);
  step(w,2000);
  assert.equal(w.inputByMaterial[M.hydrogen],lot.tonnes);
  assert.ok(w.soldByMaterial[M.reformate]>1);
});

test('an available opening charge or an isolated PSA suppresses a fresh order',()=>{
  const {w,psa}=circuit({standalone:true});
  const [lot]=startupPurchases(w),node=w.nodes.find(n=>n.id===lot.nodeId);
  node.stock[M.hydrogen]=lot.tonnes;
  assert.deepEqual(startupPurchases(w),[]);
  node.stock[M.hydrogen]=0;
  psa.online=false;
  assert.deepEqual(startupPurchases(w),[]);
});

test('late hydrogen can fill a liquid-loaded reactor while products are still inside',()=>{
  const {w,add}=site();
  const train=add('diesel',{capacityTph:75});
  const reactor=w.nodes.find(n=>n.groupId===train.id&&n.key==='hds');
  const limit=()=>reactor.feedLimits.find(([m])=>m===M.distillate)[1];
  const initial=limit();
  const hydrogen=reactor.feedLimits.find(([m])=>m===M.hydrogen)[1];
  const holdup=reactor.nominalRate*reactor.residence*reactor.outputRateFactor;
  reactor.stock[M.distillate]=initial;
  step(w,1);
  assert.ok(limit()<initial);
  assert.ok(limit()+hydrogen+holdup<=reactor.capacity+1e-9);
  assert.equal(reactor.stock[M.distillate],initial);
  const cap=limit();
  add('import:hydrogen');
  step(w,1);
  assert.equal(limit(),cap);
});

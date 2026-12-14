import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,createEmptyWorld,createWorld,connect,removeEdge,setGroupOnline,setSourceQuality,setBlendRatio} from './engine.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {PROCESS_TYPES} from './process-catalog.mjs';
import {applyHookup,planHookup} from './hookup-plan.mjs';
import {optimizeNetwork} from './production-network.mjs';
import {setProjectPrices} from './project-prices.mjs';

function plant(...types){
  const w=createEmptyWorld();
  w.engineeringMode=true;
  for(const [i,type] of types.entries())buildGroup(w,type,2500*i,0);
  return w;
}
function commissioned(type){
  const w=plant(type);
  applyHookup(w,planHookup(w));
  return w;
}
const node=(w,g,key)=>w.nodes.find(n=>n.groupId===g.id&&(key==='source'?n.process==='source':n.key===key));
const line=(w,a,b,m)=>connect(w,a.id,b.id,MATERIAL_PHASES[m],[m]);
const total=(rows,m)=>rows.filter(r=>r.material===m).reduce((t,r)=>t+r.tonnes,0);
const close=(a,b,tol=1e-4)=>assert.ok(Math.abs(a-b)<tol,a+' ≠ '+b);

function solve(w,options){
  const plan=optimizeNetwork(w,options);
  assert.equal(plan.status,'optimal',plan.reason);
  assert.ok(plan.converged);
  close(plan.residualT,0);
  close(plan.maxResidualT,0);
  for(const e of plan.edges)assert.ok(e.tonnes>=0);
  for(const g of plan.groups)assert.ok(g.load>=0&&g.load<=1+1e-8);
  const {operatingResult,revenue,purchases,operating}=plan.money;
  close(operatingResult,revenue-purchases-operating);
  return plan;
}

test('the demo closes every port with two trains, alternating drums, hydrogen recovery and no draw on finite stocks',()=>{
  const w=createWorld(),before=structuredClone(w);
  const r=solve(w);
  assert.deepEqual(w,before);
  close(total(r.purchases,M.crude),5400000);
  close(total(r.purchases,M.water),270000);
  assert.equal(r.groups.filter(g=>g.type==='avt').length,2);
  const drums=r.groups.find(g=>g.type==='coker');
  assert.equal(drums.extentNodeIds.length,2);
  close(drums.capacityT,155*8640);
  assert.ok(r.sales.some(s=>s.marketId==='roadDiesel'));
  assert.ok(r.sales.some(s=>s.marketId==='roadGasoline'));
  const limited=solve(w,{maxCrudeT:5e6});
  close(total(limited.purchases,M.crude),5e6);
  assert.equal(limited.controls.nodes.find(n=>n.id===w.nodes[0].id).force,true);
  assert.ok(limited.money.operatingResult<r.money.operatingResult);
  const diesel=solve(w,{sales:{[M.diesel]:{maxT:1e6}}});
  close(total(diesel.sales,M.diesel),1e6);
  assert.ok(total(diesel.purchases,M.crude)<4e6);
  assert.ok(diesel.warnings.length);
  const avts=r.groups.filter(g=>g.type==='avt');
  const split=solve(w,{loads:{[avts[0].id]:{max:.72},[avts[1].id]:{min:.9}}});
  close(split.groups.find(g=>g.id===avts[0].id).load,.72);
  close(total(split.purchases,M.crude),2700000*1.72);
  assert.equal(optimizeNetwork(w,{minCrudeT:5400100}).status,'infeasible');
  // A missing outlet blocks steady operation. The opening contents of tanks
  // and pipes cannot be sold afresh every year.
  removeEdge(w,w.edges.find(e=>!e.groupId&&e.materials.includes(M.coke)&&w.nodes.find(n=>n.id===e.from).type==='tank').id);
  close(total(solve(w).purchases,M.crude),0);
});

test('prices change sourcing, decision to run, order fulfilment and utility charges',()=>{
  const w=plant('avt','import:crude','import:crude');
  const [avt,a,b]=w.groups;
  const cheap=node(w,b,'source'),expensive=node(w,a,'source');
  cheap.price=18000;expensive.price=38000;
  for(const g of [a,b])line(w,node(w,g,'buffer'),node(w,avt,'feed'),M.crude);
  applyHookup(w,planHookup(w));
  const base=solve(w,{objective:'throughput'});
  assert.equal(base.purchases.find(r=>r.material===M.crude).nodeId,cheap.id);
  assert.ok(!base.purchases.some(r=>r.nodeId===expensive.id));
  setProjectPrices(w,{'utility:electricity':15});
  const electricity=solve(w,{objective:'throughput'});
  assert.ok(electricity.money.operating>base.money.operating);
  close(total(base.purchases,M.crude),total(electricity.purchases,M.crude));
  setProjectPrices(w,{'buy:crude':200000});
  close(solve(w).money.operatingResult,0);
  const order=solve(w,{purchases:{crude:{minT:2e6}}});
  close(total(order.purchases,M.crude),2e6);
  assert.ok(order.money.operatingResult<0);
  setGroupOnline(w,avt.id,false);
  assert.equal(optimizeNetwork(w,{sales:{naphtha:{minT:10}}}).status,'infeasible');
  assert.equal(optimizeNetwork(w,{loads:{[avt.id]:{min:.1}}}).status,'infeasible');
});

test('future crude assays change cuts with the same direct feed, a substituted feed keeps both designations',()=>{
  const w=commissioned('avt');
  const source=w.nodes.find(n=>n.process==='source'&&n.outputs[0]===M.crude);
  const options={objective:'throughput',maxCrudeT:1e6};
  const base=solve(w,options);
  setSourceQuality(w,source.id,{sulfurWtPct:2,densityKgM3:910,tbpFractions:[.03,.12,.08,.17,.25,.35]});
  const heavy=solve(w,options);
  close(total(heavy.sales,M.naphtha),150000);
  assert.ok(total(heavy.sales,M.vacuumResidue)>total(base.sales,M.vacuumResidue));
  const alt=plant('card:2.04','import:lightGasOil');
  applyHookup(alt,planHookup(alt));
  const outputs=solve(alt,{objective:'throughput'});
  const v=outputs.edges.find(e=>e.material===M.lightGasOil&&e.inputMaterial===M.distillate);
  assert.ok(v.tonnes>0);
  close(v.tonnes,total(outputs.purchases,M.lightGasOil));
});

test('gasoline optimum prices the final blend, obeys the octane threshold and respects a locked dose',()=>{
  const w=commissioned('blend');
  // The meter now accepts both streams. At full flow both component
  // supplies bind and the gasoline occupies two loading terminals.
  const full=solve(w);
  assert.ok(full.sales.every(s=>s.marketId==='roadGasoline'&&s.quality.ron>=92));
  close(total(full.sales,M.gasoline),total(full.purchases,M.isomerate)+total(full.purchases,M.reformate));
  close(total(full.sales,M.gasoline),node(w,w.groups[0],'meter').nominalRate*3600*8640);
  // With the former outlet limit imposed as a sales contract, the
  // economic optimum is once again exactly on the octane boundary.
  const p=solve(w,{sales:{gasoline:{maxT:165*8640}}});
  const sale=p.sales.find(s=>s.material===M.gasoline);
  assert.equal(sale.marketId,'roadGasoline');
  close(sale.quality.ron,92);
  close(sale.tonnes,total(p.purchases,M.isomerate)+total(p.purchases,M.reformate));
  close(p.controls.blends[0].ratio,total(p.purchases,M.isomerate)/total(p.purchases,M.reformate));
  setBlendRatio(w,w.groups[0].id,3);
  const low=solve(w,{objective:'throughput'});
  close(total(low.purchases,M.isomerate)/total(low.purchases,M.reformate),3);
  assert.equal(low.sales[0].marketId,'industrialGasoline');
  assert.ok(low.money.operatingResult<p.money.operatingResult);
  assert.equal(low.controls.blends.length,0);
});

test('a grade separator preserves clean and industrial diesel lanes and blends only within the quality headroom',()=>{
  const w=plant('import:diesel','import:diesel','tank','market');
  const [a,b,park,market]=w.groups;
  for(const g of [a,b]){
    const meter=node(w,g,'source');
    meter.nominalRate=100/3600;
    setSourceQuality(w,meter.id,{sulfurWtPct:g===a?.0005:.002,cetane:55,densityKgM3:839});
    line(w,node(w,g,'buffer'),node(w,park,'diesel'),M.diesel);
  }
  for(const k of ['diesel','dieselIndustrial'])line(w,node(w,park,k+'Out'),node(w,market,k+'In'),M.diesel);
  const base=solve(w,{objective:'throughput'});
  const road=p=>p.sales.find(s=>s.marketId==='roadDiesel');
  close(road(base).tonnes,864000);
  park.dieselStrategy='blend';
  const blend=solve(w,{objective:'throughput'});
  assert.ok(road(blend).tonnes>1.49*road(base).tonnes);
  assert.ok(road(blend).quality.sulfurWtPct<=.001);
  assert.ok(blend.money.revenue>base.money.revenue);
  assert.ok(blend.sales.some(s=>s.marketId==='industrialDistillate'));
  close(total(base.sales,M.diesel),total(blend.sales,M.diesel));
});

test('all process variants at three severities admit a positive program with balanced individual material ports',()=>{
  for(const type of Object.keys(PROCESS_TYPES)){
    const w=commissioned(type);
    for(const mode of ['normal','low','high']){
      w.groups[0].operatingMode=mode;
      const p=solve(w,{objective:'throughput'});
      assert.ok(p.groups[0].throughputT>0,type+'/'+mode);
      assert.ok(p.groups[0].nodeIds.length,type);
    }
  }
});

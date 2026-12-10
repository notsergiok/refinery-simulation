import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,connect,connectionOptions,createEmptyWorld,GROUP_TYPES,inventoryQuality,removeEdge,setGroupOnline,setNodeOnline,setHeaderPriority,setLoad,setSourceQuality,step,totals} from './engine.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {headerGroups,headerOptions,inspectHeader} from './plant-headers.mjs';
import {applyProcessRoutes,planBackupFeeds,connectBackupFeed,planProcessRoutes} from './process-routing.mjs';
import {possibleRoutes} from './connections-view.mjs';
import {periodReport} from './game-ledger.mjs';

const near=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<tol,`${x} versus ${y}`);
const names=Object.keys(M);
function site(){
  const w=createEmptyWorld();w.cash=1e10;
  let k=0;
  const add=type=>{const i=k++;return buildGroup(w,type,i%5*1900,Math.floor(i/5)*1700);};
  const at=(g,key)=>w.nodes.find(n=>n.groupId===g.id && n.key===key);
  function port(g,m,dir){
    const t=GROUP_TYPES[g.type];
    return t.ports[dir].map(k=>at(g,k)).find(n=>(t.externalMedia?.[dir]?.[n.key]??n[dir]).includes(m));
  }
  const wire=(a,b,m,opts)=>connect(w,a.id,b.id,MATERIAL_PHASES[m],[m],opts);
  return {w,add,at,port,wire};
}

test('SMR and electrolysis supply independent branches to a common H₂ network and keep the hydrotreater fed after a trip',()=>{
  const {w,add,at,port,wire}=site(),h=M.hydrogen;
  const smr=add('card:2.09'),electro=add('card:6.07'),hydro=add('card:2.04'),header=add('header:hydrogen');
  for(const g of [smr,electro,hydro]){
    for(const [m] of GROUP_TYPES[g.type].recipe.inputs)if(m!==h)wire(at(add('import:'+names[m]),'buffer'),port(g,m,'inputs'),m);
    for(const [m] of GROUP_TYPES[g.type].recipe.outputs)if(m!==h)wire(port(g,m,'outputs'),at(add('dispatch:'+names[m]),'buffer'),m);
  }
  wire(port(smr,h,'outputs'),at(header,'receipt'),h);
  const standby=wire(port(electro,h,'outputs'),at(header,'receipt'),h);
  wire(at(header,'dispatch'),port(hydro,h,'inputs'),h);
  const overflow=wire(at(header,'dispatch'),at(add('dispatch:hydrogen'),'buffer'),h);
  setLoad(w,at(header,'receipt').id,.05);
  setHeaderPriority(w,header.id,standby.id,'surplus');setHeaderPriority(w,header.id,overflow.id,'surplus');
  step(w,3200);
  let report=inspectHeader(w,header);
  near(report.inputs[0].rateTph,2);near(report.inputs[1].rateTph,0);
  near(report.outputs[0].rateTph,.95);near(report.outputs[1].rateTph,1.05);
  assert.ok(at(hydro,'in:1').rate>0 && w.soldByMaterial[M.sweetDiesel]>1);
  const lineMass=report.inputs[0].tonnes;
  setGroupOnline(w,smr.id,false);step(w,1200);
  report=inspectHeader(w,header);
  near(report.inputs[0].rateTph,0);near(report.inputs[1].rateTph,2);
  near(report.inputs[0].tonnes,lineMass);
  near(report.outputs[0].rateTph,.95);near(report.outputs[1].rateTph,1.05);
  near(totals(w).error,0);
});

test('liquid header accepts concurrent batches proportionally under backpressure, mixes actual assay, and conserves sulfur',()=>{
  const {w,add,at,wire}=site(),m=M.naphtha,header=add('header:naphtha'),sink=add('dispatch:naphtha');
  const sulfur=[.02,.08],targets=[20,40],sources=[];
  for(const [i,s] of sulfur.entries()){
    const source=add('import:naphtha'),n=at(source,'account');sources.push(n);
    setSourceQuality(w,n.id,{sulfurWtPct:s});
    wire(at(source,'buffer'),at(header,'receipt'),m,{throughput:targets[i]/3600});
  }
  wire(at(header,'dispatch'),at(sink,'buffer'),m);
  setLoad(w,at(header,'receipt').id,30/650);
  step(w,1800);
  const report=inspectHeader(w,header);
  near(report.inputs[0].rateTph,10);near(report.inputs[1].rateTph,20);near(report.outletTph,30);
  near(report.quality.sulfurWtPct,.06);
  const input=sources.reduce((sum,n,i)=>sum+n.boundaryByMaterial[m]*sulfur[i],0);
  const stored=w.nodes.reduce((sum,n)=>sum+n.stock[m]*inventoryQuality(n,m).sulfurWtPct,0)+
      w.edges.reduce((sum,e)=>sum+e.cells.reduce((s,c,k)=>s+c[m]*inventoryQuality(e,m,k).sulfurWtPct,0),0);
  const sold=periodReport(w,'month',0).sales.reduce((s,l)=>s+l.tonnes*l.quality.sulfurWtPct,0);
  near(stored+sold,input);near(totals(w).error,0);
  setGroupOnline(w,header.id,false);step(w,30);
  const isolated=inspectHeader(w,header);near(isolated.inletTph,0);near(isolated.outletTph,0);near(isolated.stockTonnes,report.stockTonnes);
});

test('a segregated diesel service stays exclusive through series headers, manual routes, and surviving line removal',()=>{
  const {w,add,at,wire}=site(),m=M.diesel,park=add('tank'),rack=add('market');
  const a=add('header:diesel'),b=add('header:diesel'),raw=add('import:diesel');
  const first=wire(at(park,'dieselIndustrialOut'),at(a,'receipt'),m);
  wire(at(a,'dispatch'),at(b,'receipt'),m);
  assert.equal(w.groups.find(g=>g.id===b.id).headerLane,'industrial');
  assert.deepEqual(connectionOptions(w,at(b,'dispatch').id,at(rack,'dieselIn').id),[]);
  assert.deepEqual(connectionOptions(w,at(raw,'buffer').id,at(a,'receipt').id),[]);
  wire(at(b,'dispatch'),at(rack,'dieselIndustrialIn'),m);
  removeEdge(w,first.id);
  assert.throws(()=>wire(at(park,'dieselOut'),at(a,'receipt'),m),/совместимых/);
  assert(!possibleRoutes(w,a,true).some(r=>r.from.key==='dieselOut'||r.from.type==='import:diesel'));
});

test('a full industrial selector pocket releases admission room for an independent road-diesel reserve',()=>{
  const {w,add,at,wire}=site(),park=add('finishedDieselPark'),i=M.finishedDiesel;
  const selector=at(park,'diesel');selector.capacity=.5;
  let backup;
  for(const [k,s] of [.005,.0005].entries()){
    const src=add('import:finishedDiesel'),account=at(src,'account');
    setSourceQuality(w,account.id,{cetane:55,sulfurWtPct:s});
    setLoad(w,account.id,.1);
    const line=wire(at(src,'buffer'),selector,i,k?{receiptPriority:'surplus'}:{});
    if(k)backup=line;
  }
  setNodeOnline(w,at(park,'dieselB').id,false);
  step(w,1500);
  near(selector.receivingLots[1].mass,.25);
  near(backup.deliveryRates[0]*3600,25);
  near(inventoryQuality(at(park,'dieselA'),i).sulfurWtPct,.0005);
  assert(at(park,'roadRail').soldTonnes>1);
  near(totals(w).error,0);
});

test('direct occupied process inlets allow a second producer and a priced reserve without replacing the first line',()=>{
  const {w,add,at,wire}=site(),a=add('import:hydrogen'),b=add('import:hydrogen'),g=add('card:2.04'),m=M.hydrogen;
  setLoad(w,at(a,'account').id,.95/40);setLoad(w,at(b,'account').id,.95/40);
  const dest=at(g,'in:1'),first=wire(at(a,'buffer'),dest,m);
  const wizard=possibleRoutes(w,g,true);
  assert(wizard.some(r=>r.to===dest && r.from===at(b,'buffer')));
  assert.deepEqual(connectionOptions(w,first.from,first.to,'all'),[]);
  const proposed=planBackupFeeds(w,g);
  const option=proposed.find(r=>r.material===m);
  assert.equal(option.from.groupId,b.id);near(option.rate*3600,.95);
  const budget=w.cash,branch=connectBackupFeed(w,g.id,option.from.id,option.to.id,m);
  assert.equal(budget-w.cash,option.cost);assert.equal(branch.headerInletPriority,'surplus');assert(w.edges.includes(first));
  assert.equal(planBackupFeeds(w,g).length,0);
  const second=add('card:2.04');
  assert(!planProcessRoutes(w,second).routes.some(r=>r.material===m),'a committed reserve is not free capacity for another unit');
});

test('automatic construction connects a placed header on both sides, respecting grade and phase',()=>{
  const {w,add,at}=site(),provider=add('import:hydrogen'),header=add('header:hydrogen'),unit=add('card:2.04'),other=add('import:richGas');
  const plan=applyProcessRoutes(w,header);
  assert(plan.added.some(e=>e.from===at(provider,'buffer').id && e.to===at(header,'receipt').id));
  near(plan.routes.find(r=>r.to.groupId===header.id).rate*3600,.95);
  assert(plan.added.some(e=>e.from===at(header,'dispatch').id && e.to===at(unit,'in:1').id));
  assert(!plan.routes.some(r=>r.from.groupId===other.id));
  assert.equal(new Set(headerOptions.map(o=>o.material)).size,names.length);
  for(const [key,phase] of [['coke','solid'],['vgo','heavy'],['steam','gas'],['naphtha','liquid']]){
    const template=headerGroups['header:'+key];
    assert(template.links.every(e=>e.kind===phase && e.materials.length===1 && e.materials[0]===M[key]));
  }
  const only=site();only.add('import:vgo');only.add('header:vgo');only.add('dispatch:vgo');
  assert.equal(applyProcessRoutes(only.w).added.length,0);
});

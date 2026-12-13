import test from 'node:test';
import assert from 'node:assert/strict';
import {GROUP_TYPES,addNode,buildGroup,connect,createEmptyWorld,createWorld,portMaterials,removeGroup,
  setGroupOnline,setLoad,step,totals} from './engine.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {PROCESS_TYPES} from './process-catalog.mjs';
import {applyOutletRepair,planOutletRepair} from './game-outlet-repair.mjs';

const nameOf=Object.fromEntries(Object.entries(M).map(([name,i])=>[i,name]));
const members=(w,g)=>w.nodes.filter(n=>n.groupId===g.id);
const port=(w,g,d,m)=>members(w,g).find(n=>portMaterials(n,d).includes(m));
function wire(w,from,to,m,throughput){
  return connect(w,from.id,to.id,MATERIAL_PHASES[m],[m],{throughput});
}
function supplied(type,options={}){
  const w=createEmptyWorld();w.cash=1e10;
  const g=buildGroup(w,type,0,0,options);
  GROUP_TYPES[type].recipe.inputs.forEach(([m],j)=>{
    const supply=buildGroup(w,'import:'+nameOf[m],1800+j*490,0);
    wire(w,port(w,supply,'outputs',m),port(w,g,'inputs',m),m);
  });
  return {w,g};
}
function boxesClear(groups){
  return groups.every((a,i)=>groups.slice(i+1).every(b=>2*Math.abs(a.x-b.x)>=a.width+b.width||
    2*Math.abs(a.y-b.y)>=a.height+b.height));
}

test('every catalog recipe gets its own real product paths, every registered grade has an appropriate physical buffer',()=>{
  const seen=new Set();
  for(const name of Object.keys(M)){
    const s=GROUP_TYPES['dispatch:'+name];
    assert.equal(s.boundaryMaterial,M[name]);assert.ok(s.units.some(n=>n.process==='transfer'&&n.capacity>0));
    assert.ok(s.units.some(n=>['sale','sink'].includes(n.process)&&n.inputs.includes(M[name])));
  }
  for(const type of Object.keys(PROCESS_TYPES)){
    const {w,g}=supplied(type),plan=applyOutletRepair(w,g);
    const desired=GROUP_TYPES[type].recipe.outputs.map(([i])=>i);
    assert.deepEqual(new Set(plan.routes.map(r=>r.material)),new Set(desired),type);
    assert.ok(plan.routes.every(r=>r.priority==='surplus'&&r.rateTph>0));
    assert.ok(boxesClear(w.groups),type);
    for(const i of desired)seen.add(i);
    assert.equal(planOutletRepair(w,g.id).status,'none',type);
  }
  assert.ok(seen.size>=100);
});

test('late production and sale/disposal resume for oil, solids, gases and aqueous streams after blocked stocks',()=>{
  for(const type of ['card:1.01','card:2.12','card:4.07','card:6.07']){
    const {w,g}=supplied(type),outputs=GROUP_TYPES[type].recipe.outputs.map(([i])=>i);
    step(w,1200);
    const massBefore=totals(w).stored,cash=w.cash;
    const p=applyOutletRepair(w,g);
    assert.equal(p.status,'ready');assert.equal(totals(w).stored,massBefore);
    assert.ok(Math.abs(cash-w.cash-p.cost)<.0001);
    step(w,1500);
    const before=outputs.map(i=>w.soldByMaterial[i]+w.offsiteByMaterial[i]);
    step(w,300);
    for(const [j,m] of outputs.entries())assert.ok(w.soldByMaterial[m]+w.offsiteByMaterial[m]-before[j]>1e-5,nameOf[m]);
    assert.ok(Math.abs(totals(w).error)<1e-7);
  }
});

test('reuses installed dispatch through existing dead-ended header and never bypasses the original route',()=>{
  const {w,g}=supplied('card:1.04'),m=M.lightNaphtha;
  const h=buildGroup(w,'header:lightNaphtha',0,1000),end=buildGroup(w,'dispatch:lightNaphtha',1500,1300);
  const source=port(w,g,'outputs',m),existing=wire(w,source,port(w,h,'inputs',m),m);
  const plan=applyOutletRepair(w,g);
  assert.equal(plan.builds.some(a=>a.material===m),false);
  const r=plan.routes.find(r=>r.material===m);
  assert.equal(r.from,port(w,h,'outputs',m).id);assert.equal(r.to,port(w,end,'inputs',m).id);
  assert.ok(w.edges.includes(existing));assert.equal(planOutletRepair(w).status,'none');
  step(w,900);assert.ok(w.soldByMaterial[m]>0);
});

test('scope follows physical stock through intermediate tanks and reports the actual tank nearing capacity',()=>{
  const w=createEmptyWorld();w.cash=1e9;
  const s=buildGroup(w,'source',-1400,0),g=buildGroup(w,'at',0,0),park=buildGroup(w,'primaryStorage',1200,0);
  wire(w,port(w,s,'outputs',M.crude),port(w,g,'inputs',M.crude),M.crude);
  const tank=port(w,park,'inputs',M.naphtha),pump=port(w,park,'outputs',M.naphtha);
  wire(w,port(w,g,'outputs',M.naphtha),tank,M.naphtha);
  tank.stock[M.naphtha]=.91*tank.capacity;w.initial+=tank.stock[M.naphtha];
  const plan=applyOutletRepair(w,g.id);
  const issue=plan.issues.find(i=>i.material===M.naphtha);
  assert.equal(issue.nodeId,pump.id);assert.equal(issue.bufferNodeId,tank.id);assert.equal(issue.code,'storage-full');
  assert.equal(planOutletRepair(w,g).status,'none');
});

test('equipment and feed outages are diagnosed separately; a narrow pipe to a spare terminal is not a missing terminal',()=>{
  const w=createEmptyWorld();w.cash=1e9;
  const unfed=buildGroup(w,'card:1.04',0,0);
  assert.equal(planOutletRepair(w).actions.length,0);
  assert.ok(planOutletRepair(w,unfed).other.some(n=>n.code==='no-feed'));
  setGroupOnline(w,unfed.id,false);
  assert.deepEqual(planOutletRepair(w,unfed).other.map(n=>n.code),['offline']);
  const {w:fed,g}=supplied('card:1.04');
  const m=M.lightNaphtha,terminal=buildGroup(fed,'dispatch:lightNaphtha',0,700);
  const a=port(fed,g,'outputs',m),b=port(fed,terminal,'inputs',m);
  wire(fed,a,b,m,.0001);
  let plan=planOutletRepair(fed);
  assert.ok(plan.other.some(n=>n.material===m&&n.code==='pipe-capacity'));
  assert.ok(!plan.routes.some(r=>r.material===m));
  setLoad(fed,members(fed,terminal).find(n=>n.process==='sale').id,0);
  plan=planOutletRepair(fed,g);
  assert.ok(!plan.routes.some(r=>r.material===m));assert.ok(plan.other.some(n=>n.material===m&&n.code==='outlet-offline'));
});

test('preview, insufficient budget and repeated application preserve state; design credit carries the full bill',()=>{
  const {w,g}=supplied('card:1.04');
  const credits=planOutletRepair(w,g).cost;
  w.cash=credits-1;
  const before=structuredClone(w);
  assert.equal(applyOutletRepair(w,g).status,'budget');assert.deepEqual(w,before);
  w.engineeringMode=true;w.cash=0;w.capitalFx={rate:95};
  const cost=planOutletRepair(w,g).cost;
  assert.notEqual(cost,credits);
  const applied=applyOutletRepair(w,g);
  assert.equal(w.cash,-cost);assert.equal(applied.cost,cost);
  const after=structuredClone(w);
  assert.equal(applyOutletRepair(w,g).status,'none');assert.deepEqual(w,after);
});

test('healthy demo, purchased tank stock and an unused raw supply do not create extra shipments',()=>{
  assert.equal(planOutletRepair(createWorld()).status,'none');
  const w=createEmptyWorld(),s=buildGroup(w,'import:vgo',0,0),park=buildGroup(w,'primaryStorage',1400,0);
  wire(w,port(w,s,'outputs',M.vgo),port(w,park,'inputs',M.vgo),M.vgo);
  step(w,120);assert.equal(planOutletRepair(w).actions.length,0);
  setGroupOnline(w,s.id,false);assert.equal(planOutletRepair(w,park).actions.length,0);
});

test('five parallel trains share four terminals and sustain their combined 650 t/h sale',()=>{
  const w=createEmptyWorld();w.cash=1e9;
  for(let i=0;i<5;i++){
    const g=buildGroup(w,'card:1.04',i*1200,0);
    const s=buildGroup(w,'import:sweetNaphtha',i*1200,-800);
    wire(w,port(w,s,'outputs',M.sweetNaphtha),port(w,g,'inputs',M.sweetNaphtha),M.sweetNaphtha);
  }
  const plan=applyOutletRepair(w);
  assert.equal(plan.builds.filter(b=>b.material===M.lightNaphtha).length,2);
  assert.equal(plan.builds.filter(b=>b.material===M.heavyNaphtha).length,2);
  assert.equal(planOutletRepair(w).status,'none');
  step(w,2400);const before=w.sold;step(w,300);
  assert.ok(Math.abs((w.sold-before)*12-650)<1);
});

test('a mixed utility header cannot sell purchased makeup as if it were recovered hydrogen',()=>{
  const w=createEmptyWorld(),g=buildGroup(w,'utility',0,0);
  assert.equal(planOutletRepair(w,g).status,'none');
});

test('standalone equipment from a custom flowsheet retains its real node IDs and physical stock',()=>{
  const w=createEmptyWorld();
  const supplier=addNode(w,'source',0,0),column=addNode(w,'column',500,0);
  wire(w,supplier,column,M.crude);
  const p=applyOutletRepair(w,column.id);
  assert.deepEqual(new Set(p.routes.map(r=>r.material)),new Set(column.outputs));
  assert.ok(p.routes.every(r=>r.from===column.id));assert.equal(planOutletRepair(w).status,'none');
  step(w,500);assert.ok(w.sold>0);assert.ok(Math.abs(totals(w).error)<1e-7);
});

test('removing the demo rail racks provisions each real product once and keeps the two diesel qualities segregated',()=>{
  const w=createWorld();w.engineeringMode=true;
  removeGroup(w,w.groups.find(g=>g.type==='market').id);
  const p=applyOutletRepair(w);
  const grades=[M.gasoline,M.lpg,M.vgo,M.cokerHeavy,M.coke,M.diesel];
  assert.deepEqual(p.builds.map(b=>b.material).sort((a,b)=>a-b),grades.sort((a,b)=>a-b));
  const diesel=p.routes.filter(r=>r.material===M.diesel);
  assert.equal(diesel.length,1);
  assert.equal(w.nodes.find(n=>n.id===diesel[0].from).key,'dieselOut');
  assert.equal(planOutletRepair(w).status,'none');
  step(w,1200);
  const before=w.soldByMaterial.slice();step(w,300);
  for(const m of grades)assert.ok(w.soldByMaterial[m]-before[m]>.01,nameOf[m]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,connect,createWorld,createEmptyWorld,setGroupOnline,setNodeOnline,step} from './engine.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {applyProcessRoutes,planProcessRoutes,DISPATCH_RESERVE_SHARE} from './process-routing.mjs';
import {autoRouteMessage,possibleRoutes,unambiguousRoutes} from './connections-view.mjs';

function plant(types){
  const world=createEmptyWorld();world.cash=1e9;
  return {world,groups:types.map((type,i)=>buildGroup(world,type,i*1800,0))};
}
const port=(world,g,name)=>world.nodes.find(n=>n.groupId===g.id&&n.key===name);
function wire(world,a,b,m,limit){
  return connect(world,a.id,b.id,MATERIAL_PHASES[m],[m],{throughput:limit});
}

test('global cold-start plan feeds both atmospheric trains, drains brine, stores and dispatches distinct grades',()=>{
  const {world,groups}=plant(['source','avt','avt','waterSupply','wastewater','primaryStorage','primaryRail']);
  const before=world.cash,plan=applyProcessRoutes(world);
  assert.equal(plan.status,'ready');
  assert.equal(before-world.cash,plan.cost);
  assert.equal(new Set(plan.added.map(e=>e.id)).size,plan.routes.length);
  for(const train of groups.slice(1,3)){
    assert.deepEqual(plan.routes.filter(r=>r.to.groupId===train.id).map(r=>r.material).sort((a,b)=>a-b),[M.crude,M.water]);
    assert.ok(plan.routes.some(r=>r.from.groupId===train.id&&r.material===M.brine&&r.to.type==='wastewater'));
  }
  for(const m of [M.vgo,M.vacuumResidue,M.naphtha,M.distillate])
    assert.ok(plan.routes.some(r=>r.material===m&&r.from.type==='primaryStorage'&&r.to.type==='primaryRail'));
  assert.equal(planProcessRoutes(world).status,'none');
});

test('plan covers actual shortage behind an existing pipe without redirecting it or buying a duplicate',()=>{
  const {world,groups:[first,second,unit]}=plant(['source','source','at']);
  const target=port(world,unit,'feed'),existing=wire(world,port(world,first,'out'),target,M.crude,.02);
  const added=applyProcessRoutes(world,unit);
  assert.equal(added.routes.length,1);
  assert.equal(added.routes[0].from.groupId,second.id);
  assert.ok(Math.abs(added.routes[0].rate-(target.nominalRate-.02))<1e-8);
  assert.equal(world.edges.find(e=>e.id===existing.id),existing);
  assert.equal(existing.priority,undefined);
  assert.equal(applyProcessRoutes(world,unit).added.length,0);
});

test('stocked isolated park feeds processing, empty or switched-off equipment cannot claim the flow',()=>{
  const {world,groups:[buffer,coker]}=plant(['primaryStorage','coker']);
  const store=port(world,buffer,'vacuumResidue');
  assert.equal(planProcessRoutes(world,coker).status,'none');
  store.stock[M.vacuumResidue]=36;
  const [route]=planProcessRoutes(world,coker).routes;
  assert.equal(route.material,M.vacuumResidue);assert.ok(Math.abs(route.rate-.01)<1e-8);
  setGroupOnline(world,buffer.id,false);assert.equal(planProcessRoutes(world,coker).routes.length,0);
  assert.equal(planProcessRoutes(world,buffer).status,'offline');
  setGroupOnline(world,buffer.id,true);setNodeOnline(world,store.id,false);
  assert.equal(planProcessRoutes(world,coker).routes.length,0);
});

test('an unpowered local train cannot reserve the feed of a second stage ahead of a real supplier',()=>{
  const {world,groups:[,buyer,importer]}=plant(['avt','card:4.05','import:vgo']);
  const result=applyProcessRoutes(world,buyer);
  assert.equal(result.routes.find(r=>r.material===M.vgo).from.groupId,importer.id);
  assert.ok(result.missingInputs.includes(M.hydrogen));
  assert.ok(result.missingInputs.includes(M.leanAmine));
  assert.match(autoRouteMessage(result),/Без подачи/);
  assert.equal(result.routes.filter(r=>r.from.groupId===buyer.id).length,0);
});

test('existing demo VGO loading can fund a real processing branch while retaining its normal storage feed',()=>{
  const w=createWorld();w.cash=1e9;
  const hydro=buildGroup(w,'card:4.05',6500,0);
  const before=w.edges.length,plan=planProcessRoutes(w,hydro);
  const vgo=plan.routes.find(r=>r.material===M.vgo);
  assert.equal(vgo.from.type,'tank');assert.equal(vgo.from.key,'vgoOut');
  const sale=w.edges.find(e=>e.from===vgo.from.id&&e.materials.includes(M.vgo));
  assert.ok(plan.diversions.includes(sale.id));
  const avts=w.groups.filter(g=>g.type==='avt');
  const raw=avts.reduce((sum,g)=>sum+port(w,g,'tower').nominalRate*port(w,g,'tower').recipe.outputs.find(([i])=>i===M.atmosphericResidue)[1]*
    port(w,g,'vac').recipe.outputs.find(([i])=>i===M.vgo)[1],0);
  assert.ok(Math.abs(vgo.rate-raw*(1-DISPATCH_RESERVE_SHARE))<1e-7);
  const result=applyProcessRoutes(w,hydro);
  assert.equal(sale.priority,'surplus');assert.equal(result.added.find(e=>e.from===vgo.from.id).priority,'branch');
  assert.equal(w.edges.length,before+plan.routes.length);
  assert.equal(planProcessRoutes(w,hydro).status,'none');
});

test('insufficient capital preserves every edge, priority, ID and economic ledger',()=>{
  const {world,groups:[,unit]}=plant(['source','avt','waterSupply','wastewater']);
  world.cash=planProcessRoutes(world,unit).cost-1;
  const before=structuredClone(world),result=applyProcessRoutes(world,unit);
  assert.equal(result.status,'budget');assert.equal(result.added.length,0);assert.deepEqual(world,before);
});

test('the automatic planner does not build purchased grades for immediate resale, even via a tank park',()=>{
  const {world,groups:[s,b]}=plant(['import:vgo','primaryStorage','dispatch:vgo']);
  assert.equal(planProcessRoutes(world).routes.length,0);
  wire(world,port(world,s,'buffer'),port(world,b,'vgo'),M.vgo,.02);
  step(world,240);
  assert.equal(planProcessRoutes(world).routes.length,0);
});

test('a material-specific external return path prevents an automatic storage or process loop',()=>{
  const {world,groups:[a,b]}=plant(['primaryStorage','primaryStorage']);
  port(world,a,'vgo').stock[M.vgo]=1;
  wire(world,port(world,a,'vgoOut'),port(world,b,'vgo'),M.vgo,.01);
  assert.equal(planProcessRoutes(world).routes.length,0);
});

test('one additional inlet raises sustained sales through three previously underfed process blocks',()=>{
  const grades=['lightNaphtha','richGas','lpg','fuelGas','loss','benzene','toluene','xylenes','aromaticRaffinate','naturalGasoline','heavyAromatics'];
  const {world,groups:[weak,splitter]}=plant(['import:sweetNaphtha','card:1.04','card:3.01','card:3.08',...grades.map(m=>'dispatch:'+m)]);
  port(world,weak,'account').setting=.06;
  const first=applyProcessRoutes(world);
  const heavy=first.routes.find(r=>r.from.groupId===splitter.id&&r.material===M.heavyNaphtha);
  assert.ok(Math.abs(heavy.rate*3600-8.7)<1e-6);
  assert.ok(Math.abs(heavy.throughput*3600-75.4)<1e-6);
  function lateSales(){
    step(world,8200);
    const sold=world.soldByMaterial[M.benzene];step(world,600);
    return (world.soldByMaterial[M.benzene]-sold)*6;
  }
  const low=lateSales();
  buildGroup(world,'import:sweetNaphtha',1800,1200);
  const topup=applyProcessRoutes(world,splitter);
  assert.equal(topup.routes.length,1);
  assert.ok(Math.abs(topup.routes[0].rate*3600-115)<1e-6);
  const high=lateSales();
  assert.ok(low>.3&&high>5*low,`benzene exported ${low} then ${high} t/h`);
});

test('a live secondary inlet can be connected before the missing main feed comes online',()=>{
  const {world,groups:[,,tower]}=plant(['import:desalted','import:steam','card:1.02']);
  applyProcessRoutes(world,tower);
  const fractionator=buildGroup(world,'card:1.05',6500,0);
  const plan=planProcessRoutes(world,fractionator);
  assert.ok(plan.routes.some(r=>r.from.groupId===tower.id&&r.material===M.unstableNaphtha));
  assert.deepEqual(plan.missingInputs,[M.lpg]);
});

test('automatic routing keeps the two diesel quality lanes separate even with an empty rail rack',()=>{
  const {world,groups:[park,rack]}=plant(['tank','market']);
  for(const name of ['dieselA','dieselB'])port(world,park,name).stock[M.diesel]=25;
  const result=applyProcessRoutes(world,rack);
  assert.deepEqual(result.routes.filter(r=>r.material===M.diesel).map(r=>[r.from.key,r.to.key]).sort(),
    [['dieselIndustrialOut','dieselIndustrialIn'],['dieselOut','dieselIn']]);
  assert.equal(applyProcessRoutes(world).added.length,0);
});
test('a single new outside terminal cannot merge the two separate diesel lots automatically',()=>{
  const {world,groups:[park,dock]}=plant(['tank','dispatch:diesel']);
  for(const name of ['dieselA','dieselB'])port(world,park,name).stock[M.diesel]=25;
  const result=applyProcessRoutes(world,dock);
  assert.equal(result.routes.length,1);
  assert.ok(['dieselOut','dieselIndustrialOut'].includes(result.routes[0].from.key));
  assert.equal(applyProcessRoutes(world,dock).added.length,0);
});

test('a dedicated H₂ line has design margin but only the active recipe is allocated',()=>{
  for(const type of ['card:2.04','card:2.05']){
    const {world,groups:[unit]}=plant([type,'import:distillate','import:hydrogen']);
    const line=planProcessRoutes(world,unit).routes.find(r=>r.material===M.hydrogen);
    assert.ok(line.throughput>=line.rate*1.35-1e-9);
    assert.ok(Math.abs(line.throughput-line.to.nominalRate)<1e-9);
  }
});

test('a disabled coupled reactor also closes its external ports to manual and automatic wiring',()=>{
  const {world,groups:[unit]}=plant(['card:2.04','import:distillate','import:hydrogen']);
  const reactor=world.nodes.find(n=>n.groupId===unit.id&&n.recipe?.coupled);
  assert.ok(possibleRoutes(world,unit,true).length);
  setNodeOnline(world,reactor.id,false);
  assert.equal(planProcessRoutes(world,unit).status,'offline');
  assert.deepEqual(possibleRoutes(world,unit,true),[]);
  setNodeOnline(world,reactor.id,true);
  assert.equal(planProcessRoutes(world,unit).status,'ready');
});

test('one inlet cannot be filled twice by ambiguous substitutes in a batch',()=>{
  const to={id:'destination'};
  const alternatives=[M.distillate,M.lightGasOil].map((i,index)=>{
    const from={id:'source-'+index,groupId:'same-unit'};
    return {from,b:from,to,i,inputMaterial:M.distillate};
  });
  assert.deepEqual(unambiguousRoutes({edges:[]},alternatives,'same-unit'),[]);
});

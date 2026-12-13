import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,connect,createEmptyWorld,createWorld,portMaterials,setGroupOnline,setLoad,
  setServiceDependency,step,totals} from './engine.mjs';
import {constructionQuote,pipeCost} from './construction.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {PROCESS_TYPES} from './process-catalog.mjs';
import {receivedMaterial} from './feed-services.mjs';
import {planHookup,applyHookup,productionAlternatives} from './hookup-plan.mjs';
import {siteStreams} from './stream-explorer.mjs';
import {gameAdvice} from './game-advisor.mjs';
import {startupPurchases} from './startup-feed.mjs';

function plant(...types){
  const w=createEmptyWorld();
  w.engineeringMode=true;
  for(const [i,type] of types.entries())buildGroup(w,type,1650*i,0);
  return w;
}
const port=(w,g,dir,m)=>w.nodes.find(n=>n.groupId===g.id&&portMaterials(n,dir).includes(m));
function link(w,a,b,m){
  return connect(w,port(w,a,'outputs',m).id,port(w,b,'inputs',m).id,MATERIAL_PHASES[m],[m]);
}
const purchased=p=>p.builds.filter(b=>b.type.startsWith('import:')).map(b=>b.type);
const shed=p=>p.builds.filter(b=>b.type.startsWith('dispatch:')).map(b=>b.type);

test('all catalogue variants commission from cold and repeated study does not duplicate any module or connection',()=>{
  for(const type of Object.keys(PROCESS_TYPES)){
    const w=plant(type),g=w.groups[0],before=structuredClone(w);
    const plan=planHookup(w,g.id);
    assert.deepEqual(w,before,type);
    assert.equal(plan.status,'ready',type);
    assert.equal(plan.issues.length,0,type);
    const result=applyHookup(w,JSON.parse(JSON.stringify(plan)));
    assert.deepEqual(result.addedGroups,plan.builds.map(b=>b.groupId));
    assert.deepEqual(result.addedEdges,plan.routes.map(r=>r.edgeId));
    assert.equal(w.construction-before.construction,plan.cost);
    for(const r of plan.routes){
      const edge=w.edges.find(e=>e.id===r.edgeId);
      assert.equal(receivedMaterial(edge,r.material),r.inputMaterial);
      assert.ok(edge.throughput>=r.rateTph/3600-1e-9);
    }
    const rerun=planHookup(w);
    assert.equal(rerun.status,'complete',type);
    assert.equal(rerun.builds.length+rerun.routes.length,0,type);
  }
});

test('a rate change invalidates the approval and the new bill includes each terminal and pipe once',()=>{
  const w=plant('avt');
  w.capitalFx={rate:75};
  const first=planHookup(w);
  const rate=91.23;
  w.capitalFx={rate};
  const before=structuredClone(w);
  assert.throws(()=>applyHookup(w,first),/Обновите/);
  assert.deepEqual(w,before);
  const plan=planHookup(w);
  applyHookup(w,plan);
  assert.equal(w.construction-before.construction,plan.cost);
  for(const b of plan.builds){
    const quote=constructionQuote(b.type,b.capacityTph);
    assert.equal(b.cost,Math.round(quote.usdMillion*1e6*rate),b.type);
  }
  const node=id=>w.nodes.find(n=>n.id===id);
  for(const r of plan.routes)assert.equal(r.cost,pipeCost(node(r.from),node(r.to),w),r.edgeId);
});

test('two crude trains share one sized feed and one wash water supply and use the existing park and rail',()=>{
  const w=plant('avt','avt','primaryStorage','primaryRail');
  const p=planHookup(w);
  assert.deepEqual(purchased(p),['import:crude','import:water']);
  assert.equal(p.builds.find(b=>b.material===M.crude).capacityTph,625);
  assert.deepEqual(shed(p),['dispatch:brine']);
  assert.equal(p.routes.filter(r=>r.material===M.crude).length,2);
  assert.equal(p.diagnostics.filter(d=>d.code==='missing'&&d.material===M.water&&d.plannedTph>0).length,2);
  applyHookup(w,p);
  step(w,900);
  assert.ok(w.sold>0&&w.offsite>0);
  assert.ok(Math.abs(totals(w).error)<1e-7);
  assert.equal(planHookup(w).status,'complete');
});

test('whole-site commissioning feeds a cascade, keeping intermediates out of procurement',()=>{
  const w=plant('card:2.04','card:1.02','card:1.01','card:2.09');
  const p=planHookup(w);
  assert.equal(p.issues.length,0);
  for(const m of [M.hydrogen,M.desalted,M.distillate]){
    assert.ok(p.routes.some(r=>r.material===m&&w.groups.some(g=>g.id===r.fromGroup)&&w.groups.some(g=>g.id===r.toGroup)));
    assert.ok(!p.builds.some(b=>b.type.startsWith('import:')&&b.material===m));
  }
  assert.ok(p.routes.some(r=>r.material===M.methane&&r.inputMaterial===M.fuelGas&&r.reason));
  applyHookup(w,p);
  step(w,1200);
  assert.ok(w.soldByMaterial[M.sweetDiesel]>0);
  assert.ok(Math.abs(totals(w).error)<1e-7);
});

test('cold recycle uses external steam to start and then prioritises recovered steam',()=>{
  const w=plant('card:1.03','card:5.06'),vac=w.groups[0],steam=w.groups[1];
  const p=planHookup(w);
  assert.deepEqual(p.issues,[]);
  const startup=p.routes.find(r=>r.toGroup===vac.id&&r.material===M.steam&&r.receiptPriority==='surplus');
  const returned=p.routes.find(r=>r.toGroup===vac.id&&r.fromGroup===steam.id&&r.material===M.steam);
  assert.ok(startup&&returned);
  assert.ok(!purchased(p).includes('import:vacuumResidue'));
  applyHookup(w,p);
  assert.equal(w.edges.find(e=>e.id===startup.edgeId).headerInletPriority,'surplus');
  step(w,1200);
  assert.ok(w.edges.find(e=>e.id===returned.edgeId).rate>0);
  assert.ok(Math.abs(totals(w).error)<1e-7);
  assert.equal(planHookup(w).status,'complete');
});

test('scope, import whitelisting and disabled dispatch are binding, checks survive partial application',()=>{
  const w=plant('card:1.01','card:2.04'),[g,other]=w.groups;
  const initial=planHookup(w,g.id,{imports:false});
  assert.equal(initial.status,'blocked');
  assert.equal(initial.issues.length,3);
  const one=planHookup(w,g.id,{allowedImports:[M.crude]});
  assert.deepEqual(purchased(one),['import:crude']);
  assert.equal(one.issues.length,2);
  assert.equal(one.routes.length,1);
  applyHookup(w,one);
  const rest=planHookup(w,g.id,{dispatch:false});
  assert.equal(rest.status,'ready');
  assert.deepEqual(purchased(rest).sort(),['import:demulsifier','import:water']);
  assert.deepEqual(shed(rest),[]);
  assert.ok(rest.issues.some(i=>i.code==='no-dispatch'));
  assert.ok(rest.diagnostics.some(d=>d.material===M.crude&&d.existing?.length===1&&d.suppliedTph>0));
  assert.ok(rest.routes.every(r=>r.fromGroup!==other.id&&r.toGroup!==other.id));
  applyHookup(w,rest);
  const last=planHookup(w,g.id,{imports:false});
  assert.deepEqual(purchased(last),[]);
  assert.ok(last.routes.length>0);
  applyHookup(w,last);
  assert.equal(planHookup(w,g.id).status,'complete');
});

test('stopped common service, disabled supplier and installed but idle lines are never silently replaced',()=>{
  const w=plant('card:1.04','import:sweetNaphtha','offsite:P07'),[g,s,service]=w.groups;
  setGroupOnline(w,s.id,false);
  const paused=planHookup(w,g.id);
  assert.equal(paused.status,'blocked');
  assert.ok(paused.issues[0].detail.includes(s.id));
  link(w,s,g,M.sweetNaphtha);
  const idle=planHookup(w,g.id);
  assert.equal(idle.status,'blocked');
  assert.equal(idle.issues[0].code,'stalled');
  setServiceDependency(w,service.id,g.id,true);
  setGroupOnline(w,service.id,false);
  const barred=planHookup(w,g.id);
  assert.equal(barred.status,'blocked');
  assert.ok(barred.issues.some(i=>i.code==='service-offline'&&i.detail.includes(service.id)));
  assert.ok(!barred.steps.length);
});

test('stale plan, altered cost and unavailable funding cannot partially apply a quote',()=>{
  const w=plant('card:1.04'),p=planHookup(w);
  const before=structuredClone(w);
  assert.throws(()=>applyHookup(w,{...p,cost:0}),/Обновите/);
  assert.deepEqual(w,before);
  buildGroup(w,'import:sweetNaphtha',1800,0);
  const after=structuredClone(w);
  assert.throws(()=>applyHookup(w,p),/Обновите/);
  assert.deepEqual(w,after);
  w.engineeringMode=false;w.cash=0;
  const dry=structuredClone(w),budget=planHookup(w);
  assert.equal(budget.status,'budget');
  applyHookup(w,budget);
  assert.deepEqual(w,dry);
});

test('demo with stored lots and running process state has no added duties and preview leaves it unchanged',()=>{
  const w=createWorld(),before=structuredClone(w);
  const p=planHookup(w);
  assert.equal(p.status,'complete');
  assert.equal(p.steps.length,0);
  assert.equal(p.processCount,7);
  assert.deepEqual(w,before);
});

test('mutual secondary feed substitutions cannot starve both producers at a cold start',()=>{
  const w=plant('card:4.07','card:4.09'),p=planHookup(w);
  assert.equal(p.status,'ready');
  assert.deepEqual(p.issues,[]);
  assert.ok(purchased(p).includes('import:atmosphericResidue'));
  assert.ok(!purchased(p).includes('import:vacuumResidue'));
  assert.ok(p.routes.some(r=>r.material===M.visResidue&&r.inputMaterial===M.vacuumResidue));
  applyHookup(w,p);
  assert.equal(planHookup(w).status,'complete');
});

test('stream register and commissioning agree on separate VGO, coker gas oil and hydrogen lines at the demo',()=>{
  const w=createWorld();
  w.engineeringMode=true;
  const g=buildGroup(w,'card:2.07:cokerGasOil',12000,0,{capacityTph:120});
  const {records}=siteStreams(w);
  const plan=planHookup(w,g.id);
  assert.deepEqual(plan.issues,[]);
  assert.deepEqual(plan.builds.map(x=>x.type),['dispatch:fccFeed']);
  const supplies=plan.routes.filter(r=>r.toGroup===g.id);
  assert.equal(new Set(supplies.map(r=>r.edgeId)).size,3);
  for(const [m,tph] of [[M.vgo,120],[M.cokerHeavy,30],[M.hydrogen,1.725]]){
    const r=supplies.find(r=>r.material===m);
    assert.ok(Math.abs(r.rateTph-tph)<1e-8);
    assert.ok(records[m].possible.some(x=>x.from.groupId===r.fromGroup&&x.to.groupId===g.id&&Math.abs(x.rate*3600-tph)<1e-8));
  }
  applyHookup(w,plan);
  const linked=siteStreams(w);
  for(const r of supplies)assert.ok(linked.records[r.material].lines.some(x=>x.edge.id===r.edgeId&&x.input===r.inputMaterial));
  assert.equal(planHookup(w).status,'complete');
});

test('on-site production replaces hydrogen procurement only with feasible feed, make-up and a consumer',()=>{
  const w=plant('card:2.04');
  const g=w.groups[0];
  assert.deepEqual(productionAlternatives(w,planHookup(w)),[]);
  buildGroup(w,'import:methane',2200,0);
  const before=structuredClone(w);
  const base=planHookup(w,g.id);
  assert.ok(purchased(base).includes('import:hydrogen'));
  const choices=productionAlternatives(w,base);
  assert.equal(choices.length,1);
  const {plan,supply}=choices[0];
  assert.deepEqual(w,before);
  assert.equal(plan.options.producer.type,'card:2.09');
  assert.equal(plan.groupId,null);
  assert.ok(plan.options.producer.capacityTph<2);
  assert.equal(purchased(plan).includes('import:hydrogen'),false);
  assert.ok(purchased(plan).includes('import:air')&&purchased(plan).includes('import:deminWater'));
  assert.equal(supply[0].toGroup,g.id);
  assert.ok(Math.abs(supply[0].rateTph-.95)<1e-6);
  assert.deepEqual(productionAlternatives(w,planHookup(w,g.id,{imports:false})),[]);
  const result=applyHookup(w,JSON.parse(JSON.stringify(plan)));
  assert.equal(result.addedGroups[0],plan.builds[0].groupId);
  assert.equal(w.groups[2].sizing.capacityTph,plan.options.producer.capacityTph);
  step(w,1800);
  assert.ok(w.soldByMaterial[M.sweetDiesel]>0);
  assert.ok(Math.abs(totals(w).error)<1e-7);
  const again=planHookup(w);
  assert.equal(again.status,'complete');
  assert.deepEqual(productionAlternatives(w,again),[]);
});

for(const kind of ['psa','utility'])test(kind+' · wizard and advice recognize a one-time hydrogen start without a permanent import',()=>{
  const w=plant('import:naphtha','card:2.01','card:1.04','card:3.01',kind);
  const [source,hydro,split,reform,psa]=w.groups;
  for(const n of w.nodes)if(n.groupId===psa.id&&n.process==='source')setLoad(w,n.id,0);
  link(w,source,hydro,M.naphtha);
  link(w,hydro,split,M.sweetNaphtha);
  link(w,split,reform,M.heavyNaphtha);
  link(w,reform,psa,M.richGas);
  link(w,psa,hydro,M.hydrogen);
  const before=structuredClone(w),lots=startupPurchases(w);
  assert.deepEqual(lots.map(l=>l.material),[M.hydrogen]);
  const p=planHookup(w);
  assert.deepEqual(p.issues,[]);
  assert.deepEqual(purchased(p),[]);
  assert.ok(shed(p).includes('dispatch:reformate'));
  assert.deepEqual(w,before);
  const advice=gameAdvice(w).rows;
  assert.ok(advice.some(row=>row.action.kind==='repair'));
  assert.ok(!advice.some(row=>row.action.type==='import:hydrogen'));
  assert.deepEqual(startupPurchases(w),lots);
  applyHookup(w,p);
  assert.equal(planHookup(w).status,'complete');
  step(w,1800);
  assert.equal(w.inputByMaterial[M.hydrogen],lots[0].tonnes);
  assert.ok(w.soldByMaterial[M.reformate]>1);
  assert.equal(planHookup(w).status,'complete');
  // Charged lines and residual stocks do not sustain a disconnected loop.
  setGroupOnline(w,source.id,false);
  assert.ok(planHookup(w).issues.some(d=>d.material===M.hydrogen&&d.code==='stalled'));
});

test('reference automation keeps H₂ onsite and respects the island energy boundary',()=>{
  for(const mode of ['island','grid']){
    const w=plant('card:2.09','dispatch:hydrogen');
    w.reference={mode};
    const [smr,terminal]=w.groups;
    const p=planHookup(w);
    const buysMethane=mode==='grid';
    assert.equal(purchased(p).includes('import:methane'),buysMethane);
    assert.equal(gameAdvice(w).rows.some(r=>r.action.type==='import:methane'),buysMethane);
    assert.ok(!shed(p).includes('dispatch:hydrogen'));
    assert.ok(!p.routes.some(r=>r.toGroup===terminal.id));
    if(buysMethane)assert.ok(p.issues.some(r=>r.code==='internal-hydrogen'));
    else assert.ok(p.issues.some(r=>r.material===M.methane&&r.detail.includes('собственный источник')));
    // Manual topology edits remain possible when a designer changes the brief.
    assert.ok(link(w,smr,terminal,M.hydrogen));
  }
  assert.ok(shed(planHookup(plant('card:2.09'))).includes('dispatch:hydrogen'));
});

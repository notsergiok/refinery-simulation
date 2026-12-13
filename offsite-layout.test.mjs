import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld,createEmptyWorld,buildGroup,addNode,connect,setServiceDependency,step,totals} from './engine.mjs';
import {layoutPipes} from './pipe-routing.mjs';
import {measureLayout} from './layout-quality.mjs';
import {canGroupOffsites,offsiteAssignments,offsiteCandidates,offsiteFrames} from './offsite-layout.mjs';
import {applySchemeLayout,captureSchemeLayout,optimizeScheme} from './scheme-optimizer.mjs';
import {moveGroup,syncDrawing} from './group-relocation.mjs';
import {SAVE_VERSION,readSavedWorld} from './saved-world.mjs';
import {offsites} from './catalog.mjs';

function plant(types) {
  const w=createEmptyWorld();
  w.engineeringMode=true;
  const groups=types.map((type,i)=>buildGroup(w,type,(i%6)*4000,Math.floor(i/6)*4000));
  return {w,groups};
}
const roles=w=>new Map(offsiteFrames(w).map(f=>[f.kind,f]));
function separated(w){
  const frames=offsiteFrames(w);
  assert.equal(frames.length,w.offsiteZones.length);
  assert.equal(new Set(frames.map(f=>f.kind)).size,frames.length);
  const assignments=offsiteAssignments(w);
  assert.equal(frames.reduce((sum,f)=>sum+f.ids.size,0),assignments.size);
  for(const zone of frames)for(const id of zone.ids)assert.equal(assignments.get(id),zone.kind);
  const m=measureLayout(w,layoutPipes(w));
  for(const k of ['groupOverlaps','nodeOverlaps','unroutedEdges','outsideGroups'])assert.equal(m[k],0,k);
}

test('all registry services, secondary gas plants, energy sources and sinks have distinct functional roles',()=>{
  const types=['card:2.09','card:6.07','card:5.05','card:5.06','card:2.11','card:2.10','card:2.10:amine','avt','header:hydrogen',
    'import:water','dispatch:brine','dispatch:acidGas','dispatch:diesel','import:naphtha','finishedDieselPark'];
  const {w,groups}=plant([...types,...offsites.map(item=>'offsite:'+item.id)]);
  const role=offsiteAssignments(w);
  assert.equal(role.size,w.groups.length-1);
  assert.deepEqual(groups.slice(0,types.length).map(g=>role.get(g.id)),
    ['gas','gas','energy','energy','effluent','recovery','recovery',undefined,'gas','water','effluent','recovery','shipment','receipt','product']);
  const byCode=code=>role.get(groups.find(g=>g.offsiteId===code).id);
  for(const [code,kind] of Object.entries({P03:'buffer',P06:'product',L05:'shipment',G05:'gas',W05:'water',T04:'energy',D01:'effluent'}))assert.equal(byCode(code),kind);
  const plans=offsiteCandidates(w);
  assert.ok(plans.length);
  for(const plan of plans){
    applySchemeLayout(w,plan);
    assert.equal(offsiteFrames(w).length,plan.zones.length);
  }
});

test('different grades remain in separate units, related services and terminal plots are grouped even without pipes',async()=>{
  const {w,groups}=plant(['tank','utility','primaryRail','intermediate','card:6.07','offsite:W05',
    'primaryStorage','offsite:P06','offsite:P03','market','hydrogenSupply','waterSupply','offsite:T04','offsite:T07','diesel']);
  setServiceDependency(w,groups[5].id,groups[4].id,true);
  const initial=structuredClone(w), before=captureSchemeLayout(w);
  const r=await optimizeScheme(w,{offsites:true});
  assert.ok(r);assert.deepEqual(w,initial);
  applySchemeLayout(w,r.layout);
  separated(w);
  const frame=roles(w);
  for(const [kind,indices] of Object.entries({product:[0,7],shipment:[2,9],buffer:[3,6,8],gas:[4,10],water:[5,11],energy:[12,13]}))
    assert.deepEqual(frame.get(kind).ids,new Set(indices.map(i=>groups[i].id)));
  const product=frame.get('product'),shipment=frame.get('shipment');
  assert.equal(product.y,shipment.y);
  assert.equal(shipment.x-product.x-(shipment.width+product.width)/2,88);
  assert.deepEqual(w.edges,initial.edges);
  assert.deepEqual(w.serviceDependencies,initial.serviceDependencies);
  assert.deepEqual(w.groups.map(g=>g.id),initial.groups.map(g=>g.id));
  const display=structuredClone(initial);syncDrawing(w,display);
  assert.deepEqual(captureSchemeLayout(display),captureSchemeLayout(w));
  assert.equal(await optimizeScheme(w,{offsites:true}),null);
  const restored=readSavedWorld(JSON.parse(JSON.stringify({version:SAVE_VERSION,world:w,scenario:'park'})),'park').world;
  assert.deepEqual(offsiteFrames(restored),offsiteFrames(w));
  moveGroup(w,groups[0].id,30000,30000);
  assert.deepEqual(roles(w).get('product').ids,new Set([groups[7].id]));
  applySchemeLayout(w,r.layout);separated(w);
  applySchemeLayout(w,before);
  assert.deepEqual(w,initial);
});

test('on the starter refinery the new contours reduce crossings and leave tanks, services and product flows unchanged',async()=>{
  const w=createWorld(),prior=structuredClone(w);
  const r=await optimizeScheme(w,{offsites:true});
  assert.ok(r);
  assert.ok(r.after.crossings<r.before.crossings);
  applySchemeLayout(w,r.layout);
  separated(w);
  const frame=roles(w);
  for(const kind of ['receipt','buffer','product','shipment','supply','recovery'])assert.ok(frame.has(kind));
  assert.deepEqual(w.edges,prior.edges);
  step(w,60);step(prior,60);
  assert.deepEqual(totals(w),totals(prior));
  assert.deepEqual(w.nodes.map(n=>n.stock),prior.nodes.map(n=>n.stock));
});

test('a product tank supplying a sales post and an intermediate tank feeding a process use different plots',async()=>{
  const w=createEmptyWorld();
  assert.equal(canGroupOffsites(w),false);
  const first=addNode(w,'tank',500,0),second=addNode(w,'tank',750,0),sale=addNode(w,'market',1200,0);
  connect(w,first.id,second.id);connect(w,second.id,sale.id);
  assert.equal(canGroupOffsites(w),true);
  const r=await optimizeScheme(w,{offsites:true});
  assert.ok(r);applySchemeLayout(w,r.layout);separated(w);
  const frame=roles(w);
  assert.ok(frame.get('buffer').ids.has(first.id));
  assert.ok(frame.get('product').ids.has(second.id));
  assert.ok(frame.get('shipment').ids.has(sale.id));
  const before=captureSchemeLayout(w),abort=new AbortController();
  const pending=optimizeScheme(w,{offsites:true,signal:abort.signal});
  abort.abort();assert.equal(await pending,null);assert.deepEqual(captureSchemeLayout(w),before);
});

test('reference service trains retain their functional zone without a global catalogue entry',()=>{
  const groups=['gas','energy','water','effluent','recovery','unknown'].map((offsiteZone,i)=>({
    id:'P-'+i,type:'train:'+i,offsiteZone
  }));
  const roles=offsiteAssignments({groups,nodes:[],edges:[]});
  assert.deepEqual([...roles.values()],['gas','energy','water','effluent','recovery']);
});

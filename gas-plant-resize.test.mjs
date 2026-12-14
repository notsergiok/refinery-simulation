import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,createEmptyWorld,resizeGasPlant,setGroupOnline,setProcessMode,step,totals} from './engine.mjs';
import {M,OPERATING_HOURS} from './scenario-data.mjs';
import {ratedProduct} from './gas-capacity.mjs';
import {applyProcessRoutes} from './process-routing.mjs';
import {quoteProcessSize} from './game-sizing.mjs';
import {plantEstimate} from './construction.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';

const fresh=()=>Object.assign(createEmptyWorld(),{engineeringMode:true});
const near=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b);
function parcels(w){
  return JSON.stringify({nodes:w.nodes.map(n=>[n.id,n.stock,n.quality,n.processedTonnes]),
    pipes:w.edges.map(e=>[e.id,e.from,e.to,e.cells,e.cellQuality])});
}

for(const [type,product,ratio,inlets,outlets] of [
  ['card:2.09','hydrogen',.5,['methane','deminWater','air'],['hydrogen','flueGas']],
  ['card:2.12','sulfur',32/34,['acidGas','air'],['sulfur','sourWater','airBallast']]
])test(type+' · resizing a connected plant keeps inventory and adjusts physical feed, firing and product rates',()=>{
  let w=fresh();
  const g=buildGroup(w,type,0,0,{capacityTph:2});
  for(const [j,m] of inlets.entries())buildGroup(w,'import:'+m,-1100,(j-1)*300);
  for(const [j,m] of outlets.entries())buildGroup(w,'dispatch:'+m,1100,(j-1)*300);
  assert.equal(applyProcessRoutes(w).status,'ready');
  const delivered=()=>w.soldByMaterial[M[product]]+w.offsiteByMaterial[M[product]];
  const journal=w.periodLedger;
  function checkRate(q){
    step(w,1100);
    const start=delivered();
    step(w,360);
    near((delivered()-start)*10,q*ratio,.001);
    near(totals(w).error,0);
  }
  checkRate(2);
  for(const q of [10,2,12]){
    const before=parcels(w),time=w.time;
    assert.equal(resizeGasPlant(w,g.id,q),g);
    assert.equal(w.time,time);
    assert.equal(w.periodLedger,journal);
    assert.equal(parcels(w),before);
    assert.equal(g.sizing.capacityTph,q);
    checkRate(q);
  }
  // Small product nameplates are common, particularly for sulphur plants.
  const outputKt=product==='hydrogen'?5.25:3.8;
  const q=outputKt*1000/OPERATING_HOURS/ratedProduct(type).yieldPerT;
  resizeGasPlant(w,g.id,q);
  const before=parcels(w);
  w=readSavedWorld(JSON.parse(JSON.stringify({version:SAVE_VERSION,scenario:'site',world:w})),'site').world;
  assert.equal(parcels(w),before);
  near(w.groups.find(v=>v.id===g.id).sizing.capacityTph*ratio*OPERATING_HOURS,outputKt*1000);
  checkRate(q);
});

test('gas capacity changes retain IDs, mode and isolation, and price only incremental equipment at the current exchange rate',()=>{
  for(const type of ['card:2.09','card:2.12','card:6.07','card:5.10','psa']){
    const w=fresh(),group=buildGroup(w,type,76,128);
    if(group.cardId)setProcessMode(w,group.id,'high');
    setGroupOnline(w,group.id,false);
    const old=[group.id,group.x,group.y,w.nextId,group.operatingMode,group.online];
    const before=w.construction;
    w.capitalFx={rate:120};
    const oldEstimate=plantEstimate(w).total;
    resizeGasPlant(w,group.id,125.4);
    const q=quoteProcessSize(type,125.4,w);
    assert.deepEqual(group.sizing,q);
    assert.deepEqual([group.id,group.x,group.y,w.nextId,group.operatingMode,group.online],old);
    near(plantEstimate(w).total,q.usdMillion);
    near(w.construction-before,(q.usdMillion-oldEstimate)*120e6,1);
    for(const n of w.nodes.filter(n=>n.recipe))near(n.nominalRate*n.setting*3600,125.4);
    for(const e of q.equipment)assert.equal(w.nodes.find(n=>n.key===e.key).equipmentCount,e.count);
    const peak=w.construction;
    resizeGasPlant(w,group.id,1);
    resizeGasPlant(w,group.id,125.4);
    assert.equal(w.construction,peak);
  }
});

test('a rejected capacity change does not mutate the project',()=>{
  const w=createEmptyWorld(),g=buildGroup(w,'card:2.09',0,0),other=buildGroup(w,'avt',1500,0);
  w.cash=0;
  const before=JSON.stringify(w);
  for(const q of [undefined,-1,NaN,0,Infinity,1200])assert.throws(()=>resizeGasPlant(w,g.id,q));
  assert.throws(()=>resizeGasPlant(w,other.id,10));
  assert.equal(JSON.stringify(w),before);
});

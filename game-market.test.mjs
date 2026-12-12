import test from 'node:test';
import assert from 'node:assert/strict';
import {M,PRICES} from './scenario-data.mjs';
import {makeStream} from './model/quality.mjs';
import {quoteSale} from './game-market.mjs';
import {inspectProductPark,planDieselDose,setProductParkStrategy} from './game-product-park.mjs';
import {createWorld,createEmptyWorld,buildGroup,connect,connectionOptions,step,totals,setSourceQuality,setNodeOnline,inventoryQuality} from './engine.mjs';
import {BUILTIN_BUILD_CLASSES} from './process-catalog.mjs';

const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<=tol*Math.max(1,Math.abs(y)),x+' ≠ '+y);
const assay=(s,c,rho=836)=>({sulfurWtPct:s,cetane:c,densityKgM3:rho});
const good=assay(.0005,54,820),bad=assay(.005,47,868);
const clean=makeStream('finishedDiesel',1,good),rough=makeStream('finishedDiesel',1,bad);

test('gate prices a physical batch by its own grade, sulfur and cetane and keeps an industrial buyer for unqualified or untested diesel',()=>{
  for(const key of ['diesel','finishedDiesel']){
    const road=quoteSale(M[key],{...good,sulfurWtPct:.001,cetane:51}),off=quoteSale(key,bad);
    assert.equal(road.marketId,'roadDiesel');near(road.pricePerTonne,PRICES[M[key]]);
    assert.equal(off.marketId,'industrialDistillate');assert.ok(off.pricePerTonne>0&&off.pricePerTonne<road.pricePerTonne);
    assert.match(off.reason,/сера/);assert.match(off.reason,/цетановое/);
    assert.equal(quoteSale(key,{...good,cetane:50.99}).eligible,false);
    assert.equal(quoteSale(key,null).marketId,'industrialDistillate');
  }
  assert.equal(quoteSale('gasoline',{sulfurWtPct:.0005,ron:95,densityKgM3:750}).marketId,'roadGasoline');
  assert.equal(quoteSale('gasoline',{sulfurWtPct:.004,ron:95,densityKgM3:750}).marketId,'industrialGasoline');
  assert.equal(quoteSale('hefaJet',null).marketId,'jetBlendComponent');
  assert.throws(()=>quoteSale('diesel',rough));
});

test('metering bounds both mass-weighted sulfur and volume-weighted cetane for each selected batch',()=>{
  for(const [a,b] of [[clean,rough],[makeStream('finishedDiesel',1,assay(.0001,51.25,835)),makeStream('finishedDiesel',1,assay(.0002,38,790))]]){
    const sample=planDieselDose(a,b,15,12,'finishedDiesel');
    assert.ok(sample.a>0&&sample.b>0);assert.ok(sample.a<=15&&sample.b<=12);
    assert.equal(sample.quote.marketId,'roadDiesel');near(sample.stream.tph,sample.a+sample.b);
    near(sample.stream.sulfurWtPct,(sample.a*a.sulfurWtPct+sample.b*b.sulfurWtPct)/(sample.a+sample.b));
  }
  assert.equal(planDieselDose(assay(.001,51),rough,10,10).b,0);
  assert.equal(planDieselDose(clean,null,12,3).stream,null);
});

function finishedNetwork(strategy='separate'){
  const world=createEmptyWorld();world.cash=1e10;
  const group=buildGroup(world,'finishedDieselPark',0,0);
  const nodes=Object.fromEntries(world.nodes.filter(n=>n.groupId===group.id).map(n=>[n.key,n]));
  const sources=[];
  for(const [i,q] of [good,bad].entries()){
    const supply=buildGroup(world,'import:finishedDiesel',-780,300*i);
    const get=key=>world.nodes.find(n=>n.groupId===supply.id&&n.key===key);
    const account=get('account');
    account.setting=i?.1:.5;
    setSourceQuality(world,account.id,q);
    assert.deepEqual(connectionOptions(world,get('buffer').id,nodes.diesel.id,'liquid'),[M.finishedDiesel]);
    connect(world,get('buffer').id,nodes.diesel.id,'liquid',[M.finishedDiesel]);
    sources.push(account);
  }
  setProductParkStrategy(world,group.id,strategy);
  return {world,group,nodes,sources};
}
function sales(w){
  return w.periodLedger.months.flatMap(m=>m.sales).filter(s=>s.material===M.finishedDiesel);
}

test('simultaneous 5/50 ppm supplies stay separate; blocking one receipt lane leaves the other buyer supplied',()=>{
  assert.equal(BUILTIN_BUILD_CLASSES.finishedDieselPark.section,'storage');
  const {world,group,nodes}=finishedNetwork();
  const incompatible=buildGroup(world,'import:diesel',-780,-320);
  const buffer=world.nodes.find(n=>n.groupId===incompatible.id&&n.key==='buffer');
  assert.deepEqual(connectionOptions(world,buffer.id,nodes.diesel.id,'liquid'),[]);
  setNodeOnline(world,world.nodes.find(n=>n.groupId===incompatible.id&&n.key==='account').id,false);
  step(world,900);
  let snapshot=inspectProductPark(world,group.id,inventoryQuality);
  for(const [index,s] of snapshot.tanks.entries()){
    assert.ok(s.tonnes>0);near(s.quality.sulfurWtPct,(index?bad:good).sulfurWtPct,1e-11);
    near(s.quality.cetane,(index?bad:good).cetane);
  }
  const lots=sales(world);
  assert.ok(lots.find(l=>l.marketId==='roadDiesel').tonnes>0);
  assert.ok(lots.find(l=>l.marketId==='industrialDistillate').tonnes>0);
  near(lots.reduce((v,s)=>v+s.revenue,0),world.revenue);
  near(totals(world).error,0);
  // A separate industrial hold-up reaches its capacity. No low-grade parcel
  // is admitted to the clean discharge line while this branch is blocked.
  nodes.diesel.capacity=1;
  setNodeOnline(world,nodes.dieselB.id,false);
  const before=nodes.roadRail.soldTonnes;
  step(world,900);
  assert.ok(nodes.roadRail.soldTonnes-before>20);
  near(nodes.diesel.receivingLots[1].mass,.5,1e-7);
  snapshot=inspectProductPark(world,group.id,inventoryQuality);
  near(snapshot.tanks[0].quality.sulfurWtPct,good.sulfurWtPct,1e-11);
  near(totals(world).error,0);
});

test('dose-to-spec physically mixes both tanks, improves realizable unit revenue and accounts for sulfur in sales and retained stock',()=>{
  const results={};
  for(const strategy of ['separate','blend']){
    const {world,group,nodes,sources}=finishedNetwork(strategy);
    step(world,1800);
    if(strategy==='blend'){
      assert.ok(nodes.dieselMix.dischargeRate>0);
      assert.equal(quoteSale('finishedDiesel',inventoryQuality(nodes.dieselMix,M.finishedDiesel)).marketId,'roadDiesel');
      assert.ok(inspectProductPark(world,group.id,inventoryQuality).tanks[1].tonnes>0);
    }
    const lots=sales(world);
    const tonnes=lots.reduce((a,l)=>a+l.tonnes,0),revenue=lots.reduce((a,l)=>a+l.revenue,0);
    assert.ok(tonnes>0);near(revenue,world.revenue);
    results[strategy]={unitPrice:revenue/tonnes,road:lots.filter(l=>l.marketId==='roadDiesel').reduce((a,l)=>a+l.tonnes,0)};
    const inletS=sources.reduce((sum,n,i)=>sum+n.boundaryByMaterial[M.finishedDiesel]*(i?bad:good).sulfurWtPct/100,0);
    let heldS=0;
    for(const n of world.nodes){
      if(n.receivingLots)heldS+=n.receivingLots.reduce((s,l)=>s+l.mass*l.quality.sulfurWtPct/100,0);
      else heldS+=n.stock[M.finishedDiesel]*inventoryQuality(n,M.finishedDiesel).sulfurWtPct/100;
    }
    for(const e of world.edges)for(const [i,c] of e.cells.entries())
      heldS+=c[M.finishedDiesel]*inventoryQuality(e,M.finishedDiesel,i).sulfurWtPct/100;
    near(inletS,heldS+lots.reduce((s,l)=>s+l.sample.sulfurMass/100,0),1e-9);
    near(totals(world).error,0);
  }
  assert.ok(results.blend.unitPrice>results.separate.unitPrice+500);
  assert.ok(results.blend.road>results.separate.road);
});

test('the 5 Mt/year starter has independent premium and industrial diesel loading paths and actual sales',()=>{
  const world=createWorld();step(world,900);
  const group=world.groups.find(g=>g.type==='tank'),park=inspectProductPark(world,group.id,inventoryQuality);
  assert.ok(park.tanks.some(t=>t.tonnes>0));
  const ports=world.nodes.filter(n=>n.type==='market'&&['diesel','dieselIndustrial'].includes(n.key));
  assert.equal(ports.length,2);
  assert.ok(ports.reduce((s,n)=>s+n.soldTonnes,0)>0);
  near(totals(world).error,0);
});

test('плотность ограничивает дозу даже при достаточном качестве по сере и цетановому числу',()=>{
  for(const rho of [790,884]){
    const a=assay(.0004,55,835),b=assay(.0005,54,rho);
    assert.match(quoteSale('diesel',b).reason,/плотность/);
    const mix=planDieselDose(a,b,10,20);
    assert.ok(mix.b>0&&mix.b<20);
    near(mix.stream.densityKgM3,(mix.a+mix.b)/(mix.a/a.densityKgM3+mix.b/b.densityKgM3));
    assert.equal(mix.quote.marketId,'roadDiesel');
    near(mix.stream.densityKgM3,rho<820?820:845,4e-5);
  }
  assert.equal(quoteSale('gasoline',{sulfurWtPct:.0009,ron:96,densityKgM3:800}).marketId,'industrialGasoline');
});

test('судовое топливо имеет отдельные рынки по сере и ненулевую цену на дальнейшую переработку',()=>{
  const quote=sulfurWtPct=>quoteSale('bunkerFuel',{sulfurWtPct});
  const eca=quote(.1),global=quote(.5),feed=quote(.51);
  assert.equal(eca.marketId,'marineECA');
  assert.equal(global.marketId,'marineGlobal');
  assert.equal(feed.marketId,'marineFeed');
  assert.ok(eca.pricePerTonne>global.pricePerTonne&&global.pricePerTonne>feed.pricePerTonne&&feed.pricePerTonne>0);
  assert.equal(quote(null).eligible,false);
});

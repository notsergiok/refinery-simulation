import test from 'node:test';
import assert from 'node:assert/strict';
import {boundaryOptions,processBoundaries} from './process-boundaries.mjs';
import {PROCESS_MODELS} from './process-catalog.mjs';
import {M,MATERIAL_PHASES,PRICES} from './scenario-data.mjs';
import {createEmptyWorld,buildGroup,connect,connectionOptions,step,totals} from './engine.mjs';

const options=(mode,material)=>boundaryOptions[mode].find(o=>o.material===material);

test('all required raw materials have procurement, all outputs have grade-specific sale or disposal',()=>{
  const inputs=new Set(Object.values(PROCESS_MODELS).flatMap(m=>m.inputs.map(([i])=>i)));
  const products=new Set(Object.values(PROCESS_MODELS).flatMap(m=>m.outputs.map(([i])=>i)));
  for(const i of inputs)assert.ok(options('import',i));
  for(const i of products)assert.ok(options('dispatch',i));
  for(const mode of ['import','dispatch'])for(const o of boundaryOptions[mode]){
    const spec=processBoundaries[o.type],counter=spec.units.find(n=>n.key==='account');
    assert.deepEqual(counter[mode==='import'?'outputs':'inputs'],[o.material]);
    assert.equal(o.cost,spec.cost);
    if(mode==='import'&&PRICES[o.material]>0)assert.ok(o.unitPrice>PRICES[o.material]);
    else if(counter.process==='sink')assert.equal(o.unitPrice,0);
  }
  assert.equal(processBoundaries['dispatch:propane'].links[0].kind,'liquid');
  assert.equal(processBoundaries['dispatch:propane'].units[0].equipmentType,'sphere');
  assert.equal(processBoundaries['dispatch:bitumen'].units[0].equipmentType,'heatedTank');
  assert.equal(processBoundaries['dispatch:coal'].links[0].kind,'solid');
  assert.match(options('dispatch',M.capturedCO2).infrastructure,/хранение/);
});

test('isolated import and dispatch meters record the selected commodity at its own delivered and sale prices',()=>{
  const world=createEmptyWorld();world.cash=1e9;
  const group=(type,x)=>buildGroup(world,type,x,0);
  const buffer=g=>world.nodes.find(n=>n.groupId===g.id && n.key==='buffer');
  const supply=buffer(group('import:ethanol',0)), terminal=buffer(group('dispatch:ethanol',500));
  const incompatible=buffer(group('dispatch:bitumen',1000));
  const material=M.ethanol;
  assert.deepEqual(connectionOptions(world,supply.id,incompatible.id,'all'),[]);
  connect(world,supply.id,terminal.id,MATERIAL_PHASES[material],[material]);
  step(world,450);
  assert.ok(world.soldByMaterial[material]>0);
  assert.equal(world.inputByMaterial[M.crude],0);
  assert.ok(Math.abs(world.purchases-world.inputByMaterial[material]*options('import',material).unitPrice)<1e-5);
  assert.ok(Math.abs(world.revenue-world.soldByMaterial[material]*PRICES[material])<1e-5);
  assert.ok(Math.abs(totals(world).error)<1e-7);
});

test('industrial products have separate priced receipts, quality records, safe handling routes and saved in-transit stock',async()=>{
  const {materialFamily}=await import('./sankey.mjs');
  const {periodReport,massAccount}=await import('./game-ledger.mjs');
  const {SAVE_VERSION,readSavedWorld}=await import('./saved-world.mjs');
  const {makeStream}=await import('./model/quality.mjs');
  const {plantBoundary}=await import('./game-boundary-view.mjs');
  const {priceRows}=await import('./project-prices.mjs');
  const w=Object.assign(createEmptyWorld(),{cash:1e9});
  const grades=['calcinedCoke','electrode','lubeOil','ethylene','polyethylene','propylene',
    'polypropylene','needleCoke','electrodePitch','oilAdditive'];
  for(const [i,key] of grades.entries()){
    const m=M[key];
    assert.equal(m,118+i);
    assert.notEqual(materialFamily(m),'other');
    const buffer=mode=>{
      const g=buildGroup(w,mode+':'+key,mode==='import'?0:680,i*270);
      return w.nodes.find(n=>n.groupId===g.id && n.key==='buffer');
    };
    const from=buffer('import'),to=buffer('dispatch');
    if(key==='propylene')assert.equal(to.equipmentType,'sphere');
    if(key==='electrodePitch')assert.equal(to.equipmentType,'heatedTank');
    if(key==='electrode')assert.match(options('dispatch',m).infrastructure,/электродов/);
    if(key==='polyethylene'||key==='polypropylene')assert.match(options('dispatch',m).infrastructure,/гранул/);
    connect(w,from.id,to.id,MATERIAL_PHASES[m],[m]);
  }
  step(w,120);
  const record=JSON.parse(JSON.stringify({version:SAVE_VERSION,scenario:'industrial',world:w}));
  const restored=readSavedWorld(record,'industrial').world;
  assert.deepEqual(totals(restored),totals(w));
  step(restored,45);
  const report=periodReport(restored,'day',0),rows=priceRows(restored);
  assert.equal(massAccount(report).state,'closed');
  const {sold}=plantBoundary(report);
  assert.ok(Math.abs(Object.values(sold).reduce((a,b)=>a+b,0)-restored.sold)<1e-7);
  for(const key of grades){
    const sample=makeStream(key,1);
    const lot=report.sales.find(l=>l.material===M[key]);
    assert.ok(lot.tonnes>0);
    assert.ok(Math.abs(lot.unitPrice-PRICES[M[key]])<1e-6);
    assert.ok(Math.abs(lot.quality.densityKgM3-sample.densityKgM3)<1e-6);
    assert.ok(Math.abs(lot.quality.sulfurWtPct-sample.sulfurWtPct)<1e-8);
    for(const direction of ['buy','sell'])assert.ok(rows.find(r=>r.id===direction+':'+key).active);
  }
});

test('aviation grades use separate liquid tanks, rail meters, assays and sale lines',async()=>{
  const {materialFamily,gradeName}=await import('./sankey.mjs');
  const {boundaryCategory,plantBoundary}=await import('./game-boundary-view.mjs');
  const {makeStream}=await import('./model/quality.mjs');
  const {periodReport,massAccount}=await import('./game-ledger.mjs');
  const w=Object.assign(createEmptyWorld(),{cash:1e9});
  const grades=[
    {key:'ts1',label:'ТС-1',density:793,tbp:[0,.30,.70,0,0,0]},
    {key:'jetA1',label:'Jet A-1',density:805,tbp:[0,0,.81,.19,0,0]}
  ];
  for(const [i,{key,label,density,tbp}] of grades.entries()){
    const m=M[key];
    assert.equal(m,128+i);
    assert.equal(materialFamily(m),'aviation');
    assert.equal(boundaryCategory(m),'aviation');
    assert.equal(gradeName(m),label);
    const {densityKgM3,sulfurWtPct,tbpFractions}=makeStream(key,1);
    assert.equal(densityKgM3,density);
    assert.equal(sulfurWtPct,.005);
    assert.deepEqual(tbpFractions,tbp);
    const buffer=mode=>{
      const g=buildGroup(w,mode+':'+key,mode==='import'?0:680,i*270);
      return w.nodes.find(n=>n.groupId===g.id&&n.key==='buffer');
    };
    const from=buffer('import'),to=buffer('dispatch');
    const meter=w.nodes.find(n=>n.groupId===to.groupId&&n.key==='account');
    assert.equal(to.equipmentType,'productTank');
    assert.ok(to.label.includes(label));
    assert.equal(meter.equipmentType,'rackLight');
    assert.deepEqual(meter.inputs,[m]);
    for(const other of w.nodes.filter(n=>n.key==='buffer'&&n.inputs[0]!==m))
      assert.deepEqual(connectionOptions(w,from.id,other.id,'all'),[]);
    connect(w,from.id,to.id,'liquid',[m]);
  }
  step(w,180);
  const report=periodReport(w,'day',0);
  assert.equal(massAccount(report).state,'closed');
  assert.equal(boundaryCategory(M.sweetKerosene),'intermediate');
  const {sold}=plantBoundary(report);
  assert.ok(Math.abs(sold.aviation-w.sold)<1e-7);
  for(const {key,density} of grades){
    const lot=report.sales.find(l=>l.material===M[key]);
    assert.ok(lot.tonnes>0);
    assert.ok(Math.abs(lot.quality.densityKgM3-density)<1e-6);
    // A generic import has no complete aviation assay.
    assert.equal(lot.marketId,'industrialKerosene');
    assert.ok(Math.abs(lot.unitPrice-PRICES[M[key]]*.8)<1e-6);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {createEmptyWorld} from './engine.mjs';
import {beginLedger,DAY_SECONDS,periodReport,recordTransaction} from './game-ledger.mjs';
import {quoteSale} from './game-market.mjs';
import {meterSale,sampledSales} from './game-transport-sample.mjs';
import {fuelClassBreakdown} from './game-fuel-classes.mjs';

const gas=(s,changes={})=>({material:'gasoline',sulfurWtPct:s/1e4,ron:94,densityKgM3:740,...changes});
const ticket=(material,tonnes,quality)=>({material,tonnes,quality});
function conserved(row){
  for(const k of ['sulfur','screened','indicative']){
    const total=Object.values(row[k]).reduce((s,q)=>s+q,0);
    assert.ok(Math.abs(total-row.totalT)<1e-9,k);
  }
}
function send(w,t,sample){
  const offer=quoteSale(M.gasoline,sample);
  recordTransaction(w,'sold',M.gasoline,t,t*offer.pricePerTonne,null,offer,sample);
}

test('exclusive fuel classes include sold industrial fuel and exclude direct component sales',()=>{
  const sales=[10,50,150,500,501].map(s=>ticket(M.gasoline,1,gas(s)));
  sales.push(ticket(M.gasoline,3,gas(5,{sulfurWtPct:null})),
    ticket(M.sweetFccNaphtha,90,gas(2)),ticket(M.sweetDiesel,10,{sulfurMgKg:8}),
    ticket(M.diesel,4,{sulfurMgKg:350,densityKgM3:840,cetane:51}),
    ticket(M.finishedDiesel,3,{sulfurMgKg:9,densityKgM3:840,cetane:46}));
  const {gasoline,diesel}=fuelClassBreakdown(sales);
  assert.deepEqual(gasoline.sulfur,{K5:1,K4:1,K3:1,K2:1,outside:1,unknown:3});
  assert.equal(gasoline.totalT,8);assert.equal(gasoline.partialT,4);
  assert.equal(gasoline.failed.sulfurMgKg,4);assert.equal(gasoline.missing.sulfurMgKg,3);
  assert.equal(diesel.totalT,7);assert.equal(diesel.sulfur.K5,3);
  assert.equal(diesel.screened.K2,3);assert.equal(diesel.screened.K3,4);
  assert.equal(diesel.indicative.outside,3);assert.equal(diesel.failed.cetane,3);
  conserved(gasoline);conserved(diesel);
});

test('ecological constraints and commercial octane and density are distinct screens',()=>{
  const sale=(t,changes)=>ticket(M.gasoline,t,gas(8,changes));
  const {gasoline:g}=fuelClassBreakdown([
    sale(1,{ron:88,densityKgM3:785}),sale(2,{ron:null}),sale(3,{olefinsVolPct:22}),
    sale(4,{monomethylanilineVolPct:.4}),sale(5,{benzeneVolPct:7})]);
  assert.equal(g.sulfur.K5,15);
  assert.deepEqual(g.screened,{K5:3,K4:4,K3:0,K2:3,outside:5,unknown:0});
  assert.deepEqual(g.indicative,{K5:0,K4:4,K3:0,K2:3,outside:6,unknown:2});
  assert.equal(g.failed.densityKgM3,1);assert.equal(g.failed.ron,1);
  assert.equal(g.failed.olefinsVolPct,3);assert.equal(g.missing.ron,2);
  conserved(g);
});

test('calendar and save rollups retain the two assays behind one weighted sale without changing its market',()=>{
  const w=createEmptyWorld();
  send(w,1,gas(40,{olefinsVolPct:8}));
  w.time=DAY_SECONDS;beginLedger(w);
  const restored=JSON.parse(JSON.stringify(w));
  send(restored,3,gas(210,{olefinsVolPct:12,densityKgM3:755}));
  const year=periodReport(restored,'year'),[sale]=year.sales;
  assert.equal(year.sales.length,1);assert.equal(sale.marketId,'industrialGasoline');
  assert.ok(Math.abs(sale.quality.sulfurMgKg-167.5)<1e-8);
  assert.ok(Math.abs(sale.quality.olefinsVolPct-(8/740+36/755)/(1/740+3/755))<1e-8);
  const expected={K5:0,K4:1,K3:0,K2:3,outside:0,unknown:0};
  for(const kind of ['week','month','year','year']){
    const result=fuelClassBreakdown(periodReport(restored,kind).sales).gasoline;
    assert.deepEqual(result.sulfur,expected);assert.equal(result.totalT,year.balance.sold);
    assert.equal(result.indicative.K4,1);conserved(result);
  }
  assert.equal(fuelClassBreakdown(periodReport(restored,'day',0).sales).gasoline.totalT,1);
  assert.equal(fuelClassBreakdown(periodReport(restored,'day',1).sales).gasoline.totalT,3);
});

test('campaign windows scale measured class shares before charging projected receipts',()=>{
  const terminal={},w=createEmptyWorld();
  for(const [t,s] of [[1,20],[3,300],[1,5]]){
    const q=gas(s);
    meterSale(terminal,M.gasoline,t,q,quoteSale(M.gasoline,q));
  }
  const windows=sampledSales(terminal,M.gasoline);
  assert.equal(windows.length,2);
  for(const {share,batch,offer,fuelClasses} of windows){
    const t=50*share;
    recordTransaction(w,'sold',M.gasoline,t,t*offer.pricePerTonne,null,offer,batch,fuelClasses);
  }
  const result=fuelClassBreakdown(periodReport(w).sales).gasoline;
  assert.deepEqual(result.indicative,{K5:10,K4:10,K3:0,K2:30,outside:0,unknown:0});
  assert.equal(result.totalT,50);conserved(result);
});

test('old months without individual assays are unknown even when a commercial average exists',()=>{
  const w=createEmptyWorld();
  send(w,7,gas(35));
  delete w.periodLedger.calendar.open.day.data.plant.sales[0].fuelClasses;
  const reading=()=>fuelClassBreakdown(periodReport(w).sales).gasoline;
  assert.equal(reading().sulfur.unknown,7);
  w.time=DAY_SECONDS;beginLedger(w);send(w,2,gas(40,{olefinsVolPct:10}));
  const r=reading();
  assert.equal(r.sulfur.unknown,7);assert.equal(r.legacyT,7);assert.equal(r.sulfur.K4,2);
  assert.equal(periodReport(w).sales[0].quality.olefinsVolPct,undefined);
  conserved(r);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {makeStream} from './model/quality.mjs';
import {createEmptyWorld,addNode,buildGroup,setSourceQuality,connect,advanceTime,step,inventoryQuality,totals,setLoad} from './engine.mjs';
import {quoteSale} from './game-market.mjs';
import {periodReport,MONTH_SECONDS} from './game-ledger.mjs';
import {mixedAssay} from './game-transport.mjs';

const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,`${a} vs ${b}`);
const assays=[{sulfurWtPct:.00042,cetane:56,densityKgM3:812},{sulfurWtPct:.006,cetane:44,densityKgM3:861}];

test('bulk and TBP sulfur and specific volume close when two physical crude lots mix',()=>{
  const a=makeStream('crude',1,{sulfurWtPct:1}),b=makeStream('crude',1,{sulfurWtPct:3,densityKgM3:908,tbpFractions:[.03,.12,.08,.19,.28,.30]});
  const q=mixedAssay(a,40,b,9);
  near(49*q.sulfurWtPct,40*a.sulfurWtPct+9*b.sulfurWtPct);
  near(49/q.densityKgM3,40/a.densityKgM3+9/b.densityKgM3);
  for(let i=0;i<6;i++)near(49*q.tbpFractions[i]*q.tbpSulfurWtPct[i],
    40*a.tbpFractions[i]*a.tbpSulfurWtPct[i]+9*b.tbpFractions[i]*b.tbpSulfurWtPct[i]);
});

test('one projected month in a segregated park settles both actual buyers at their own assay and price',()=>{
  const w=createEmptyWorld();w.cash=1e11;
  const park=buildGroup(w,'finishedDieselPark',0,0);
  const at=(g,key)=>w.nodes.find(n=>n.groupId===g.id && n.key===key);
  const inlet=at(park,'diesel'),i=M.finishedDiesel;
  const sources=assays.map((q,k)=>{
    const g=buildGroup(w,'import:finishedDiesel',-780,300*k);
    const source=at(g,'account');
    setLoad(w,source.id,k?.08:.16);setSourceQuality(w,source.id,q);
    connect(w,at(g,'buffer').id,inlet.id,'liquid',[i]);
    return source;
  });
  const result=advanceTime(w,MONTH_SECONDS);
  assert.ok(result.projectedSeconds>MONTH_SECONDS*.98);
  const month=periodReport(w,'month',0),lots=month.sales;
  const totalS=w.nodes.reduce((t,n)=>t+n.stock[i]*inventoryQuality(n,i).sulfurWtPct,0)
    +w.edges.reduce((t,e)=>t+e.cells.reduce((s,c,k)=>s+c[i]*inventoryQuality(e,i,k).sulfurWtPct,0),0);
  let exportedS=0;
  let revenue=0;
  for(const q of assays){
    const offer=quoteSale(i,q),lot=lots.find(l=>l.marketId===offer.marketId);
    assert.ok(lot?.tonnes>1000);
    near(lot.quality.sulfurWtPct,q.sulfurWtPct,1e-12);
    near(lot.quality.cetane,q.cetane,1e-8);
    near(lot.revenue,lot.tonnes*offer.pricePerTonne,.001);
    revenue+=lot.revenue;exportedS+=lot.tonnes*q.sulfurWtPct;
  }
  near(w.revenue,revenue,.001);
  near(totals(w).error,0,1e-7);
  near(totalS+exportedS,sources.reduce((s,n,k)=>s+n.boundaryByMaterial[i]*assays[k].sulfurWtPct,0),1e-7);
});

test('a change of contract assay affects new feed only, including after a JSON save',()=>{
  const w=createEmptyWorld(),g=buildGroup(w,'import:finishedDiesel',0,0);
  const source=w.nodes.find(n=>n.groupId===g.id && n.key==='account'),i=M.finishedDiesel;
  setSourceQuality(w,source.id,assays[0]);step(w,5);
  const e=w.edges.find(e=>e.from===source.id),prior=inventoryQuality(e,i,3);
  assert.ok(e.cells[3][i]>0);
  setSourceQuality(w,source.id,assays[1]);
  near(inventoryQuality(e,i,3).sulfurWtPct,prior.sulfurWtPct);
  const restored=JSON.parse(JSON.stringify(w));
  step(w,1);step(restored,1);
  assert.ok(inventoryQuality(e,i,0).sulfurWtPct>prior.sulfurWtPct);
  near(inventoryQuality(e,i,3).sulfurWtPct,prior.sulfurWtPct);
  near(inventoryQuality(restored.edges[0],i,0).sulfurWtPct,inventoryQuality(e,i,0).sulfurWtPct);
});


test('projected filling blends new purchases into a tank that already contains another crude assay',()=>{
  const w=createEmptyWorld();w.cash=1e11;
  const source=addNode(w,'source',0,0),tank=addNode(w,'tank',100,0);
  tank.capacity=4000;
  connect(w,source.id,tank.id,'liquid');
  setSourceQuality(w,source.id,{sulfurWtPct:.5});
  step(w,1800);
  const old=w.input;
  setSourceQuality(w,source.id,{sulfurWtPct:2});
  const result=advanceTime(w,86400);
  assert.ok(result.projectedSeconds>86400*.8);
  const stocks=w.nodes.reduce((v,n)=>v+n.stock[M.crude]*inventoryQuality(n,M.crude).sulfurWtPct,0)
    +w.edges.reduce((v,e)=>v+e.cells.reduce((t,c,k)=>t+c[M.crude]*inventoryQuality(e,M.crude,k).sulfurWtPct,0),0);
  near(stocks,old*.5+(w.input-old)*2,.001);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {M,MATERIALS} from './scenario-data.mjs';
import {createEmptyWorld,buildGroup,step,advanceTime,removeGroup} from './engine.mjs';
import {beginLedger,resetLedger,recordProcessing,recordTransaction,periodReport,ledgerPeriods,MONTH_SECONDS,YEAR_SECONDS,advanceLedgerTime} from './game-ledger.mjs';
import {quoteSale} from './game-market.mjs';
import {applyProcessRoutes} from './process-routing.mjs';
import {makeStream} from './model/quality.mjs';

const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
const stock=()=>Array(MATERIALS.length).fill(0);
const days=86400;
function close(r,tol=1e-7){
  near(r.balance.residual,0,tol);
  for(const m of r.materials)near(m.residual,0,tol);
  near(r.money.residual,0,tol*50);
  near(r.sales.reduce((s,l)=>s+l.revenue,0),r.money.revenue,tol*50);
}

test('charges gross actual conversions, separate receipts, storage and disposal, and independent cash snapshots',()=>{
  const w=createEmptyWorld(),n={stock:stock(),id:'rx',recipe:{inputs:[[M.crude,1]],outputs:[[M.naphtha,.4],[M.distillate,.6]]}};
  w.nodes.push(n);n.stock[M.crude]=2;resetLedger(w);
  n.stock[M.crude]+=8;w.purchases+=400;w.cash-=400;recordTransaction(w,'received',M.crude,8,400);
  recordProcessing(w,n,6,{electricityKWh:2.5,generatedKWh:1,coolingKWh:11,heatingKWh:3,fuelKWh:4,boundaryInputKWh:10,residualKWh:0});
  n.stock[M.crude]-=6;n.stock[M.naphtha]+=2.4;n.stock[M.distillate]+=3.6;
  n.stock[M.distillate]-=1;recordTransaction(w,'offsite',M.distillate,1);
  n.stock[M.naphtha]-=.4;recordTransaction(w,'removed',M.naphtha,.4);
  w.operating+=10;w.cash-=10;w.time=60;
  const r=periodReport(w),oil=r.materials.find(m=>m.material===M.crude);
  near(oil.opening,2);near(oil.consumed,6);near(oil.received,8);near(oil.purchaseRubles,400);near(oil.closing,4);
  near(r.balance.produced,6);near(r.balance.offsite,1);near(r.balance.removed,.4);near(r.energy.electricityKWh,15);near(r.energy.netElectricityKWh,9);close(r);
});

test('two actual terminal assays reach different buyers at the realized prices without altering the opening stock',()=>{
  const w=createEmptyWorld();
  const g1=buildGroup(w,'dispatch:finishedDiesel',0,0),g2=buildGroup(w,'dispatch:finishedDiesel',600,0);
  const seed=(g,s,cn)=>{
    const n=w.nodes.find(n=>n.groupId===g.id&&n.process==='sale');
    const q=makeStream('finishedDiesel',1,{sulfurWtPct:s,cetane:cn,densityKgM3:845});
    n.stock[M.finishedDiesel]=5;n.quality={[M.finishedDiesel]:q};
    return quoteSale(M.finishedDiesel,q);
  };
  const top=seed(g1,.0008,54),industrial=seed(g2,.005,47);
  resetLedger(w);step(w,10);
  const r=periodReport(w),good=r.sales.find(l=>l.marketId===top.marketId),low=r.sales.find(l=>l.marketId===industrial.marketId);
  assert.equal(good.grade,'standard');assert.equal(low.grade,'off-spec');
  assert.ok(good.tonnes>0&&low.tonnes>0);
  near(good.unitPrice,top.pricePerTonne);near(low.unitPrice,industrial.pricePerTonne);assert.ok(good.unitPrice>low.unitPrice);
  near(good.quality.sulfurWtPct,.0008);near(low.quality.cetane,47);near(good.revenue+low.revenue,w.revenue);
  near(r.balance.opening,10);near(r.balance.closing+r.balance.sold,10);close(r);
  const old=w.recovered;
  removeGroup(w,g1.id);near(periodReport(w).balance.removed,w.recovered-old);close(periodReport(w));
});

test('missing history in a legacy save starts at its measured clock and reserves no fictitious prior sales',()=>{
  const w=createEmptyWorld();w.time=45*days;w.cash=182000;w.revenue=9000;w.sold=10;
  beginLedger(w);
  const r=periodReport(JSON.parse(JSON.stringify(w)),'year');
  assert.equal(r.start,45*days);assert.equal(r.index,0);assert.equal(r.partial,true);near(r.balance.sold,0);near(r.money.revenue,0);near(r.money.openingCash,182000);
  assert.equal(periodReport(w,'month',0),null);assert.deepEqual(ledgerPeriods(w),[1]);
});

test('calendar splitting retains opening and closing snapshots across a model year and a fractional remainder',()=>{
  const w=createEmptyWorld();w.time=YEAR_SECONDS-10;w.remainder=.25;
  const store={stock:stock()};store.stock[M.crude]=1;w.nodes.push(store);resetLedger(w);
  const chunks=[];
  function meter(h){
    chunks.push(h);const n=Math.floor(w.remainder+h+1e-10);
    w.remainder=Math.max(0,w.remainder+h-n);
    recordTransaction(w,'received',M.crude,n,2*n);store.stock[M.crude]+=n;w.purchases+=2*n;w.cash-=2*n;w.time+=n;
    return {projectedSeconds:n};
  }
  const elapsed=advanceLedgerTime(w,MONTH_SECONDS+.50,meter);
  near(chunks[0],9.75);near(elapsed.projectedSeconds,MONTH_SECONDS);
  const prior=periodReport(w,'year',0),next=periodReport(w,'year',1);
  near(prior.balance.received,10);near(prior.balance.closing,11);near(next.balance.opening,11);
  near(next.balance.received,MONTH_SECONDS-10);near(w.remainder,.75);close(prior);close(next,1e-6);
  assert.deepEqual(ledgerPeriods(w,'year'),[0,1]);
});

test('same terminal and market carry weighted actual lot assays, realized price and save continuity',()=>{
  const w=createEmptyWorld(),m=M.diesel,n={id:'rail',label:'Налив',stock:stock(),inputs:[m],process:'sale'};w.nodes.push(n);n.stock[m]=4;resetLedger(w);
  const send=(world,q,price)=>{
    const terminal=world.nodes[0];terminal.stock[m]-=1;world.revenue+=price;world.cash+=price;
    recordTransaction(world,'sold',m,1,price,terminal,{marketId:'roadDiesel',channel:'ДТ',quality:q});
  };
  send(w,{densityKgM3:800,sulfurWtPct:.0003,cetane:52},50000);
  const copy=JSON.parse(JSON.stringify(w));send(copy,{densityKgM3:850,sulfurWtPct:.0009,cetane:54},56000);
  const r=periodReport(copy),lot=r.sales[0];
  assert.equal(r.sales.length,1);near(lot.tonnes,2);near(lot.unitPrice,53000);near(lot.minPrice,50000);near(lot.maxPrice,56000);
  near(lot.quality.sulfurWtPct,.0006);near(lot.quality.densityKgM3,2/(1/800+1/850));near(lot.quality.cetane,(52/800+54/850)/(1/800+1/850));
  assert.equal(lot.quality.ron,null);close(r);
});

test('corrupt optional accounting history does not prevent resuming a valid physical world',()=>{
  const w=createEmptyWorld();w.time=20*days;w.periodLedger={version:1,months:[{index:0,sales:null}]};
  const r=periodReport(w);
  near(r.start,20*days);assert.equal(r.partial,true);close(r);
});

test('one accelerated game year posts each executed sale and receipt to exactly one month',()=>{
  const w=createEmptyWorld();w.cash=4e10;
  ['import:sweetNaphtha','card:1.04','dispatch:lightNaphtha','dispatch:heavyNaphtha']
    .forEach((type,i)=>buildGroup(w,type,i*1300,0));
  assert.equal(applyProcessRoutes(w).added.length,3);
  resetLedger(w);
  const timing=advanceTime(w,YEAR_SECONDS+.25);
  assert.ok(timing.projectedSeconds>YEAR_SECONDS*.95);
  assert.equal(ledgerPeriods(w).length,13);
  const full=periodReport(w,'year',0),current=periodReport(w,'year',1);
  assert.equal(full.partial,false);assert.equal(current.partial,true);
  near(full.balance.received,w.input,1e-5);near(full.balance.sold,w.sold,1e-5);
  near(full.balance.sold,full.sales.reduce((s,l)=>s+l.tonnes,0),1e-5);
  near(full.money.revenue,w.revenue,.05);near(full.money.purchases,w.purchases,.05);
  near(full.sales.reduce((s,l)=>s+l.revenue,0),w.revenue,.05);
  near(full.money.residual,0,.1);near(full.balance.residual,0,1e-6);
  near(full.materials.find(m=>m.material===M.sweetNaphtha).purchaseRubles,w.purchases,.05);
  assert.ok(full.balance.produced>1e6&&full.energy.heatingKWh>0);
  near(full.energy.residualKWh,0,1e-4);
  assert.equal(full.sales.length,24);
  near(current.balance.opening,full.balance.closing);near(current.balance.sold,0);
  let shipped=0;
  for(let i=0;i<12;i++){
    const m=periodReport(w,'month',i);assert.equal(m.partial,false);shipped+=m.balance.sold;
    const after=periodReport(w,'month',i+1);near(m.balance.closing,after.balance.opening);
  }
  near(shipped,full.balance.sold);
  const restored=JSON.parse(JSON.stringify(w));
  assert.deepEqual(periodReport(restored,'year',0),full);
});

test('the historical closing assay retains both diesel reservoirs and ppm after the next month changes',()=>{
  const w=createEmptyWorld(),g=buildGroup(w,'finishedDieselPark',0,0),m=M.finishedDiesel;
  const a=w.nodes.find(n=>n.groupId===g.id&&n.key==='dieselA'),b=w.nodes.find(n=>n.groupId===g.id&&n.key==='dieselB');
  a.stock[m]=10;b.stock[m]=20;
  const set=(tank,s,cn,rho)=>{tank.quality={[m]:makeStream('finishedDiesel',1,{sulfurWtPct:s,cetane:cn,densityKgM3:rho})};};
  set(a,.0008,54,820);set(b,.0040,46,850);
  resetLedger(w);w.time=MONTH_SECONDS;beginLedger(w);set(a,.01,40,890);
  const old=periodReport(JSON.parse(JSON.stringify(w)),'month',0);
  const qa=old.tanks.find(t=>t.id===a.id),qb=old.tanks.find(t=>t.id===b.id);
  near(qa.stockT,10);near(qb.stockT,20);near(qa.quality.sulfurMgKg,8);near(qb.quality.sulfurMgKg,40);
  near(qa.quality.cetane,54);near(qb.quality.densityKgM3,850);
  near(periodReport(w).tanks.find(t=>t.id===a.id).quality.sulfurMgKg,100);
});

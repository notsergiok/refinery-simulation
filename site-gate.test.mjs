import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {createEmptyWorld,totals} from './engine.mjs';
import {energyFields,heatAccount} from './game-energy-ledger.mjs';
import {postMoney} from './game-money.mjs';
import {fuelBalance} from './fuel-balance.mjs';
import {quoteSale} from './game-market.mjs';
import {priceRows,repriceReport,operatingPrice} from './project-prices.mjs';
import {advanceLedgerTime,recordProcessing,recordTransaction,recordPipeFlow,periodReport,
  ledgerScopes,massAccount,DAY_SECONDS} from './game-ledger.mjs';

const near=(a,b,tolerance=.0001)=>assert.ok(Math.abs(a-b)<tolerance,a+' ≠ '+b);
function fixture(mode='chp',pools=true,prices){
  const w=Object.assign(createEmptyWorld(),{engineeringMode:true,sitePolicy:{mode,pools},prices});
  for(const id of ['feed','steam','unit','terminal']){
    w.nodes.push({id,label:id,groupId:id,stock:[],inputs:[],outputs:[],soldTonnes:0});
    w.groups.push({id,label:id});
  }
  return w;
}
// Balanced one-day campaign with a burner, one steam import, LPG diversion
// and a variable high-sulfur diesel residue on the same terminal as K5.
function produce(w,days=1){
  const [feed,steam,n,terminal]=w.nodes;
  const crude=142,steamT=5,gasT=2;
  const products=[
    [M.hydroDiesel,45,{densityKgM3:810,sulfurWtPct:.0005,cetane:58}],
    [M.diesel,80,{densityKgM3:860,sulfurWtPct:.0015,cetane:46}],
    [M.diesel,15,{densityKgM3:835,sulfurWtPct:.0002,cetane:58}],
    [M.lpg,gasT,{densityKgM3:560,sulfurWtPct:.01}]
  ];
  n.recipe={inputs:[[M.crude,crude],[M.steam,steamT]],outputs:[...products.map(([m,t])=>[m,t]),[M.reactionWater,steamT]],cost:60000};
  const duty=Object.fromEntries(energyFields.map(k=>[k,0]));
  duty.fuelKWh=duty.furnaceLossKWh=26000;
  duty.electricityKWh=duty.ancillaryWorkKWh=1400;
  function move(from,to,m,t,q){
    const edge={id:from.id+'-'+m,from:from.id,to:to.id};
    for(const end of ['in','out'])recordPipeFlow(w,edge,from,to,m,t,q,end);
  }
  function post(node,kind,field,m,t,cost,quote,q){
    w[field]+=t;
    w[field+'ByMaterial'][m]+=t;
    if(kind==='sold')node.soldTonnes+=t;
    recordTransaction(w,kind,m,t,cost,node,quote,q);
    postMoney(w,kind==='sold'?'revenue':'purchases',cost);
    postMoney(w,'cash',kind==='sold'?cost:-cost);
  }
  advanceLedgerTime(w,DAY_SECONDS*days,h=>{
    post(feed,'received','input',M.crude,crude,crude*25000);
    post(steam,'received','input',M.steam,steamT,steamT*1100);
    move(feed,n,M.crude,crude);move(steam,n,M.steam,steamT);
    recordProcessing(w,n,1,duty);
    const cost=operatingPrice(n.recipe,duty,w.prices);
    postMoney(w,'operating',cost);postMoney(w,'cash',-cost);
    post(n,'offsite','offsite',M.reactionWater,steamT,0);
    for(const [m,t,q] of products){
      move(n,terminal,m,t,q);
      const offer=quoteSale(m,q,w.prices);
      post(terminal,'sold','sold',m,t,t*offer.pricePerTonne,offer,q);
    }
    w.time+=h;
  });
}
function check(w,kind,index){
  const r=periodReport(w,kind,index);
  assert.equal(massAccount(r).state,'closed');
  for(const s of ledgerScopes(w,kind,index)){
    const report=periodReport(w,kind,index,s.id);
    assert.equal(massAccount(report).state,'closed',s.id);
  }
  assert.ok(heatAccount(r.energy)?.closed);
  near(r.money.residual,0);
  near(r.sales.reduce((a,l)=>a+l.revenue,0),r.money.revenue);
  near(r.materials.reduce((a,l)=>a+l.purchaseRubles,0),r.money.purchases);
  near(r.sales.reduce((a,l)=>a+l.tonnes,0),r.balance.sold);
  near(totals(w).error,0);
  return r;
}

test('midnight diverts fuel before blending, replaces steam and a single tariff, keeps measured sales quality',()=>{
  const w=fixture(),base=fixture('legacy',false);
  produce(w);produce(base);
  const r=check(w,'day',0),before=check(base,'day',0),g=r.gate,u=g.utilities.totals;
  assert.equal(before.gate,undefined);
  near(u.ownFuelT,2);
  near(u.generatedKWh,1400);
  near(u.steamT,5);
  near(w.inputByMaterial[M.steam],0);
  near(w.inputByMaterial[M.deminWater],5);
  near(w.soldByMaterial[M.lpg],0);
  assert.ok(u.methaneT>0);
  near(r.balance.sold,before.balance.sold-u.divertedT);
  near(r.money.operating,before.money.operating-26000*.7-1400*5.5);
  near(r.money.operatingResult-before.money.operatingResult,g.revenueDeltaRubles-g.purchasesDeltaRubles+g.operatingCreditRubles);
  near(r.money.revenue-before.money.revenue,g.pools[0].deltaRubles-u.lostRevenueRubles);
  near(g.pools[0].tonnes,90);near(g.pools[0].quality.sulfurMgKg,10);
  near(w.soldByMaterial[M.diesel],50);
  near(w.soldByMaterial[M.finishedDiesel],90);
  const grades=r.sales.filter(s=>s.material===M.diesel);
  near(grades.find(s=>s.grade==='standard').tonnes,15);
  near(grades.find(s=>s.grade==='off-spec').fuelClasses.totalT,35);
  near(r.streams.find(s=>s.direction==='sold'&&s.material===M.diesel).quality.sulfurMgKg,(35*15+15*2)/50);
  const f=fuelBalance(w,r);
  near(f.actual.totals.ownFuelLossT,2);
  near(f.scenarios.autonomous.divertedT,2);
  const rows=priceRows(w,r);
  assert.ok(rows.find(x=>x.id==='buy:methane').active);
  assert.ok(rows.find(x=>x.id==='sell:finishedDiesel').active);
  const tariffs={'utility:fuel':1.5,'utility:electricity':15};
  near(repriceReport(w,r,tariffs).delta,0);
  const prices={...tariffs,'buy:methane':9000,'sell:finishedDiesel':67000};
  const revised=fixture('chp',true,prices);
  produce(revised);
  near(repriceReport(w,r,prices).operatingResult,check(revised,'day',0).money.operatingResult);
});

test('archive rolls up only settled receipts by month, week, year and grade across JSON save and restart',()=>{
  const w=fixture('gas');
  produce(w,30);
  const copy=JSON.parse(JSON.stringify(w));
  produce(copy,2);
  for(const [kind,index,n] of [['day',29,1],['week',0,7],['month',0,30],['month',1,2],['year',0,32]]){
    const r=check(copy,kind,index),g=r.gate;
    assert.equal(g.days,n);
    assert.equal(g.pools.length,1);
    assert.equal(g.pools[0].inputs.length,2);
    near(g.pools[0].tonnes,n*90);near(g.pools[0].quality.sulfurMgKg,10);
    near(g.utilities.totals.ownFuelT,0);
    near(r.balance.sold,n*142);
    near(r.money.operating,n*(60000-26000*.7));
    const batches=r.sales.filter(x=>x.material===M.finishedDiesel);
    assert.deepEqual(batches.map(x=>x.monthIndex),kind==='year'?[0,1]:[kind==='month'?index:0]);
  }
  near(copy.sold,w.sold+284);
  near(copy.soldByMaterial[M.lpg],64);
  near(copy.inputByMaterial[M.steam],160);
});

test('pool only and energy only are independent, low processing tariffs cannot produce negative OPEX',()=>{
  const only=fixture('legacy',true),noBlend=fixture('gas',false,{'utility:fuel':0});
  produce(only);produce(noBlend);
  const products=check(only,'day',0),energy=check(noBlend,'day',0);
  assert.equal(products.gate.utilities,null);near(products.gate.pools[0].tonnes,90);
  near(products.money.operating,60000);
  assert.equal(energy.gate.poolsEnabled,false);assert.deepEqual(energy.gate.pools,[]);
  near(energy.gate.operatingCreditRubles,0);near(energy.money.operating,41800);
});

test('own furnace fuel uses LPG before buying methane without replacing steam or grid power',()=>{
  const w=fixture('own');
  produce(w);
  const r=check(w,'day',0),t=r.gate.utilities.totals;
  near(t.divertedT,2);near(t.chpKWh,0);near(t.boilerKWh,0);
  near(w.inputByMaterial[M.steam],5);near(r.money.operating,41800);
  near(t.methaneT,(26000*3.6/1000-2*46)/50);
  near(w.sold,140);
});

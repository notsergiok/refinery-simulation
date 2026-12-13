import test from 'node:test';
import assert from 'node:assert/strict';
import {M,PRICES} from './scenario-data.mjs';
import {boundaryOptions} from './process-boundaries.mjs';
import {priceRows,normalizePrices,setProjectPrices,purchasePrice,salePrice,operatingPrice,repriceReport} from './project-prices.mjs';
import {saleOffer} from './game-transport-market.mjs';
import {quoteSale} from './game-market.mjs';
import {createEmptyWorld,buildGroup,connect,setSourceQuality,advanceTime,step} from './engine.mjs';
import {calculateGameProcess} from './game-process.mjs';
import {planHookup,applyHookup} from './hookup-plan.mjs';
import {resetLedger,periodReport,DAY_SECONDS,YEAR_SECONDS} from './game-ledger.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';
import {investmentBase} from './investment.mjs';

const close=(a,b,tol=.001)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const plant=()=>Object.assign(createEmptyWorld(),{engineeringMode:true,forecastOnly:true});
const row=(w,id)=>priceRows(w).find(r=>r.id===id);
const offspec={sulfurWtPct:.006,cetane:46,densityKgM3:847};

test('the price sheet covers every purchasable and marketable grade and leaves drains outside revenue',()=>{
  const w=plant(),rows=priceRows(w);
  assert.equal(rows.length,new Set(rows.map(r=>r.id)).size);
  for(const mode of ['import','dispatch'])for(const terminal of boundaryOptions[mode]){
    const kind=mode==='import'?'buy':'sell';
    const r=rows.find(v=>v.kind===kind&&v.material===terminal.material);
    if(!terminal.unitPrice){assert.equal(r,undefined);continue;}
    assert.equal(r.base,terminal.unitPrice);
    assert.equal(r.active,false);
  }
  assert.equal(rows.filter(r=>r.kind==='utility').length,3);
  assert.equal(rows.filter(r=>r.kind==='discount').length,5);
  assert.throws(()=>normalizePrices({'sell:brine':1}));
  assert.throws(()=>normalizePrices({'discount:marineFeed':101}));
  for(const bad of [null,[],{'buy:crude':-2},{'buy:crude':NaN},{'utility:cooling':Infinity},{'buy:hydrogen':'42'}])
    assert.throws(()=>normalizePrices(bad));
});

test('identical assays keep site-specific prices, eligibility and decimal discounts even after a zero price',()=>{
  const q={material:'diesel',...offspec};
  const a=plant(),b=plant();
  setProjectPrices(a,{'sell:diesel':40000,'discount:industrialDistillate':10.2});
  setProjectPrices(b,{'sell:diesel':0});
  const first=saleOffer(M.diesel,q,a.prices);
  assert.equal(first.marketId,'industrialDistillate');
  assert.equal(first.discountPercent,10.2);
  assert.equal(first.pricePerTonne,35920);
  assert.equal(saleOffer(M.diesel,q,b.prices).pricePerTonne,0);
  assert.equal(saleOffer(M.diesel,q,a.prices),first);
  assert.equal(quoteSale('diesel',q).pricePerTonne,PRICES[M.diesel]*.72);
  assert.equal(quoteSale('gasoline',{...q,material:'gasoline'}, {'discount:industrialGasoline':100}).pricePerTonne,0);
  assert.equal(quoteSale('bunkerFuel',{sulfurWtPct:.4},{'sell:bunkerFuel':45000,'discount:marineGlobal':15}).pricePerTonne,38250);
  assert.equal(quoteSale('bunkerFuel',{sulfurWtPct:.1},{'sell:bunkerFuel':45000,'discount:marineGlobal':15}).pricePerTonne,45000);
  assert.equal(quoteSale('coke',null,{'sell:coke':0}).marketId,'component');
  assert.equal(salePrice(a.prices,'diesel'),40000);
  setProjectPrices(a,{});
  assert.equal(saleOffer(M.diesel,q,a.prices).pricePerTonne,PRICES[M.diesel]*.72);
});

test('meter-specific purchase contracts restore after a shared override, including JSON save and reload',()=>{
  const w=plant();
  buildGroup(w,'source',0,0);
  buildGroup(w,'import:crude',2000,0);
  const base=row(w,'buy:crude');
  assert.equal(base.active,true);
  assert.deepEqual(base.contracts,[PRICES[M.crude],boundaryOptions.import.find(r=>r.material===M.crude).unitPrice]);
  resetLedger(w);
  step(w,50);
  const report=periodReport(w,'day',0);
  const before=report.money.purchases;
  assert.ok(before>0);
  const sheet={'buy:crude':23000};
  const next=repriceReport(w,report,sheet);
  close(next.purchases,23000*report.balance.received);
  setProjectPrices(w,sheet);
  sheet['buy:crude']=35000;
  assert.equal(row(w,'buy:crude').value,23000);
  const saved=JSON.stringify({version:SAVE_VERSION,scenario:'test',world:w});
  const restored=readSavedWorld(JSON.parse(saved),'test').world;
  assert.equal(purchasePrice(restored.prices,M.crude),23000);
  setProjectPrices(restored,{});
  assert.deepEqual(row(restored,'buy:crude').contracts,base.contracts);
  const bad=JSON.parse(saved);
  bad.world.prices['buy:crude']=-1;
  assert.equal(readSavedWorld(bad,'test'),null);
});

test('a tariff switch invalidates a projected campaign while settled sales retain their original receipts',()=>{
  const w=plant(),m=M.finishedDiesel;
  const from=buildGroup(w,'import:finishedDiesel',0,0);
  const to=buildGroup(w,'dispatch:finishedDiesel',800,0);
  const port=(g,k)=>w.nodes.find(n=>n.groupId===g.id&&n.key===k);
  setSourceQuality(w,port(from,'account').id,offspec);
  connect(w,port(from,'buffer').id,port(to,'buffer').id,'liquid',[m]);
  resetLedger(w);
  assert.ok(advanceTime(w,DAY_SECONDS).projectedSeconds>0);
  const old=periodReport(w,'day',0);
  const sheet={'sell:finishedDiesel':50000,'discount:industrialDistillate':12,'buy:finishedDiesel':34000};
  const forecast=repriceReport(w,old,sheet);
  assert.ok(old.balance.sold>0);
  close(forecast.revenue,old.balance.sold*44000);
  close(forecast.purchases,old.balance.received*34000);
  close(forecast.delta,Object.values(forecast.byId).reduce((s,q)=>s+q,0));
  setProjectPrices(w,sheet);
  assert.ok(advanceTime(w,DAY_SECONDS).projectedSeconds>0);
  const fresh=periodReport(w,'day',1);
  close(fresh.money.revenue,fresh.balance.sold*44000);
  close(fresh.money.purchases,fresh.balance.received*34000);
  close(periodReport(w,'day',0).money.revenue,old.money.revenue);
});

test('only external furnace fuel and cooling duties change operating charges, with equivalent MW and kWh representations',()=>{
  const tariffs={'utility:fuel':1,'utility:cooling':.15,'utility:electricity':6};
  const recipe={cost:500};
  const energy={electricityKWh:50,generatedKWh:100,fuelKWh:400,explicitFuelKWh:900,heatingKWh:500,coolingKWh:60};
  close(operatingPrice(recipe,energy,tariffs),651);
  close(operatingPrice(recipe,{electricityMW:.05,fuelMW:.4,coolingMW:.06},tariffs),651);
  close(operatingPrice(recipe,energy,{'buy:steam':2000,'buy:fuelGas':0}),500);
  close(operatingPrice({cost:0,coupled:true,primaryBasis:0},energy,tariffs),0);
});

test('electrolysis includes all metered power and its updated annual result reaches the investment calculation',()=>{
  const w=plant();
  buildGroup(w,'card:6.07',0,0);
  applyHookup(w,planHookup(w));
  const owner=w.nodes.find(n=>n.recipe?.primaryBasis);
  const run=calculateGameProcess('card:6.07',owner.key);
  close(operatingPrice(owner.recipe,run.energy),600+5050*5.5);
  resetLedger(w);
  const copy=structuredClone(w),sheet={'utility:electricity':2.75,'utility:cooling':.08,'buy:water':80,'sell:hydrogen':210000};
  setProjectPrices(copy,sheet);
  const year=site=>{
    assert.ok(advanceTime(site,YEAR_SECONDS).projectedSeconds>300*DAY_SECONDS);
    return periodReport(site,'year',0);
  };
  const base=year(w),second=year(copy),forecast=repriceReport(w,base,sheet);
  assert.ok(second.energy.electricityKWh>0);
  close(base.money.operating,base.energy.thermalBasisT*600+5.5*base.energy.electricityKWh,.01);
  for(const k of ['revenue','purchases','operating','operatingResult'])close(forecast[k],second.money[k],.01);
  close(second.balance.sold,base.balance.sold);
  close(investmentBase(second).operating,second.money.operating);
  close(repriceReport(copy,second,{}).operatingResult,base.money.operatingResult,.01);
});

test('zero utility tariffs cannot turn steam-reforming costs negative in either the preview or the campaign',()=>{
  const w=plant();
  buildGroup(w,'card:2.09',0,0);
  applyHookup(w,planHookup(w));
  resetLedger(w);
  const copy=structuredClone(w),free={'utility:electricity':0,'utility:fuel':0,'utility:cooling':0};
  setProjectPrices(copy,free);
  for(const site of [w,copy])advanceTime(site,DAY_SECONDS);
  const base=periodReport(w,'day',0),freeDay=periodReport(copy,'day',0);
  assert.ok(base.money.operating>0);
  close(freeDay.money.operating,0);
  close(repriceReport(w,base,free).operating,0);
  close(repriceReport(copy,freeDay,{}).operating,base.money.operating);
});

test('aviation contracts have independent scenario prices and a shared industrial discount',()=>{
  const w=plant();
  buildGroup(w,'dispatch:ts1',0,0);
  buildGroup(w,'dispatch:jetA1',600,0);
  for(const id of ['sell:ts1','sell:jetA1']){
    assert.equal(row(w,id).active,true);
    assert.match(row(w,id).note,/Сценарная цена/);
    assert.equal(row(w,id).base,65000);
  }
  assert.equal(row(w,'discount:industrialKerosene').active,true);
  assert.equal(salePrice(w.prices,'jetA1','industrialKerosene'),52000);
  setProjectPrices(w,{'sell:ts1':60000,'discount:industrialKerosene':15});
  assert.equal(salePrice(w.prices,'ts1','industrialKerosene'),51000);
  assert.equal(salePrice(w.prices,'jetA1'),65000);
});

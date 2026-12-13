import assert from 'node:assert/strict';
import test from 'node:test';
import {M} from './scenario-data.mjs';
import {aeoYears} from './investment-outlook.mjs';
import {investmentPhasing} from './investment-phasing.mjs';
import {investmentBase,investmentMacro,investmentProjection,investmentSettings} from './investment.mjs';

const yearToBuild={feasibility:0,design:0,construction:12,delivery:0};
const billion=1e9;
const near=(n,m)=>assert.ok(Math.abs(n-m)<Math.max(.001,Math.abs(m)*1e-10),n+' ≠ '+m);
function report(){
  return {
    kind:'year',scope:{id:'plant'},closed:true,partial:false,start:0,end:360*86400,
    balance:{opening:100,closing:100,sold:125,received:125},
    materials:[{material:M.crude,purchaseRubles:80*billion,received:80},
      {material:M.water,purchaseRubles:5*billion,received:45}],
    sales:[{material:M.diesel,tonnes:30,revenue:30*billion,marketId:'roadDiesel'},
      {material:M.finishedDiesel,tonnes:10,revenue:8*billion,marketId:'industrialDistillate'},
      {material:M.gasoline,tonnes:30,revenue:48*billion},
      {material:M.vgo,tonnes:55,revenue:34*billion}],
    money:{revenue:120*billion,purchases:85*billion,operating:15*billion,construction:1e12},
  };
}

test('EIA 2026 CB data preserve the forecast period, real prices and annual macro series',()=>{
  assert.equal(aeoYears.length,26);
  aeoYears.forEach((r,i)=>{
    assert.equal(r.year,2025+i);
    for(const n of Object.values(r))assert.ok(Number.isFinite(n)&&n>0);
  });
  assert.equal(investmentMacro[0].year,2026);
  assert.equal(investmentMacro.at(-1).year,2050);
  near(investmentMacro[0].inflation,100*(3.300211/3.224163-1));
  near(investmentMacro.at(-1).brent,86.927704);
  near(investmentMacro.at(-1).diesel,2.89845);
  near(investmentMacro.at(-1).gasoline,1.611633);
});

test('a closed plant report feeds the cash flow exactly once, with discounts and annual re-investment',()=>{
  const source=report(),original=structuredClone(source);
  const base=investmentBase(source);
  near(base.basket.diesel.revenue,38*billion);
  const projection=investmentProjection(base,{...yearToBuild,mode:'flat',term:2,discount:10,capex:24,sustaining:3});
  near(projection.npv,billion*(-24/1.1**.5+17/1.1**1.5+17/1.1**2.5));
  near(projection.schedule[0].flow,-24*billion);
  near(projection.schedule[1].flow,17*billion);
  near(projection.schedule[2].flow,17*billion);
  near(projection.pvMargin,20*billion*(1/1.1**1.5+1/1.1**2.5));
  near(projection.pvCapital,billion*(24/1.1**.5+3/1.1**1.5+3/1.1**2.5));
  near(projection.pi,projection.pvMargin/projection.pvCapital);
  near(projection.exposure.brent,-80*billion*(1/1.1**1.5+1/1.1**2.5));
  assert.equal(projection.simplePayback,29/12);
  assert.equal(projection.payback,32/12);
  assert.deepEqual(source,original);
});

test('USD capital costs use unrounded amounts and convert to rubles without revaluing the product basket',()=>{
  const base=investmentBase(report());
  const input={mode:'flat',term:2,discount:0,capexUsdMillion:12.34567,sustainingUsdMillion:.01329};
  const rate=89.27153;
  const result=investmentProjection(base,input,{rubPerUsd:rate});
  near(result.initialRub,12.34567*rate*1e6);
  near(result.annualRub,.01329*rate*1e6);
  near(result.npv,40*billion-(12.34567+2*.01329)*rate*1e6);
  const repriced=investmentProjection(base,JSON.parse(JSON.stringify(result.settings)),{rubPerUsd:100});
  near(repriced.npv,40*billion-(12.34567+2*.01329)*100*1e6);
  assert.ok(result.schedule.at(-1).revenue>0);
  for(const key of ['revenue','purchases','operating'])near(repriced.schedule.at(-1)[key],result.schedule.at(-1)[key]);
});

test('the current plant estimate replaces manual capital once and leaves saved manual assumptions available',()=>{
  const base=investmentBase(report());
  const input={mode:'flat',term:1,discount:0,capexUsdMillion:9.75,usePlantEstimate:true};
  const pricing={rubPerUsd:85,plantUsdMillion:128.913};
  const first=investmentProjection(base,input,pricing);
  near(first.npv,20*billion-128.913*85*1e6);
  assert.equal(first.payback,5+7/12);
  const settings=investmentSettings(first.settings);
  const next=investmentProjection(base,settings,{...pricing,plantUsdMillion:1000});
  near(next.npv,20*billion-1000*85*1e6);
  assert.equal(next.payback,null);
  const manual=investmentProjection(base,{...settings,usePlantEstimate:false},pricing);
  near(manual.npv,20*billion-9.75*85*1e6);
});

test('legacy billion-ruble fields stay fixed independently when the other field changes to dollars',()=>{
  const base=investmentBase(report()),legacy={mode:'flat',term:1,discount:0,capex:10,sustaining:2};
  for(const rubPerUsd of [75,110]){
    const pricing={rubPerUsd,plantUsdMillion:999};
    near(investmentProjection(base,legacy,pricing).npv,8*billion);
    const mixed=investmentProjection(base,{...legacy,sustainingUsdMillion:4.552},pricing);
    near(mixed.npv,10*billion-4.552*1e6*rubPerUsd);
    near(mixed.settings.capex,10);
    near(mixed.settings.sustaining,0);
    near(mixed.settings.sustainingUsdMillion,4.552);
  }
  assert.throws(()=>investmentProjection(base,{capexUsdMillion:1}));
  assert.throws(()=>investmentProjection(base,{usePlantEstimate:true},{rubPerUsd:75}));
  assert.throws(()=>investmentProjection(base,{sustainingUsdMillion:1},{rubPerUsd:0}));
  assert.throws(()=>investmentSettings({usePlantEstimate:'true'}));
  assert.throws(()=>investmentSettings({capexUsdMillion:-1}));
  assert.throws(()=>investmentSettings({sustainingUsdMillion:NaN}));
});

test('project rubles follow distinct price ratios, never absolute USD or CPI levels',()=>{
  const base=investmentBase(report());
  const {schedule}=investmentProjection(base,{mode:'aeo',capex:0,term:20,discount:0});
  const year=schedule.at(-1);
  assert.equal(year.year,2050);
  near(year.revenue,billion*(38*2.89845/2.154083+48*1.611633/2.051682+34));
  near(year.purchases,billion*(80*86.927704/53.449039+5));
  near(year.operating,15*billion);
  near(year.flow,year.discounted);
});

test('independent real escalators compound, and a transient recovery is not permanent payback',()=>{
  const base=investmentBase(report());
  const p=investmentProjection(base,{...yearToBuild,mode:'custom',term:5,brent:20,discount:0,capex:2});
  near(p.schedule[1].cumulative,2*billion);
  near(p.schedule[2].purchases,billion*(80*1.44+5));
  assert.ok(p.npv<0);
  assert.equal(p.payback,null);
  assert.equal(investmentProjection(base,{mode:'flat',term:1,capex:0}).payback,null);
});

test('reject missing, incomplete, unbalanced or empty cash reports and invalid persisted assumptions',()=>{
  for(const record of [null,{...report(),closed:false},{...report(),scope:{id:'unit'}},{...report(),partial:true},
    {...report(),money:{...report().money,operating:NaN}},{...report(),sales:[]},
    {...report(),materials:[]},{...report(),money:{operating:0},balance:{sold:0,received:0}}]){
    assert.throws(()=>investmentBase(record));
  }
  for(const input of [{discount:-1},{capex:Infinity},{feasibility:-1},{delivery:1.5},{construction:0},{design:121},{term:1.5},{term:25},{mode:'toString'},{diesel:'0'},{other:-100}]){
    assert.throws(()=>investmentSettings(input));
  }
  assert.deepEqual(investmentSettings({unexpected:'ignored'}),investmentSettings());
});

test('default project has five pre-production years, 20 years on stream and five four-year renewals',()=>{
  const base=investmentBase(report());
  const p=investmentProjection(base,{mode:'flat',discount:0},{plantUsdMillion:1000,rubPerUsd:80});
  assert.equal(p.settings.usePlantEstimate,true);
  assert.equal(p.settings.term,20);
  assert.equal(p.phasing.duration,60);
  assert.equal(p.schedule.length,25);
  near(p.initialRub,80*billion);
  near(p.pvCapital,88*billion);
  near(p.pvMargin,400*billion);
  near(p.npv,312*billion);
  near(p.pi,400/88);
  assert.deepEqual(p.schedule.filter(r=>r.renewalRub).map(r=>r.year),[2034,2038,2042,2046,2050]);
  for(const [i,r] of p.schedule.entries()){
    assert.equal(r.discountPower,i+.5);
    if(i<5)assert.ok(r.buildRub>0&&r.operating===0&&r.revenue===0&&r.operatingMonths===0);
    else assert.ok(!r.buildRub&&r.operatingMonths===12&&r.revenue>0);
    if(r.renewalRub)near(r.renewalRub,.02*p.initialRub);
  }
  assert.ok(p.simplePayback>9&&p.simplePayback<10);
  assert.equal(p.simplePayback,p.payback);
});

test('each monthly phasing change redistributes the same capex; order and construction start together',()=>{
  const schedule=overrides=>investmentPhasing(investmentSettings(overrides));
  const initial=schedule({});
  for(const change of [{feasibility:3},{design:18},{delivery:24},{construction:42}]){
    const p=schedule(change);
    assert.notDeepEqual(p.months,initial.months);
    near(p.months.reduce((s,m)=>s+m.total,0),1);
    assert.ok(p.months.every(m=>m.total>=0));
    for(const stage of p.stages)near(p.months.reduce((s,m)=>s+m[stage.key],0),stage.share);
  }
  // 36 months of field work, with the NETL profile for three years.
  const work=initial.stages.find(s=>s.key==='construction');
  [.1,.6,.3].forEach((share,i)=>{
    near(initial.months.slice(24+12*i,36+12*i).reduce((s,m)=>s+m.construction,0),work.share*share);
  });
  assert.ok(initial.months[24].construction>0&&initial.months[24].delivery>0);
  assert.equal(initial.months[42].delivery,0);
  assert.equal(schedule({delivery:12}).duration,60);
  assert.equal(schedule({delivery:39}).duration,63);
  for(let n=1;n<=75;n++){
    const p=schedule({feasibility:0,design:0,construction:n,delivery:0});
    assert.ok(p.months.every(m=>m.total>0));
    near(p.months.reduce((s,m)=>s+m.total,0),1);
  }
});

test('partial calendar years start after the last delivery, preserve tonnage and time the overhaul from startup',()=>{
  const p=investmentProjection(investmentBase(report()),{mode:'flat',term:4,capex:50,discount:10,delivery:39});
  const s=p.schedule;
  assert.equal(s.length,10);
  assert.equal(s[5].operatingMonths,9);
  assert.equal(s[9].operatingMonths,3);
  near(s[5].revenue,90*billion);
  near(s[9].revenue,30*billion);
  near(s.reduce((sum,r)=>sum+r.operating,0),4*15*billion);
  near(s.reduce((sum,r)=>sum+r.buildRub,0),50*billion);
  near(s[8].renewalRub,0);
  near(s[9].renewalRub,1*billion);
  near(p.npv,s.reduce((sum,r,i)=>sum+r.flow/1.1**(i+.5),0));
  near(p.npv,p.pvMargin-p.pvCapital);
  near(p.pi,1+p.npv/p.pvCapital);
});

test('late commissioning holds real EIA prices at the last published year',()=>{
  const p=investmentProjection(investmentBase(report()),{mode:'aeo',term:24,capex:0,delivery:60});
  assert.equal(p.schedule.at(-1).year,2056);
  assert.deepEqual(p.schedule.at(-1).indexes,p.schedule.find(r=>r.year===2050).indexes);
  assert.equal(p.pi,null);
  assert.equal(p.simplePayback,null);
});

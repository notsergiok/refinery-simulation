import assert from 'node:assert/strict';
import test from 'node:test';
import {M} from './scenario-data.mjs';
import {aeoYears} from './investment-outlook.mjs';
import {investmentBase,investmentMacro,investmentProjection,investmentSettings} from './investment.mjs';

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
  const projection=investmentProjection(base,{mode:'flat',term:2,discount:10,capex:24,sustaining:3});
  near(projection.npv,billion*(-24+17/1.1+17/1.21));
  near(projection.schedule[0].flow,17*billion);
  near(projection.exposure.brent,-80*billion*(1/1.1+1/1.21));
  assert.equal(projection.payback,2);
  assert.deepEqual(source,original);
});

test('project rubles follow distinct price ratios, never absolute USD or CPI levels',()=>{
  const base=investmentBase(report());
  const {schedule}=investmentProjection(base,{mode:'aeo',term:24,discount:0});
  const year=schedule.at(-1);
  assert.equal(year.year,2050);
  near(year.revenue,billion*(38*2.89845/2.154083+48*1.611633/2.051682+34));
  near(year.purchases,billion*(80*86.927704/53.449039+5));
  near(year.operating,15*billion);
  near(year.flow,year.discounted);
});

test('independent real escalators compound, and a transient recovery is not permanent payback',()=>{
  const base=investmentBase(report());
  const p=investmentProjection(base,{mode:'custom',term:5,brent:20,discount:0,capex:2});
  near(p.schedule[0].cumulative,2*billion);
  near(p.schedule[1].purchases,billion*(80*1.44+5));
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
  for(const input of [{discount:-1},{capex:Infinity},{term:1.5},{term:25},{mode:'toString'},{diesel:'0'},{other:-100}]){
    assert.throws(()=>investmentSettings(input));
  }
  assert.deepEqual(investmentSettings({unexpected:'ignored'}),investmentSettings());
});

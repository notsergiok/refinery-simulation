import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {calculateGameProcess} from './game-process.mjs';
import {coldMixture,dieselPlan,startDieselCampaign} from './diesel-season.mjs';
import {quoteSale} from './game-market.mjs';
import {isRoadDiesel,planDieselDose} from './game-product-park.mjs';

const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' ≠ '+b);
const total=rows=>rows.reduce((s,[,q])=>s+q,0);
test('diesel orders require two nonnegative quantities and distinct calendar months',()=>{
  const p={winterT:12000,arcticT:0,months:[11,2]};
  assert.deepEqual(dieselPlan(p).months,[2,11]);
  for(const bad of [{months:[]},{months:[2,2]},{months:[13]},{months:[1.5]},{winterT:-1},{arcticT:null},{arcticT:Infinity}]){
    assert.throws(()=>dieselPlan({...p,...bad}));
  }
});

test('summer bypass and both cold campaigns conserve material, energy and sulfur at all severities',()=>{
  const sulfurWtPct=.0008;
  for(const mode of ['low','normal','high']){
    let previous=1.01,h=-1;
    for(const dieselGrade of ['summer','winter','arctic']){
      const run=calculateGameProcess('diesel','dewax',{[M.sweetDiesel]:{sulfurWtPct}},mode,{dieselGrade});
      near(total(run.inputs),total(run.outputs));
      near(run.outputs.reduce((s,[m,q])=>s+run.outputQuality[m].sulfurWtPct*q,0),sulfurWtPct);
      const q=run.outputQuality[M.diesel];
      assert.equal(q.productGrade,dieselGrade);
      assert.ok(q.tph<previous);
      assert.ok(run.dewaxing.hydrogenKgPerT>h);
      h=run.dewaxing.hydrogenKgPerT;previous=q.tph;
      near(run.energy.residualMW,0);
      if(dieselGrade==='summer'){
        near(h,0);near(q.tph,1);
        assert.ok(Object.values(run.energy).every(v=>v===0));
      }
    }
  }
});

test('the actual meter stops small orders within a day, without doubling a parallel train target',()=>{
  const world={dieselPlan:{months:[1],arcticT:2,winterT:1},nodes:[.01,.02].map(nominalRate=>({
    type:'diesel',key:'dewax',nominalRate,setting:1,reactionExtent:0,
    recipe:{inputs:[[M.hydrogen,.001]],outputs:[[M.diesel,.95]]}
  }))};
  const changes=[];
  const step=startDieselCampaign(world,(w,seconds)=>{
    for(const n of w.nodes)n.reactionExtent+=seconds*n.nominalRate;
    return {exactSeconds:seconds};
  },w=>changes.push(w.nodes[0].dieselGrade));
  assert.equal(step(1).exactSeconds,86400);
  const row=world.dieselCampaign.months[0];
  near(row.arcticT,2,.03);near(row.winterT,1,.03);
  near(row.feedT*.95,row.arcticT+row.winterT);
  near(row.hydrogenT,row.feedT*.001);
  assert.deepEqual(changes,['arctic','winter','summer']);
  assert.equal(startDieselCampaign({nodes:[{type:'2.04'}]}),null);
});

test('cold quality survives mixing known batches, unknown stock is not certified, failed grades are downgraded',()=>{
  const a={material:'diesel',productGrade:'arctic',densityKgM3:815,sulfurWtPct:.0007,cetane:48,cfppC:-48,cloudC:-40};
  const b={...a,productGrade:'winter',cfppC:-34,cloudC:-26};
  assert.equal(coldMixture(a,b,.5).productGrade,'winter');
  assert.equal(coldMixture(a,{material:'diesel'},.5).productGrade,undefined);
  assert.ok(isRoadDiesel(a));
  assert.equal(quoteSale(M.diesel,a).marketId,'roadDiesel');
  const failed={...a,cfppC:-30};
  assert.equal(quoteSale(M.diesel,failed).marketId,'industrialDistillate');
  assert.equal(planDieselDose(a,failed,20,2).b,0);
});

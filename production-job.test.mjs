import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,createEmptyWorld} from './engine.mjs';
import {applyHookup,planHookup} from './hookup-plan.mjs';
import {annualProgram,productionJob,checkProgram,acceptProgram,undoProgram} from './production-job.mjs';
import {productionUnits,crudeT,programOptions,applyRecipe,searchProgram} from './production-options.mjs';
import {programForm} from './production-form.mjs';
import {purchasePrice,setProjectPrices} from './project-prices.mjs';
import {M} from './scenario-data.mjs';
import {supplyQuality} from './game-transport.mjs';
import {crudeAssays} from './model/assays.mjs';
import {snapshotProductionControls} from './production-controls.mjs';

function site(){
  const w=createEmptyWorld();
  w.engineeringMode=true;
  buildGroup(w,'avt',0,0);
  applyHookup(w,planHookup(w));
  return w;
}
const result=it=>{
  for(;;){
    const x=it.next();
    if(x.done)return x.value;
  }
};
const solve=(w,options)=>result(productionJob(w,{stage:'solve',options}));
test('production form and API use annual tonnes, per-unit targets and site-specific price assumptions',()=>{
  const w=site(),g=w.groups[0];
  const html=programForm(w,productionUnits(w));
  assert.ok(html.includes('pg-purchases-0-min')&&html.includes('pg-alt-price'));
  assert.throws(()=>programOptions(w,{alt:{id:'absent',price:31000}}));
  assert.throws(()=>programOptions(w,{loads:{[g.id]:{min:.9,max:.8}}}));
  assert.throws(()=>programOptions(w,{purchases:{[M.crude]:{maxT:-1}}}));
  const locked=solve(w,{modes:{[g.id]:'high'}});
  assert.equal(locked.tested,1);
  assert.equal(locked.choices[0].recipe.modes[g.id],'high');
  const failed=solve(w,{purchases:{[M.crude]:{minT:3e6}}});
  assert.equal(failed.feasible,0);
  assert.ok(failed.conflicts[0].includes('Нефть'));
});
test('assay basket conserves sulfur, TBP split, purchase cost and the original inventory',()=>{
  const w=site();
  const source=w.nodes.find(n=>n.process==='source'&&n.outputs[0]===M.crude);
  const prior=supplyQuality(source);
  const alt={id:'arabLight',price:30000};
  setProjectPrices(w,{'buy:crude':24000,'utility:fuel':.8});
  const stores=JSON.stringify(w.nodes.map(n=>[n.stock,n.quality]));
  applyRecipe(w,{modes:{},share:.25,alt});
  const q=supplyQuality(source);
  assert.ok(Math.abs(q.sulfurWtPct-(.75*prior.sulfurWtPct+.25*crudeAssays.arabLight.sulfurWtPct))<1e-7);
  assert.ok(Math.abs(q.tbpFractions.reduce((s,v)=>s+v,0)-1)<1e-8);
  assert.equal(purchasePrice(w.prices,M.crude),25500);
  assert.equal(w.prices['utility:fuel'],.8);
  assert.equal(JSON.stringify(w.nodes.map(n=>[n.stock,n.quality])),stores);
  const mixed=solve(w,{alt});
  assert.equal(mixed.tested,15);
  assert.equal(new Set(mixed.choices.map(c=>c.recipe.share)).size,5);
});
test('candidate deduplication preserves equivalent solutions with the fewest changed modes',()=>{
  const w=site();
  const fake=()=>({status:'optimal',money:{operatingResult:123},sales:[],purchases:[]});
  const search=result(searchProgram(w,programOptions(w),fake));
  assert.equal(search.tested,3);
  assert.equal(search.choices.length,1);
  assert.equal(search.choices[0].recipe.modes[w.groups[0].id],'normal');
});
test('physical verification, apply, release of old automatic limits, JSON undo and independent baseline',()=>{
  const w=site(),before=structuredClone(w);
  const options=programOptions(w,{search:false,purchases:{[M.crude]:{maxT:2300000}}});
  const choice=solve(w,options).choices[0];
  const {actual,issues,verified}=result(productionJob(w,{stage:'verify',choice,options}));
  assert.deepEqual(w,before);
  assert.deepEqual(issues,[]);
  assert.equal(verified.frames.length,361);
  assert.equal(actual.mass.state,'closed');
  const shown=annualProgram({...w,...verified.world},choice.result.groups);
  assert.equal(shown.money.operatingResult,actual.money.operatingResult);
  // The cold train has to fill its lines. This is an annual ceiling.
  assert.equal(crudeT(choice.result.purchases),2300000);
  assert.ok(crudeT(actual.purchases)<=2300000.001&&crudeT(actual.purchases)>2299900);
  const stricter=programOptions(w,{purchases:{0:{maxT:1200000}}});
  assert.ok(checkProgram(actual,stricter).length);
  assert.throws(()=>acceptProgram(w,choice,stricter,actual));
  assert.deepEqual(w,before);
  acceptProgram(w,choice,options,actual);
  assert.ok(w.programLimits);
  const reload=JSON.parse(JSON.stringify(w));
  const next=solve(reload,{objective:'throughput',search:false});
  assert.ok(crudeT(next.choices[0].result.purchases)>2699999);
  undoProgram(reload);
  assert.deepEqual(snapshotProductionControls(reload),snapshotProductionControls(before));
  assert.equal(reload.productionUndo,undefined);
  assert.equal(reload.programLimits,undefined);
});

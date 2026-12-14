import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,createEmptyWorld} from './engine.mjs';
import {applyHookup,planHookup} from './hookup-plan.mjs';
import {annualProgram,productionJob,checkProgram,acceptProgram,undoProgram} from './production-job.mjs';
import {productionUnits,crudeT,programOptions,applyRecipe,searchProgram} from './production-options.mjs';
import {programForm} from './production-form.mjs';
import {comparison} from './production-tables.mjs';
import {purchasePrice,setProjectPrices} from './project-prices.mjs';
import {M} from './scenario-data.mjs';
import {periodReport} from './game-ledger.mjs';
import {supplyQuality} from './game-transport.mjs';
import {crudeAssays} from './model/assays.mjs';
import {snapshotProductionControls} from './production-controls.mjs';
import {createReferenceWorld} from './reference-refinery.mjs';
import {continuousNetwork} from './production-network.mjs';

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
  const unit=choice.result.groups[0],node=unit.nodeIds[0];
  const basis=[unit,{...unit,id:node}];
  // A compact worker response does not contain the design's groups.
  const compact=annualProgram(verified.world,basis);
  for(const [row,scope] of [[compact.groups[0],'group:'+unit.id],[compact.groups[1],'process:'+node]]){
    const expected=periodReport(verified.world,'year',0,scope).materials.find(x=>x.material===unit.primary).consumed;
    assert.ok(expected>0);
    assert.equal(row.throughputT,expected);
  }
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

test('a fixed-reference train has load limits without adding fictitious severity modes',()=>{
  const w=createEmptyWorld(),id='Train-1';
  w.groups=[{id,label:'Производство полимеров',type:'train:polymer',sizing:{capacityTph:25}}];
  w.nodes=[{id:'rx',groupId:id,type:'train:polymer',key:'reactor',nominalRate:25/3600,
    recipe:{inputs:[[M.hydrogen,.01],[M.lpg,1]],primaryIndex:M.lpg,outputs:[[M.fuelGas,1.01]]}}];
  const units=productionUnits(w);
  assert.equal(units.length,1);
  assert.equal(units[0].primary,M.lpg);
  assert.equal(units[0].capacityT,25*8640);
  assert.equal(units[0].mode,'fixed');
  const html=programForm(w,units);
  assert.ok(html.includes('pg-loads-Train-1-max'));
  assert.match(html,/Фиксированный режим/);
  assert.doesNotMatch(html,/Режим Производство полимеров|id="pg-search"/);
  const options=programOptions(w,{loads:{[id]:{min:.6,max:.9}},modes:{[id]:'high'}});
  assert.deepEqual(options.loads[id],{min:.6,max:.9});
  assert.deepEqual(options.modes,{});
  const fake=()=>({status:'optimal',money:{operatingResult:123},sales:[],purchases:[]});
  const search=result(searchProgram(w,options,fake));
  assert.equal(search.tested,1);
  assert.deepEqual(search.choices[0].recipe.modes,{});
});

test('annual quality comparison combines monthly lots by terminal and grade without inventing sulfur',()=>{
  const common={terminalId:'A',terminal:'Парк А',material:M.gasoline,channel:'АИ-95-К5',marketId:'roadGasoline'};
  const sales=[
    {...common,tonnes:10,revenue:300,quality:{productGrade:'ai95',sulfurMgKg:5}},
    {...common,tonnes:30,revenue:1200,quality:{productGrade:'ai95',sulfurWtPct:.0009}},
    {...common,tonnes:1,revenue:55,quality:{productGrade:'ai100',sulfurMgKg:2}},
    {...common,terminalId:'B',terminal:'Парк Б',tonnes:1,revenue:55,quality:{productGrade:'ai95',sulfurWtPct:null}}
  ];
  const html=comparison({sales},null,null,'quality',[]);
  assert.equal(html.split('<tbody>')[1].match(/<tr>/g).length,3);
  assert.ok(html.includes('<td>40</td><td>8</td><td>38</td>'));
  assert.ok(html.includes('<td>1</td><td>—</td><td>55</td>'));
  assert.ok(html.includes('Парк Б'));
});

test('industrial kerosene cannot fill an aviation contract even if its grade was the target',()=>{
  const sales=[{material:M.ts1,tonnes:75,marketId:'aviation'},
    {material:M.ts1,tonnes:25,marketId:'industrialKerosene'}];
  const actual={mass:{state:'closed'},heat:true,money:{operatingResult:1},sales};
  const options={sales:{[M.ts1]:{minT:100,maxT:100}},purchases:{},loads:{}};
  assert.match(checkProgram(actual,options)[0],/по спецификации.*75.*100/);
  options.sales[M.ts1]={minT:75,maxT:100};
  assert.deepEqual(checkProgram(actual,options),[]);
  options.sales[M.ts1].maxT=80;
  assert.match(checkProgram(actual,options)[0],/выше максимума/);
});

test('rounded limits still explain small load and delivery violations',()=>{
  const actual={mass:{state:'closed'},heat:true,money:{operatingResult:1},
    sales:[{material:M.gasoline,tonnes:99.8}],groups:[{id:'rx',label:'Реактор',load:.901}]};
  const options={sales:{[M.gasoline]:{minT:100}},purchases:{},loads:{rx:{max:.9}}};
  const [delivery,load]=checkProgram(actual,options);
  assert.match(delivery,/ниже минимума на 0,2 т/);
  assert.match(load,/выше максимума на 0,1 п. п./);
});

test('grid refinery verifies, applies and releases a binding crude purchase limit with parallel feeds',()=>{
  const w=createReferenceWorld('grid'),limit=27e6;
  const options=programOptions(w,{purchases:{[M.crude]:{maxT:limit}}});
  const choice=solve(w,options).choices[0];
  assert.ok(choice);
  const {actual,issues}=result(productionJob(w,{stage:'verify',options,choice}));
  assert.deepEqual(issues,[]);
  assert.ok(Math.abs(crudeT(actual.purchases)-limit)<.001);
  assert.ok(actual.groups.every(g=>g.load>0));
  assert.ok(actual.heat);
  acceptProgram(w,choice,options,actual);
  const applied=continuousNetwork(w).programme;
  assert.ok(Math.abs(crudeT(applied.purchases)-limit)<.001);
  assert.ok(applied.maxResidualT<.001);
  undoProgram(w);
  assert.ok(Math.abs(crudeT(continuousNetwork(w).programme.purchases)-30e6)<.001);
});

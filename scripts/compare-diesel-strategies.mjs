// Run from any directory with Node: node scripts/compare-diesel-strategies.mjs
// Two identical copies of the running 5 Mt/y starter use one external delivery
// of a higher-sulfur diesel component plus the actual product stream from the site's HDS/dewaxer.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {buildGroup,connect,createWorld,setProductParkStrategy,setSourceQuality,step,totals} from '../engine.mjs';
import {M} from '../scenario-data.mjs';

const warmupSeconds=2400,measuredSeconds=1200;
const purchasedTph=100,assay={sulfurWtPct:.002,cetane:49,densityKgM3:845};
function groupNode(world,group,key){
  const n=world.nodes.find(n=>n.groupId===group.id&&n.key===key);
  assert.ok(n,group.type+'.'+key);
  return n;
}
function makeCase(){
  const world=createWorld();
  const park=world.groups.find(g=>g.type==='tank');
  const source=buildGroup(world,'import:diesel',2200,800);
  const account=groupNode(world,source,'account');
  account.setting=purchasedTph/(3600*account.nominalRate);
  assert.ok(account.setting>0&&account.setting<=1);
  setSourceQuality(world,account.id,assay);
  connect(world,groupNode(world,source,'buffer').id,groupNode(world,park,'diesel').id,'liquid',[M.diesel]);
  world.cash=1e9; // shared available working capital, outside the measured interval
  return {world,park};
}
function snapshot(world){
  const channels={};
  for(const month of world.periodLedger.months)for(const lot of month.sales){
    if(lot.material!==M.diesel)continue;
    const c=channels[lot.marketId]??={tonnes:0,revenue:0};
    c.tonnes+=lot.tonnes;c.revenue+=lot.revenue;
  }
  return {channels,purchasedDiesel:world.inputByMaterial[M.diesel],purchases:world.purchases,operating:world.operating};
}
function run(seed,park,strategy){
  const w=structuredClone(seed);
  setProductParkStrategy(w,park.id,strategy);
  step(w,warmupSeconds);
  const before=snapshot(w);
  step(w,measuredSeconds);
  const after=snapshot(w);
  const channels={};
  for(const [key,current] of Object.entries(after.channels)){
    const prior=before.channels[key]??{tonnes:0,revenue:0};
    channels[key]={tonnes:current.tonnes-prior.tonnes,revenue:current.revenue-prior.revenue};
  }
  const tonnes=Object.values(channels).reduce((s,c)=>s+c.tonnes,0);
  const revenue=Object.values(channels).reduce((s,c)=>s+c.revenue,0);
  assert.ok(tonnes>0);
  return {strategy,channels,soldTonnes:tonnes,dieselRevenueRub:revenue,realizedRubPerT:revenue/tonnes,
    purchasedDieselTonnes:after.purchasedDiesel-before.purchasedDiesel,
    allPurchasesRub:after.purchases-before.purchases,allOperatingRub:after.operating-before.operating,
    finalSiteMassResidualTonnes:totals(w).error};
}
const started=performance.now(),{world,park}=makeCase();
const separate=run(world,park,'separate'),blend=run(world,park,'blend');
for(const result of [separate,blend]){
  assert.ok(Math.abs(result.finalSiteMassResidualTonnes)<1e-7);
  assert.ok(Math.abs(result.purchasedDieselTonnes-purchasedTph*measuredSeconds/3600)<1e-7);
}
assert.ok(Math.abs(blend.allPurchasesRub-separate.allPurchasesRub)<.01);
assert.ok(Math.abs(blend.allOperatingRub-separate.allOperatingRub)<.01);
assert.ok(blend.channels.roadDiesel.tonnes>separate.channels.roadDiesel.tonnes);
assert.ok(blend.realizedRubPerT>separate.realizedRubPerT);
console.log(JSON.stringify({starterMtPerYear:5,additionalReceipt:{material:'diesel',tph:purchasedTph,...assay},
  warmupSeconds,measuredSeconds,separate,blend,
  changeDieselRevenueRub:blend.dieselRevenueRub-separate.dieselRevenueRub,
  changeSoldTonnes:blend.soldTonnes-separate.soldTonnes,
  wallSeconds:(performance.now()-started)/1000},null,2));

// Exercise the same world, controls, lots and calendar accounts as the game.
// Run with node scripts/playtest-integrated-physics.mjs [path-to-result.json].
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {createWorld,createEmptyWorld,buildGroup,connect,advanceTime,setGroupOnline,setOperatingMode,setSourceQuality,inventoryQuality,totals} from '../engine.mjs';
import {M} from '../scenario-data.mjs';
import {inspectProductPark,planDieselDose} from '../game-product-park.mjs';
import {quoteSale} from '../game-market.mjs';
import {periodReport} from '../game-ledger.mjs';
import {makeStream} from '../model/quality.mjs';
import {crudeAssays} from '../model/assays.mjs';

const day = 86400;
const idOf = (w, type) => w.groups.find(g => g.type === type).id;
const dieselSales = report => report.sales.filter(x => x.material === M.diesel);
function advance(world, seconds) {
  const started = performance.now(), old = world.time;
  advanceTime(world, seconds);
  assert.equal(world.time, old + seconds);
  assert.ok(Math.abs(totals(world).error) < .02, 'Итоговый материальный баланс');
  return Math.round(performance.now()-started);
}
function report(world, kind='year', index=0) {
  const r = periodReport(world,kind,index);
  assert.ok(Math.abs(r.balance.residual) < .02, 'Материальный баланс периода');
  assert.ok(Math.abs(r.money.residual) < .5, 'Денежный баланс периода');
  const summed = r.sales.reduce((s,x) => s+x.revenue,0);
  assert.ok(Math.abs(summed-r.money.revenue) < .5, 'Выручка должна подтверждаться продажами конкретных партий');
  return r;
}
function sample(world) {
  const group = idOf(world,'diesel');
  const outlet = world.nodes.find(n => n.groupId === group && n.key === 'finish');
  const stream = inventoryQuality(outlet,M.diesel);
  const tank = inspectProductPark(world,idOf(world,'tank'),inventoryQuality);
  const dieselT = world.soldByMaterial[M.diesel];
  return {distilledT:world.distilledTonnes,soldT:world.sold,dieselT,revenue:world.revenue,
    stockQuality:{sulfurWtPct:stream.sulfurWtPct,cetane:stream.cetane},tanks:tank.tanks,
    mode:world.groups.find(g => g.id === group).operatingMode ?? 'normal'};
}

const start = performance.now(), fresh = createWorld(), initialMs = Math.round(performance.now()-start);
const bootBytes = Buffer.byteLength(JSON.stringify(fresh));
const normal=structuredClone(fresh), changed=structuredClone(fresh), stopped=structuredClone(fresh);
const normalMs=advance(normal,day);
const normalPoint=sample(normal), firstDay=report(normal);
console.log('Штатный режим',normalMs,'мс за сутки,',normalPoint.distilledT,'т переработано');
assert.ok(normalPoint.distilledT > .8*625*24 && normalPoint.distilledT < 1.10*625*24,normalPoint.distilledT);
assert.ok(dieselSales(firstDay).some(x => x.tonnes>0 && x.unitPrice>0 && x.marketId && x.terminalId));
assert.deepEqual(normalPoint.tanks.map(t=>t.key).sort(),['dieselA','dieselB']);

setOperatingMode(changed,idOf(changed,'diesel'),'high');
advance(changed,day);
const changedPoint=sample(changed), changedReport=report(changed);
console.log('Жёсткий режим,',changedPoint.stockQuality);
assert.equal(changedPoint.mode,'high');
assert.ok(Math.abs(normalPoint.stockQuality.sulfurWtPct-changedPoint.stockQuality.sulfurWtPct)>1e-8 ||
  Math.abs(normalPoint.stockQuality.cetane-changedPoint.stockQuality.cetane)>.001,
  'Режим должен изменить качество на физическом выходе блока');
setGroupOnline(stopped,idOf(stopped,'diesel'),false);
advance(stopped,day);
const failed=sample(stopped);
console.log('После остановки',failed.dieselT,'т отгруженного ДТ за сутки');
assert.ok(failed.dieselT < normalPoint.dieselT * .2,'Остановка установки должна снизить отпуск ДТ после опорожнения запасов');

const changedFeed=structuredClone(fresh);
const crudeSource=changedFeed.nodes.find(n=>n.process==='source' && n.outputs[0]===M.crude);
setSourceQuality(changedFeed,crudeSource.id,crudeAssays.light);
advance(changedFeed,day);
const actualLine=changedFeed.edges.find(e=>!e.groupId && e.materials.length===1 && e.materials[0]===M.crude && e.rate>0);
const onLine=inventoryQuality(actualLine,M.crude,actualLine.cells.length-1);
assert.ok(Math.abs(onLine.sulfurWtPct-crudeAssays.light.sulfurWtPct)<.01,'Новый анализ должен дойти до реальной трубы');

const monthMs=advance(normal,30*day);
console.log('Ещё 30 суток',monthMs,'мс');
const firstMonth=report(normal,'month',0), yr=report(normal);
assert.equal(firstMonth.end,30*day);
assert.ok(firstMonth.money.revenue>firstDay.money.revenue && yr.money.revenue>firstMonth.money.revenue);
assert.ok(dieselSales(yr).every(s=>s.unitPrice>0 && s.tonnes>0 && Number.isFinite(s.quality.sulfurWtPct)));

const clean=makeStream('diesel',1,{sulfurWtPct:.00045,cetane:55});
const downgraded=makeStream('diesel',1,{sulfurWtPct:.004,cetane:46});
const cleanBid=quoteSale(M.diesel,clean), industrialBid=quoteSale(M.diesel,downgraded);
assert.equal(cleanBid.marketId,'roadDiesel');
assert.equal(industrialBid.marketId,'industrialDistillate');
assert.ok(industrialBid.pricePerTonne>0 && industrialBid.pricePerTonne<cleanBid.pricePerTonne);
const blend=planDieselDose(clean,downgraded,100,100);
assert.ok(blend.a>0 && blend.b>0 && blend.stream?.sulfurWtPct<=.001 && blend.stream?.cetane>=51);

// Two consecutive, actually purchased batches traverse the analyzer and the two
// distinct tanks, meters and loading racks. No inventory or sale is seeded.
const trial=createEmptyWorld();
const vendor=buildGroup(trial,'import:diesel',-1300,0), park=buildGroup(trial,'tank',0,0), rail=buildGroup(trial,'market',1500,0);
const part=(group,key)=>trial.nodes.find(n=>n.groupId===group.id && n.key===key).id;
connect(trial,part(vendor,'buffer'),part(park,'diesel'),'liquid',[M.diesel]);
connect(trial,part(park,'dieselOut'),part(rail,'dieselIn'),'liquid',[M.diesel]);
connect(trial,part(park,'dieselIndustrialOut'),part(rail,'dieselIndustrialIn'),'liquid',[M.diesel]);
for(const sample of [clean,downgraded]){
  setSourceQuality(trial,part(vendor,'account'),sample);
  advance(trial,1500);
}
const tickets=report(trial).sales;
for(const bid of [cleanBid,industrialBid]){
  const sale=tickets.find(row=>row.marketId===bid.marketId);
  assert.ok(sale?.tonnes>1 && Math.abs(sale.unitPrice-bid.pricePerTonne)<.01);
}
assert.equal(new Set(tickets.map(row=>row.terminalId)).size,2);

const output={initialMs,bootBytes,normalDayMs:normalMs,following30DaysMs:monthMs,
  endBytes:Buffer.byteLength(JSON.stringify(normal)),normal:normalPoint,high:changedPoint,offline:failed,
  changedFeedOnLine:{sulfurWtPct:onLine.sulfurWtPct,densityKgM3:onLine.densityKgM3},
  firstDaySales:dieselSales(firstDay),changedDaySales:dieselSales(changedReport),
  month:{mass:firstMonth.balance,money:firstMonth.money,energy:firstMonth.energy,sales:firstMonth.sales},
  year:{mass:yr.balance,money:yr.money,energy:yr.energy,sales:yr.sales,tanks:sample(normal).tanks},
  buyerCheck:{cleanBid,industrialBid,blend,physicalTickets:tickets}};
if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify({initialMs,normalDayMs:normalMs,following30DaysMs:monthMs,bootBytes,endBytes:output.endBytes,
  day:normalPoint.distilledT,month:firstMonth.balance.sold,dayDiesel:normalPoint.dieselT,offlineDayDiesel:failed.dieselT,
  stockQuality:normalPoint.stockQuality,highQuality:changedPoint.stockQuality,markets:[...new Set(yr.sales.map(s=>s.marketId))],
  salesPrices:[cleanBid.pricePerTonne,industrialBid.pricePerTonne]}));

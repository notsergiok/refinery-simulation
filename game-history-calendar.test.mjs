import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmptyWorld} from './engine.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {resetLedger,beginLedger,advanceLedgerTime,DAY_SECONDS,ledgerPeriods,ledgerScopes,ledgerRetention,periodReport,recordTransaction} from './game-ledger.mjs';
import {packHistory,unpackHistory} from './game-history-archive.mjs';

const empty=()=>Array(MATERIALS.length).fill(0);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} ≠ ${y}`);
function worldWithTank(){
  const w=createEmptyWorld();const n={id:'reservoir',label:'Нефтяной бак',groupId:'tanks',stock:empty(),inputs:[M.crude],process:'transfer'};
  w.groups.push({id:'tanks',label:'Парк'});w.nodes.push(n);return [w,n];
}
function add(w,n,tonnes){
  n.stock[M.crude]+=tonnes;w.cash-=tonnes;w.purchases+=tonnes;
  recordTransaction(w,'received',M.crude,tonnes,tonnes,n,null,{sulfurWtPct:1,densityKgM3:875});
}
test('seven-day weeks cross month boundaries and retain actual uneven daily receipts, plant and apparatus',()=>{
  const [w,n]=worldWithTank();w.time=28*DAY_SECONDS;resetLedger(w);
  advanceLedgerTime(w,7*DAY_SECONDS,h=>{assert.equal(h,DAY_SECONDS);const day=w.time/DAY_SECONDS;add(w,n,day===29?17:day===31?42:0);w.time+=h;});
  for(const scope of ['plant','group:tanks','process:reservoir']){
    const r=(kind,i)=>periodReport(w,kind,i,scope);
    near(r('day',29).balance.received,17);near(r('day',30).balance.received,0);near(r('day',31).balance.received,42);
    near(r('week',4).balance.received,59);near(r('month',0).balance.received,17);near(r('month',1).balance.received,42);
    assert.equal(r('month',0).partial,true);assert.equal(r('week',4).partial,false);
    near(r('week',4).balance.residual,0);near(r('week',4).balance.closing,r('week',5).balance.opening);
  }
  assert.ok(ledgerScopes(w,'week',4).some(s=>s.id==='group:tanks'&&s.level==='installation'));
  const copy=JSON.parse(JSON.stringify(w));assert.deepEqual(periodReport(copy,'week',4,'process:reservoir'),periodReport(w,'week',4,'process:reservoir'));
});

test('a v1 migration preserves old measured months without inventing historical streams or daily volume',()=>{
  const [w,n]=worldWithTank();w.time=35*DAY_SECONDS;n.stock[M.crude]=18;w.cash=1982;w.purchases=18;
  const snap=q=>{const stock=empty();stock[M.crude]=q;return {stock,money:{cash:2000-q,purchases:q,construction:0,revenue:0,operating:0},tanks:[]};};
  const month=(index,initial,received,closed)=>({index,start:index*30*DAY_SECONDS,end:closed?(index+1)*30*DAY_SECONDS:null,
    opening:snap(initial),closing:closed?snap(initial+received):null,
    quantities:{received:{[M.crude]:received},sold:{},produced:{},consumed:{},removed:{},offsite:{}},purchaseRubles:{[M.crude]:received},sales:[],energy:{}});
  w.periodLedger={version:1,startedAt:0,months:[month(0,0,10,true),month(1,10,8,false)]};
  beginLedger(w);add(w,n,12);w.time+=3600;
  const old=periodReport(w,'month',0),mixed=periodReport(w,'month',1);
  near(old.balance.received,10);assert.equal(old.scopeCoverage,null);
  near(mixed.balance.received,20);near(mixed.balance.opening,10);near(mixed.balance.closing,30);near(mixed.money.purchases,20);
  near(mixed.scopeCoverage.start,35*DAY_SECONDS);assert.equal(mixed.scopeCoverage.partial,true);
  assert.equal(periodReport(w,'day',34),null);assert.equal(periodReport(w,'month',0,'group:tanks'),null);
  near(periodReport(w,'month',1,'group:tanks').balance.received,12);near(periodReport(w,'year',0).balance.received,30);
  assert.deepEqual(periodReport(JSON.parse(JSON.stringify(w)),'month',1),mixed);
});

test('the first physical day and week remain readable after 100 days and a complete save/reload',()=>{
  const [w,n]=worldWithTank();resetLedger(w);
  advanceLedgerTime(w,100*DAY_SECONDS,h=>{add(w,n,1);w.time+=h;});
  const retention=ledgerRetention(w);assert.equal(ledgerPeriods(w,'day').length,101);
  assert.equal(ledgerPeriods(w,'week').length,15);assert.deepEqual(ledgerPeriods(w,'month'),[0,1,2,3]);
  near(periodReport(w,'day',0).balance.received,1);near(periodReport(w,'month',0).balance.received,30);
  const calendar=w.periodLedger.calendar;const used=new Set();for(const k of Object.keys(retention.retained)){
    used.add(calendar.open[k].start);for(const r of calendar.closed[k]){used.add(r.start);used.add(r.end);}
  }
  assert.equal(Object.keys(calendar.snapshots).length,used.size);
  const copy=JSON.parse(JSON.stringify(w));near(periodReport(copy,'year',0).balance.received,100);near(periodReport(copy,'day',0,'group:tanks').balance.received,1);near(periodReport(copy,'week',0,'process:reservoir').balance.received,7);assert.equal(advanceLedgerTime(copy,0,()=>{}).projectedSeconds,0);
});

test('lossless archive includes long Cyrillic labels, unrounded assays, partial measurements and sparse entries',()=>{
  const source={label:'ЭЛОУ-АВТ · Партия нефти'.repeat(160),rows:Array.from({length:120},(_,i)=>[i*.000123976819,Math.PI/(i+1),null,0])};
  const packed=packHistory(source);assert.ok(packed.lz);assert.ok(JSON.stringify(packed).length<JSON.stringify(source).length*.9);
  assert.deepEqual(unpackHistory(JSON.parse(JSON.stringify(packed))),source);
});

test('closed days decode against a self-contained weekly base through material composition changes',async()=>{
  const {createCalendar,rotateCalendar,calendarSlice}=await import('./game-history-archive.mjs');
  const stock=Array.from({length:300},(_,i)=>[i,Math.PI/(i+1),'Смесь','±']);
  const snapshot=t=>({stock:stock.map(([m,q,a,b])=>[m,q*(t<4?1:1.75),a,b]),cash:1e6-t});
  const c=createCalendar(0,snapshot(0),()=>({count:0}));
  for(let day=1;day<15;day++){
    c.open.day.data.count=day;
    rotateCalendar(c,day*DAY_SECONDS,snapshot(day),()=>({count:0}),(dst,src)=>{dst.count+=src.count;});
  }
  const copy=JSON.parse(JSON.stringify(c));
  assert.ok(Object.values(copy.snapshots).some(p=>p.patch));
  for(let day=0;day<14;day++){
    const record=calendarSlice(copy,'day',day,14*DAY_SECONDS,()=>{});assert.deepEqual(record.opening,snapshot(day));assert.deepEqual(record.closing,snapshot(day+1));
    const packed=copy.snapshots[day*DAY_SECONDS];if(packed.patch)assert.equal(copy.snapshots[packed.base].patch,undefined);
  }
});

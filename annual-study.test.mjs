import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceReplay,calculateStudy,copyDesign,studyReport,horizons,makeDisplay,replayDuration,replayDurations} from './annual-study.mjs';
import {addNode,buildGroup,connect,createEmptyWorld,createWorld,inventoryQuality,resizeCrudeIntake,setSourceQuality,step,totals} from './engine.mjs';
import {DAY_SECONDS,MONTH_SECONDS,YEAR_SECONDS,periodReport} from './game-ledger.mjs';
import {M,OPERATING_HOURS} from './scenario-data.mjs';

const near=(actual,expected,tolerance=1e-6)=>assert.ok(Math.abs(actual-expected)<=tolerance,
  `expected ${expected}, got ${actual} (tolerance ${tolerance})`);

function ownSite(type='import:crude'){
  const design=createEmptyWorld();
  const intake=buildGroup(design,type,0,0);
  const terminal=buildGroup(design,'dispatch:crude',800,0);
  const at=(group,key)=>design.nodes.find(n=>n.groupId===group.id && n.key===key);
  const source=design.nodes.find(n=>n.groupId===intake.id && n.process==='source');
  const line=connect(design,at(intake,type==='source'?'out':'buffer').id,at(terminal,'buffer').id,'liquid',[M.crude]);
  return {design,intake,terminal,source,line};
}

// Advance through the same public study protocol as the worker. Inspect each
// milestone immediately because the generator keeps operating on one world.
function yearOf(design,onUpdate=()=>{}){
  const working=copyDesign(design);
  for(const update of calculateStudy(working))onUpdate(update);
  return working;
}

function reconcileMonths(world){
  const annual=periodReport(world,'year',0);
  assert.equal(annual.partial,false);
  assert.equal(annual.end-annual.start,YEAR_SECONDS);
  let opening=annual.balance.opening;
  const sums={received:0,produced:0,consumed:0,sold:0,offsite:0,removed:0};
  let purchases=0,revenue=0,operating=0;
  for(let i=0;i<12;i++){
    const month=periodReport(world,'month',i);
    assert.equal(month.partial,false);
    assert.equal(month.start,MONTH_SECONDS*i);assert.equal(month.end,MONTH_SECONDS*(i+1));
    near(month.balance.opening,opening,1e-5);
    near(month.balance.residual,0,1e-5);
    for(const key of Object.keys(sums))sums[key]+=month.balance[key];
    opening=month.balance.closing;
    purchases+=month.money.purchases;revenue+=month.money.revenue;operating+=month.money.operating;
  }
  near(opening,annual.balance.closing,1e-5);
  for(const [key,sum] of Object.entries(sums))near(annual.balance[key],sum,1e-5);
  near(annual.money.purchases,purchases,.1);near(annual.money.revenue,revenue,.1);near(annual.money.operating,operating,.1);
  near(annual.balance.residual,0,1e-5);near(totals(world).error,0,1e-5);
  for(const material of annual.materials)near(material.residual,0,1e-5);
  return annual;
}

test('a player-built site projects twelve months at its selected intake and replay leaves the live project intact',()=>{
  const {design,intake,source,line}=ownSite();
  resizeCrudeIntake(design,intake.id,72);
  const assay=setSourceQuality(design,source.id,{sulfurWtPct:.75,densityKgM3:847});
  step(design,1200);
  const opening=totals(design).stored;
  assert(opening>0 && design.input>0);
  const original=JSON.stringify(design);
  const display=makeDisplay(design),days=[];
  let startFrame,endFrame,yearDay=0;
  const projected=yearOf(design,update=>{
    days.push(update.day);
    if(!startFrame)startFrame=update.frames[0];
    if(update.world && update.day===horizons.day)near(update.world.inputByMaterial[M.crude],72*24,1);
    if(update.day===horizons.year){yearDay=update.day;endFrame=update.frames.at(-1);}
  });
  assert.equal(yearDay,360);
  for(const milestone of [1,7,30,360])assert(days.includes(milestone));
  assert.equal(projected.time,YEAR_SECONDS);
  const annual=reconcileMonths(projected);
  near(annual.balance.opening,opening);near(annual.balance.sold,projected.sold,1e-5);
  near(annual.balance.received,72*YEAR_SECONDS/3600,1);
  near(annual.balance.received-annual.balance.sold,annual.balance.closing-opening,1e-5);
  assert(annual.balance.sold>600000);
  const observed=inventoryQuality(projected.edges.find(e=>e.id===line.id),M.crude,3);
  near(observed.sulfurWtPct,assay.sulfurWtPct);near(observed.densityKgM3,assay.densityKgM3);
  display.show(endFrame);
  assert.equal(display.view.time,YEAR_SECONDS);
  near(totals(display.view).stored,totals(projected).stored,.001);
  display.show(startFrame);
  assert.equal(display.view.time,0);
  near(totals(display.view).stored,opening,.001);
  assert.equal(JSON.stringify(design),original);
});

test('resizing both intake designs preserves physical stock and the installed external line; the new rate governs actual deliveries',()=>{
  for(const type of ['source','import:crude']){
    const {design,intake,terminal,source,line}=ownSite(type);
    resizeCrudeIntake(design,intake.id,25);
    step(design,1200);
    const before=totals(design).stored,pipeCapacity=line.throughput;
    const stock=design.nodes.filter(n=>n.groupId===intake.id).map(n=>[n.id,n.stock[M.crude]]);
    const fill=line.cells.map(c=>c[M.crude]);
    resizeCrudeIntake(design,intake.id,100);
    assert.equal(intake.sizing.capacityTph,100);
    near(source.nominalRate*source.setting*3600,100);
    assert.equal(design.edges.find(e=>e.id===line.id),line);
    assert.equal(line.throughput,pipeCapacity);
    assert.deepEqual(line.cells.map(c=>c[M.crude]),fill);
    for(const [id,tonnes] of stock)assert.equal(design.nodes.find(n=>n.id===id).stock[M.crude],tonnes);
    near(totals(design).stored,before);
    const projected=yearOf(design);
    near(projected.inputByMaterial[M.crude]/(YEAR_SECONDS/3600),100,.01);
    near(projected.soldByMaterial[M.crude]/(YEAR_SECONDS/3600),100,.01);
    near(totals(projected).error,0,1e-5);
    const unchanged=JSON.stringify(design);
    for(const invalid of [0,-2,NaN,Infinity])assert.throws(()=>resizeCrudeIntake(design,intake.id,invalid));
    assert.throws(()=>resizeCrudeIntake(design,terminal.id,50));
    assert.equal(JSON.stringify(design),unchanged);
  }
});

test('each replay speed covers one model year in the selected wall-clock duration',()=>{
  assert.deepEqual([...replayDurations].sort((a,b)=>a-b),[60,180,300]);
  for(const seconds of replayDurations){
    const duration=replayDuration({period:'year',duration:seconds});
    assert.equal(duration,seconds);
    near(advanceReplay(0,duration/2,duration),180);
    near(advanceReplay(180,duration/2,duration),360);
    near(advanceReplay(359,duration,duration),360);
    near(advanceReplay(7,-1,duration),7);
  }
  assert.equal(replayDuration({period:'year',duration:0}),180);
  assert.equal(replayDuration({period:'day',duration:60}),180);
});

test('the 5 Mt/year demo closes its annual refinery balance with two operating atmospheric trains',()=>{
  const design=createWorld();
  const intakes=design.nodes.filter(n=>n.process==='source' && n.outputs[0]===M.crude);
  const nameplate=intakes.reduce((q,n)=>q+n.nominalRate*n.setting*3600,0);
  near(nameplate*OPERATING_HOURS,5e6);
  const trains=design.groups.filter(g=>g.type==='avt');
  assert.equal(trains.length,2);
  const result=yearOf(design);
  const compact={...design,...JSON.parse(JSON.stringify(studyReport(result)))};
  for(const kind of Object.keys(horizons)){
    for(const scope of ['plant','group:'+trains[0].id,'process:'+intakes[0].id]){
      const full=periodReport(result,kind,0,scope),preview=periodReport(compact,kind,0,scope);
      assert(full && preview);
      assert.deepEqual(preview.balance,full.balance);
      assert.deepEqual(preview.materials,full.materials);
    }
  }
  const report=reconcileMonths(result),hours=YEAR_SECONDS/3600;
  const rows=compact.dieselCampaign.months;
  assert.equal(rows.length,12);
  for(const row of rows){
    const grade=row.month===1?'arcticT':[2,3,11,12].includes(row.month)?'winterT':'summerT';
    const output=periodReport(result,'month',row.month-1).materials.find(m=>m.material===M.diesel);
    near(row[grade],output.produced,.001);
    assert(row[grade]>0);
    assert.equal(row.feedT>0,grade!=='summerT');
    assert.equal(row.hydrogenT>0,grade!=='summerT');
    assert(report.sales.some(l=>l.quality?.productGrade===grade.slice(0,-1)));
  }
  // The nameplate year is 8,000 hours. Twelve uninterrupted 30-day months
  // contain 8,640 hours, so this scenario can process 5.4 Mt of crude.
  near(result.inputByMaterial[M.crude],nameplate*hours,1);
  near(result.distilledTonnes,nameplate*hours,1);
  for(const group of trains){
    const tower=result.nodes.find(n=>n.groupId===group.id && n.key==='tower');
    near(tower.processedTonnes/hours,nameplate/2,.01);
  }
  near(report.balance.sold,result.sold,1e-5);
  assert(result.soldByMaterial[M.gasoline]>0 && result.soldByMaterial[M.diesel]>0 && result.soldByMaterial[M.coke]>0);
  assert(report.money.revenue>0 && report.money.purchases>0 && report.money.operating>0);
  assert.equal(result.time,horizons.year*DAY_SECONDS);
});

test('a legacy custody meter and a reconfigured oil park both retain their settings without duplicate capital charges',()=>{
  const world=createEmptyWorld();
  const meter=addNode(world,'source',0,0);
  resizeCrudeIntake(world,meter.id,275);
  near(meter.nominalRate*meter.setting*3600,275);
  const group=buildGroup(world,'source',800,0);
  resizeCrudeIntake(world,group.id,850);
  const spent=world.construction;
  resizeCrudeIntake(world,group.id,425);
  resizeCrudeIntake(world,group.id,850);
  near(world.construction,spent);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {processes} from './catalog.mjs';
import {makeStream,transform} from './quality.mjs';
import {energyBalance} from './energy.mjs';
import {inspectInternals} from './internals.mjs';

function run(id,rate=100,mode='normal',quality={}) {
  const p=processes[id],operating=p.modes[mode];
  const feed=Object.fromEntries(Object.entries(p.inputs).map(([m,k])=>[m,makeStream(m,rate*k,quality[m]??{})]));
  const {consumed,outputs}=transform(p,feed,operating),thermal=energyBalance(p,consumed,outputs,operating);
  return {p,consumed,outputs,thermal,report:inspectInternals(p,consumed,outputs,operating,thermal)};
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)),a+' ≠ '+b);
const segment=(r,a,b)=>r.lines.find(l=>l.from===a&&l.to===b);

test('all passports preserve each named direction, trace the actual operating boundary once, and expose every apparatus',()=>{
  let drawings=0,spans=0;
  for(const id of Object.keys(processes)){
    const {p,consumed,outputs,report}=run(id,19,'high');
    assert.deepEqual(report.equipment.map(e=>e.id),p.equipment.map(e=>e.id));
    const drawn=report.lines.filter(l=>l.origin==='drawing');
    assert.deepEqual(drawn.map(l=>[l.from,l.to,l.name,l.kind]),p.streams.map(s=>[s.a,s.b,s.name,s.k]));
    assert.equal(new Set(report.lines.map(l=>l.id)).size,report.lines.length);
    assert.ok(report.equipment.some(e=>e.id===report.operatingPoint.equipmentId));
    for(const [side,data] of [['inputs',consumed],['outputs',outputs]]){
      const recorded=report.lines.filter(l=>l.basis==='boundary').flatMap(l=>l.components).filter(c=>c.boundary===side);
      recorded.push(...report.aggregateBindings.filter(a=>a.boundary===side));
      const byGrade=Object.fromEntries(recorded.map(c=>[c.material,c]));
      assert.equal(recorded.length,Object.keys(data).length);
      for(const [m,s] of Object.entries(data)){
        near(byGrade[m].tph,s.tph);near(byGrade[m].sulfurTph,s.tph*s.sulfurWtPct/100);
      }
    }
    for(const l of report.lines.filter(l=>l.basis==='unknown')){
      assert.equal(l.tph,null);assert.equal(l.tracedTph,null);
    }
    JSON.parse(JSON.stringify(report));
    drawings++;spans+=drawn.length;
  }
  assert.equal(drawings,Object.keys(processes).length);assert.ok(spans>700);
});

test('diesel hydrotreating traces net feed and H2S but cannot determine recycle compressor flow or reactor-side stream temperatures',()=>{
  const {report,outputs,consumed}=run('card:2.04',100,'high',{distillate:{sulfurWtPct:1.55}});
  const r=report.equipment.find(e=>e.id==='r');
  const fresh=report.lines.find(l=>l.name==='Подпитка H₂'),hot=segment(report,'f','r'),recycle=segment(report,'c','r');
  near(fresh.tph,.5);assert.equal(fresh.pressureBar,1.01325);
  assert.ok(consumed.distillate.tph<100);near(hot.tracedTph,consumed.distillate.tph+.5);assert.equal(hot.tph,null);assert.equal(hot.temperatureC,null);
  assert.deepEqual(hot.components.map(c=>c.material).sort(),['distillate','hydrogen']);
  assert.equal(recycle.basis,'unknown');assert.equal(recycle.tracedTph,null);
  assert.equal(r.operatingPoint.temperatureC,processes['card:2.04'].modes.high.temperatureC);
  assert.ok(r.thermalServiceRefs.includes('conversion'));
  const sour=report.lines.find(l=>l.name==='Газ с H₂S');
  near(sour.tph,outputs.acidGas.tph+outputs.fuelGas.tph);
  near(sour.tracedSulfurTph,outputs.acidGas.tph*32/34+outputs.fuelGas.tph*outputs.fuelGas.sulfurWtPct/100);
});

test('shared duties remain unallocated across real pipes, including vacuum gas oils and distinct steam consumers',()=>{
  for(const [id,m] of [['1.02','steam'],['1.03','vgo'],['5.06','air'],['6.04','hydrogen']]){
    const {report}=run('card:'+id);
    const total=report.aggregateBindings.find(a=>a.material===m);
    assert.ok(total.tph>0);
    assert.deepEqual(report.lines.filter(l=>l.aggregateId===total.id).map(l=>l.id),total.lineIds);
    assert.ok(report.lines.filter(l=>l.aggregateId===total.id).every(l=>l.tph===null && l.tracedTph===null));
  }
  const combined=run('card:5.05');
  const generation=combined.report.aggregateBindings.find(a=>a.id==='netGeneration');
  near(generation.energyMW,combined.thermal.generatedMW);
  assert.equal(generation.lineIds.length,2);
  const electro=run('card:6.07');
  near(segment(electro.report,'+','e').energyMW,electro.thermal.electricWorkMW);
});

test('alternative gasoil charge traces its actual coke feed, idle units retain unmeasured circuits',()=>{
  const {p,report}=run('card:2.07:cokerGasOil',80);
  const feed=segment(report,'m','f');
  near(feed.components.find(c=>c.material==='cokerHeavy').tph,20);
  const off=inspectInternals(p,{},{},'normal');
  assert.equal(off.primaryTph,0);
  assert.ok(off.equipment.every(e=>e.status==='noProcessFeed'));
  assert.ok(off.lines.filter(l=>l.basis==='boundary').every(l=>l.tph===0 && l.temperatureC===null));
  assert.ok(off.lines.filter(l=>l.basis==='unknown').every(l=>l.tph===null));
  assert.throws(()=>inspectInternals(p,{vgo:makeStream('vgo',3)},{},'normal'));
});

test('specified H2-rich recycle closes independently through each named apparatus, with unknown gross duty and intact external ledger',()=>{
  const {p,consumed,outputs,thermal,report}=run('card:2.04');
  const mToM=['line:15','line:2','line:3','line:4','line:5','line:12','line:14'];
  const loop={id:'return-h2',source:'Сценарная норма возврата после компрессора',lineIds:mToM,ratioTperT:.03,material:'richGas'};
  const inspect=(...loops)=>inspectInternals(p,consumed,outputs,'normal',thermal,{recirculations:loops});
  const result=inspect(loop);
  const recirculation=result.recirculations[0];
  near(recirculation.tph,3);
  assert.equal(recirculation.sulfurTph,null);
  for(const id of mToM){
    const l=result.lines.find(l=>l.id===id);
    near(l.recirculationTph,3);assert.equal(l.tph,null);
    near(result.equipment.find(e=>e.id===l.from).recirculationInTph,3);
    near(result.equipment.find(e=>e.id===l.from).recirculationOutTph,3);
  }
  assert.equal(segment(result,'c','r').recirculationTph,undefined);
  near(segment(result,'m','f').tracedTph,100.5);
  assert.deepEqual(result.lines.filter(l=>l.basis==='boundary'),report.lines.filter(l=>l.basis==='boundary'));
  const saturated=inspect({...loop,sulfurWtPct:.01});
  near(saturated.recirculations[0].sulfurTph,.0003);
  const stopped=inspectInternals(p,{},{},'normal',null,{recirculations:[loop]});
  near(stopped.recirculations[0].tph,0);
  assert.throws(()=>inspect({...loop,lineIds:mToM.slice(1)}),/замкнутый/);
  assert.throws(()=>inspect({...loop,lineIds:['line:0',...mToM]}),/линия/);
  assert.throws(()=>inspect({...loop,source:''}),/источник/);
  assert.throws(()=>inspect({...loop,material:'water'}),/газовая/);
  assert.throws(()=>inspect(loop,{...loop,id:'duplicate'}),/Повторная/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {cards} from './catalog.mjs';
import {M,MATERIALS,MATERIAL_PHASES,COLORS,PRICES} from './scenario-data.mjs';
import {PROCESS_MODELS,PROCESS_VARIANTS,PROCESS_TYPES,PROCESS_FEED_CLASSES,BUILTIN_BUILD_CLASSES} from './process-catalog.mjs';
import {EXAMPLES} from './balance-examples.mjs';
import {processes} from './model/catalog.mjs';
import {processCharge,transform} from './model/quality.mjs';
import {buildGroup,connect,createEmptyWorld,portMaterials,step,totals} from './engine.mjs';
import {CARD_LIGHT_PATHS} from './process-light-stages.mjs';

const amount=(streams,material)=>streams.find(([id])=>id===material)?.[1];
const sum=streams=>streams.reduce((total,[,mass])=>total+mass,0);
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} ≠ ${expected}`);

test('catalogue material IDs are unique, transmissible, priced and compatible with the original 26 stocks',()=>{
  const existing=['crude','fuelGas','naphtha','distillate','atmosphericResidue','visResidue','lpg','desalted',
    'vgo','vacuumResidue','sweetNaphtha','lightNaphtha','heavyNaphtha','isomerate','reformate','gasoline',
    'sweetDiesel','diesel','coke','cokerHeavy','hydrogen','richGas','acidGas','loss','water','brine'];
  assert.deepEqual(existing.map(k=>M[k]),existing.map((_,i)=>i));
  assert.equal(Object.keys(M).length,MATERIALS.length);
  assert.equal(new Set(MATERIALS).size,MATERIALS.length);
  for(let i=0;i<MATERIALS.length;i++) {
    assert.ok(MATERIALS[i].length>2);
    assert.ok(['gas','liquid','heavy','solid'].includes(MATERIAL_PHASES[i]));
    assert.match(COLORS[i],/^#[0-9a-f]{6}$/i);
    assert.ok(Number.isFinite(PRICES[i])&&PRICES[i]>=0);
  }
});

test('each of the 56 cards closes on a tonne of its specified primary feed and names real equipment and stream ports',()=>{
  assert.equal(cards.length,56);
  assert.deepEqual(Object.keys(PROCESS_MODELS),cards.map(c=>c.id));
  for(const card of cards) {
    const model=PROCESS_MODELS[card.id];
    assert.equal(model.label,card.name);
    assert.ok(PROCESS_FEED_CLASSES.includes(model.feedClass),card.id+' feed group');
    assert.ok(model.nominalRate>0 && model.cost>=0);
    assert.ok(['primary','secondary','blending'].includes(model.section));
    assert.ok(['illustrative','example','stoichiometric','assay'].includes(model.provenance));
    assert.ok(model.source.length>25);
    if(model.equipmentKey)assert.ok(card.apparatus.some(a=>a.id===model.equipmentKey),card.id+' reactor');
    assert.equal(model.primaryMaterial,model.inputs[0][0]);
    near(model.inputs[0][1],1);
    near(sum(model.outputs),sum(model.inputs));
    for(const [streams,ports,boundaries] of [
      [model.inputs,model.inputPorts,card.streams.filter(s=>s.a==='+')],
      [model.outputs,model.outputPorts,card.streams.filter(s=>s.b==='-')]]) {
      assert.equal(streams.length,Object.keys(ports).length);
      assert.equal(streams.length,new Set(streams.map(([id])=>id)).size);
      for(const [material,mass] of streams) {
        assert.ok(Number.isInteger(material) && MATERIALS[material] && Number.isFinite(mass) && mass>0,card.id+' stream');
        const p=ports[material];
        if(Number.isInteger(p)) assert.ok(p>=0 && p<boundaries.length,card.id+' port '+p);
        else assert.ok(p?.name && card.apparatus.some(a=>a.id===p.at),card.id+' port '+JSON.stringify(p));
      }
    }
  }
});

test('actual fractions connect across primary, treatment, secondary and blending units without grade substitution',()=>{
  const model=id=>PROCESS_MODELS[id];
  const connects=(up,down,key)=>assert.ok(amount(model(up).outputs,M[key])>0 && amount(model(down).inputs,M[key])>0,up+'→'+down);
  for(const chain of [
    ['1.01','1.02','desalted'],['1.02','1.03','atmosphericResidue'],
    ['1.02','1.05','unstableNaphtha'],['1.05','2.01','naphtha'],['2.01','1.04','sweetNaphtha'],
    ['1.04','3.01','heavyNaphtha'],['1.04','3.03','lightNaphtha'],['3.01','3.08','reformate'],
    ['1.03','2.07','vgo'],['2.07','4.01','fccFeed'],['4.01','2.02','fccNaphtha'],
    ['2.02','1.06','sweetFccNaphtha'],['4.01','3.05','c4OlefinCut'],['3.05','1.06','alkylate'],
    ['1.02','2.03','kerosene'],['2.03','1.07','sweetKerosene'],
    ['1.02','2.04','distillate'],['2.04','1.07','sweetDiesel'],
    ['4.04','1.07','hydroDiesel'],['2.10','2.12','acidGas'],
    ['6.05','6.06','pyroOil']]) connects(...chain);
  assert.equal(amount(model('2.01').inputs,M.gasoline),undefined);
  assert.equal(amount(model('3.01').inputs,M.naphtha),undefined);
  assert.equal(amount(model('3.05').inputs,M.lpg),undefined);
  assert.equal(amount(model('2.03').inputs,M.atjJet),undefined);
  assert.equal(model('1.01').section,'primary');assert.equal(model('1.06').section,'blending');
  assert.equal(BUILTIN_BUILD_CLASSES.gasoline.feedClass,model('3.01').feedClass);
});

test('all mapped upstream and downstream paths follow the source drawing in its material-flow direction',()=>{
  const keys=Object.keys(M);
  for(const card of cards.filter(c=>Number(c.id[0])<=3)) {
    const model=PROCESS_MODELS[card.id],paths=CARD_LIGHT_PATHS[card.id];
    for(const side of ['inputs','outputs']) {
      const input=side==='inputs',ports=input?model.inputPorts:model.outputPorts;
      const external=card.streams.filter(s=>input?s.a==='+':s.b==='-');
      assert.deepEqual(Object.keys(paths[side]).sort(),model[side].map(([m])=>keys[m]).sort());
      for(const [m] of model[side]) {
        const path=paths[side][keys[m]],port=ports[m];
        const end=port.at??external[port][input?'b':'a'];
        assert.equal(path.at(input?0:-1),end,card.id+' '+keys[m]);
        for(let i=1;i<path.length;i++) {
          assert.ok(card.streams.some(s=>s.a===path[i-1] && s.b===path[i]),card.id+' '+path.slice(i-1,i+1));
        }
      }
    }
  }
});

test('Urals fractions and representative source examples retain their stated mass basis',()=>{
  const atm=PROCESS_MODELS['1.02'],vac=PROCESS_MODELS['1.03'],reformer=PROCESS_MODELS['3.01'];
  near(amount(atm.outputs,M.kerosene),.078);
  near(amount(atm.outputs,M.distillate),.223);
  near(amount(atm.outputs,M.atmosphericResidue)*amount(vac.outputs,M.vacuumResidue),.224);
  const example=EXAMPLES.find(b=>b.id==='R06');
  near(amount(reformer.outputs,M.reformate),example.outputs['Риформат']/100);
  near(amount(reformer.outputs,M.richGas),example.outputs['Водородсодержащий газ']/100);
  near(amount(PROCESS_MODELS['3.06'].inputs,M.methanol),.08);
  near(amount(PROCESS_MODELS['3.06'].outputs,M.mtbe),.22);
});

test('coker gas oil requires an 80/20 hydrocarbon charge upstream of FCC',()=>{
  const model=PROCESS_VARIANTS['card:2.07:cokerGasOil'];
  assert.equal(model.id,'2.07');
  assert.equal(model.primaryMaterial,M.vgo);
  assert.equal(amount(PROCESS_MODELS['2.07'].inputs,M.cokerHeavy),undefined);
  near(amount(model.inputs,M.vgo),1);
  near(amount(model.inputs,M.cokerHeavy),.25);
  near(amount(model.inputs,M.hydrogen),.014375);
  for(const entry of model.feedMix)near(entry.fraction,amount(model.inputs,entry.material)/1.25);
  near(sum(model.outputs),sum(model.inputs));
  assert.deepEqual(model.paths.inputs.cokerHeavy,['m','f','r']);
  assert.ok(amount(model.outputs,M.fccFeed)>0 && amount(PROCESS_MODELS['4.01'].inputs,M.fccFeed)>0);
});

test('all installations and feed variants sustain their rated outlets with physical supplies after running in',()=>{
  const keys=Object.keys(M);
  for(const [type,model] of Object.entries(PROCESS_TYPES)) {
    const passport=processes[type];
    // A nominal run needs the actual H₂ dose at the reference assay. Using
    // the static design dose here can throttle the laboratory batch alone.
    const laboratory=transform(passport,processCharge(passport));
    const expected={inputs:model.inputs.map(([m])=>[m,laboratory.consumed[keys[m]].tph]),
      outputs:model.outputs.map(([m])=>[m,laboratory.outputs[keys[m]].tph])};
    const world=createEmptyWorld();
    world.cash=1e10;
    const plant=buildGroup(world,type,0,0);
    const apparatus=world.nodes.filter(n=>n.groupId===plant.id);
    let target=model.nominalRate*Math.min(1,laboratory.hydrotreating?.maxLoadFraction??1);
    let cokerFeedMeter;
    for(const side of ['inputs','outputs']) {
      const importing=side==='inputs';
      for(const [index,[material,duty]] of expected[side].entries()) {
        const type=(importing?'import:':'dispatch:')+keys[material];
        const terminal=buildGroup(world,type,(importing?-1:1)*(plant.width/2+270),index*210);
        const stages=world.nodes.filter(n=>n.groupId===terminal.id);
        const buffer=stages.find(n=>n.key==='buffer'),meter=stages.find(n=>n.key==='account');
        const endpoint=apparatus.find(n=>portMaterials(n,side).includes(material));
        if(importing)meter.setting=Math.min(1,1.1*model.nominalRate*duty/(3600*meter.nominalRate));
        if(importing && model.variantId==='cokerGasOil' && material===M.cokerHeavy)cokerFeedMeter=meter;
        const from=importing?buffer:endpoint, to=importing?endpoint:buffer;
        const edge=connect(world,from.id,to.id,MATERIAL_PHASES[material],[material]);
        target=Math.min(target,3600*meter.nominalRate*meter.setting/duty,3600*edge.throughput/duty);
      }
    }
    const discharged=i=>world.soldByMaterial[i]+world.offsiteByMaterial[i];
    if(cokerFeedMeter) {
      const setting=cokerFeedMeter.setting;
      cokerFeedMeter.setting=0;
      step(world,600);
      near(world.operating,0);
      near(discharged(M.fccFeed),0);
      cokerFeedMeter.setting=setting;
    }
    step(world,4500);
    const before=expected.outputs.map(([m])=>discharged(m));
    step(world,1200);
    for(const [i,[material,duty]] of expected.outputs.entries()) {
      const rate=(discharged(material)-before[i])*3600/1200;
      if(duty===0){near(rate,0);continue;}
      assert.ok(rate>.97*target*duty && rate<1.03*target*duty,`${type} · ${keys[material]}: ${rate} т/ч, расчётно ${target*duty}`);
    }
    near(totals(world).error,0);
  }
});

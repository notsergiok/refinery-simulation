import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {feedRegister} from './feed-register.mjs';
import {renderFeedRegister} from './scripts/generate-feed-register.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {GROUP_TYPES} from './plant.mjs';
import {PROCESS_TYPES} from './process-catalog.mjs';
import {intakeMaterial} from './feed-services.mjs';
import {rekeyAssay} from './game-transport.mjs';
import {processes} from './model/catalog.mjs';
import {makeStream,processCharge,transform} from './model/quality.mjs';
import {energyBalance} from './model/energy.mjs';

function close(a,b){assert.ok(Math.abs(a-b)<1e-8,`${a} vs ${b}`);}
function balanced(p,feed,mode=p.modes.normal){
  const run=transform(p,feed,mode);
  close(run.massInTph,run.massOutTph);
  close(run.sulfurInTph,run.sulfurOutTph);
  const energy=energyBalance(p,run.consumed,run.outputs,mode);
  close(energy.residualMW,0);
  return {...run,energy};
}
const routes=(key,type)=>feedRegister[M[key]].consumers.filter(c=>c.type===type).map(c=>c.accepted);

test('реестр и документация отражают все открытые входы и выходы каждого исполнения',()=>{
  assert.equal(feedRegister.length,MATERIALS.length);
  assert.equal(readFileSync(new URL('./docs/feed-register.md',import.meta.url),'utf8'),renderFeedRegister());
  for(const row of feedRegister){
    assert.equal(M[row.key],row.material);
    assert.ok(row.consumers.length||row.note);
    const positions=row.consumers.map(c=>c.type+' / '+c.accepted);
    assert.equal(new Set(positions).size,positions.length);
    for(const c of row.consumers){
      assert.ok(c.reason.length>15,c.type);
      assert.equal(c.alternative,c.accepted!==row.material);
    }
    for(const type of Object.keys(PROCESS_TYPES)){
      const spec=GROUP_TYPES[type],expected=new Set();
      let produced=false;
      for(const u of spec.units){
        if(spec.ports.inputs.includes(u.key)){
          const i=intakeMaterial({type},row.material,spec.externalMedia?.inputs?.[u.key]??u.inputs);
          if(i!=null&&i>=0)expected.add(i);
        }
        if(spec.ports.outputs.includes(u.key)&&(spec.externalMedia?.outputs?.[u.key]??u.outputs).includes(row.material))produced=true;
      }
      assert.deepEqual(new Set(routes(row.key,type)),expected,type+' / '+row.key);
      assert.equal(row.producers.some(p=>p.type===type),produced,type+' / '+row.key);
    }
  }
});

test('каждая альтернативная подача сохраняет паспорт партии и замыкает массу, серу и тепло во всех режимах карт',()=>{
  let count=0;
  for(const row of feedRegister)for(const c of row.consumers.filter(c=>c.alternative)){
    const donor=makeStream(row.key,1,{temperatureC:48,pressureBar:4});
    const accepted=feedRegister[c.accepted].key;
    const batch=rekeyAssay(donor,c.accepted);
    assert.deepEqual(batch,{...donor,material:accepted});
    const p=processes[c.type];
    if(!p)continue;
    assert.ok(p.inputs[accepted]>0,c.type+' / '+accepted);
    for(const mode of Object.values(p.modes)){
      const run=balanced(p,processCharge(p,{[accepted]:batch},mode,25),mode);
      assert.ok(run.consumed[accepted].tph>0);
      close(run.consumed[accepted].sulfurWtPct,donor.sulfurWtPct);
      count++;
    }
  }
  assert.ok(count>=180,String(count));
});

test('режим совместной переработки вторичных газойлей требует обе части шихты и учитывает качество второго погона',()=>{
  for(const id of ['2.07','4.01','4.04','4.05']){
    const type='card:'+id+':cokerGasOil',p=processes[type];
    assert.deepEqual(routes('cokerHeavy',type),[M.cokerHeavy]);
    assert.deepEqual(routes('cokerHeavy','card:'+id),[]);
    const charge=processCharge(p,{},p.modes.normal,80);
    close(charge.cokerHeavy.tph,20);
    const first=balanced(p,charge);
    const limited=balanced(p,{...charge,cokerHeavy:makeStream('cokerHeavy',10)});
    close(limited.primaryTph,40);
    const second=balanced(p,{...charge,cokerHeavy:makeStream('cokerHeavy',20,{sulfurWtPct:3.7,densityKgM3:1030})});
    assert.notEqual(first.sulfurInTph,second.sulfurInTph);
    if(id==='2.07')assert.notEqual(first.outputs.fccFeed.sulfurWtPct,second.outputs.fccFeed.sulfurWtPct);
    else assert.notEqual(first.conversionShiftTph,second.conversionShiftTph);
  }
  assert.deepEqual(routes('fccHeavyOil','card:4.04:cokerGasOil'),[M.cokerHeavy]);
  assert.deepEqual(routes('aromaticExtract','card:4.01:cokerGasOil'),[M.cokerHeavy]);
  assert.deepEqual(routes('fccSlurry','card:4.01:cokerGasOil'),[]);
  assert.deepEqual(routes('richGas','card:2.04'),[]);
});

test('после МТБЭ в рафинате остаётся 36 т бутенов и 50 т н-бутана на исходные 100 т фракции',()=>{
  const ether=processes['card:3.06'],alkyl=processes['card:3.05:raffinate'];
  assert.deepEqual(routes('c4Raffinate','card:3.05'),[]);
  const r=balanced(ether,processCharge(ether,{},ether.modes.normal,100));
  close(r.outputs.mtbe.tph,22);
  const iButane=36*58/56;
  const a=balanced(alkyl,{...processCharge(alkyl,{},alkyl.modes.normal,iButane),c4Raffinate:r.outputs.c4Raffinate});
  close(a.consumed.c4Raffinate.tph,86);
  close(a.outputs.alkylate.tph,36+iButane);
  close(a.outputs.nButane.tph,50);
});

test('из смешанного гидрокрекинга в регенератор поступает раствор, пар выходит конденсатом, тепло десорбции зависит от серы',()=>{
  const reg=processes['card:2.10:amine'];
  assert.deepEqual(routes('richAmine','card:2.10'),[]);
  assert.deepEqual(routes('richAmine',reg.id),[M.richAmine]);
  for(const id of ['4.04','4.05']){
    const p=processes['card:'+id+':cokerGasOil'];
    const h=balanced(p,processCharge(p,{},p.modes.normal,80));
    close(h.consumed.leanAmine.tph,55);
    const rich=h.outputs.richAmine;
    const a=balanced(reg,{richAmine:rich,steam:makeStream('steam',rich.tph*.1)});
    close(a.outputs.steamCondensate.tph,rich.tph*.1);
    close(a.outputs.acidGas.tph,a.sulfurInTph*.99*34/32);
    close(a.outputs.leanAmine.tph+a.outputs.acidGas.tph,rich.tph);
    close(a.outputs.leanAmine.sulfurWtPct*a.outputs.leanAmine.tph/100,a.sulfurInTph*.01);
    const b=balanced(reg,processCharge(reg,{richAmine:{sulfurWtPct:rich.sulfurWtPct/2}},reg.modes.normal,rich.tph));
    assert.ok(a.energy.reactionMW>0);
    close(a.energy.reactionMW,2*b.energy.reactionMW);
  }
});

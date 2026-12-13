import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGroup,connect,createEmptyWorld,portMaterials,step} from '../engine.mjs';
import {calculateGameProcess,gameProcessSpec} from '../game-process.mjs';
import {massAccount,periodReport} from '../game-ledger.mjs';
import {optimizeNetwork} from '../production-network.mjs';
import {M} from '../scenario-data.mjs';
import {preferCokerFuel,recoverHydrogen} from './recover-hydrogen.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} ≠ ${b}`);
function site(){
  const w=Object.assign(createEmptyWorld(),{engineeringMode:true});
  const data={record:{world:w},mapping:{units:[]}};
  const add=(type,options)=>buildGroup(w,type,2400*w.groups.length,0,options);
  const port=(group,dir,m)=>w.nodes.find(n=>n.groupId===group.id&&portMaterials(n,dir).includes(m));
  const link=(a,b,m)=>connect(w,port(a,'outputs',m).id,port(b,'inputs',m).id,'gas',[m]);
  return {w,data,add,link};
}

test('КЦА в блоке снабжения и отдельно возвращает водород и хвостовой газ с учётом энергии',()=>{
  for(const type of ['utility','psa']){
    for(const mode of Object.keys(gameProcessSpec(type,'psa').modes)){
      const r=calculateGameProcess(type,'psa',{},mode);
      assert.deepEqual(r.inputs,[[M.richGas,1]]);
      near(new Map(r.outputs).get(M.hydrogen),2.5/5.84);
      near(new Map(r.outputs).get(M.fuelGas),3.34/5.84);
      near(r.energy.electricityMW,.017);
      near(r.energy.residualMW,0);
    }
  }
});

test('мощность КЦА ограничивает подачу ВСГ в плане, счётчик учитывает фактическую переработку',()=>{
  const {w,add,link}=site();
  const source=add('import:richGas'),unit=add('psa',{capacityTph:16});
  assert.equal(unit.sizing.primary,'richGas');
  assert.equal(unit.sizing.trainCount,2);
  link(source,unit,M.richGas);
  link(unit,add('dispatch:hydrogen'),M.hydrogen);
  link(unit,add('dispatch:fuelGas'),M.fuelGas);
  const p=optimizeNetwork(w,{hours:1,objective:'throughput'});
  assert.equal(p.status,'optimal');
  near(p.residualT,0);
  near(p.groups.find(g=>g.id===unit.id).throughputT,16);
  near(p.purchases.find(r=>r.material===M.richGas).tonnes,16);
  near(p.sales.find(r=>r.material===M.hydrogen).tonnes,16*2.5/5.84);
  near(p.offsite.find(r=>r.material===M.fuelGas).tonnes,16*3.34/5.84);
  step(w,600);
  const report=periodReport(w,'day',0);
  const row=m=>report.materials.find(r=>r.material===m);
  const feed=row(M.richGas).consumed;
  assert.ok(feed>0&&row(M.fuelGas).offsite>0&&row(M.hydrogen).sold>0);
  near(feed,row(M.fuelGas).produced+row(M.hydrogen).produced);
  near(report.energy.electricityKWh,17*feed);
  assert.equal(massAccount(report).state,'closed');
  assert.ok(report.energy.account.closed);
});

test('сценарий восстановления КЦА переиспользует отводы и сохраняет резервный ввод без лишних поставок',()=>{
  const {w,data,add,link}=site();
  const reform=add('card:3.01'),hydro=add('card:2.01'),supply=add('import:hydrogen');
  const previous=link(reform,add('dispatch:richGas'),M.richGas);
  const fuel=add('dispatch:fuelGas');
  assert.equal(recoverHydrogen(data),null);
  const backup=link(supply,hydro,M.hydrogen);
  const n=w.groups.length;
  const result=recoverHydrogen(data);
  assert.deepEqual(w.groups.slice(n).map(g=>g.type),['psa','dispatch:hydrogen']);
  assert.ok(w.edges.includes(backup));
  assert.equal(previous.priority,'surplus');
  near(result.capacityTph,80*.0584);
  assert.ok(data.mapping.units[0].inferred);
  const route=(from,to,m)=>result.added.some(e=>e.fromGroupId===from&&e.toGroupId===to&&e.material===m);
  assert.ok(route(reform.id,result.groupId,M.richGas));
  assert.ok(route(result.groupId,hydro.id,M.hydrogen));
  assert.ok(route(result.groupId,fuel.id,M.fuelGas));
  assert.equal(recoverHydrogen(data),null);
});

test('действующий маршрут ВСГ на переработку сохраняется',()=>{
  const {data,add,link}=site();
  link(add('card:3.01'),add('utility'),M.richGas);
  link(add('import:hydrogen'),add('card:2.01'),M.hydrogen);
  assert.equal(recoverHydrogen(data),null);
});

test('независимый газ коксования питает печь в пределах свободной пропускной способности',()=>{
  const {w,add,link}=site();
  const coker=add('card:4.07'),psa=add('psa'),smr=add('card:2.09'),outlet=add('dispatch:fuelGas');
  function route(a,b,tph){
    const e=link(a,b,M.fuelGas);
    e.productionTargets={[M.fuelGas]:tph};
    return e;
  }
  const burner=route(coker,smr,0),gas=route(coker,outlet,5);
  const tail=route(psa,smr,4),surplus=route(psa,outlet,1);
  burner.throughput=3/3600;
  near(preferCokerFuel(w),3);
  assert.deepEqual([burner,gas,tail,surplus].map(e=>e.productionTargets[M.fuelGas]),[3,2,1,4]);
  near(preferCokerFuel(w),0);
});

test('выделенные ветви УПВ только по запросу расширяют узкий ввод и подключают второго потребителя',()=>{
  for(const smrBranches of [false,true]){
    const {w,data,add,link}=site();
    const reform=add('card:3.01'),smr=add('card:2.09'),supply=add('import:hydrogen');
    const first=add('card:2.04'),second=add('card:2.04');
    link(reform,add('dispatch:richGas'),M.richGas);
    link(supply,first,M.hydrogen);
    link(supply,second,M.hydrogen);
    const narrow=link(smr,first,M.hydrogen);
    narrow.throughput=.01/3600;
    narrow.cellCapacity=narrow.throughput*narrow.transit/narrow.cells.length;
    const result=recoverHydrogen(data,{smrBranches});
    const branches=result.added.filter(e=>e.fromGroupId===smr.id);
    assert.equal(branches.length,Number(smrBranches));
    assert.equal(result.resized.length,Number(smrBranches));
    if(smrBranches){
      assert.equal(branches[0].toGroupId,second.id);
      assert.equal(branches[0].material,M.hydrogen);
      assert.equal(result.resized[0].id,narrow.id);
      assert.ok(narrow.throughput*3600>.01);
    }else near(narrow.throughput*3600,.01);
    near(narrow.cellCapacity*narrow.cells.length,narrow.throughput*narrow.transit);
    assert.equal(w.groups.filter(g=>g.type==='import:hydrogen').length,1);
  }
});

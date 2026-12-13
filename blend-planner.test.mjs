import {test} from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {createEmptyWorld,buildGroup,connect,getOperatingCase,advanceTime} from './engine.mjs';
import {periodReport,resetLedger} from './game-ledger.mjs';
import {blendGrades,blendPlan,blendTanks,blendRatio,setBlendRatio,optimizeBlend} from './blend-planner.mjs';

const diesel=(available,s,cetane,densityKgM3)=>({material:'diesel',available,quality:{densityKgM3,cetane,sulfurWtPct:s*1e-4}});
const petrol=(material,available,ron,densityKgM3)=>({material,available,quality:{densityKgM3,ron,sulfurWtPct:.0005}});
const near=(v,w)=>assert.ok(Math.abs(v-w)<1e-7,`${v} ≠ ${w}`);

test('Tank blend uses sulfur mass, additive reference volume and volume-weighted cetane',()=>{
  const lots=[diesel(90,5,58,810),diesel(80,15,46,860)];
  const plan=blendPlan('diesel-C',lots,[45,45]);
  assert.ok(plan.passed);
  const a=45000/810,b=45000/860;
  near(plan.sample.sulfurWtPct,.001);
  near(plan.volume,a+b);
  near(plan.sample.densityKgM3,90000/(a+b));
  near(plan.sample.cetane,(a*58+b*46)/(a+b));
  near(plan.total+plan.left,170);
  assert.deepEqual(plan.portions.map(p=>p.left),[45,35]);
  assert.equal(blendPlan('diesel-C',lots,[0,0]).sample,null);
});

test('Batch maximum is limited by sulfur, both density bounds and ignition quality independently',()=>{
  const base=diesel(100,6,54,830);
  const limits=[
    [diesel(500,14,54,830),100],
    [diesel(500,6,45,840),.5*100*840/830],
    [diesel(500,6,54,900),100*(1/830-1/845)/(1/845-1/900)],
    [diesel(500,6,54,800),100*(1/820-1/830)/(1/800-1/820)]
  ];
  for(const [lot,bound] of limits){
    const r=optimizeBlend('diesel-C',[base,lot]);
    assert.ok(r.passed);
    near(r.portions[0].taken,100);
    near(r.portions[1].taken,bound);
    assert.ok(!blendPlan('diesel-C',[base,lot],[100,bound+.01]).passed);
  }
  assert.equal(optimizeBlend('diesel-C',[diesel(100,11,49,840)]).total,0);
});

test('Three-lot optimum can require two individually off-spec feeds and no single good component',()=>{
  // Each tonne of B contributes a deficit of 3 ppm S, each tonne of C a
  // deficit of 3 CN. A dilutes both. All three bounds are simultaneously tight.
  const lots=[diesel(30,7,54,830),diesel(75,13,51,830),diesel(80,10,48,830)];
  const r=optimizeBlend('diesel-C',lots);
  assert.ok(r.passed);
  near(r.total,90);
  r.portions.forEach(p=>near(p.taken,30));
  const joint=optimizeBlend('diesel-C',[diesel(10,14,55,830),diesel(10,6,47,830)]);
  assert.ok(joint.passed);
  near(joint.total,20);
});

function coldLot(cfppC,cloudC,density=830,mass=100){
  const lot=diesel(mass,6,54,density);
  Object.assign(lot.quality,{cfppC,cloudC});
  return lot;
}
test('Winter and arctic cuts use their own specifications and nonlinear volume indices',()=>{
  const winter='diesel-class-2',arctic='diesel-class-4';
  const lots=[coldLot(-55,-43,815),coldLot(-18,-12,839)];
  const mixed=blendPlan(winter,lots,[40,50]);
  for(const key of ['cfppC','cloudC']){
    const a=40/815,b=50/839;
    near(mixed.sample[key],20*Math.log((a*Math.exp(lots[0].quality[key]/20)+b*Math.exp(lots[1].quality[key]/20))/(a+b)));
  }
  for(const [id,cfpp,cloud,cn] of [[winter,-32,-22,48],[arctic,-44,-34,47]]){
    const exact=coldLot(cfpp,cloud,840);
    exact.quality.cetane=cn;
    assert.ok(blendPlan(id,[exact],[100]).passed);
    for(const [key,delta] of [['cetane',-.01],['densityKgM3',.01],['cfppC',.01],['cloudC',.01],['sulfurWtPct',.0005]]){
      const bad=structuredClone(exact);
      bad.quality[key]+=delta;
      assert.equal(optimizeBlend(id,[bad]).total,0);
    }
    for(const [key,warm,limit] of [['cfppC',coldLot(-10,-40,837,500),cfpp],['cloudC',coldLot(-52,-5,837,500),cloud]]){
      const pair=[lots[0],warm],plan=optimizeBlend(id,pair);
      assert.ok(plan.passed);
      near(plan.portions[0].taken,100);
      assert.ok(plan.portions[1].taken>0);
      near(plan.sample[key],limit);
      assert.ok(!blendPlan(id,pair,[100,plan.portions[1].taken+.01]).passed);
    }
  }
});

test('Cold grades never qualify a missing analysis, or charge it against measured tank stock',()=>{
  const id='diesel-class-2',blank=diesel(25,4,52,826);
  const source=coldLot(-50,-40);
  const node={equipmentType:'productTank',id:'N1',groupId:'P',process:'transfer',outputs:[M.diesel],stock:{[M.diesel]:100},quality:{[M.diesel]:source.quality}};
  const world={groups:[{id:'P'}],nodes:[node]};
  const [measured]=blendTanks(world,'diesel-C');
  assert.equal(measured.quality.cfppC,-50);
  assert.equal(measured.quality.cloudC,-40);
  assert.ok(blendPlan('diesel-C',[blank],[25]).passed);
  const trial=blendPlan(id,[measured,blank],[100,.001]);
  assert.ok(!trial.passed);
  assert.deepEqual(trial.checks.filter(r=>r.status==='missing').map(r=>r.key),['cfppC','cloudC']);
  const auto=optimizeBlend(id,[measured,blank]);
  near(auto.total,100);
  near(auto.left,25);
  assert.equal(auto.incomplete,1);
  assert.equal(auto.passed,true);
  assert.equal(optimizeBlend(id,[blank]).total,0);
  for(const t of [-273.15,NaN,Infinity])assert.throws(()=>optimizeBlend(id,[coldLot(-50,t)]),/ПТФ/);
  measured.quality.cfppC=-10;
  assert.equal(node.quality[M.diesel].cfppC,-50);
});

test('Gasoline grades, booster ceiling and correct assignment to the physical two-port blender',()=>{
  const lots=[{...petrol('reformate',3,100,798),groupId:'B',nodeKey:'ref'},
    {...petrol('isomerate',3,86,686),groupId:'B',nodeKey:'iso'}];
  const result=optimizeBlend('ai-95',lots);
  near(result.sample.ron,95);
  near(blendRatio(result,'B'),5/9*686/798);
  assert.equal(blendRatio(result,'other'),null);
  assert.equal(optimizeBlend('ai-100',lots).total,0);
  assert.deepEqual(blendGrades.filter(g=>g.family==='gasoline').map(g=>g.id),['ai-92','ai-95','ai-100']);
  for(const off of ['ai-80','ai-98'])assert.throws(()=>optimizeBlend(off,lots),/Неизвестный/);
  near(optimizeBlend('ai-100',[petrol('gasoline',30,100,745)]).total,30);
  near(optimizeBlend('ai-100',[petrol('gasoline',30,99.99,745)]).total,0);
  near(optimizeBlend('ai-92',[petrol('gasoline',30,91.99,745)]).total,0);
  assert.ok(optimizeBlend('ai-92',lots).total>result.total);
  const boosted=optimizeBlend('ai-92',[petrol('gasoline',90,94,730),{...petrol('mtbe',20,116,745),trial:true}]);
  near(boosted.total,100);
  assert.equal(boosted.trial,true);
  assert.equal(blendRatio(boosted,'B'),null);
  assert.equal(blendPlan('ai-92',boosted.portions,[90,11]).passed,false);
});

test('Rejects incompatible materials, missing quality, duplicate and impossible withdrawals',()=>{
  const lot={...diesel(2,0,51,820),nodeId:'R1'};
  assert.throws(()=>optimizeBlend('ai-92',[lot]),/Компонент/);
  assert.throws(()=>optimizeBlend('diesel-C',[lot,lot]),/Повторная/);
  assert.throws(()=>optimizeBlend('diesel-C',[diesel(20,7,null,830)]),/Проверьте/);
  assert.throws(()=>blendPlan('diesel-C',[lot],[3]),/запаса/);
  assert.throws(()=>blendPlan('diesel-C',[lot],[NaN]),/запаса/);
  assert.throws(()=>blendPlan('diesel-C',[lot],[-1]),/запаса/);
  assert.throws(()=>blendPlan('diesel-C',[lot],[]),/запаса/);
});

test('Reading an assay takes no fuel, counting only measured live storage and never a process holdup',()=>{
  const q=diesel(10,8,54,835).quality;
  const node={equipmentType:'productTank',id:'N1',groupId:'P',process:'transfer',outputs:[M.diesel],stock:{[M.diesel]:10},quality:{[M.diesel]:q}};
  const world={groups:[{id:'P'}],nodes:[node,{...node,id:'N2',online:false},{...node,id:'N3',equipmentType:'pump'},
    {...node,id:'N4',quality:{}},{...node,id:'N5',process:'reaction'}]};
  const before=structuredClone(world);
  const lots=blendTanks(world,'diesel-C');
  assert.equal(lots.length,1);
  near(optimizeBlend('diesel-C',lots).total,10);
  lots[0].quality.cetane=4;
  assert.deepEqual(world,before);
  world.groups[0].online=false;
  assert.deepEqual(blendTanks(world,'diesel-C'),[]);
});

test('Fixed gasoline meters conserve mass and duty in accelerated forecasts and can return to automatic dosing',()=>{
  const world=createEmptyWorld();world.engineeringMode=true;world.forecastOnly=true;
  const [g,iso,ref,out]=['blend','import:isomerate','import:reformate','dispatch:gasoline'].map((t,i)=>buildGroup(world,t,i*1700,0));
  const id=(group,key)=>world.nodes.find(n=>n.groupId===group.id&&n.key===key).id;
  connect(world,id(iso,'buffer'),id(g,'iso'),'liquid');
  connect(world,id(ref,'buffer'),id(g,'ref'),'liquid');
  connect(world,id(g,'meter'),id(out,'buffer'),'liquid');
  resetLedger(world);
  assert.throws(()=>setBlendRatio(world,iso.id,1),/смесителя/);
  assert.throws(()=>setBlendRatio(world,g.id,.01),/отношение/);
  setBlendRatio(world,g.id,.46);
  const charge=w=>new Map(getOperatingCase(w,g.id).inputs).get(M.isomerate);
  near(charge(world),.46);
  near(charge(JSON.parse(JSON.stringify(world))),.46);
  assert.ok(advanceTime(world,86400).projectedSeconds>0);
  const r=periodReport(world,'day',0,{groupId:g.id});
  const component=m=>r.materials.find(q=>q.material===m);
  assert.ok(component(M.gasoline).produced>0);
  near(component(M.isomerate).consumed,.46*component(M.reformate).consumed);
  near(r.balance.residual,0);
  near(r.energy.residualKWh,0);
  setBlendRatio(world,g.id,.75);
  near(charge(world),.75);
  setBlendRatio(world,g.id,null);
  assert.ok(Math.abs(charge(world)-.75)>.0001);
});

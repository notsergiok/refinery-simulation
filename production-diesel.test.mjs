import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmptyWorld,buildGroup} from './engine.mjs';
import {applyHookup,planHookup} from './hookup-plan.mjs';
import {calculateGameProcess} from './game-process.mjs';
import {M} from './scenario-data.mjs';
import {annualDewax,campaignShares} from './production-diesel.mjs';
import {optimizeNetwork} from './production-network.mjs';
import {evaluateAssays,physicalNetwork} from './production-network-assay.mjs';

const close=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' ≠ '+b);
const quantity=(rows,m)=>new Map(rows).get(m);
const batch=(grade,mode='normal')=>calculateGameProcess('diesel','dewax',{},mode,{dieselGrade:grade});
function commissioned(count=1){
  const world=createEmptyWorld();
  world.engineeringMode=true;
  for(let i=0;i<count;i++)buildGroup(world,'diesel',2500*i,0);
  applyHookup(world,planHookup(world));
  return world;
}
function program(world,options={}){
  const plan=optimizeNetwork(world,{objective:'throughput',hours:7200,...options});
  assert.equal(plan.status,'optimal',plan.reason);
  assert.ok(plan.converged);
  close(plan.maxResidualT,0);
  const node=world.nodes.find(n=>n.key==='dewax');
  const rate=m=>plan.edges.find(e=>(e.to===node.id||e.from===node.id)&&e.material===m).tonnes;
  const source=world.nodes.find(n=>n.process==='source'&&n.outputs[0]===M.hydrogen);
  const control=plan.controls.nodes.find(r=>r.id===source.id);
  return {rate,control,plan};
}

test('default duty includes four winter months, one arctic month and seven bypass months',()=>{
  const shares=campaignShares([],8640,null,[]);
  const run=annualDewax({},'normal',shares);
  close(quantity(run.inputs,M.hydrogen),(.001*4+.0014)/12);
  close(quantity(run.outputs,M.diesel),(7+4*.965+.9334)/12);
  close(quantity(run.outputs,M.naphtha),(.025*4+.057)/12);
  close(run.operatingCost,1050*(4+1.25)/12);
  close(run.energy.fuelMW,(4*batch('winter').energy.fuelMW+batch('arctic').energy.fuelMW)/12);
  close(run.energy.residualMW,0);
  const total=rows=>rows.reduce((s,[,q])=>s+q,0);
  close(total(run.outputs),total(run.inputs));
  for(const [m,q] of run.outputs)close(run.outputQuality[m].tph,q);
});

test('parallel sections share one order against trial throughput at each severity',()=>{
  const world=commissioned(2);
  world.groups[1].operatingMode='high';
  const net=physicalNetwork(world),flows=new Float64Array(net.lines.length);
  const sections=net.operations.filter(o=>o.spec?.id==='game:dewax');
  assert.equal(sections.length,2);
  for(const [i,{owner}] of sections.entries()){
    const inlet=net.lines.find(l=>l.to===owner&&l.target===M.sweetDiesel);
    flows[inlet.index]=i?45:100;
  }
  const output=grade=>100*quantity(batch(grade).outputs,M.diesel)+45*quantity(batch(grade,'high').outputs,M.diesel);
  world.dieselPlan={months:[2,3],arcticT:output('arctic')*100,winterT:output('winter')*900};
  const trial=evaluateAssays(net,{flows,samples:new Map(),ratios:new Map()},7200);
  assert.deepEqual(trial.warnings,[]);
  for(const section of sections){
    const {shares}=trial.runs.get(section).dewaxing;
    close(shares.arctic*7200,100);
    close(shares.winter*7200,900);
    close(shares.summer*7200,6200);
  }
});

test('annual LP respects product orders, seasonal hydrogen peaks, explicit limits and summer zero columns',()=>{
  const world=commissioned();
  world.dieselPlan={months:[1,2],winterT:45000,arcticT:2000};
  const before=structuredClone(world);
  const {rate,control,plan}=program(world);
  assert.deepEqual(world,before);
  const winter=45000/.965,arctic=2000/.9334;
  close(rate(M.hydrogen),winter*.001+arctic*.0014);
  close(rate(M.diesel),rate(M.sweetDiesel)-winter-arctic+47000);
  assert.deepEqual(plan.warnings,[]);
  assert.equal(control.setting,1);
  const limited=program(world,{purchases:{[M.hydrogen]:{maxT:10000}}});
  assert.ok(limited.control.force&&limited.control.setting<1);
  world.dieselPlan={months:[1],winterT:0,arcticT:0};
  const summer=program(world);
  close(summer.rate(M.diesel),summer.rate(M.sweetDiesel));
  for(const m of [M.hydrogen,M.naphtha,M.lpg,M.fuelGas])close(summer.rate(m),0);
  assert.ok(summer.control.setting<1);
  world.dieselPlan={months:[1],winterT:5000,arcticT:1e9};
  const capped=program(world);
  close(capped.rate(M.hydrogen),capped.rate(M.sweetDiesel)*.0014/12);
  for(const grade of ['ДТ-А','ДТ-З'])assert.ok(capped.plan.warnings.some(w=>w.includes(grade)));
});

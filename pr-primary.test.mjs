import test from 'node:test';
import assert from 'node:assert/strict';
import {M,OPERATING_HOURS} from './scenario-data.mjs';
import {createEmptyWorld,buildGroup,resizeCrudeIntake} from './engine.mjs';
import {ratedProduct} from './gas-capacity.mjs';
import {currentPortDuties} from './process-routing.mjs';
import {withSitePolicy} from './site-policy-view.mjs';
import {productionPaths} from './pr-paths.mjs';
import {jointCharge,legacyCrudeTrain} from './pr-primary.mjs';
import {activeProcesses,commissionJob} from './pr-commission.mjs';
import {periodReport,massAccount} from './game-ledger.mjs';
import {sankeyGraph} from './sankey.mjs';
import {measuredLoads,dutyReport} from './pr-performance.mjs';
import {completeOffsites} from './pr-offsites.mjs';
import {readSavedWorld,SAVE_VERSION} from './saved-world.mjs';

const near=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<tol,x+' vs '+y);
function plant(entries){
  const w=withSitePolicy(createEmptyWorld());
  w.engineeringMode=true;
  for(const [i,[type,kt]] of entries.entries()){
    buildGroup(w,type,i*1800,0,{capacityTph:kt*1000/OPERATING_HOURS/(ratedProduct(type)?.yieldPerT??1)});
  }
  return w;
}
const trains=[['diesel',2500],['coker',1150],['gasoline',1150],['card:2.12',60],['card:2.09',60]];
function run(world,options){
  const job=commissionJob(world,options);
  let result;
  do{result=job.next();}while(!result.done);
  return result.value;
}
test('shared distillation uses all cut deficits, not the first upstream requirement or twice the drum charge',()=>{
  const w=plant(trains);
  const duties=currentPortDuties(w);
  near(duties.inlets.find(p=>p.node.type==='coker').capacity*3600,143.75);
  for(const [m,yieldT] of [[M.naphtha,.0784],[M.distillate,.1947],[M.coke,.28]]){
    near(duties.outlets.find(p=>p.node.type==='coker'&&p.material===m).capacity*3600,143.75*yieldT);
  }
  for(const site of [w,plant(trains.toReversed()),plant(trains.map(([t,q])=>[t==='coker'?'card:4.07':t,q]))]){
    const [path]=productionPaths(site);
    assert.equal(path.type,'avt');
    near(path.capacityTph,562.5);
    assert.ok(path.joint);
    const plan=jointCharge(site);
    near(plan.minimumTph,312.5*.6/(.301+.224*.1947));
    assert.ok(plan.fullTph>plan.target);
    assert.equal(productionPaths(site,{allowPrimary:false}).length,0);
  }
  const larger=plant(trains.map(([t,q])=>[t,2*q]));
  assert.ok(productionPaths(larger)[0].capacityTph>=2*jointCharge(w).minimumTph);
  const metered=plant([...trains,['source',5000]]);
  near(productionPaths(metered)[0].capacityTph,625);
});

test('legacy check only matches the old automatic single atmospheric residue path, respecting explicit rates',()=>{
  const w=plant([...trains,['elouAt',155/.507*8]]);
  completeOffsites(w);
  const nodes=new Map(w.nodes.map(n=>[n.id,n]));
  // The new planner also provides an overflow for spare mazut.
  w.edges=w.edges.filter(e=>e.groupId||nodes.get(e.from).type!=='elouAt'||!e.materials.includes(M.atmosphericResidue)||nodes.get(e.to).type==='coker');
  const match=legacyCrudeTrain(w);
  near(match.target,562.5);
  resizeCrudeIntake(w,match.source.id,600);
  near(legacyCrudeTrain(w).target,600);
  const branch=w.edges.find(e=>nodes.get(e.from).type==='elouAt'&&nodes.get(e.to).type==='coker');
  branch.productionTargets={};
  assert.equal(legacyCrudeTrain(w),null);
  const coker=nodes.get(branch.to).groupId;
  const loads=measuredLoads(w,{start:0,end:3600,streams:[
    {direction:'incoming',edgeId:branch.id,toGroupId:coker,fromGroupId:match.at.id,material:M.atmosphericResidue,tonnes:145},
    {direction:'consumed',groupId:coker,material:M.vacuumResidue,tonnes:140}
  ]});
  near(loads.get(coker).rate,140);
  assert.match(loads.get(coker).detail,/Атмосферный остаток/);
});

test('five specified units commission into a 4500 kt/y refinery with graded fuel shipments and no seasonal curtailment',()=>{
  const w=plant(trains),before=structuredClone(w);
  const {design,verified,report}=run(w);
  assert.deepEqual(w,before);
  assert.equal(report.state,'success',report.summary);
  assert.deepEqual(design.groups.slice(0,5),before.groups);
  for(const type of ['source','avt','blend'])assert.equal(design.groups.filter(g=>g.type===type).length,1);
  assert.ok(!design.groups.some(g=>['import:diesel','import:gasoline','import:hydrogen','import:distillate','import:naphtha'].includes(g.type)));
  const world={...design,...verified.world};
  const year=periodReport(world,'year',0);
  assert.equal(massAccount(year).state,'closed');
  assert.equal(year.energy.account.closed,true);
  near(year.materials.find(row=>row.material===M.crude).received,4860000,200);
  const measured=measuredLoads(design,year);
  for(const [t,fraction] of [['avt',1],['diesel',.62],['coker',.88],['gasoline',.84],['card:2.12',.26]]){
    const g=design.groups.find(g=>g.type===t);
    near(measured.get(g.id).fraction,fraction,.02);
  }
  const chart=sankeyGraph(design,year);
  for(const grade of ['АИ-92','ДТ-Л','ДТ-З','ДТ-А']){
    assert.ok(chart.fuelSales.some(s=>s.label.includes(grade)&&s.tonnes>1e5),grade);
    assert.ok(report.details.some(r=>typeof r==='string'&&r.includes(grade)));
  }
  for(let m=0;m<12;m++){
    const shipped=year.sales.filter(l=>l.monthIndex===m&&l.marketId==='roadDiesel');
    assert.ok(shipped.reduce((s,l)=>s+l.tonnes,0)>120000,'loss of diesel production in month '+(m+1));
    if(m===2)assert.ok(shipped.some(l=>l.quality.productGrade==='winter'&&l.tonnes>1e5));
  }
  const record=readSavedWorld(JSON.parse(JSON.stringify({version:SAVE_VERSION,scenario:'empty',world:design})),'empty');
  const repeated=run(record.world,{activeIds:activeProcesses(year),performance:dutyReport(design,year)});
  assert.equal(repeated.report.state,'info',repeated.report.summary);
  assert.equal(repeated.design,undefined);
  assert.match(repeated.report.summary,/100 %/);
});

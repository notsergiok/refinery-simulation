// Extended commissioning smoke test. Optional arguments are individual
// cards or comma-separated sets, e.g. 'avt,avt,gasoline,coker,diesel,blend'.
import assert from 'node:assert/strict';
import {createEmptyWorld,buildGroup} from '../engine.mjs';
import {M} from '../scenario-data.mjs';
import {withSitePolicy} from '../site-policy-view.mjs';
import {PROCESS_TYPES} from '../process-catalog.mjs';
import {activeProcesses,commissionJob} from '../pr-commission.mjs';
import {periodReport,massAccount} from '../game-ledger.mjs';
import {readSavedWorld,SAVE_VERSION} from '../saved-world.mjs';

function run(w,activeIds){
  const job=commissionJob(w,{activeIds});
  for(;;){
    const step=job.next();
    if(step.done)return step.value;
  }
}
function check(types){
  const w=withSitePolicy(createEmptyWorld());
  w.engineeringMode=true;
  types.forEach((type,i)=>buildGroup(w,type,2000*i,0));
  const {design,verified,report}=run(w);
  assert.ok(design,report.summary);
  assert.equal(report.state,'success',JSON.stringify(report.details.slice(0,3)));
  const year=periodReport({...design,...verified.world},'year',0);
  assert.equal(massAccount(year).state,'closed');
  assert.equal(year.energy.account.closed,true);
  assert.ok(!year.materials.some(m=>m.material===M.hydrogen&&m.sold>1e-7));
  const active=activeProcesses(year);
  for(const group of w.groups)assert.ok(active.includes(group.id),group.type);
  const saved=readSavedWorld(JSON.parse(JSON.stringify({scenario:'empty',version:SAVE_VERSION,world:design})),'empty');
  assert.ok(saved,'Could not restore the commissioned site');
  const repeat=run(saved.world,active);
  assert.equal(repeat.design,undefined,'Reapplying P.R. changed the design');
  assert.equal(repeat.report.state,'info',repeat.report.summary);
  const imports=design.groups.filter(g=>g.type.startsWith('import:')).map(g=>g.type.slice(7));
  console.log(types.join(','),report.title,Math.round(year.balance.sold)+' т/год',imports.join(','));
}
const selected=process.argv.slice(2);
const cases=selected.length?selected:[...Object.keys(PROCESS_TYPES),'avt','at','elouAt','gasoline','psa','coker','diesel','blend','etherDosing'];
let passed=0;
for(const entry of cases){
  try{check(entry.split(','));passed++;}
  catch(error){console.error('FAIL',entry,error.message.slice(0,500));process.exitCode=1;}
}
console.log('Пройдено проверок',passed,'из',cases.length);

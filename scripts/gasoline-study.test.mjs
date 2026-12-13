import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from '../scenario-data.mjs';
import {componentMasses} from './calibrate-gasoline.mjs';
import {gasolineTarget,reconcile} from './gasoline-study.mjs';
import {gasolineMeters} from './gasoline-meters.mjs';
import {intakeMaterial} from '../feed-services.mjs';

test('unknown additives, raw naphtha and diesel additives give no free gasoline',()=>{
  const inputs=[{material:'naphtha',kt:140},{material:'alkylate',kt:12}];
  const purchases=[{material:'alkylate',confidence:'confirmed',kt:4},
    {material:'dieselAdditive',confidence:'confirmed',kt:8},
    {material:'mtbe',confidence:'unknown',kt:6},{material:null,confidence:'unknown',kt:30}];
  const {local,external}=componentMasses(inputs,purchases);
  assert.deepEqual([...local],[[M.alkylate,12]]);
  assert.deepEqual([...external],[[M.alkylate,4]]);
  const rows=reconcile(inputs,purchases,[{material:M.alkylate,external:true,delivered:3}]);
  assert.equal(rows.find(x=>x.external&&x.material===M.alkylate).delivered,3);
  assert.equal(rows.find(x=>!x.external&&x.material===M.alkylate).delivered,0);
});

test('direct cracking service is explicitly scoped to a reviewed inlet',()=>{
  const ref={type:'blend',key:'ref',inputs:[M.reformate]};
  assert.equal(intakeMaterial(ref,M.fccNaphtha),null);
  ref.poolFeeds=[M.fccNaphtha,M.crude];
  assert.equal(intakeMaterial(ref,M.fccNaphtha),M.reformate);
  assert.equal(intakeMaterial(ref,M.crude),null);
  assert.equal(intakeMaterial(ref,M.alkylate),null);
  assert.equal(intakeMaterial({type:'blend',inputs:[M.isomerate]},M.alkylate),M.isomerate);
});

test('missing profile, explicit zero and scenario grades have separate meanings',()=>{
  const grades=[{label:'АИ-92',value:7},{label:'АИ-95',value:3}];
  assert.equal(gasolineTarget({annual:{outputs:[]}}),null);
  assert.equal(gasolineTarget({annual:{outputs:[{label:'Автобензин- всего',value:0},...grades]}}),0);
  assert.equal(gasolineTarget({partial:{outputs:grades}}),10);
});

test('intermediate gasoline is counted once and sales are screened by lot',()=>{
  const gas=M.gasoline;
  const w={groups:[{id:'m',type:'blend'},{id:'d',type:'etherDosing'},{id:'i',type:'import:alkylate'}],
    inputByMaterial:{[M.alkylate]:2000},soldByMaterial:{[M.alkylate]:0}};
  const lot=(tonnes,marketId,densityKgM3,ron,sulfurMgKg)=>({material:gas,tonnes,marketId,quality:{densityKgM3,ron,sulfurMgKg}});
  const incoming=(fromGroupId,toGroupId,material,tonnes)=>({direction:'incoming',fromGroupId,toGroupId,material,tonnes});
  const report={streams:[incoming('m','d',gas,9000),incoming('i','m',M.alkylate,1990),
      {direction:'produced',groupId:'m',material:gas,tonnes:9000}],
    materials:[{material:gas,produced:19000,consumed:9000,reclassifiedIn:0}],
    sales:[lot(4000,'roadGasoline',800,96,5),lot(6000,'industrialGasoline',750,85,50)]};
  const r=gasolineMeters(w,report);
  assert.equal(r.base,9);assert.equal(r.output,10);assert.equal(r.road,4);
  assert.equal(r.metered.length,1);assert.equal(r.metered[0].delivered,1.99);
  assert.equal(r.quality.ron,(5*96+8*85)/13);
  assert.equal(r.quality.sulfurPpm,32);
  report.streams=[{...incoming('c','d',M.sweetFccNaphtha,9050),acceptedMaterial:gas}];
  report.materials=[{material:gas,produced:10000,consumed:9000,reclassifiedIn:9050}];
  const direct=gasolineMeters(w,report);
  assert.equal(direct.output,10);
  assert.equal(direct.base,9);
});

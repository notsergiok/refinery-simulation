import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from '../scenario-data.mjs';
import {componentMasses} from './calibrate-gasoline.mjs';
import {gasolineTarget,reconcile} from './gasoline-study.mjs';
import {gasolineMeters} from './gasoline-meters.mjs';
import {gasolineReceipts} from '../gasoline-receipts.mjs';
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

test('the final pool accepts fresh components once and cancels recycled gasoline after direct FCC dosing',()=>{
  const gate='site-gate-gasoline';
  const world={groups:[{id:'d',type:'etherDosing'},{id:'t',type:'dispatch:gasoline'}],
    inputByMaterial:{},soldByMaterial:{}};
  const quality={ron:95,densityKgM3:770,sulfurMgKg:5};
  const line=(toGroupId,material,tonnes)=>({direction:'incoming',fromGroupId:'t',toGroupId,material,tonnes,quality});
  const burn=(groupId,tonnes)=>({direction:'consumed',groupId,material:M.gasoline,tonnes});
  const report={streams:[
    {...line('d',M.sweetFccNaphtha,9000),acceptedMaterial:M.gasoline},
    line(gate,M.gasoline,4000),line(gate,M.alkylate,1000),
    {...line(gate,M.alkylate,1000),direction:'outgoing'},line('site-gate-diesel',M.sweetDiesel,600),
    burn('d',9000),burn(gate,4000)],
    materials:[{material:M.gasoline,produced:15000,consumed:13000}],
    sales:[{material:M.gasoline,marketId:'roadGasoline',tonnes:11000,quality}]};
  const result=gasolineMeters(world,report);
  assert.equal(result.output,11);
  assert.equal(result.road,11);
  assert.equal(result.base,9);
  assert.deepEqual(result.metered.map(m=>[m.material,m.delivered]),[[M.sweetFccNaphtha,9],[M.alkylate,1]]);
  assert.deepEqual(gasolineReceipts(world,report).lots.map(l=>[l.material,l.available]),[
    ['sweetFccNaphtha',9000],['alkylate',1000]]);
  world.groups.push({id:'b',type:'blend'});
  report.streams.push({...line('d',M.gasoline,1000),fromGroupId:'b'},
    {direction:'produced',groupId:'b',material:M.gasoline,tonnes:1000});
  report.materials[0].produced+=1000;
  const combined=gasolineMeters(world,report);
  assert.equal(combined.base,9.1);
  assert.equal(combined.output,11.1);
});

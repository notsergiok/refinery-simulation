import test from 'node:test';
import assert from 'node:assert/strict';
import {classStudy,contractGrades} from './class-study.mjs';
import {M} from '../scenario-data.mjs';
import {gasolineReceipts} from '../gasoline-receipts.mjs';
import {fuelClassBreakdown} from '../game-fuel-classes.mjs';
import {fuelStudy} from './study-totals.mjs';

const sample={ron:96,mon:88,densityKgM3:743,sulfurMgKg:36};
const sale={material:M.gasoline,tonnes:500,quality:sample};
const receipts={lots:[{material:'gasoline',available:500,quality:sample}],excluded:[]};
const run={classes:fuelClassBreakdown([sale]),outputs:[{material:M.gasoline,value:.5}],receipts};
const order=(ecoClass,kt)=>({product:'gasoline',ecoClass,kt,grade:'ОЧ 92'});
const grades=[order('К5',.3),order('К4',.15),order('вне классов',.05)];
test('paired contracts change only class, respect ceilings, never move physical sales',()=>{
  const sales=structuredClone(run);
  const f=classStudy(run,{grades},{target:.5});
  assert.deepEqual(contractGrades(grades,true),[{ron:92,ecoClass:'K5',max:450}]);
  assert.equal(f.contracts.k5.total,0);
  assert.equal(f.contracts.observed.total,150);
  assert.equal(f.contracts.observed.left,350);
  assert.deepEqual(f.contracts.observed.used,[150]);
  assert.deepEqual(sales,run);
  assert.equal(classStudy(run,{grades},{target:.5,grouped:true}).contracts,null);
  assert.equal(classStudy(run,{grades:[order(null,.5)]},{target:.5}).contracts,null);
  assert.throws(()=>classStudy(run,{grades},{target:.7}),/классам/);
});
test('historical fuel grades stay in reported volumes without creating production orders',()=>{
  const rows=[80,92,95,98,100].map(ron=>({...order('К5',1),grade:'АИ-'+ron}));
  const before=structuredClone(rows);
  assert.deepEqual(contractGrades(rows,false).map(g=>[g.ron,g.max]),[[92,1000],[95,1000],[100,1000]]);
  const study=classStudy(run,{grades:rows},{target:5});
  assert.deepEqual(study.grades,before);
  assert.deepEqual(study.contracts.k5.grades.map(g=>g.ron),[92,95,100]);
});

test('source classes count once per group with independent simulated sites and years',()=>{
  const data=[['a',1],['b',1],['c',2]].map(([site,year])=>({summary:{site,group:'combined',gasoline:{year},fuels:{grades}}}));
  const periods=fuelStudy(data);
  assert.deepEqual(periods.map(p=>[p.grades.length,p.sites.length]),[[3,2],[3,1]]);
});
test('keep the measured FCC cut before regrading and skip a preblend delivered to a dosing skid',()=>{
  const groups=['card:2.02','blend','etherDosing','import:mtbe'].map((type,id)=>({id,type}));
  const incoming=(fromGroupId,toGroupId,material,quality)=>({direction:'incoming',material,quality,fromGroupId,toGroupId,tonnes:50});
  const {lots,excluded}=gasolineReceipts({groups},{streams:[
    {...incoming(0,1,M.sweetFccNaphtha,sample),acceptedMaterial:M.reformate},
    incoming(1,2,M.gasoline,sample),incoming(3,2,M.mtbe,sample),
    incoming(0,1,M.sweetFccNaphtha,null),incoming(1,1,M.reformate,sample)
  ]});
  assert.deepEqual(lots.map(l=>[l.material,l.external,l.available]),[['sweetFccNaphtha',false,50],['mtbe',true,50]]);
  assert.equal(excluded.length,1);
});

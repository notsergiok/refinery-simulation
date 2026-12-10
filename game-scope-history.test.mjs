import assert from 'node:assert/strict';
import test from 'node:test';
import {M} from './scenario-data.mjs';
import {makeStream} from './model/quality.mjs';
import {assayBasis,addAssay,readAssay} from './game-history-assay.mjs';
import {createScopeBook,createScopeBucket,captureScopes,recordScopePipe,recordScopeProcessing,
  recordScopeTransaction,mergeScopeBucket,reportScope,listScopes} from './game-scope-history.mjs';

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} ≠ ${y}`);
const {crude,naphtha,diesel}=M;
const feed=makeStream('crude',1),gas=makeStream('naphtha',1),dist=makeStream('diesel',1);
function add(owner,m,q,sample) {
  owner.stock[m]=(owner.stock[m]??0)+q;
  owner.quality[m]=sample;
}
function unit(id,groupId,label) {
  return {id,groupId,label,stageName:label,type:'custom',equipmentType:'pump',stock:[],quality:{}};
}
function pipe(id,a,b,label) {return {id,from:a.id,to:b.id,label,cells:[[]],cellQuality:[{}]};}

test('physical custody includes internal line hold-up and excludes inter-unit line hold-up; each physical stage has its own postings',()=>{
  const s=unit('S','G1','Поставка'),a=unit('A','G2','Разделение'),b=unit('B','G2','Перекачка'),c=unit('C','G3','Отгрузка');
  const e=pipe('L1',s,a,'К установке'),f=pipe('L2',a,b,'Погон'),g=pipe('L3',b,c,'К эстакаде');
  a.recipe={inputs:[[crude,1]],outputs:[[naphtha,.75],[diesel,.25]]};
  const world={nodes:[s,a,b,c],edges:[e,f,g],groups:[{id:'G1',label:'Сырьё'},{id:'G2',label:'АТ'},{id:'G3',label:'Сбыт'}]};
  add(s,crude,20,feed);
  const book=createScopeBook(),opening=captureScopes(world,book),first=createScopeBucket(),second=createScopeBucket();
  function move(bucket,edge,from,to,m,injected,delivered,q) {
    add(from,m,-injected,q);add(to,m,delivered,q);
    edge.cells[0][m]=injected-delivered;edge.cellQuality[0][m]=q;
    recordScopePipe(world,book,bucket,edge,from,to,m,injected,q,'in');
    recordScopePipe(world,book,bucket,edge,from,to,m,delivered,q,'out');
  }
  move(first,e,s,a,crude,10,7,feed);
  recordScopeProcessing(world,book,first,{node:a,recipe:a.recipe},4,null,{inputs:{[crude]:feed},outputs:{[naphtha]:gas,[diesel]:dist}});
  add(a,crude,-4,feed);add(a,naphtha,3,gas);add(a,diesel,1,dist);
  move(second,f,a,b,naphtha,2,1.5,gas);move(second,g,b,c,naphtha,1,.8,gas);
  add(c,naphtha,-.6,gas);recordScopeTransaction(world,book,second,'sold',naphtha,.6,c,gas);
  const closing=captureScopes(world,book);
  const group=reportScope(book,'group:G2',opening,closing,[first,second]);
  for(const scope of listScopes(book)) {
    const result=reportScope(book,scope.id,opening,closing,[first,second]);
    for (const r of result.materials) near(r.residual,0);
    near(result.balance.residual,0);
  }
  near(group.balance.incoming,7);near(group.balance.outgoing,1);near(group.balance.produced,4);near(group.balance.closing,6);
  assert.ok(!group.streams.some(x=>x.edgeId==='L2'));
  const input=group.streams.find(x=>x.edgeId==='L1');
  assert.equal(input.fromGroupLabel,'Сырьё');assert.equal(input.edgeLabel,'К установке');
  near(input.quality.sulfurWtPct,feed.sulfurWtPct);near(input.quality.tbpFractions[2],feed.tbpFractions[2]);
  const stage=reportScope(book,'process:B',opening,closing,[first,second]);
  near(stage.balance.incoming,1.5);near(stage.balance.outgoing,1);near(stage.balance.closing,.5);
  const plant=reportScope(book,'plant',opening,closing,[first,second]);
  near(plant.balance.closing,19.4);near(plant.balance.incoming,0);near(plant.balance.outgoing,0);
  assert.equal(plant.streams.filter(x=>x.internal).length,6);
  const old=JSON.parse(JSON.stringify({book,opening,closing,bucket:mergeScopeBucket(mergeScopeBucket({},first),second)}));
  assert.deepEqual(group,reportScope(old.book,'group:G2',old.opening,old.closing,[old.bucket]));
});

test('demolished internal lines are debited once from the owning group; external transit is debited from the plant only',()=>{
  const a=unit('A','G','Первый'),b=unit('B','G','Второй'),c=unit('C','H','Внешний');
  const internal=pipe('L1',a,b,'Внутренняя'),external=pipe('L2',b,c,'Межблочная');
  const world={nodes:[a,b,c],edges:[internal,external],groups:[{id:'G',label:'Установка'},{id:'H',label:'Приёмка'}]};
  for(const e of world.edges) { e.cells[0][diesel]=3;e.cellQuality[0][diesel]=dist; }
  const book=createScopeBook(),bucket={},opening=captureScopes(world,book);
  for(const e of world.edges)recordScopeTransaction(world,book,bucket,'removed',diesel,3,e,dist);
  world.edges=[];world.nodes=[];world.groups=[];
  const closing=captureScopes(world,book);
  for(const [id,q] of [['group:G',3],['group:H',0],['process:A',0],['plant',6]]) {
    const r=reportScope(book,id,opening,closing,[bucket]);near(r.balance.removed,q);near(r.balance.residual,0);
  }
  assert.ok(listScopes(book,opening,closing,[bucket]).some(x=>x.id==='process:C'));
  assert.deepEqual(listScopes(book,closing,closing,[]).map(x=>x.id),['plant']);
});

test('actual quality aggregates volume additively and partial measurements retain coverage through merging and JSON',()=>{
  const a=assayBasis({sulfurWtPct:0,densityKgM3:700,ron:95,cetane:null,pressureBar:2,temperatureC:30});
  const b=assayBasis({sulfurWtPct:.04,densityKgM3:900,ron:85,cetane:40,pressureBar:1,temperatureC:-10});
  const known=addAssay(addAssay(null,a,2),b,3),mixed=addAssay(known,assayBasis(null),5);
  const quality=readAssay(JSON.parse(JSON.stringify(mixed)));
  near(quality.measuredTonnes,5);near(quality.sulfurMgKg,240);near(quality.densityKgM3,5/(2/700+3/900));
  near(quality.ron,(95*2/700+85*3/900)/(2/700+3/900));near(quality.cetane,40);near(quality.temperatureC,6);
  near(quality.pressureBar,1.4);assert.equal(readAssay(assayBasis(null)).sulfurWtPct,null);
});

test('changing a feed assay within the period or after reload yields the same weighted history',()=>{
  const supplier=unit('A','G','Сырьё');
  const w={nodes:[supplier],edges:[],groups:[{id:'G',label:'Сырьё'}]};
  const book=createScopeBook(),opening=captureScopes(w,book);
  const q1=makeStream('crude',1,{sulfurWtPct:.5,densityKgM3:832});
  const q2=makeStream('crude',1,{sulfurWtPct:1.75,densityKgM3:879});
  const post=(b,m,q)=>recordScopeTransaction(w,book,b,'received',crude,m,supplier,q);
  const rolling={},first={},second={};
  post(rolling,3,q1);post(rolling,4,q1);post(rolling,8,q2);
  post(first,3,q1);post(first,4,q1);post(second,8,q2);
  const merged=mergeScopeBucket(JSON.parse(JSON.stringify(first)),second);
  for(const buckets of [[rolling],[first,second],[merged]]) {
    const r=reportScope(book,'group:G',opening,opening,buckets),q=r.materials[0].inputQuality;
    near(r.balance.received,15);near(q.measuredTonnes,15);
    near(q.sulfurWtPct,(.5*7+1.75*8)/15);near(q.densityKgM3,15/(7/832+8/879));
  }
});

test('a line and its endpoints built and demolished between snapshots retain their operating names',()=>{
  const book=createScopeBook(),w={nodes:[],groups:[],edges:[]},bucket={};
  const empty=captureScopes(w,book),a=unit('A','G1','Источник'),b=unit('B','G2','Приёмник');
  w.groups=[{id:'G1',label:'Парк бензина'},{id:'G2',label:'Эстакада'}];
  const line=pipe('L',a,b,'Перемычка');
  recordScopePipe(w,book,bucket,line,a,b,naphtha,1,gas,'in');
  w.groups=[];
  const closing=captureScopes(w,book);
  assert.ok(listScopes(book,empty,closing,[bucket]).some(x=>x.label==='Парк бензина'));
  const [s]=reportScope(book,'process:A',empty,closing,[bucket]).streams;
  assert.equal(s.edgeLabel,'Перемычка');assert.equal(s.toGroupLabel,'Эстакада');
});

test('resuming a homogeneous crude stream preserves the identical journal and exact TBP distinction',()=>{
  const node=unit('A','G','Источник'),w={nodes:[node],edges:[],groups:[]},book=createScopeBook();
  const sample=makeStream('crude',1),live={},post=(bucket,q)=>recordScopeTransaction(w,book,bucket,'received',crude,.1,node,q);
  post(live,sample);
  const restored=JSON.parse(JSON.stringify(live));
  for(let i=0;i<8;i++){post(live,sample);post(restored,structuredClone(sample));}
  assert.deepEqual(restored,live);
  const changed=structuredClone(sample);
  changed.tbpFractions[4]-=.000000001;changed.tbpFractions[5]+=.000000001;
  post(live,changed);post(restored,changed);
  assert.deepEqual(restored,live);
  const q=reportScope(book,'plant',null,null,[restored]).streams[0].quality;
  near(q.tbpFractions[5],sample.tbpFractions[5]+.0000000001);
  assert.ok(q.tbpFractions[5]>sample.tbpFractions[5]);
});

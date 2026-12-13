import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {buildGroup,createEmptyWorld} from './engine.mjs';
import {periodReport,recordProcessing,resetLedger,recordPipeFlow} from './game-ledger.mjs';
import {fractionationReport} from './game-ledger-fractionation-view.mjs';

test('fractionator reports both process stages, with C3–C5+ as a subset, and only own alkylate',()=>{
  const w=createEmptyWorld();
  const g=buildGroup(w,'card:1.05',0,0);
  const a=buildGroup(w,'card:3.05:raffinate',3000,0);
  const i=buildGroup(w,'card:3.04',6000,0);
  const imported=buildGroup(w,'import:alkylate',9000,0);
  resetLedger(w);
  for(const n of w.nodes.filter(n=>n.recipe))recordProcessing(w,n,n.groupId===g.id?100:1);
  const send=(id,from,to,m,t)=>{
    const src=w.nodes.find(n=>n.groupId===from.id),dst=w.nodes.find(n=>n.groupId===to.id);
    const e={id,from:src.id,to:dst.id};
    recordPipeFlow(w,e,src,dst,m,t+1,null,'in');
    recordPipeFlow(w,e,src,dst,m,t,null,'out');
  };
  send('fresh',g,i,M.nButane,10);send('return',a,i,M.nButane,1);
  send('iso',i,a,M.iButane,.8);send('internal',i,i,M.iButane,800);
  send('import',imported,g,M.alkylate,300);
  for(const kind of ['month','year']){
    const r=fractionationReport(periodReport(w,kind).streams,w.groups);
    assert.equal(r.inputT,128);assert.equal(r.outputT,128);
    assert.equal(r.output[M.naturalGasoline],2);assert.equal(r.cutsT,100);
    assert.equal(r.output[M.propane],42);assert.equal(r.output[M.iButane],18);
    assert.equal(r.isoFeedT,1);assert.equal(r.isoOutputT,.997);
    assert.ok(r.alkylateT>1.96&&r.alkylateT<1.97);
    assert.equal(r.routes.length,3);assert.equal(r.deliveredT,11);
    assert.equal(r.recycledT,1);assert.equal(r.reverseT,.8);
    assert.deepEqual(r.routes.filter(r=>r.loop).map(r=>r.stream.edgeId).sort(),['iso','return']);
  }
});

test('different alkylators or a common header do not prove a direct recycle',()=>{
  const groups=['card:3.04','card:3.05','card:3.05:raffinate','header:nButane','card:3.06','card:1.05','avt']
    .map((type,i)=>({id:'g'+i,type}));
  const line=(a,b,material,tonnes,extra)=>({direction:'incoming',fromGroupId:'g'+a,toGroupId:'g'+b,material,tonnes,...extra});
  const streams=[line(1,0,M.nButane,10),line(0,2,M.iButane,9),line(2,3,M.nButane,3),
    line(3,0,M.nButane,2),line(4,2,M.c4Raffinate,1),line(6,5,M.naphtha,4,{acceptedMaterial:M.unstableNaphtha})];
  const r=fractionationReport(streams,groups);
  assert.equal(r.deliveredT,12);assert.equal(r.recycledT,0);assert.equal(r.reverseT,0);
  assert.ok(r.routes.every(r=>!r.loop));
  assert.ok(r.routes.some(r=>r.stream.material===M.c4Raffinate));
  assert.ok(r.routes.some(r=>r.stream.acceptedMaterial===M.unstableNaphtha));
  assert.equal(fractionationReport(streams,[{id:'g6',type:'avt'}]),null);
});

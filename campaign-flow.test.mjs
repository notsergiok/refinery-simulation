import test from 'node:test';
import assert from 'node:assert/strict';
import {fittedPipeFlows} from './campaign-flow.mjs';

function fixtures(links,taken=[],received=[],capacity=10){
  const nodes=Array.from({length:Math.max(...links.flat())+1},(_,id)=>({id}));
  const index=new Map(nodes.map((n,i)=>[n,i]));
  const pipes=links.map(([i,j],k)=>({source:nodes[i],dest:nodes[j],materials:[0],
    edge:{throughput:capacity},samples:{in:[{mass:taken[k]??received[k]??0}]}}));
  const net={count:1,index,size:index.size,outputIndex:n=>index.get(n),graph:{pipes}};
  const start={deliveries:links.map(()=>[0])},end={deliveries:received.map(q=>[q])};
  const source=(node,q)=>({node:Object.assign(node,{process:'source'}),fitted:q,m:0});
  const sink=(node,q)=>({node:Object.assign(node,{process:'sale'}),fitted:q,m:0});
  const accumulating=(pipe,q)=>({store:{n:pipe.source,owner:pipe.edge,cell:1},fitted:Math.abs(q),sign:Math.sign(q),i:0});
  const fit=columns=>fittedPipeFlows(net,columns,start,end,1);
  return {nodes,source,sink,accumulating,fit,pipes};
}
test('routing retains measured internal recirculation through an operating unit',()=>{
  const {nodes:n,source,sink,fit}=fixtures([[0,1],[1,2],[2,1],[2,3]],[],[2,5,3,2]);
  assert.deepEqual(fit([source(n[0],2),sink(n[3],2)]).map(l=>[l.intake,l.delivery]),[[2,2],[5,5],[3,3],[2,2]]);
});
test('simultaneous charge and discharge retain the observed pipe stock change',()=>{
  const {nodes:n,source,sink,pipes,accumulating,fit}=fixtures([[0,1]],[3],[2]);
  assert.deepEqual(fit([source(n[0],3.2),sink(n[1],2),accumulating(pipes[0],1.2)]).map(l=>[l.intake,l.delivery]),[[3.2,2]]);
});
test('fitted allocation preserves a measured branch split and adjusts downstream demand',()=>{
  const {nodes:n,source,sink,fit}=fixtures([[0,1],[1,2],[1,3]],[],[4,3,1]);
  const rows=fit([source(n[0],4.5),sink(n[2],3.5),sink(n[3],1)]);
  assert.deepEqual(rows.map(l=>l.delivery),[4.5,3.5,1]);
});
test('a fitted cycle cannot run backwards or manufacture flow on an unobserved branch',()=>{
  for(const observed of [[4,0],[4,2]]){
    const {nodes:n,source,sink,fit}=fixtures([[0,1],[2,1]],[],observed);
    assert.equal(fit([source(n[0],3),sink(n[2],3)]),null);
  }
});
test('a stopped inlet can discharge measured inventory already in its pipe',()=>{
  const {nodes:n,sink,pipes,accumulating,fit}=fixtures([[0,1]],[0],[2]);
  const [line]=fit([sink(n[1],1.5),accumulating(pipes[0],-1.5)]);
  assert.equal(line.intake,0);assert.equal(line.delivery,1.5);
});
test('a material network cannot accumulate an unaccounted surplus in a repeated cycle',()=>{
  const {nodes:n,source,sink,fit}=fixtures([[0,1]],[3],[3]);
  assert.equal(fit([source(n[0],3.1),sink(n[1],3)]),null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {solveLP} from './lp-solver.mjs';

const row=(terms,op,rhs)=>({terms,op,rhs});
function close(actual,expected){
  assert.ok(Math.abs(actual-expected)<=1e-9*(1+Math.abs(expected)),actual+' ≠ '+expected);
}
function optimum(problem,value,flows){
  const result=solveLP(problem);
  assert.equal(result.status,'optimal');
  close(result.value,value);
  if(flows){
    assert.equal(result.solution.length,flows.length);
    flows.forEach((v,j)=>close(result.solution[j],v));
  }
  return result;
}

test('profitable pool respects sulphur, hydrogen and sales contracts',()=>{
  const problem={objective:[-25,-10,80,-300],upper:[60,50,90,5],constraints:[
    row([[0,1],[1,1],[2,-1]],'=',0),
    row([[0,2-10],[1,30-10]],'<=',0),
    row([[1,.01],[3,-1]],'=',0),
    row([[2,1]],'>=',80)
  ]};
  const before=JSON.stringify(problem);
  optimum(problem,4908,[60,24,84,.24]);
  assert.equal(JSON.stringify(problem),before);
  problem.upper[3]=.2;
  optimum(problem,4640,[60,20,80,.2]);
  problem.upper[3]=.19;
  assert.equal(solveLP(problem).status,'infeasible');
});

test('signed lower bounds, fixed variables, repeated terms and minimum cost',()=>{
  optimum({objective:new Float64Array([1,2,-3]),lower:[-4,-2,3],upper:[Infinity,Infinity,3],sense:'min',
    constraints:[row([[0,2],[0,-1],[1,1],[2,2]],'>=',3)]},-14,[-1,-2,3]);
  optimum({objective:[],constraints:[row([],'=',0)]},0,[]);
  optimum({objective:[1],lower:[-4],upper:[-1]},-1,[-1]);
});

test('dependent material balances preserve fixed throughput, conflicting totals fail',()=>{
  const model={objective:[0,4,1],upper:[100,70,50],
    constraints:[row([[0,1],[1,-1],[2,-1]],'=',0),row([[0,1]],'=',90),row([[1,2],[2,2]],'=',180)]};
  optimum(model,300,[90,70,20]);
  model.constraints[2].rhs=179;
  assert.equal(solveLP(model).status,'infeasible');
});

test('a disabled coproduct outlet shuts down the entire upstream chain',()=>{
  const problem={objective:[100,0,0,0],constraints:[
    row([[0,1e-14],[1,-1]],'=',0),
    row([[1,1],[2,-1]],'=',0),
    row([[2,1e-14],[3,1]],'<=',0)
  ]};
  optimum(problem,0,[0,0,0,0]);
  problem.constraints.push(row([[0,1]],'>=',5));
  assert.equal(solveLP(problem).status,'infeasible');
});

test('different physical and price scales do not erase small outlets',()=>{
  optimum({objective:[1000,.001],upper:[1e7,1e-7]},1e10,[1e7,1e-7]);
  optimum({objective:[-30,100,-3,5],upper:[10000,10000,1,1],
    constraints:[row([[0,1e8],[1,-2e8]],'=',0),row([[0,1e-11],[2,-1e-6]],'=',0)]},
    200004.7,[10000,5000,.1,1]);
});

test('Beale cycling example terminates without losing feasibility',()=>{
  const model={objective:[10,-57,-9,-24],upper:[1],constraints:[
    row([[0,.5],[1,-5.5],[2,-2.5],[3,9]],'<=',0),
    row([[0,.5],[1,-1.5],[2,-.5],[3,1]],'<=',0)
  ]};
  const first=optimum(model,1,[1,0,1,0]);
  assert.deepEqual(solveLP(model),first);
});

test('unbounded, infeasible and interrupted calculations never expose a production plan',()=>{
  for(const [model,reason] of [
    [{objective:[5],constraints:[row([[0,1]],'>=',7)]},'unbounded'],
    [{objective:[1,2],lower:[9,0],upper:[8]},'infeasible'],
    [{objective:[1,2],constraints:[row([[1,3],[1,-3]],'=',1)]},'infeasible'],
    [{objective:[1],upper:[3],maxIterations:0},'limit'],
    [{objective:[3],constraints:[row([[0,1]],'=',3)],maxIterations:0},'limit']
  ]){
    const result=solveLP(model);
    assert.equal(result.status,reason);
    assert.equal(result.value,null);
    assert.equal(result.solution,null);
  }
  assert.throws(()=>solveLP({objective:[NaN]}),RangeError);
  assert.throws(()=>solveLP({objective:[1],constraints:[row([[1,1]],'<=',1)]}),RangeError);
});

test('parallel trains with redundant balances share one feed ceiling',()=>{
  const problem={objective:[],upper:[],constraints:[]},supply=[];
  for(let i=0;i<40;i++){
    const j=problem.objective.length;
    problem.objective.push(-20,40,10);
    problem.upper.push(100,100,100);
    supply.push([j,1]);
    problem.constraints.push(row([[j,-.8],[j+1,1]],'=',0),
      row([[j,-.2],[j+2,1]],'=',0),row([[j,-1],[j+1,1],[j+2,1]],'=',0));
  }
  problem.constraints.push(row(supply,'<=',3123.4));
  optimum(problem,14*3123.4);
});

// Independent 2-D check of mixed-sign half-planes and nonzero lower bounds.
// Enumerate every feasible vertex, without relying on the pivot routine.
test('two-feed routing matches vertex enumeration across a hundred price and contract sets',()=>{
  let seed=7241;
  const random=n=>(seed=(seed*48271)%2147483647)%n;
  for(let sample=0;sample<100;sample++){
    const a=random(41)-20,b=random(41)-20;
    const lines=[[-1,0,-2],[0,-1,-3],[1,0,12],[0,1,13]];
    for(let k=0;k<8;k++){
      const u=random(15)-7,v=random(15)-7;
      lines.push([u,v,u*7+v*8+random(29)]);
    }
    let best=-Infinity;
    for(const [p,q,r] of lines)for(const [u,v,w] of lines){
      const det=p*v-q*u;
      if(!det)continue;
      const x=(r*v-q*w)/det,y=(p*w-u*r)/det;
      if(lines.every(([s,t,c])=>s*x+t*y<=c+1e-10))best=Math.max(best,a*x+b*y);
    }
    const constraints=lines.slice(4).map(([u,v,w])=>row([[0,u],[1,v]],'<=',w));
    optimum({objective:[a,b],constraints,lower:[2,3],upper:[12,13]},best);
  }
});

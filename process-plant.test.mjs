import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceTime,addNode,buildGroup,connect,createEmptyWorld,portMaterials,removeNode,setNodeOnline,step,totals} from './engine.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {PROCESS_TYPES} from './process-catalog.mjs';

const keyFor=new Map(Object.entries(M).map(([name,id])=>[id,name]));
const close=(a,b,tolerance)=>assert.ok(Math.abs(a-b)<tolerance,`${a} vs ${b}`);

function commissioned(type){
  const world=createEmptyWorld();
  world.cash=1e11;
  const group=buildGroup(world,type,0,0),model=PROCESS_TYPES[type];
  const units=world.nodes.filter(n=>n.groupId===group.id);
  for(const [side,mode,x] of [['inputs','import',-1500],['outputs','dispatch',1500]]) {
    for(const [row,[material]] of model[side].entries()){
      const terminal=buildGroup(world,mode+':'+keyFor.get(material),x,row*230);
      const buffer=world.nodes.find(n=>n.groupId===terminal.id&&n.key==='buffer');
      const port=units.find(n=>portMaterials(n,side).includes(material));
      const [from,to]=mode==='import'?[buffer,port]:[port,buffer];
      connect(world,from.id,to.id,MATERIAL_PHASES[material],[material]);
    }
  }
  return {world,units,group,model};
}

test('power and electrolysis keep kWh separate from tonnes in exact and calendar operation',()=>{
  for(const [type,field] of [['card:6.07','consumedKWh'],['card:5.05','generatedKWh']]){
    const {world,units,model}=commissioned(type);
    const primary=units.find(n=>n.recipe?.primaryBasis);
    step(world,1600);
    assert.ok(primary.reactionExtent>0);
    const run=advanceTime(world,86400);
    assert.ok(run.projectedSeconds>0);
    const energy=totals(world)[field];
    assert.ok(energy>0);
    close(energy,Math.abs(model.energyKWhPerT)*primary.reactionExtent,1e-4);
    close(totals(world).error,0,1e-6);
  }
});

test('a stopped or removed apparatus cannot leave an unpaired product-generating boundary transaction',()=>{
  const {world,units}=commissioned('card:6.07');
  const primary=units.find(n=>n.recipe?.primaryBasis);
  const component=units.find(n=>n.equipmentType==='compressor');
  step(world,800);
  const first=primary.reactionExtent;
  assert.ok(first>0);
  setNodeOnline(world,component.id,false);
  advanceTime(world,3600);
  assert.equal(primary.reactionExtent,first);
  setNodeOnline(world,component.id,true);
  step(world,500);
  assert.ok(primary.reactionExtent>first);
  removeNode(world,component.id);
  const last=primary.reactionExtent;
  step(world,1000);
  assert.equal(primary.reactionExtent,last);
  close(totals(world).error,0,1e-6);
});

test('normal, branch and surplus draw in order with equal access inside the same priority',()=>{
  const world=createEmptyWorld();
  const tank=addNode(world,'tank',0,0);
  const routes=[];
  for(const [index,[throughput,priority]] of [[.06,'normal'],[.06,undefined],[.1,'branch'],[.5,'surplus']].entries()){
    const buffer=addNode(world,'tank',80,index*100);
    routes.push(connect(world,tank.id,buffer.id,'liquid',[M.diesel],{throughput,priority}));
  }
  tank.stock[M.diesel]=5;world.initial=5;
  step(world,1);
  for(const [i,amount] of [.06,.06,.10,.08].entries())close(routes[i].rate,amount,1e-12);
  close(totals(world).error,0,1e-12);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {M} from '../scenario-data.mjs';
import {productDestiny} from './product-destiny.mjs';

function study({material=M.naphtha,annual=[],flow=[],grades=[],buy=true,line=true,received=4,load=.5,
                otherTrain=false,grouped=false,terminal=true,pools=[]}={}){
  const node=(id,inputs,outputs,type='unit')=>({id,groupId:id,inputs,outputs,type});
  const nodes=[node('column',[M.crude],[material]),node('exit',[material],[],'dispatch:cut')];
  const edges=[],transfers=[],groups=[{id:'column',tonnes:1000,capacityT:1000}];
  function pipe(from,to,t){
    const id=from+'-'+to;
    edges.push({id,from,to,materials:[material]});
    if(t>0)transfers.push({id,m:material,t});
  }
  pipe('column','exit',800);
  if(buy){
    nodes.push(node('buyer',[material],terminal?[M.gasoline]:[M.sweetNaphtha]));
    groups.push({id:'buyer',tonnes:load*100,capacityT:100});
    if(otherTrain)nodes.push(node('parallel',[M.crude],[material]));
    if(line)pipe(otherTrain?'parallel':'column','buyer',received);
  }
  const run={id:'site',day:360,gate:{pools},meters:{groups,transfers},
    outputs:[{material,value:.5},{material,value:.3},{material:M.gasoline,value:.1}],
    classes:{gasoline:{totalT:100,indicative:{K5:80,unknown:5}}}};
  const audit={annual:{outputs:annual},flows:[{site:'site',outputs:flow}]};
  if(grouped)audit.flows.push({site:'second',outputs:[]});
  const result=productDestiny({nodes,edges},run,audit,grades);
  const total=['reference','noProcess','gap','unlinked','idle','limited','split'].reduce((t,k)=>t+result[k],0);
  assert.ok(Math.abs(total-.8)<1e-9);
  assert.equal(result.rows.length,1);
  return result;
}

test('direct sales are capped once by the annual profile and not by the sum of blend receipts',()=>{
  const annual=[{label:'Нафта*',value:.6}],flow=[{label:'Нафта',value:3}];
  const d=study({annual,flow,buy:false});
  assert.equal(d.reference,.6);
  assert.ok(Math.abs(d.noProcess-.2)<1e-9);
  assert.equal(study({annual,flow,grouped:true}).reference,0);
  assert.equal(study({annual,flow,grouped:true}).gasoline.target,null);
  assert.equal(d.gasoline.k5,.08);
  assert.equal(d.gasoline.unknown,.005);
});

test('the profile can require gasoline even if its final processing stage was not reconstructed',()=>{
  const annual=[{label:'Автобензин- всего',value:2}];
  const d=study({annual,terminal:false});
  assert.equal(d.gap,.8);
  assert.equal(d.gasoline.hasProcess,false);
  assert.equal(d.gasoline.target,2);
  assert.equal(study({annual}).split,.8);
});

test('a second train cannot mask an unconnected seller and an inactive line is not evidence of throughput',()=>{
  assert.equal(study({line:false}).unlinked,.8);
  assert.equal(study({otherTrain:true}).unlinked,.8);
  assert.equal(study({received:0}).idle,.8);
  assert.equal(study({load:.99}).limited,.8);
  assert.equal(study({load:.7}).split,.8);
});

test('non-classified diesel corroborated by direct distillates needs no K5 upgrade and cannot reuse industrial tonnes',()=>{
  const annual=[{label:'Дизельное топливо всего',value:.6},{label:'Топливо ТСМ/ТПБ',value:.3}];
  const flow=[{label:'фр. ДТ прямог.',value:.65}];
  const grades=[{product:'diesel',ecoClass:'вне классов',kt:.6}];
  const setup={material:M.distillate,annual,flow,buy:false};
  const d=study({...setup,grades});
  assert.equal(d.reference,.65);
  assert.ok(Math.abs(d.noProcess-.15)<1e-9);
  assert.ok(d.notes.some(text=>text.includes('вне классов')));
  assert.equal(study({...setup,grades:[{product:'diesel',ecoClass:'К5',kt:.6}]}).gap,.5);
  assert.equal(study(setup).reference,.3);
});

test('an undosed hydrotreated intermediate is not certified diesel and does not automatically meet the annual target',()=>{
  const d=study({material:M.sweetDiesel,annual:[{label:'Дизельное топливо всего',value:.5}],buy:false});
  assert.equal(d.reference,0);
  assert.equal(d.gap,.8);
  assert.equal(d.diesel.kt,null);
  assert.equal(d.diesel.hasProcess,true);
  assert.match(d.rows[0].reason,/свойства партии/);
});

test('a crude return and a fuel oil component are kept separate from documented finished sales',()=>{
  const returned=study({material:M.atmosphericResidue,buy:false,
    annual:[{label:'Прочие',value:.8}],flow:[{label:'остаток перегонки в нефть',value:.8}]});
  assert.equal(returned.reference,0);
  assert.match(returned.rows[0].reason,/возвращают в нефть/);
  const residue=study({material:M.vacuumResidue,buy:false,annual:[{label:'Мазут',value:.8}]});
  assert.equal(residue.reference,0);
  assert.match(residue.rows[0].reason,/мазут/);
});

test('only measured pool withdrawals are evidence of a blending route for a remaining component',()=>{
  const settings={material:M.reformate,annual:[{label:'Автобензин- всего',value:2}],buy:false};
  const blend={material:M.gasoline,tonnes:100,inputs:[{material:M.reformate,tonnes:50}]};
  const result=study({...settings,pools:[blend]});
  assert.equal(result.gasoline.hasProcess,true);
  assert.equal(result.split,.8);
  assert.match(result.rows[0].reason,/товарные смеси/);
  assert.equal(study({...settings,pools:[{...blend,tonnes:0}]}).gap,.8);
  assert.equal(study({...settings,material:M.alkylate,pools:[blend]}).gap,.8);
});

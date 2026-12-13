import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutAnnotations,streamName,streamIdentity,watchStreamNames} from './map-labels.mjs';
import {M,MATERIALS} from './scenario-data.mjs';

const textContext={measureText:s=>({width:s.length*6})};
const view={width:500,height:300,scale:1,screenX:x=>x,screenY:y=>y,groups:[],controls:[],obstacles:[]};
const pipe=(edge,points,highlight=false)=>({edge,r:{centerline:points},highlight});

test('pinned names follow actual composition offscreen and on a clipped segment without a tag',()=>{
  const e={id:'L-1',kind:'liquid',materials:[M.crude,M.naphtha],cells:[[3,0,0]]};
  for(const points of [[[520,100],[650,100]],[[498,80],[515,80]]]) {
    e.cells[0]=[3,0,0];
    const placed=layoutAnnotations(textContext,{...view,pipes:[pipe(e,points,true)]});
    assert.equal(placed.streams.length,0);
    const changed=watchStreamNames(placed.watched,e);
    assert.equal(changed(),false);
    e.cells[0]=[0,0,8];
    assert.equal(changed(),true);
    assert.equal(streamName(e).text,MATERIALS[M.naphtha]);
  }
});

test('minor constituent order leaves cached text intact; changed leading names, count or fill update it',()=>{
  const e={id:'L-2',kind:'all',materials:[0,1,2,3],cells:[[9,8,2,1]]};
  const key=streamIdentity(e),name=streamName(e,key),changed=watchStreamNames([{edge:e,key}],e);
  assert.ok(name.text.includes(MATERIALS[0]) && name.text.includes(MATERIALS[1]) && name.text.includes('+2'));
  e.cells=[[90,80,1,2]];assert.equal(changed(),false);assert.deepEqual(streamName(e),name);
  e.cells=[[90,80,1,0]];assert.equal(changed(),true);assert.ok(streamName(e).text.includes('+1'));
  e.cells=[[0,0,0,0]];assert.match(streamName(e).text,/пусто/);
  const ref={id:'F',schematic:true,label:'Пар и жидкость',streamType:'oil',cells:[]};
  assert.equal(streamName(ref).text,'Пар и жидкость');
});

test('nearby traces get separate directed names without covering equipment; distant map keeps plot titles',()=>{
  const a={id:'A',materials:[M.crude],cells:[[2]]},b={id:'B',schematic:true,label:'Флегма',streamType:'oil'};
  const pipes=[pipe(a,[[10,160],[480,160]]),pipe(b,[[480,177],[10,177]],true)];
  const group={group:{id:'g',x:-100,y:-100,width:1050,height:660,label:'Атмосферная перегонка',type:'column'},color:'#9cf'};
  const obstacles=[[150,52,212,190]];
  const labels=layoutAnnotations(textContext,{...view,pipes,groups:[group],obstacles});
  assert.equal(labels.streams.length,2);assert.equal(labels.streams[0].edge,'B');
  assert.equal(labels.streams[0].dx,-1);assert.equal(labels.streams[1].dx,1);
  const boxes=[...labels.streams,...labels.plots].map(t=>t.box);
  const crosses=(u,v)=>u[0]<v[2] && u[2]>v[0] && u[1]<v[3] && u[3]>v[1];
  for(const [i,box] of boxes.entries()) {
    assert.ok(box[0]>=0 && box[1]>=0 && box[2]<=view.width && box[3]<=view.height);
    assert.ok(!boxes.slice(i+1).some(b=>crosses(box,b)));
    assert.ok(!obstacles.some(b=>crosses(box,b)));
  }
  const far=layoutAnnotations(textContext,{...view,scale:.16,pipes:[pipes[0]],groups:[group]});
  assert.equal(far.streams.length,0);assert.equal(far.plots.length,1);
});

test('the overview distinguishes long fuel grade codes and zoom restores the complete loading point name',()=>{
  const group={id:'B-1',type:'dispatch:gasoline',x:0,y:0,width:370,height:176,
    shortLabel:'АИ-100',label:'Отгрузка · АИ-100-К5'};
  const plots=scale=>layoutAnnotations(textContext,{...view,scale,
    screenX:x=>250+x*scale,screenY:y=>150+y*scale,pipes:[],groups:[{group}]}).plots;
  assert.deepEqual(plots(.13)[0].rows,[group.shortLabel]);
  assert.deepEqual(plots(1.2)[0].rows,[group.label]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {project} from './tour-kit.mjs';
import {itemFor} from './tour-equipment.mjs';
import {tourAnnotations,overlap,namePipes} from './tour-labels.mjs';
import {frameTarget} from './tour-camera.mjs';
import {tourGeometry} from './tour-scene.mjs';
import {layoutPipes} from './pipe-routing.mjs';
import {createWorld} from './engine.mjs';
import {createReferenceWorld} from './reference-refinery.mjs';
import {cards} from './catalog.mjs';
import {insertBlueprint} from './blueprint.mjs';

const ctx={measureText:text=>({width:text.length*6})};
const camera={cx:0,cy:0,width:800,height:500,scale:1};
const pipe=(a,b,id='p1')=>({id,screen:[project(...a),project(...b)],name:{short:'Нафта'}});
const annotate=(data,cam=camera)=>tourAnnotations(ctx,cam,{items:[],plots:[],pipes:[],...data});

test('flow labels follow the raised span on either axis, with upright text and downstream arrows',()=>{
  for(const axis of [0,1])for(const sign of [1,-1]){
    const a=[0,0,26],b=[0,0,26];
    a[axis]=-1500*sign;b[axis]=1500*sign;
    const p=pipe(a,b);
    const [tag]=annotate({pipes:[p]});
    const [[x,y],[X,Y]]=p.screen,dx=X-x,dy=Y-y;
    assert.equal(tag.kind,'pipe');
    assert.ok(tag.c>=0);
    assert.ok(Math.abs(dx*tag.s-dy*tag.c)<1e-6);
    assert.ok(tag.dir*(dx*tag.c+dy*tag.s)>0);
    assert.ok(Math.abs(dx*(tag.anchor.y-y)-dy*(tag.anchor.x-x))<1e-6);
    assert.ok(Math.abs((tag.x-400-tag.anchor.x)*tag.s-(tag.y-250-tag.anchor.y)*tag.c)>tag.b);
  }
});

test('labels clear equipment, neighbours and controls, and never outgrow a short pipe',()=>{
  const p=pipe([-350,0,26],[350,0,26]);
  const short=pipe([0,20,26],[9,20,26],'p2');
  const u={x:0,y:0,height:155,node:{id:'u',label:'Реактор'}};
  const controls=[[0,0,210,450]];
  const tags=annotate({pipes:[p,short],items:[u],controls});
  assert.deepEqual(tags.map(t=>t.id),['u','p1']);
  for(const t of tags){
    assert.ok(t.x-t.dx>210);
    assert.ok(t.x+t.dx<800&&t.y-t.dy>0&&t.y+t.dy<500);
    assert.ok(t.x-t.dx>452||t.x+t.dx<348||t.y-t.dy>291||t.y+t.dy<139);
  }
  assert.ok(!overlap(...tags));
  assert.deepEqual(annotate({pipes:[short]}),[]);
});

test('site view prioritises installation names on narrow and wide displays',()=>{
  const world=createWorld(),routes=layoutPipes(world);
  const {plots,units,site}=tourGeometry(world,routes);
  for(const width of [390,1440]){
    const height=720,cam={width,height,...frameTarget(site,width,height,true)};
    const tags=annotate({items:units,plots},cam);
    assert.equal(tags.length,plots.length);
    for(const [i,t] of tags.entries()){
      assert.equal(t.kind,'plot');
      assert.ok(tags.slice(i+1).every(q=>!overlap(t,q)));
    }
  }
});

test('pipe services use the editor’s material identity, including empty and schematic lines',()=>{
  const yard={pipes:[{id:'p1'},{id:'p2'}]};
  namePipes(yard,new Map([['p1',{label:'Нафта',materials:[1]}],['p2',{label:'Сырьё',schematic:true}]]));
  assert.equal(yard.pipes[0].name.short,'Нафта');
  assert.ok(yard.pipes[0].name.text.includes('пусто'));
  assert.equal(yard.pipes[1].name.short,'Сырьё');
});

test('equipment roles distinguish reactor trains, heaters, utilities and dispatch in the tour',()=>{
  const w=createReferenceWorld('grid');
  const types=type=>w.nodes.filter(n=>n.type===type).map(n=>itemFor(n).type);
  assert.deepEqual(types('train:smr'),['preReformer','steamReformer','psa']);
  assert.deepEqual(types('train:fcc'),['exchanger','fccPair','crackedFractionator']);
  assert.deepEqual(types('train:claus'),['clausChamber','clausBeds','sulfurCondenser']);
  assert.ok(types('dispatch:polyethylene').includes('pelletSilos'));
  const trains=['polyethylene','polypropylene','nht','rhds','iso','dhds','alkylate','hydrocrack','reforming','winter'];
  assert.equal(new Set(trains.map(t=>types('train:'+t)[1])).size,trains.length);
  const demo=createWorld();
  const avt=demo.nodes.filter(n=>n.type==='avt').map(n=>itemFor(n).type);
  for(const t of ['crudeHeater','vacuumHeater','keroseneStripper','dieselStripper','vacuumFractionator'])assert.ok(avt.includes(t));
});

test('engineering cards keep port symbols and use distinct art keys for different apparatus',()=>{
  const variants=new Map();
  for(const card of cards){
    const w={nodes:[],groups:[],edges:[],nextId:1,cash:0};
    const g=insertBlueprint(w,card.id,0,0);
    for(const node of w.nodes){
      const item=itemFor(node,g);
      assert.equal(typeof item.painter,'function');
      assert.ok(item.height>0&&item.top<item.bottom);
      if(['inlet','outlet'].includes(node.equipmentType))assert.equal(item.type,'port',card.id);
      if(variants.has(item.type))assert.equal(variants.get(item.type),item.painter);
      variants.set(item.type,item.painter);
    }
  }
  for(const type of ['fccVessel','ccrStack','hydroCracker','cokingCell','airColdBox','electroStack'])assert.ok(variants.has(type),type);
});

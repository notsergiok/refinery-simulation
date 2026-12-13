import test from 'node:test';
import assert from 'node:assert/strict';
import {project,onGround} from './tour-kit.mjs';
import {frameTarget,placeAnchor,toScene} from './tour-camera.mjs';
import {accessLanes} from './tour-roads.mjs';
import {tourGeometry} from './tour-scene.mjs';
import {pipeYard} from './tour-yard.mjs';
import {createEmptyWorld,createWorld} from './engine.mjs';
import {layoutPipes} from './pipe-routing.mjs';

const near=(a,b)=>assert(Math.abs(a-b)<1e-8,a+' vs '+b);
test('ground coordinates, azimuth and height share a single orthographic camera',()=>{
  for(const [x,y] of [[0,0],[-1300,890],[1.2,-8400],[510,4300]]){
    const [u,v]=project(x,y),[a,b]=onGround(u,v),[s,t]=project(x,y,30);
    near(a,x);near(b,y);near(u,s);near(v-t,30*Math.SQRT1_2);
  }
});
test('the tour keeps the world point under moving fingers through both pinch clamps',()=>{
  const cam={width:390,height:580,cx:500,cy:-345,scale:1,min:.03};
  const anchor=toScene(cam,{x:140,y:150});
  for(const [scale,expected] of [[.01,.03],[.7,.7],[1.4,1.4],[8,4]]){
    const p={x:142+scale*19,y:170+scale};
    placeAnchor(cam,p,anchor,scale);
    const result=toScene(cam,p);
    near(cam.scale,expected);near(result.x,anchor.x);near(result.y,anchor.y);
  }
});
test('access lanes span a row and an offset plot without mutating site geometry',()=>{
  const rows=[[0,0],[520,0],[1100,940]].map(([x,y])=>Object.freeze({x,y,width:400,height:200}));
  const links=accessLanes(rows);
  assert.equal(links.length,2);
  assert.equal(links[0].d,82);
  assert.ok(links[1].d>600);
  assert.deepEqual(accessLanes([]),[]);
});
test('tour frame encloses physical apparatus, roofs and all pipes, even on a narrow phone',()=>{
  for(const world of [createEmptyWorld(),createWorld()]){
    const routes=layoutPipes(world);
    const before=JSON.stringify(world);
    const {site,plots,units}=tourGeometry(world,routes);
    assert.equal(plots.length,world.groups.length);
    assert.equal(units.length,world.nodes.length);
    const yard=pipeYard(world,routes);
    for(const [width,height] of [[320,220],[1440,820]]){
      const {cx,cy,scale}=frameTarget(site,width,height,true);
      assert.ok(Number.isFinite(scale)&&scale>0);
      const inside=([u,v])=>Math.abs(u-cx)*scale<=width/2&&Math.abs(v-cy)*scale<=height/2;
      assert.ok(units.every(o=>inside([o.left,o.top])&&inside([o.right,o.bottom])));
      assert.ok(yard.pipes.every(pipe=>pipe.screen.every(inside)));
    }
    assert.equal(JSON.stringify(world),before);
  }
});

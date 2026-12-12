import test from 'node:test';
import assert from 'node:assert/strict';
import { M,MATERIALS,COLORS } from './scenario-data.mjs';
import { flowPhase,flowWave,inheritFlowPhase,materialBands,meshPath } from './flow-fields.mjs';
import { drawPipeFlow,pipeSectionState } from './flow-renderer.mjs';
import {temperatureColor} from './thermal.mjs';

const inventory=(pairs=[])=>{
  const stock=Array(MATERIALS.length).fill(0);
  for(const [material,mass] of pairs)stock[material]=mass;
  return stock;
};
function pipe() {
  return {kind:'liquid',transit:8,cellCapacity:12,travelRate:[.5,.25,0,.4],
    cells:[inventory([[M.hydrogen,3],[M.naphtha,9]]),inventory([[M.diesel,4]]),inventory(),inventory([[M.diesel,6]])]};
}
const route={length:200,spans:[{x:0,y:0,ux:1,uy:0,end:200,length:200}]};
function context(){
  const ink=[];let path=[];const alphas=[];
  return {ink,globalAlpha:1,save(){alphas.push(this.globalAlpha)},restore(){this.globalAlpha=alphas.pop()},
    transform(){},clip(){},rect(){},beginPath(){path=[]},moveTo(x,y){path.push([x,y])},lineTo(x,y){path.push([x,y])},
    bezierCurveTo(a,b,c,d,x,y){path.push([x,y])},
    stroke(){ink.push({type:'line',points:path.slice(),color:this.strokeStyle})},
    fillRect(x,y,w,h){ink.push({type:'fill',x,y,w,h,color:this.fillStyle})},
    createLinearGradient(){return {stops:[],addColorStop(at,color){this.stops.push([at,color])}}}};
}

test('gas, liquids, water and solids use the actual present mass fractions in each band',()=>{
  const stock=inventory([[M.crude,6],[M.hydrogen,2],[M.brine,1],[M.coke,1]]);
  const bands=materialBands(stock);
  assert.deepEqual(bands.map(b=>b.phase),['gas','liquid','water','solid']);
  assert.deepEqual(bands.map(b=>b.share),[.2,.6,.1,.1]);
  assert.deepEqual(bands.map(b=>b.color),bands.map(b=>COLORS[b.material]));
  assert.deepEqual(materialBands(stock,[M.hydrogen,M.naphtha]).map(b=>b.share),[1]);
  assert.deepEqual(materialBands(inventory()),[]);
  assert.deepEqual(materialBands(stock,[]),[]);
});
test('independent section phases follow mass flux and remain continuous across acceleration, pause and stops',()=>{
  const edge=pipe();
  for(let j=0;j<4;j++) pipeSectionState(edge,j,21);
  const first=pipeSectionState(edge,0,21.06), slow=pipeSectionState(edge,1,21.06);
  assert.ok(first.phase>slow.phase && slow.phase>0);
  assert.equal(first.phase,pipeSectionState(edge,0,21.06).phase);
  edge.travelRate[0]=0;
  assert.equal(first.phase,pipeSectionState(edge,0,22).phase);
  edge.travelRate[0]=100000;edge.gateClosed=true;
  assert.equal(first.phase,pipeSectionState(edge,0,23).phase);
  edge.gateClosed=false;
  assert.ok(pipeSectionState(edge,0,23+31*86400).phase-first.phase<.11);
  assert.equal(pipeSectionState(edge,2,23).mass,0);
  assert.equal(pipeSectionState(edge,2,25).phase,0);
  assert.equal(flowPhase({},NaN,Infinity),0);
});
test('matching pipe sections continue from the same visible phase after replacing a forecast snapshot',()=>{
  const old=pipe(),next=pipe();
  for(const channel of [0,1]){flowPhase(old,2,channel+1,channel);flowPhase(old,2.1,channel+1,channel);}
  inheritFlowPhase(old,next);
  for(const channel of [0,1]){
    const phase=flowPhase(old,2.1,0,channel);assert.ok(phase>0);
    assert.equal(flowPhase(next,2.1,1,channel),phase);
  }
  assert.equal(flowPhase(pipe(),2.1,1),0);
});
test('pipe view paints connected bands of correct width, empty sections stay clear, pauses are identical',()=>{
  const edge=pipe();
  const render=t=>{const ctx=context();assert.equal(drawPipeFlow(ctx,route,edge,t,2,1.8,{halfWidth:8}),3);return ctx.ink;};
  const first=render(1),fill=first.filter(item=>item.type==='fill');
  assert.deepEqual(fill.filter(b=>b.x===0).map(b=>[b.color,b.h]),[[COLORS[M.hydrogen],4],[COLORS[M.naphtha],12]]);
  assert.ok(fill.every(b=>b.x!==100));
  const waves=first.filter(item=>item.type==='line');
  assert.ok(waves.every(w=>w.points.length>=3 && w.points.at(-1)[0]-w.points[0][0]===50));
  assert.deepEqual(first,render(1));assert.notDeepEqual(first,render(1.05));
  const stop=render(1.05);edge.travelRate.fill(0);assert.deepEqual(stop,render(2));
  edge.cells=edge.cells.map(()=>inventory());
  const ctx=context();assert.equal(drawPipeFlow(ctx,route,edge,2,2),0);assert.deepEqual(ctx.ink,[]);
});

test('a narrow thermal rail interpolates adjacent occupied temperatures and leaves empty volumes clear',()=>{
  const edge=pipe();edge.displayCellC=[30,300,490,60];
  const ctx=context();drawPipeFlow(ctx,route,edge,0,2,2);
  assert.equal(pipeSectionState(edge,2,0).temperature,null);
  const fills=ctx.ink.filter(ink=>ink.color?.stops);
  assert.ok(fills.every(ink=>ink.x!==100));
  assert.ok(fills.every(ink=>ink.h<1 && ink.y>0));
  const first=fills.find(ink=>ink.x===0);
  assert.deepEqual(first.color.stops,[[0,temperatureColor(30)],[1,temperatureColor(165)]]);
  const next=fills.find(ink=>ink.x===50);
  assert.deepEqual(next.color.stops,[[0,temperatureColor(165)],[1,temperatureColor(300)]]);
  const separate=context();drawPipeFlow(separate,route,edge,0,2,2,{thermalRailY:13});
  assert.ok(separate.ink.filter(ink=>ink.color?.stops).every(ink=>ink.y>12 && ink.y+ink.h===13));
});


test('cached waves follow each bend at the same phase and travel the requested wavelength',()=>{
  const mesh=meshPath([[1,-4],[12,3],[12,24],[-5,31]],2),ink=context();
  const width=2.6,offset=.24;
  for(const wavelength of [9.25,28,9.25])for(const phase of [.07,.83,.07]){
    flowWave(ink,mesh,phase,width,'#8cd8d1',offset,wavelength);
    const actual=ink.ink.at(-1).points;assert.equal(actual.length,mesh.length);
    mesh.forEach((p,i)=>{
      const angle=2*Math.PI*(p.d/wavelength-phase);
      const shift=offset+width*(.72*Math.sin(angle)-.22*Math.sin(2*angle));
      assert.ok(Math.hypot(actual[i][0]-p.x-p.nx*shift,actual[i][1]-p.y-p.ny*shift)<1e-6);
    });
  }
});

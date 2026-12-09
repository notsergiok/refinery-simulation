import test from 'node:test';
import assert from 'node:assert/strict';
import {createPipeFlows,markUnderpasses,visibleSections} from './map-flow.mjs';
import {flowHighlight} from './flow-renderer.mjs';
import {COLORS} from './scenario-data.mjs';
import {temperatureColor} from './thermal.mjs';

class RecordingPath {
  ops=[];
  moveTo(x,y) {this.ops.push(['move',x,y]);}
  lineTo(x,y) {this.ops.push(['line',x,y]);}
  addPath(other) {this.ops.push(...other.ops);}
}
globalThis.Path2D=RecordingPath;
const bounds={x0:-5,y0:-60,x1:110,y1:60};
function straight(x,y,ux,uy,length) {
  return {length,points:[[x,y],[x+ux*length,y+uy*length]],bridges:[],spans:[{x,y,ux,uy,length,end:length}]};
}
function recorder() {
  return {strokes:[],stroke(path) {this.strokes.push({ink:this.strokeStyle,width:this.lineWidth,ops:path.ops});}};
}

test('cell ribbons follow clipped physical distances and stop under the later crossing',()=>{
  const lower=straight(0,0,1,0,100),upper=straight(50,-50,0,1,100);upper.bridges=[[50,0]];
  markUnderpasses(new Map([['lower',lower],['upper',upper]]));
  const sections=visibleSections(lower,4,{...bounds,x0:10,x1:82});
  const ranges=sections.flatMap(cell=>cell.parts.map(p=>[p.start,p.end]));
  assert.deepEqual(ranges,[[10,25],[25,42],[58,75],[75,82]]);
  assert.deepEqual(upper.spans.map(s=>s.gaps),[undefined]);
});

test('every populated visible line draws its actual material, temperature and downstream wave',()=>{
  const items=Array.from({length:17},(_,i)=>({r:straight(0,i,1,0,100),edge:{
    cells:[[1,0],[0,2],[0,0],[0,0]],materials:[0,1],travelRate:[1,1,0,0],transit:4,displayCellC:[36,252,null,null]
  }}));
  const flows=createPipeFlows(items,1,2,bounds);
  assert.equal(flows.update(0),true);assert.equal(flows.occupied,17);assert.equal(flows.occupiedSections,34);
  const c=recorder();flows.paintBands(c);
  const colors=c.strokes.map(p=>p.ink);
  for(const color of [COLORS[0],COLORS[1],temperatureColor(36),temperatureColor(252)]) assert.ok(colors.includes(color));
  assert.equal(flows.update(1),false);
  const first=recorder(),moving=recorder(),frozen=recorder();
  flows.paintFronts(first,0);flows.paintFronts(moving,.1);flows.paintFronts(frozen,.1);
  assert.notEqual(flowHighlight(COLORS[0]),flowHighlight(COLORS[1]));
  assert.deepEqual(new Set(first.strokes.map(s=>s.ink)),new Set([flowHighlight(COLORS[0]),flowHighlight(COLORS[1])]));
  assert.equal(first.strokes.length,2,'fronts are batched by material across all 17 lines');
  assert.notDeepEqual(first.strokes,moving.strokes);assert.deepEqual(moving.strokes,frozen.strokes);
  const isolated=recorder();
  for(const item of items) item.edge.travelRate.fill(0);
  flows.paintFronts(isolated,2.4);assert.deepEqual(isolated.strokes,frozen.strokes);
  for(const item of items) item.edge.cells[0][0]=0;
  assert.equal(flows.update(2),true);assert.equal(flows.occupiedSections,17);
});

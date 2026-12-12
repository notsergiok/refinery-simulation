import { COLORS, M, MATERIAL_PHASES } from './scenario-data.mjs';

const clockState = new WeakMap();
const densityOrder = {gas:0,liquid:1,heavy:2,water:3,solid:4};
export const clamp = (value,low,high) => Math.min(high,Math.max(low,value));
export const phaseOf = i => i===M.water || i===M.brine ? 'water' : MATERIAL_PHASES[i] || 'liquid';

// Only the phase of a periodic visual wave is retained. The model determines
// the actual mass flux. Simulation calendar jumps never enter this clock.
export function flowPhase(object, visualTime, relativeRate, channel=0) {
  let fields=clockState.get(object);
  if(!fields) { fields=new Map(); clockState.set(object,fields); }
  let wave=fields.get(channel);
  const time=Number.isFinite(visualTime) ? visualTime : 0;
  if(!wave) { wave={time,phase:0}; fields.set(channel,wave); }
  const seconds=clamp(time-wave.time,0,.12);
  wave.time=time;
  if(relativeRate>0) {
    const cycles=.48*Math.min(1.7,Math.sqrt(relativeRate));
    wave.phase=(wave.phase+cycles*seconds)%1;
  }
  return wave.phase;
}

// Forecast snapshots replace model objects, including unchanged physical
// pipes and vessels. Their presentation clock continues along the same line.
export function inheritFlowPhase(previous,next) {
  const state=previous && clockState.get(previous);
  if(state && previous!==next)clockState.set(next,state);
}

// Width is the actual mass fraction. Soft transitions and thermal shading are
// visual cues and never feed back into the inventory.
export function materialBands(stock, allowed) {
  if(!stock) return [];
  const bands=[];
  let mass=0;
  function include(material) {
    if(!(stock[material]>1e-12)) return;
    mass+=stock[material];
    bands.push({material,color:COLORS[material],phase:phaseOf(material),mass:stock[material],share:0});
  }
  if(allowed) for(const material of allowed) include(material);
  else for(let material=0;material<stock.length;material++) include(material);
  for(const band of bands) band.share=band.mass/mass;
  return bands.sort((a,b)=>densityOrder[a.phase]-densityOrder[b.phase] || a.material-b.material);
}

export function mixtureColor(bands) {
  if(!bands.length) return '#667b98';
  if(bands.length===1) return bands[0].color;
  let r=0,g=0,b=0;
  for(const band of bands) {
    const rgb=parseInt(band.color.slice(1),16);
    r+=((rgb>>16)&255)*band.share;g+=((rgb>>8)&255)*band.share;b+=(rgb&255)*band.share;
  }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

export function meshPath(points, step=4) {
  const mesh=[];
  let length=0;
  for(let i=1;i<points.length;i++) {
    const [x,y]=points[i-1],[endX,endY]=points[i],dx=endX-x,dy=endY-y;
    const span=Math.hypot(dx,dy);
    if(span<=0) continue;
    const count=Math.max(1,Math.ceil(span/step));
    for(let k=0;k<count;k++) mesh.push({x:x+dx*k/count,y:y+dy*k/count,d:length+span*k/count,nx:-dy/span,ny:dx/span});
    length+=span;
    if(i===points.length-1) mesh.push({x:endX,y:endY,d:length,nx:-dy/span,ny:dx/span});
  }
  return mesh;
}

// A connected longitudinal wave with a steep leading face and a longer tail.
// A single path stroke paints the whole wave, independent of plant tonnage.
const meshPaint=new WeakMap();
export function flowWave(ctx,mesh,phase,width,color,offset=0,wavelength=16) {
  if(mesh.length<2)return;
  let cached=meshPaint.get(mesh);
  if(!cached){cached={wavelengths:new Map()};meshPaint.set(mesh,cached);}
  ctx.strokeStyle=color;
  if(width===0&&offset===0&&typeof Path2D==='function'){
    if(!cached.line){
      const line=new Path2D();line.moveTo(mesh[0].x,mesh[0].y);
      for(let i=1;i<mesh.length;i++)line.lineTo(mesh[i].x,mesh[i].y);
      cached.line=line;
    }
    ctx.stroke(cached.line);return;
  }
  let samples=cached.wavelengths.get(wavelength);
  if(!samples){
    samples=new Float32Array(mesh.length*2);
    for(let i=0;i<mesh.length;i++){
      const theta=mesh[i].d*(2*Math.PI/wavelength);
      samples[i*2]=Math.sin(theta);samples[i*2+1]=Math.cos(theta);
    }
    cached.wavelengths.set(wavelength,samples);
  }
  // sin(θ−φ) and cos(θ−φ) share the same two phase terms at every
  // point along a bend. This also avoids recalculating a second harmonic.
  const sinPhi=Math.sin(phase*2*Math.PI),cosPhi=Math.cos(phase*2*Math.PI);
  ctx.beginPath();
  for(let i=0;i<mesh.length;i++){
    const p=mesh[i],s=samples[i*2],c=samples[i*2+1];
    const sin=s*cosPhi-c*sinPhi,cos=c*cosPhi+s*sinPhi;
    const deviation=offset+width*sin*(.72-.44*cos);
    const x=p.x+p.nx*deviation,y=p.y+p.ny*deviation;
    if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
  }
  ctx.stroke();
}

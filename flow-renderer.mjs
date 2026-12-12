import { M } from './scenario-data.mjs';
import { clamp,flowPhase,flowWave,materialBands,mixtureColor } from './flow-fields.mjs';
import { cutawayGeometry,drawOffHeight,line } from './cutaway-shell.mjs';
import { referenceChannels,streamColor } from './qualitative-animation.mjs';
import { thermalRange,pipeTemperature,temperatureColor } from './thermal.mjs';

export {drawCutawayStatic} from './cutaway-shell.mjs';
export {flowPhase,materialBands} from './flow-fields.mjs';
const zero=Object.freeze([]);
const sum=bands=>bands.reduce((total,b)=>total+b.mass,0);
const TAU=Math.PI*2;
const crestColors=new Map();

// Keep the crest identifiable by its material even on short, thin pipe runs.
// Only fixed palette swatches are cached. Live blends keep their own ink.
export function flowHighlight(color) {
  if(typeof color!=='string' || color[0]!=='#' || color.length!==7) return color;
  if(crestColors.has(color)) return crestColors.get(color);
  const rgb=Number.parseInt(color.slice(1),16);
  const channels=[rgb>>16,(rgb>>8)&255,rgb&255];
  const lift=Math.max(...channels)<128 ? .44 : .32;
  const hex=channels.map(channel=>Math.round(channel+(255-channel)*lift).toString(16).padStart(2,'0'));
  const result='#'+hex.join('');
  crestColors.set(color,result);
  return result;
}

function displayState(node,options) {
  if(node.process==='design') {
    const channels=options.teaching ? referenceChannels(node) : zero;
    const groups=(output)=>channels.map(v=>({phase:v.k==='gas'||v.k==='h2'?'gas':'liquid',
      color:streamColor(output ? v.k2 || v.k : v.k),material:undefined,mass:1,share:1/channels.length}));
    return {bands:groups(false),feed:groups(false),product:groups(true),level:.65,rate:options.offline ? 0 : 1};
  }
  const bands=materialBands(node.stock), total=sum(bands);
  const discharge=node.drumPhase==='unload' ? node.dischargeRate : node.rate;
  const rate=options.offline || node.online===false || !total ? 0 : Math.max(0,discharge || 0)/Math.max(node.nominalRate || 1,1e-12);
  const choose=(pairs)=>{
    if(!pairs?.length) return bands;
    const actual=materialBands(node.stock,pairs.map(([i])=>i));
    return actual;
  };
  return {bands,feed:choose(node.recipe?.inputs),product:choose(node.recipe?.outputs),
    level:node.capacity>0 ? clamp(total/node.capacity,0,1) : 0,rate};
}

function gradient(ctx,x,y,endX,endY,a,b) {
  const g=ctx.createLinearGradient(x,y,endX,endY);
  g.addColorStop(0,a);g.addColorStop(1,b);return g;
}
function stream(ctx,mesh,color,width,phase,detail) {
  if(!mesh?.length || width<=0) return;
  const alpha=ctx.globalAlpha;
  ctx.lineWidth=width;ctx.globalAlpha=alpha*.56;
  flowWave(ctx,mesh,0,0,color);
  if(detail>0) {
    ctx.globalAlpha=alpha*.94;ctx.lineWidth=Math.max(.56,width*.24);
    flowWave(ctx,mesh,phase,width*.22,color,0,12+width*1.6);
    if(detail>1 && width>3.5) {
      ctx.globalAlpha=alpha*.82;ctx.lineWidth=Math.max(.45,width*.11);
      flowWave(ctx,mesh,phase,width*.14,flowHighlight(color),width*.13,12+width*1.6);
    }
  }
  ctx.globalAlpha=alpha;
}
function heatLayer(ctx,box,temperature,direction) {
  const {inlet,outlet}=temperature;
  if(!Number.isFinite(inlet) && !Number.isFinite(outlet)) return;
  const [x,y,w,h]=box, horizontal=direction==='horizontal';
  const first=temperatureColor(inlet ?? outlet),last=temperatureColor(outlet ?? inlet);
  const g=horizontal ? gradient(ctx,x,y,x+w,y,first,last) :
    gradient(ctx,x,direction==='up'?y+h:y,x,direction==='up'?y:y+h,first,last);
  const alpha=ctx.globalAlpha;
  ctx.fillStyle='#0a1528';ctx.globalAlpha=alpha*.94;
  if(horizontal) ctx.fillRect(x,y+h-3.1,w,3.1);else ctx.fillRect(x+1,y,2.7,h);
  ctx.fillStyle=g;
  if(horizontal) ctx.fillRect(x,y+h-2.2,w,1.35);else ctx.fillRect(x+1.7,y,1.3,h);
  ctx.globalAlpha=alpha;
}
function liquidSurface(ctx,x,y,width,wave,amplitude,color) {
  ctx.beginPath();
  for(let i=0;i<=18;i++) {const p=i/18, dip=amplitude*Math.sin(TAU*(p*1.5-wave));
    if(i===0)ctx.moveTo(x,y+dip);else ctx.lineTo(x+p*width,y+dip);}
  ctx.strokeStyle=color;ctx.lineWidth=1;ctx.stroke();
}
function storeLayers(ctx,box,bands,level,wave,detail) {
  const [x,y,w,h]=box, height=level*h;
  let top=y+h-height;
  const alpha=ctx.globalAlpha;
  for(const band of bands) {
    const layer=height*band.share;
    ctx.fillStyle=band.color;ctx.globalAlpha=alpha*(band.phase==='gas'?.26:.56);ctx.fillRect(x,top,w,layer);
    top+=layer;
  }
  ctx.globalAlpha=alpha;
  if(height>0 && bands.length) liquidSurface(ctx,x,y+h-height,w,wave,detail>0?Math.min(1.2,height*.14):0,flowHighlight(bands[0].color));
}
function catalystFlow(c,g,state,wave,detail) {
  const [x,y,w,h]=g.box;
  const moving=state.rate>0;
  const a=mixtureColor(moving && state.feed.length ? state.feed : state.bands);
  const b=mixtureColor(moving && state.product.length ? state.product : state.bands);
  const ink=gradient(c,x,y+h*.16,x,y+h*.84,a,b), alpha=c.globalAlpha;
  c.globalAlpha=alpha*.15;c.fillStyle=ink;c.fillRect(x,y,w,h);c.globalAlpha=alpha;
  if(g.paths.columns){
    // Feed manifold, flow through the catalyst across the diameter, then
    // recombination in the lower collection plenum. All lanes share the
    // measured phase of this reactor and freeze together when flow stops.
    stream(c,g.paths.feed,a,3.0,wave,detail);
    for(const lane of g.paths.columns)stream(c,lane,ink,2.55,wave,detail);
    stream(c,g.paths.product,b,3.0,wave,detail);
  }else{
    stream(c,g.paths.feed,ink,4.7,wave,detail);stream(c,g.paths.product,ink,3.8,wave,detail);
  }
  if(detail>1) for(const [bands,height] of [[state.feed,.135],[state.product,.84]]) {
    let left=x+w*.09;
    for(const band of bands){const size=band.share*w*.82;c.fillStyle=band.color;c.fillRect(left,y+h*height,size,1.5);left+=size;}
  }
}
function towerFlow(c,g,state,wave,detail) {
  const [x,y,w,h]=g.box;
  const cuts=state.product.slice().sort((a,b)=>drawOffHeight(a.material)-drawOffHeight(b.material));
  const resident=state.bands[0], overhead=cuts[0] || resident, bottoms=cuts[cuts.length-1] || resident;
  const alpha=c.globalAlpha;
  c.globalAlpha=alpha*.12;c.fillStyle=gradient(c,x,y,x,y+h,overhead.color,bottoms.color);c.fillRect(x,y,w,h);c.globalAlpha=alpha;
  // Keep the central vapour column visible through the gaps between stages.
  stream(c,g.paths.up,overhead.color,3.8,wave,detail);
  for(const tray of g.paths.trays) {
    const near=cuts.reduce((nearest,cut)=>Math.abs(drawOffHeight(cut.material)-tray.height)<Math.abs(drawOffHeight(nearest.material)-tray.height) ? cut : nearest,overhead);
    stream(c,tray.film,near.color,1.85,wave,detail);
  }
  for(const band of cuts) {
    if(g.kind==='atmospheric' && band.material===M.naphtha) continue;
    const yy=y+h*drawOffHeight(band.material);
    line(c,x+w*.68,yy,x+w,yy,band.color,.8+band.share*2.7);
  }
}
function vacuumFlow(c,g,state,wave,detail) {
  const [x,y,w,h]=g.box, feed=mixtureColor(state.feed.length ? state.feed : state.bands);
  const vgo=state.product.find(b=>b.material===M.vgo) || state.product.find(b=>b.material===undefined);
  const residue=state.product.find(b=>b.material===M.vacuumResidue) || state.product.find(b=>b.material===undefined && b!==vgo);
  const alpha=c.globalAlpha;
  // The inlet and disengaging chamber are well below the two packed beds.
  c.fillStyle=feed;c.globalAlpha=alpha*.18;c.fillRect(x,y+h*.68,w,h*.16);c.globalAlpha=alpha;
  stream(c,g.paths.feed,feed,4.2,wave,detail);
  if(vgo) {
    stream(c,g.paths.up,vgo.color,3.35,wave,detail);
    stream(c,g.paths.vgo,vgo.color,2.1,wave,detail);
  }
  if(residue) {
    const depth=.047+.084*residue.share;
    c.globalAlpha=alpha*.56;c.fillStyle=residue.color;c.fillRect(x,y+h*(1-depth),w,h*depth);c.globalAlpha=alpha;
    stream(c,g.paths.residue,residue.color,2.6,wave,detail);
  }
}
function settlerFlow(c,g,state,wave,detail) {
  const [x,y,w,h]=g.box, alpha=c.globalAlpha;
  const lower=state.bands.filter(b=>b.phase==='water'||b.phase==='solid'||b.phase==='heavy');
  const upper=state.bands.filter(b=>!lower.includes(b));
  const share=lower.reduce((t,b)=>t+b.share,0);
  const split=y+h*(1-share);
  if(upper.length){c.fillStyle=upper[0].color;c.globalAlpha=alpha*.26;c.fillRect(x,y,w,split-y);}
  if(lower.length){c.fillStyle=lower[0].color;c.globalAlpha=alpha*.41;c.fillRect(x,split,w,y+h-split);}
  c.globalAlpha=alpha;
  if(upper.length)stream(c,g.paths.up,upper[0].color,4,wave,detail);
  if(lower.length)stream(c,g.paths.down,lower[0].color,3,wave,detail);
  if(lower.length && upper.length) liquidSurface(c,x,split,w,wave,detail>.5?1:0,flowHighlight(lower[0].color));
}
function cokerFlow(c,g,node,state,wave,detail) {
  const [x,y,w,h]=g.box, retained=node.stock?.[M.coke] || 0;
  const solids=state.bands.filter(b=>b.material===M.coke);
  if(node.drumPhase==='unload'){
    const tip=y+h*.58;
    line(c,x+w*.5,y,x+w*.5,tip,'#8197a5',1.25);
    line(c,x+w*.45,tip+1.5,x+w*.5,tip-.6,'#c5dbe0',1.15);
    line(c,x+w*.5,tip-.6,x+w*.55,tip+1.5,'#c5dbe0',1.15);
  }
  if(retained>0) storeLayers(c,g.box,solids.map(b=>({...b,share:1})),clamp(retained/node.capacity,0,1),wave,0);
  const vapour=state.product.find(b=>b.phase==='gas'), heavy=state.bands.find(b=>b.phase==='heavy'||b.phase==='solid');
  if(vapour && node.drumPhase!=='unload') stream(c,g.paths.up,vapour.color,3.8,wave,detail);
  if(heavy)stream(c,g.paths.down,heavy.color,4.6,wave,detail);
  if(!vapour && !heavy)stream(c,g.paths.up,mixtureColor(state.bands),4,wave,detail);
}
export function drawCutawayOverlay(ctx,node,visualTime=0,detail=2,options={}) {
  if(node.offsiteId) return 0;
  const state=displayState(node,options), wave=flowPhase(node,visualTime,state.rate);
  if(!state.bands.length) return 0;
  const g=cutawayGeometry(node), f=g.f, [x,y,w,h]=g.box;
  ctx.save();ctx.clip(g.shape);ctx.lineJoin='round';ctx.lineCap='round';
  if(options.offline) ctx.globalAlpha*=.79;
  const thermal=thermalRange(node);
  if(f==='tank'||f==='sphere'||f==='silo') {
    storeLayers(ctx,g.box,state.bands,state.level,wave,detail);
    // The heat overlay stays inside the stored material.
    ctx.beginPath();ctx.rect(x,y+h*(1-state.level),w,h*state.level);ctx.clip();
  } else if(f==='bed') catalystFlow(ctx,g,state,wave,detail);
  else if(f==='tower') towerFlow(ctx,g,state,wave,detail);
  else if(f==='vacuum') vacuumFlow(ctx,g,state,wave,detail);
  else if(f==='settler') settlerFlow(ctx,g,state,wave,detail);
  else if(f==='coker') cokerFlow(ctx,g,node,state,wave,detail);
  else stream(ctx,g.paths.main,mixtureColor(state.bands),f==='coil'||f==='firebox'||f==='rail'?3.45:5.7,wave,detail);
  heatLayer(ctx,g.box,thermal,f==='tower'||f==='vacuum'||f==='coker'?'up':f==='bed'?'down':'horizontal');
  ctx.restore();return 1;
}

export function pipeSectionState(edge,index,visualTime,offline=false) {
  const bands=materialBands(edge.cells?.[index],edge.materials);
  const capacity=edge.cellCapacity || 1, total=sum(bands);
  const rate=offline || !total || edge.gateClosed ? 0 : (edge.travelRate?.[index] || 0)*(edge.transit || edge.cells.length)/edge.cells.length;
  return {bands,mass:total,fill:clamp(total/capacity,0,1),phase:flowPhase(edge,visualTime,rate,index),
    temperature:total ? pipeTemperature(edge,index) : null};
}
function channelWave(ctx,from,to,globalStart,center,amplitude,wavelength,phase) {
  const n=Math.max(1,Math.ceil((to-from)*5/wavelength)),step=(to-from)/n;
  const omega=TAU/wavelength;let previousY=0,previousSlope=0;
  ctx.beginPath();
  for(let i=0;i<=n;i++) {
    const x=i===n ? to : from+step*i, angle=TAU*((globalStart+x)/wavelength-phase);
    const y=center+amplitude*(.78*Math.sin(angle)-.22*Math.sin(2*angle));
    const slope=amplitude*omega*(.78*Math.cos(angle)-.44*Math.cos(2*angle));
    if(i===0)ctx.moveTo(x,y);
    else ctx.bezierCurveTo(x-2*step/3,previousY+previousSlope*step/3,x-step/3,y-slope*step/3,x,y);
    previousY=y;previousSlope=slope;
  }
  ctx.stroke();
}
// All bands span a complete occupied finite volume. Composition, depth and
// fill use its actual inventory; each crossing or parallel line remains separate.
export function drawPipeFlow(ctx,route,edge,visualTime=0,detail=2,radius=1.8,options={}) {
  if(!route.length || !route.spans.length || !edge.cells?.length) return 0;
  const half=options.halfWidth ?? radius, cellLength=route.length/edge.cells.length;
  const states=edge.cells.map((_,i)=>pipeSectionState(edge,i,visualTime,options.offline));
  let visible=0;
  ctx.save();ctx.lineJoin='round';ctx.lineCap='butt';const alpha=ctx.globalAlpha;
  for(let j=0;j<states.length;j++) {
    const state=states[j];if(state.mass<=0) continue;
    visible++;
    for(const span of route.spans) {
      const base=span.end-span.length;
      const a=Math.max(0,j*cellLength-base), b=Math.min(span.length,(j+1)*cellLength-base);
      if(b<=a) continue;
      ctx.save();ctx.transform(span.ux,span.uy,-span.uy,span.ux,span.x,span.y);
      const solid=edge.kind==='solid';
      const top=solid ? half*(1-Math.max(.15,state.fill)*1.5) : -half;
      const depth=half-top;
      let y=top;
      for(const band of state.bands) {
        const height=depth*band.share;
        ctx.globalAlpha=alpha*((band.phase==='gas'?.40:.70)+.14*Math.sqrt(state.fill));
        ctx.fillStyle=band.color;ctx.fillRect(a,y,b-a,height);
        if(detail>0 && height>.85) {
          ctx.save();ctx.beginPath();ctx.rect(a,y,b-a,height);ctx.clip();
          ctx.globalAlpha=alpha*(band.phase==='gas'?.88:.85);ctx.strokeStyle=flowHighlight(band.color);
          ctx.lineWidth=Math.max(.65,Math.min(1.7,height*.11));
          const period=clamp(half*2.9,12,52);
          channelWave(ctx,a,b,base,y+height*.48,Math.min(height*.21,4.2),period,state.phase);
          if(detail>1 && height>7) {
            ctx.globalAlpha=alpha*.45;ctx.strokeStyle='#152940';ctx.lineWidth=Math.min(1.6,height*.13);
            channelWave(ctx,a,b,base,y+height*.76,Math.min(height*.12,3),period,state.phase+.15);
          }
          ctx.restore();
        }
        y+=height;
      }
      if(Number.isFinite(state.temperature)) {
        const prev=states[j-1]?.temperature ?? state.temperature, next=states[j+1]?.temperature ?? state.temperature;
        const g=gradient(ctx,j*cellLength-base,0,(j+1)*cellLength-base,0,
          temperatureColor((prev+state.temperature)/2),temperatureColor((next+state.temperature)/2));
        // The narrow temperature rail has its own dark separator. The body
        // of the pipe remains available for composition and phase.
        const rail=Math.min(depth*.21,1.8),railBottom=options.thermalRailY ?? half;
        const backing=Math.min(depth,rail*1.75);
        ctx.globalAlpha=alpha*.94;ctx.fillStyle='#0a1528';ctx.fillRect(a,railBottom-backing,b-a,backing);
        ctx.fillStyle=g;ctx.fillRect(a,railBottom-rail,b-a,rail);
      }
      ctx.restore();
    }
  }
  ctx.restore();return visible;
}

import { COLORS, TYPES } from './engine.mjs';
import { drawEquipment, SIGHT_GLASS } from './sprites.mjs';
import { GROUP_TYPES } from './plant.mjs';
import { designGroupSpec } from './blueprint.mjs';
import { drawReferenceStream, drawReferenceApparatus, streamColor } from './qualitative-animation.mjs';

const WIDTH = 124;
const HEIGHT = 120;
const LEFT = -62;
const TOP = -95;
const GRID = 25;
const MIN_SCALE = 0.04;
const MAX_SCALE = 4;
const PIPE_INK = { design: '#718790', gas: '#76beab', liquid: '#b69663', all: '#7897a4' };

const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const sum = stock => stock.reduce((total, x) => total + x, 0);

// Weighted quantiles represent the mixture without allocating particle objects.
function materialAt(stock, quantile, total) {
  let target = total * quantile;
  for (let i = 0; i < stock.length; i++) {
    target -= stock[i];
    if (target <= 0 && stock[i] > 0) return COLORS[i];
  }
  return COLORS[stock.length - 1];
}

function makeSprite(type,density) {
  const tile = document.createElement('canvas');
  tile.width = WIDTH * density;
  tile.height = HEIGHT * density;
  const ctx = tile.getContext('2d');
  ctx.scale(density,density);
  ctx.translate(-LEFT, -TOP);
  drawEquipment(ctx, type);
  return tile;
}

// If a pipe crosses another apparatus or installation, take a short orthogonal
// detour through a service aisle. Routes are cached until the layout changes.
function crossesBox(p, q, box) {
  let lo=0, hi=1;
  for (let d=0;d<2;d++) {
    const delta=q[d]-p[d], start=box[d], end=box[d+2];
    if (!delta) {
      if (p[d]<=start || p[d]>=end) return false;
    } else {
      const t0=(start-p[d])/delta, t1=(end-p[d])/delta;
      lo=Math.max(lo,Math.min(t0,t1)); hi=Math.min(hi,Math.max(t0,t1));
      if (lo>=hi) return false;
    }
  }
  return true;
}

function routeCost(points,boxes) {
  let cost=points.length*2;
  for(let i=1;i<points.length;i++) {
    const p=points[i-1],q=points[i];
    cost+=Math.hypot(q[0]-p[0],q[1]-p[1]);
    for (const box of boxes) if (crossesBox(p,q,box)) cost+=1e6;
  }
  return cost;
}

function avoidEquipment(points,a,b,world,edge) {
  const boxes=[];
  const outside=a.groupId!==b.groupId;
  const left=Math.min(a.x,b.x)-200,top=Math.min(a.y,b.y)-200;
  const right=Math.max(a.x,b.x)+200,bottom=Math.max(a.y,b.y)+200;
  function obstacle(x0,y0,x1,y1) {
    if (x1>=left && y1>=top && x0<=right && y0<=bottom) boxes.push([x0,y0,x1,y1]);
  }
  for(const g of world.groups) if (outside && g.id!==a.groupId && g.id!==b.groupId)
    obstacle(g.x-g.width/2-5,g.y-g.height/2-5,g.x+g.width/2+5,g.y+g.height/2+5);
  for(const n of world.nodes) if(n!==a && n!==b && (n.groupId===a.groupId || n.groupId===b.groupId)) {
    const port=isPort(n);
    obstacle(n.x-(port?16:51),n.y-(port?18:82),n.x+(port?16:51),n.y+(port?14:27));
  }
  let best=points, score=routeCost(points,boxes);
  if(score<1e6) return points;
  const start=points[0], end=points[points.length-1];
  // A fixed small offset separates neighboring long-distance pipes in a shared aisle.
  let hash=0; for(const c of String(edge.id)) hash=(hash*31+c.charCodeAt(0))|0;
  const margin=9+(Math.abs(hash)%5)*4;
  const xs=new Set([(start[0]+end[0])/2]),ys=new Set([(start[1]+end[1])/2]);
  for(const box of boxes) {
    xs.add(box[0]-margin);xs.add(box[2]+margin);ys.add(box[1]-margin);ys.add(box[3]+margin);
  }
  function consider(candidate) {
    const value=routeCost(candidate,boxes);
    if(value<score) {score=value;best=candidate;}
  }
  for(const x of xs) consider([start,[x,start[1]],[x,end[1]],end]);
  for(const y of ys) consider([start,[start[0],y],[end[0],y],end]);
  if(best===points) return best;
  const rounded=[best[0]];
  for(let i=1;i<best.length-1;i++) {
    const [x,y]=best[i],p=best[i-1],q=best[i+1];
    const d0=Math.hypot(p[0]-x,p[1]-y),d1=Math.hypot(q[0]-x,q[1]-y);
    if(!d0 || !d1) continue;
    const r=Math.min(12,d0/2,d1/2);
    rounded.push([x+(p[0]-x)*r/d0,y+(p[1]-y)*r/d0],[x+(q[0]-x)*r/d1,y+(q[1]-y)*r/d1]);
  }
  rounded.push(best[best.length-1]);
  return rounded;
}

// The same centerline determines pipe drawing, packet positions and picking.
function pipeRoute(a, b, lane, world, edge) {
  const y0=a.y+lane, y1=b.y+lane;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dirX = Math.sign(dx) || 1;
  const dirY = Math.sign(dy) || 1;
  let points;
  if (Math.abs(dx) >= 92) {
    const x0 = a.x + dirX * 33, x1 = b.x - dirX * 33;
    const run = Math.abs(x1 - x0);
    const bevel = Math.min(20, run * .21, Math.abs(dy) * .5);
    const mid = (x0 + x1) / 2 + lane;
    points = [[x0,y0], [mid-bevel*dirX,y0], [mid,y0+dirY*bevel],
      [mid,y1-dirY*bevel], [mid+dirX*bevel,y1], [x1,y1]];
  } else {
    // Nearby vertical stacks use a service aisle beside both foundations.
    const side = Math.max(a.x,b.x) + 71 + lane, turn = Math.min(13,Math.abs(dy)/2);
    points = [[a.x+33,y0], [side-turn,y0], [side,y0+dirY*turn],
      [side,y1-dirY*turn], [side-turn,y1], [b.x+33,y1]];
  }
  // Schematic ports have small sockets at the center; extend their pipe into the glyph.
  if(isPort(a)) points.unshift([a.x,a.y-6]);
  if(isPort(b)) points.push([b.x,b.y-6]);
  if (world.groups?.length) points=avoidEquipment(points,a,b,world,edge);
  const spans = [];
  let length = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const path = new Path2D();
  for (let i = 0; i < points.length; i++) {
    const [x,y] = points[i];
    minX = Math.min(minX,x); maxX = Math.max(maxX,x);
    minY = Math.min(minY,y); maxY = Math.max(maxY,y);
    if (i === 0) { path.moveTo(x,y); continue; }
    const [px,py] = points[i-1];
    const distance = Math.hypot(x-px,y-py);
    if (!distance) continue;
    path.lineTo(x,y);
    spans.push({x:px,y:py,ux:(x-px)/distance,uy:(y-py)/distance,length:distance,end:length+distance});
    length += distance;
  }
  return {aX:a.x,aY:a.y,bX:b.x,bY:b.y,lane,path,spans,length,minX,maxX,minY,maxY};
}

function nearPipe(route,x,y,margin) {
  if (x < route.minX-margin || x > route.maxX+margin ||
      y < route.minY-margin || y > route.maxY+margin) return false;
  return route.spans.some(span => {
    const t = clamp((x-span.x)*span.ux + (y-span.y)*span.uy,0,span.length);
    return Math.hypot(x-span.x-t*span.ux,y-span.y-t*span.uy) <= margin;
  });
}

function drawPipe(ctx,route,edge,active) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = active ? '#d9af66' : '#0a1216';
  ctx.lineWidth = active ? 9 : 8;
  ctx.stroke(route.path);
  ctx.strokeStyle = active ? '#e2c784' : PIPE_INK[edge.kind] || PIPE_INK.all;
  ctx.lineWidth = 5;
  ctx.stroke(route.path);
  ctx.strokeStyle = '#283b40';
  ctx.lineWidth = 2.4;
  ctx.stroke(route.path);
  // Flanges and flow chevrons keep the direction legible when paused or empty.
  for (const span of route.spans) {
    if (span.length < 24) continue;
    const x = span.x + span.ux * span.length / 2, y = span.y + span.uy * span.length / 2;
    ctx.save();
    ctx.translate(x,y);
    ctx.transform(span.ux,span.uy,-span.uy,span.ux,0,0);
    ctx.fillStyle = '#586e73';
    ctx.fillRect(-6,-4,2,8);
    ctx.strokeStyle = '#b8c2bd';
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-1,-2); ctx.lineTo(2,0); ctx.lineTo(-1,2); ctx.stroke();
    ctx.restore();
  }
}

function flowPoints(ctx,route,edge,subtick,allowance,radius=1.9) {
  if (!edge.cells || !route.length) return 0;
  const perCell = Math.floor(Math.min(allowance, 12) / edge.cells.length);
  if (!perCell) return 0;
  let drawn = 0, spanIndex = 0;
  for (let j = 0; j < edge.cells.length; j++) {
    const cell = edge.cells[j], amount = sum(cell);
    if (amount <= 1e-10) continue;
    const n = Math.min(perCell, Math.ceil(amount * 10));
    for (let i = 0; i < n; i++) {
      const travel = Math.max(0,edge.travel[j] - edge.travelRate[j]*(1-subtick));
      const phase = (travel*n)%1;
      const t = (j+(i+phase)/n)/edge.cells.length*route.length;
      while (spanIndex < route.spans.length-1 && t > route.spans[spanIndex].end) spanIndex++;
      const span = route.spans[spanIndex];
      const d = t - span.end + span.length;
      ctx.fillStyle = materialAt(cell,(i+.5)/n,amount);
      ctx.beginPath();
      ctx.arc(span.x+d*span.ux,span.y+d*span.uy,radius,0,Math.PI*2);
      ctx.fill();
      drawn++;
    }
  }
  return drawn;
}

// The narrow sight-glass on each unit shows packets sampled from its inventory.
const isPort = n => n.equipmentType==='inlet' || n.equipmentType==='outlet';
function showStock(ctx,node,stock,subtick,allowance,radius) {
  const shape=node.equipmentType || node.type;
  if (!stock || !Number.isFinite(node.travelRate)) return 0;
  const mass = sum(stock);
  if (mass <= 1e-10 || !allowance) return 0;
  const [x0,y0,x1,y1] = SIGHT_GLASS[shape] || [-12,-12,10,-16];
  const n = Math.min(allowance,4,Math.ceil(mass*5));
  ctx.beginPath();
  ctx.moveTo(x0,y0); ctx.lineTo(x1,y1);
  ctx.strokeStyle = '#1c3539'; ctx.lineWidth = 3.8; ctx.stroke();
  for (let i=0;i<n;i++) {
    const travel = Math.max(0,node.travel-node.travelRate*(1-subtick));
    const t = (i+(travel*.35*n%1))/n;
    ctx.fillStyle = materialAt(stock,(i+.5)/n,mass);
    ctx.beginPath(); ctx.arc(x0+(x1-x0)*t,y0+(y1-y0)*t,radius,0,Math.PI*2); ctx.fill();
  }
  return n;
}

function brackets(ctx) {
  ctx.strokeStyle = '#eed096';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (const x of [-55,55]) for (const y of [-84,17]) {
    const inward = x < 0 ? 1 : -1;
    ctx.moveTo(x+7*inward,y); ctx.lineTo(x,y); ctx.lineTo(x,y+(y<0?7:-7));
  }
  ctx.stroke();
}

export function createScene(canvas,world,handlers={}) {
  const ctx = canvas.getContext('2d',{alpha:false});
  const sprites = new Map(), routes = new WeakMap(), byId = new Map();
  const lanes = new WeakMap(), outputSamples = new Map(), inputSamples = new Map();
  let lastEdges = [], previousGroups=[], fitScale = 1, placement = null;
  let width = 0, height = 0, ratio = 1;
  let cx=0, cy=0, scale=1, autoFit=true, mode='select', selected=null;
  let hover=null, lastPointer=null, press=null, pinch=null, focusId=null;
  const pointers = new Map();
  const screenToWorld = (x,y) => ({x:cx+(x-width/2)/scale,y:cy+(y-height/2)/scale});

  function updateSize() {
    const box=canvas.getBoundingClientRect();
    const dpr=clamp(window.devicePixelRatio || 1,1,2);
    if (box.width===width && box.height===height && dpr===ratio) return;
    width=box.width; height=box.height; ratio=dpr;
    canvas.width=Math.max(1,Math.round(width*ratio));
    canvas.height=Math.max(1,Math.round(height*ratio));
    if (autoFit) frameAll(focusId);
  }

  function frameAll(id=null) {
    const group=(world.groups || []).find(g=>g.id===id);
    const node=world.nodes.find(n=>n.id===id);
    const edge=world.edges.find(e=>e.id===id);
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    function include(left,top,right,bottom) {
      x0=Math.min(x0,left); y0=Math.min(y0,top);
      x1=Math.max(x1,right); y1=Math.max(y1,bottom);
    }
    if (!node && !edge) for (const g of world.groups || []) {
      if (!id || g===group) include(g.x-g.width/2,g.y-g.height/2,g.x+g.width/2,g.y+g.height/2);
    }
    for (const n of world.nodes) {
      if (!id || n===node || n.groupId===id || n.id===edge?.from || n.id===edge?.to) {
        include(n.x-70,n.y-89,n.x+70,n.y+50);
      }
    }
    if (!Number.isFinite(x0)) {
      if (id!==null) return false;
      include(-180,-160,180,160);
    }
    cx=(x0+x1)/2; cy=(y0+y1)/2;
    scale=Math.min(Math.max(1,width-28)/(x1-x0),Math.max(1,height-64)/(y1-y0),node?1.85:1.55);
    if (!id) fitScale=scale;
    handlers.onZoom?.(scale);
    return true;
  }

  function focus(id=null) {
    updateSize();
    if (frameAll(id)) {focusId=id;autoFit=true;return true;}
    return false;
  }

  function zoom(factor,x=width/2,y=height/2) {
    const anchor=screenToWorld(x,y);
    scale=clamp(scale*factor,Math.min(fitScale,MIN_SCALE),MAX_SCALE);
    cx=anchor.x-(x-width/2)/scale;
    cy=anchor.y-(y-height/2)/scale;
    autoFit=false;
    handlers.onZoom?.(scale);
  }

  function updateLanes() {
    const groups=world.groups || [];
    if (lastEdges.length===world.edges.length && lastEdges.every((e,i)=>e===world.edges[i]) &&
        groups.length===previousGroups.length && groups.every((g,i)=>g===previousGroups[i])) return;
    previousGroups=groups.slice();
    for(const edge of world.edges) routes.delete(edge);
    lastEdges = world.edges.slice();
    const pairs = new Map();
    for (const edge of lastEdges) {
      // Both directions use the same physical corridor.
      const key = [edge.from,edge.to].sort().join('/');
      if (!pairs.has(key)) pairs.set(key,[]);
      pairs.get(key).push(edge);
    }
    for (const group of pairs.values()) {
      group.forEach((edge,i)=>lanes.set(edge,(i-(group.length-1)/2)*10));
    }
  }

  function routeFor(edge) {
    const a=byId.get(edge.from), b=byId.get(edge.to);
    if (!a || !b) return null;
    let route=routes.get(edge);
    const lane = lanes.get(edge) || 0;
    if (!route || route.lane!==lane || route.aX!==a.x || route.aY!==a.y || route.bX!==b.x || route.bY!==b.y) {
      route=pipeRoute(a,b,lane,world,edge); routes.set(edge,route);
    }
    return route;
  }

  function pick(p) {
    for (let i=world.nodes.length-1;i>=0;i--) {
      const n=world.nodes[i];
      if (isPort(n)) {
        if (Math.abs(p.x-n.x)<30 && p.y>n.y-16 && p.y<n.y+38) return {node:n.id};
        continue;
      }
      if (Math.abs(p.x-n.x)<=51 && p.y>=n.y-82 && p.y<=n.y+36) return {node:n.id};
    }
    for (const edge of world.edges) {
      const route=routeFor(edge);
      if (route && nearPipe(route,p.x,p.y,Math.max(4,6/scale))) return {edge:edge.id};
    }
    if(mode==='select' || mode==='delete') {
      const group=(world.groups || []).find(g=>Math.abs(p.x-g.x)<=g.width/2 && Math.abs(p.y-g.y)<=g.height/2);
      if(group) return {group:group.id};
    }
    return {};
  }

  function grid() {
    ctx.fillStyle='#111c23'; ctx.fillRect(0,0,width,height);
    let pitch=GRID*scale;
    while (pitch<13) pitch*=2;
    const ox=width/2-cx*scale, oy=height/2-cy*scale;
    function lines(spacing,color) {
      ctx.strokeStyle=color; ctx.lineWidth=1; ctx.beginPath();
      let x=Math.floor(ox%spacing)+.5, y=Math.floor(oy%spacing)+.5;
      for (;x<=width;x+=spacing) {ctx.moveTo(x,0);ctx.lineTo(x,height);}
      for (;y<=height;y+=spacing) {ctx.moveTo(0,y);ctx.lineTo(width,y);}
      ctx.stroke();
    }
    lines(pitch,'#1a2830'); lines(pitch*4,'#23343c');
    ctx.strokeStyle='#40515a'; ctx.beginPath();
    for(let x=ox%(pitch*4);x<width;x+=pitch*4) for(let y=oy%(pitch*4);y<height;y+=pitch*4) {
      ctx.moveTo(x-2,y);ctx.lineTo(x+2,y);ctx.moveTo(x,y-2);ctx.lineTo(x,y+2);
    }
    ctx.stroke();
  }

  const palette = {
    source: ['#19292c','#45675e','#a6c4a4'],
    column: ['#172932','#46636f','#a5c7d2'],
    cracker:['#292827','#71624b','#e2c68d'],
    tank:   ['#1b2b2b','#506c65','#a7c7b9'],
    market: ['#272a28','#6b6957','#d6c6a5'],
    design: ['#232631','#625d73','#c7b9d1']
  };
  function drawLot(g) {
    const colors=palette[g.type] || palette.design;
    const left=g.x-g.width/2, top=g.y-g.height/2;
    const active=g.id===selected || g.id===hover?.group;
    ctx.fillStyle=colors[0]; ctx.strokeStyle=active?'#ceab72':colors[1];
    ctx.lineWidth=(active?1.8:1)/scale;
    const cut=Math.min(g.width/12,g.height/12,13);
    const right=left+g.width, bottom=top+g.height;
    ctx.beginPath();
    ctx.moveTo(left+cut,top);ctx.lineTo(right,top);ctx.lineTo(right,bottom-cut);
    ctx.lineTo(right-cut,bottom);ctx.lineTo(left,bottom);ctx.lineTo(left,top+cut);
    ctx.closePath();ctx.fill();ctx.stroke();
    if(scale>.34) {
      ctx.strokeStyle=colors[1];ctx.globalAlpha=.25;
      ctx.lineWidth=.8/scale;ctx.setLineDash([6,9]);
      ctx.strokeRect(left+7,top+7,g.width-14,g.height-14);
      ctx.setLineDash([]);ctx.globalAlpha=1;
    }
  }

  function drawLotName(g) {
    const colors=palette[g.type] || palette.design;
    const w=g.width*scale;
    if(w<30) return;
    const size=clamp(w/16,9,13), left=g.x-g.width/2, top=g.y-g.height/2;
    ctx.save();ctx.translate(left,top);ctx.scale(1/scale,1/scale);
    let title=g.label || g.type;
    const available=Math.max(12,w-17);
    ctx.font='600 '+size+'px Inter, system-ui, sans-serif';
    if(ctx.measureText(title).width>available) {
      const shortened={source:'Приём',column:'Атмосферная перегонка',cracker:'Висбрекинг',tank:'Товарный парк',market:'Отгрузка'};
      title=g.shortLabel || shortened[g.type] || title;
    }
    while(title.length>2 && ctx.measureText(title).width>available) title=title.slice(0,-2)+'…';
    const tx=clamp(w*.03,4,10), tw=ctx.measureText(title).width+8;
    ctx.fillStyle=colors[0];ctx.fillRect(tx,1,tw+4,size+9);
    ctx.fillStyle=colors[1];ctx.fillRect(tx,4,2,size);
    ctx.textAlign='left';ctx.textBaseline='top';
    ctx.fillStyle=colors[2];ctx.fillText(title,tx+6,3);
    ctx.restore();
  }

  function tile(type) {
    const physicalScale=scale*ratio;
    const density=physicalScale<.6 ? .5 : physicalScale<1.2 ? 1 : physicalScale<2.2 ? 2 : 3;
    const key=type+':'+density;
    if (!sprites.has(key)) sprites.set(key,makeSprite(type,density));
    return sprites.get(key);
  }

  function draw(interpolationSeconds=world.remainder ?? 0) {
    updateSize();
    if (!width || !height) return;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    grid();
    ctx.translate(width/2,height/2); ctx.scale(scale,scale); ctx.translate(-cx,-cy);
    const x0=cx-width/(2*scale), x1=2*cx-x0, y0=cy-height/(2*scale), y1=2*cy-y0;
    const subtick=clamp(Number.isFinite(interpolationSeconds)?interpolationSeconds:0,0,1);
    const far=scale<.3, grouped=Boolean(world.groups?.length);
    const visibleGroups=(world.groups || []).filter(g=>g.x+g.width/2>=x0 && g.x-g.width/2<=x1 && g.y+g.height/2>=y0 && g.y-g.height/2<=y1);
    for (const g of visibleGroups) drawLot(g);
    const animatedDesigns=new Set(visibleGroups.filter(g=>g.showProcess && !far).map(g=>g.id));
    const processTime=world.time+subtick;
    let referenceBudget=180;
    updateLanes();
    inputSamples.clear(); outputSamples.clear();
    if (byId.size!==world.nodes.length) byId.clear();
    for (const n of world.nodes) byId.set(n.id,n);

    // Independent of world mass. Each visible pipe and unit has a small local quota.
    let pipeBudget=far?96:440, unitBudget=200;
    for (const edge of world.edges) {
      const r=routeFor(edge);
      if (!r || r.minX>x1+8 || r.maxX<x0-8 || r.minY>y1+8 || r.maxY<y0-8) continue;
      const active=edge.id===selected || edge.id===hover?.edge;
      if (far || edge.schematic || edge.kind==='design') {
        if (edge.schematic) ctx.setLineDash([6/scale,3/scale]);
        ctx.strokeStyle=active?'#e4be80':edge.schematic?streamColor(edge.streamType):PIPE_INK[edge.kind] || PIPE_INK.all;
        ctx.lineWidth=Math.max(2,(edge.groupId ? .85 : 1.4)/scale);
        ctx.stroke(r.path);
        if (edge.schematic) {
          ctx.setLineDash([]);
          if (referenceBudget && animatedDesigns.has(edge.groupId))
            referenceBudget-=drawReferenceStream(ctx,r,edge,processTime,referenceBudget);
        } else if (pipeBudget>=4 && !edge.groupId && scale>.1 && r.length*scale>24) {
          pipeBudget-=flowPoints(ctx,r,edge,subtick,4,1.25/scale);
        }
        continue;
      }
      drawPipe(ctx,r,edge,active);
      if (sum(edge.cells[0])>1e-10) outputSamples.set(edge.from,edge.cells[0]);
      const last=edge.cells[edge.cells.length-1];
      if (sum(last)>1e-10) inputSamples.set(edge.to,last);
      if (scale>.27 && pipeBudget) pipeBudget-=flowPoints(ctx,r,edge,subtick,pipeBudget,Math.max(1.9,1.2/scale));
    }

    for (const n of world.nodes) {
      if (n.x-65>x1 || n.x+65<x0 || n.y-95>y1 || n.y+55<y0) continue;
      ctx.save();ctx.translate(n.x,n.y);
      if (far && (!grouped || scale<.07)) {
        ctx.fillStyle=n.type==='source'?'#bc8b5a':n.type==='market'?'#d8b576':'#9cb9b3';
        ctx.fillRect(-18,-16,36,22);
      } else {
        ctx.drawImage(tile(n.equipmentType || n.type),LEFT,TOP,WIDTH,HEIGHT);
        if (referenceBudget && animatedDesigns.has(n.groupId))
          referenceBudget-=drawReferenceApparatus(ctx,n,processTime,referenceBudget);
        if (unitBudget && !far && n.stock && !n.schematic) {
          let sample=n.stock;
          if (sum(sample)<1e-10 && n.rate>0)
            sample=outputSamples.get(n.id) || inputSamples.get(n.id);
          unitBudget-=showStock(ctx,n,sample,subtick,unitBudget,Math.max(1.6,1/scale));
        }
      }
      if (selected===n.id || hover?.node===n.id) brackets(ctx);
      if (scale>(grouped ? .48 : .35) || ((selected===n.id || hover?.node===n.id) && scale>.2)) {
        const labelScale=clamp(1.05/scale,.78,1.45);
        ctx.translate(0,22);ctx.scale(labelScale,labelScale);
        ctx.textAlign='center';ctx.textBaseline='top';
        ctx.font='600 10px "IBM Plex Mono", ui-monospace, monospace';
        ctx.strokeStyle='#111c23';ctx.lineWidth=3;
        const id=String(n.id);
        ctx.strokeText(id,0,0);ctx.fillStyle=selected===n.id?'#ffd18a':'#a7c7c7';ctx.fillText(id,0,0);
        ctx.font='500 12px "Inter", system-ui, sans-serif';
        const label=n.label || TYPES[n.type]?.label || n.type;
        if(scale>.72 || selected===n.id || hover?.node===n.id) {
          const words=label.split(' '), maxWidth=137/labelScale;
          const rows=[''];
          for (const word of words) {
            const row=rows.length-1, joined=rows[row] ? rows[row]+' '+word : word;
            if(row===0 && rows[row] && ctx.measureText(joined).width>maxWidth) rows.push(word);
            else rows[row]=joined;
          }
          ctx.fillStyle='#d3dedd';
          for (const [i,row] of rows.entries()) {
            ctx.strokeText(row,0,12+i*12,maxWidth);ctx.fillText(row,0,12+i*12,maxWidth);
          }
        }
      }
      ctx.restore();
    }

    for (const g of visibleGroups) drawLotName(g);

    if (placement && lastPointer && !press) {
      const p=screenToWorld(lastPointer.x,lastPointer.y);
      const overlaps=(world.groups || []).some(g =>
        Math.abs(g.x-p.x)*2 < g.width+placement.width &&
        Math.abs(g.y-p.y)*2 < g.height+placement.height);
      const tint=overlaps?'#cd8c7d':'#a3c8ac';
      ctx.save();ctx.translate(p.x,p.y);
      ctx.strokeStyle=tint;ctx.fillStyle=tint;ctx.lineWidth=1.5/scale;
      ctx.globalAlpha=.09;ctx.fillRect(-placement.width/2,-placement.height/2,placement.width,placement.height);
      ctx.globalAlpha=.95;ctx.setLineDash([6/scale,4/scale]);
      ctx.strokeRect(-placement.width/2,-placement.height/2,placement.width,placement.height);
      ctx.setLineDash([]);ctx.globalAlpha=.62;
      for(const unit of placement.nodes || placement.units)
        ctx.drawImage(tile(unit.equipmentType),unit.x+LEFT,unit.y+TOP,WIDTH,HEIGHT);
      ctx.restore();
    }
  }

  function mousePoint(event) {
    const rect=canvas.getBoundingClientRect();
    return {x:event.clientX-rect.left,y:event.clientY-rect.top};
  }
  function pinchStart() {
    const [a,b]=pointers.values();
    const x=(a.x+b.x)/2, y=(a.y+b.y)/2;
    pinch={anchor:screenToWorld(x,y), dist:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)), scale};
    press=null;
  }
  canvas.style.touchAction='none';
  canvas.addEventListener('pointerdown',e=>{
    if (e.button!==0 && e.button!==1 && e.button!==2) return;
    const p=mousePoint(e);
    pointers.set(e.pointerId,p);
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size===2) {pinchStart(); return;}
    press={p,cx,cy,drag:false,button:e.button};
  });
  canvas.addEventListener('pointermove',e=>{
    const p=mousePoint(e);lastPointer=p;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId,p);
    if (pinch && pointers.size>=2) {
      const [a,b]=pointers.values();
      scale=clamp(pinch.scale*Math.hypot(b.x-a.x,b.y-a.y)/pinch.dist,Math.min(fitScale,MIN_SCALE),MAX_SCALE);
      cx=pinch.anchor.x-((a.x+b.x)/2-width/2)/scale;
      cy=pinch.anchor.y-((a.y+b.y)/2-height/2)/scale;
      autoFit=false;handlers.onZoom?.(scale); return;
    }
    if (press) {
      const dx=p.x-press.p.x,dy=p.y-press.p.y;
      if (Math.hypot(dx,dy)>4) press.drag=true;
      if (press.drag) {
        cx=press.cx-dx/scale; cy=press.cy-dy/scale;autoFit=false;
        canvas.style.cursor='grabbing';hover=null;
      }
    } else {
      hover=pick(screenToWorld(p.x,p.y));
      canvas.style.cursor=mode==='pan'?'grab':mode==='select'?(hover.node || hover.edge || hover.group?'pointer':'grab'):'crosshair';
    }
  });
  function release(e,fire) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pinch) {
      if (pointers.size<2) pinch=null;
      press=null; return;
    }
    const click=fire && press && !press.drag && press.button===0 && mode!=='pan';
    press=null;
    canvas.style.cursor=mode==='select' || mode==='pan'?'grab':'crosshair';
    if (!click) return;
    const p=mousePoint(e), w=screenToWorld(p.x,p.y), hit=pick(w);
    if (placement) handlers.onGround?.(w.x,w.y);
    else if (hit.node!==undefined) handlers.onNode?.(hit.node);
    else if (hit.edge!==undefined && !TYPES[mode] && mode!=='build') handlers.onEdge?.(hit.edge);
    else if (hit.group!==undefined) handlers.onGroup?.(hit.group);
    else handlers.onGround?.(w.x,w.y);
  }
  canvas.addEventListener('pointerup',e=>release(e,true));
  canvas.addEventListener('pointercancel',e=>release(e,false));
  canvas.addEventListener('lostpointercapture',e=>release(e,false));
  canvas.addEventListener('pointerleave',()=>{lastPointer=null;hover=null;});
  canvas.addEventListener('dblclick',e=>{
    if(mode!=='select') return;
    const p=mousePoint(e),hit=pick(screenToWorld(p.x,p.y));
    if (hit.node!==undefined) focus(byId.get(hit.node)?.groupId || hit.node);
    else if (hit.group!==undefined) focus(hit.group);
    else if (hit.edge!==undefined) focus(hit.edge);
  });
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    const p=mousePoint(e),delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1);
    zoom(Math.exp(-clamp(delta,-200,200)*.0025),p.x,p.y);
  },{passive:false});

  updateSize();
  return {
    draw,
    zoomBy(factor) {if (factor>0) zoom(factor);},
    fit() {focus(null);},
    focus, focusGroup:focus, focusNode:focus,
    select(id) {selected=id;},
    setMode(next) {
      mode=next || 'select';
      placement=mode.startsWith('card:') ? designGroupSpec(mode.slice(5)) : GROUP_TYPES[mode] || null;
      canvas.style.cursor=mode==='select' || mode==='pan'?'grab':'crosshair';}
  };
}

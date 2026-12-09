import { COLORS, MATERIALS, TYPES, fillPercent, effectiveGroupOnline } from './engine.mjs';
import { drawEquipment, equipmentArtKey } from './sprites.mjs';
import { GROUP_TYPES } from './plant.mjs';
import { designGroupSpec, isBlueprintType } from './blueprint.mjs';
import { layoutPipes } from './pipe-routing.mjs';
import { createMapLayers, createDetailLayer, MapDamage } from './map-layers.mjs';
import { createPipeFlows, markUnderpasses } from './map-flow.mjs';
import { drawCutawayStatic, drawCutawayOverlay } from './flow-renderer.mjs';
import { streamColor } from './qualitative-animation.mjs';

const WIDTH = 124;
const HEIGHT = 120;
const LEFT = -62;
const TOP = -95;
const GRID = 25;
const MIN_SCALE = 0.04;
const MAX_SCALE = 4;
const PIPE_INK = { design: '#718790', gas: '#76beab', liquid: '#b69663', all: '#7897a4' };

const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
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

function distanceToPipe(route,x,y,margin) {
  if (x<route.minX-margin || x>route.maxX+margin ||
      y<route.minY-margin || y>route.maxY+margin) return Infinity;
  let best=Infinity;
  for(const s of route.spans) {
    const t=clamp((x-s.x)*s.ux+(y-s.y)*s.uy,0,s.length);
    best=Math.min(best,Math.hypot(x-s.x-t*s.ux,y-s.y-t*s.uy));
  }
  return best;
}
const isPort = n => n.equipmentType==='inlet' || n.equipmentType==='outlet';
const storesMaterial = n => /tank|sphere|silo/i.test(n.equipmentType || n.type);
const pipeInk = e => e.schematic ? streamColor(e.streamType)
  : (e.materials?.length===1 && COLORS[e.materials[0]]) || PIPE_INK[e.kind] || PIPE_INK.all;

function drawPipe(ctx,route,edge,active,scale) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = active ? '#d9af66' : '#0a1216';
  ctx.lineWidth = active ? 9 : 8;
  ctx.stroke(route.path);
  ctx.strokeStyle = active ? '#ffe399' : pipeInk(edge);
  ctx.lineWidth = 5;
  ctx.stroke(route.path);
  ctx.strokeStyle = '#283b40';
  ctx.lineWidth = 2.2;
  ctx.stroke(route.path);
  // Flanges and flow chevrons keep the direction legible when paused or empty.
  for (const span of route.spans) {
    if (span.length < 48 || span.length*scale<28) continue;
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

function brackets(ctx,color='#eed096') {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (const x of [-55,55]) for (const y of [-84,17]) {
    const inward = x < 0 ? 1 : -1;
    ctx.moveTo(x+7*inward,y); ctx.lineTo(x,y); ctx.lineTo(x,y+(y<0?7:-7));
  }
  ctx.stroke();
}

export function createScene(canvas,world,handlers={}) {
  // Apple browsers (including iOS browsers using WebKit) have a different
  // layer compositing cost from desktop Chromium and Gecko.
  const webkit=/AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Chromium\/|Android/.test(navigator.userAgent);
  const layers=createMapLayers(canvas,webkit);
  const [base,flow,art,overlay]=layers.contexts;
  const detailLayer=createDetailLayer(canvas);
  let ctx=base;
  const budget={flowDetail:2,maxPixelRatio:2};
  const stats={frames:0,staticRedraws:0,visiblePipes:0,drawnPipes:0,occupiedSections:0,visibleCutaways:0};
  const flowDamage=new MapDamage(), overlayDamage=new MapDamage();
  let sceneDirty=true, overlayDirty=true, sizeDirty=true, dynamicRatio=1, wantedRatio=0, lastDrawTime=-1, lastPresentation=-1;
  let cached=null;
  function invalidate() {
    sceneDirty=true;overlayDirty=true;handlers.onInvalidate?.();
  }
  function invalidateOverlay() {overlayDirty=true;handlers.onInvalidate?.();}
  function setRenderBudget(values={}) {
    let changed=false;
    for(const key of Object.keys(budget)) {
      if(!Number.isFinite(values[key])) continue;
      const value=key==='maxPixelRatio' ? clamp(values[key],.65,2) : clamp(Math.floor(values[key]),0,2);
      if(value!==budget[key]) {budget[key]=value;changed=true;}
    }
    if(changed) {sizeDirty=true;invalidate();}
  }
  const sprites = new Map(), byId = new Map();
  let routes=new Map(), lastEdges=[], lastNodes=[], previousGroups=[], fitScale=1, placement=null, placementSprites=[];
  let locations=[], endpoints=[], lotBounds=[], routingMode;
  let width = 0, height = 0, ratio = 1;
  let cx=0, cy=0, scale=1, autoFit=true, mode='select', selected=null;
  let hover=null, lastPointer=null, press=null, pinch=null, focusId=null;
  const pointers = new Map();
  const screenToWorld = (x,y) => ({x:cx+(x-width/2)/scale,y:cy+(y-height/2)/scale});

  function updateSize() {
    const requested=Math.min(window.devicePixelRatio || 1,budget.maxPixelRatio);
    if(!sizeDirty && wantedRatio===requested) return;
    sizeDirty=false;wantedRatio=requested;
    const box=canvas.getBoundingClientRect();
    const area=Math.max(1,box.width*box.height);
    // Bound the four backing stores even on external high-DPI displays.
    const dpr=Math.min(requested,layers.compact?1.25:2,Math.sqrt(4_000_000/area),8192/Math.max(1,box.width,box.height));
    if (box.width===width && box.height===height && dpr===ratio) return;
    width=box.width; height=box.height; ratio=dpr;
    dynamicRatio=layers.compact ? ratio : Math.min(ratio,1.5,Math.sqrt(1_800_000/area));
    layers.resize(width,height,ratio,dynamicRatio);
    for(const c of [flow,overlay]) {
      c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,c.canvas.width,c.canvas.height);
    }
    flowDamage.resize(width,height);overlayDamage.resize(width,height);
    sceneDirty=true;overlayDirty=true;
    if (autoFit) frameAll(focusId);
  }

  function frameAll(id=null) {
    const group=(world.groups || []).find(g=>g.id===id);
    const node=world.nodes.find(n=>n.id===id);
    const edge=world.edges.find(e=>e.id===id);
    updateRoutes();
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
    if (!id || edge) {
      for (const [edgeId,r] of routes) if (!id || edgeId===id)
        include(r.minX-10,r.minY-10,r.maxX+10,r.maxY+10);
    }
    if (!Number.isFinite(x0)) {
      if (id!==null) return false;
      include(-180,-160,180,160);
    }
    cx=(x0+x1)/2; cy=(y0+y1)/2;
    scale=Math.min(Math.max(1,width-28)/(x1-x0),Math.max(1,height-64)/(y1-y0),node?2.45:1.55);
    if (!id) fitScale=scale;
    invalidate();handlers.onZoom?.(scale);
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
    invalidate();handlers.onZoom?.(scale);
  }

  function updateRoutes(precomputed) {
    const groups=world.groups || [];
    if(!precomputed && routingMode===world.layoutRouting && lastEdges.length===world.edges.length && lastEdges.every((e,i)=>e===world.edges[i] && endpoints[2*i]===e.from && endpoints[2*i+1]===e.to) &&
       lastNodes.length===world.nodes.length && lastNodes.every((n,i)=>n===world.nodes[i] && locations[4*i]===n.x && locations[4*i+1]===n.y && locations[4*i+2]===n.groupId && locations[4*i+3]===n.equipmentType) &&
       previousGroups.length===groups.length && previousGroups.every((g,i)=>g===groups[i] &&
       lotBounds[4*i]===g.x && lotBounds[4*i+1]===g.y && lotBounds[4*i+2]===g.width && lotBounds[4*i+3]===g.height)) return;
    routingMode=world.layoutRouting;
    lastEdges=world.edges.slice();lastNodes=world.nodes.slice();previousGroups=groups.slice();
    locations=lastNodes.flatMap(n=>[n.x,n.y,n.groupId,n.equipmentType]);endpoints=lastEdges.flatMap(e=>[e.from,e.to]);
    lotBounds=groups.flatMap(g=>[g.x,g.y,g.width,g.height]);
    byId.clear();
    for(const n of world.nodes) byId.set(n.id,n);
    // Keep worker geometry reusable: crossing gaps and browser Path2D objects
    // belong to this canvas, not to the result shown in the layout comparison.
    routes=precomputed ? new Map(Array.from(precomputed,([id,r])=>[id,{...r,spans:r.spans.map(s=>({...s}))}])) : layoutPipes(world);
    markUnderpasses(routes);
    for(const route of routes.values()) {
      route.path=new Path2D();
      route.points.forEach(([x,y],i)=>i ? route.path.lineTo(x,y) : route.path.moveTo(x,y));
    }
    sceneDirty=true;
    return true;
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
    let closest=Math.max(4,6/scale), id;
    for (const [edgeId,r] of routes) {
      const d=distanceToPipe(r,p.x,p.y,closest);
      if(d<closest) {closest=d;id=edgeId;}
    }
    if(id!==undefined) return {edge:id};
    if(mode==='select' || mode==='delete') {
      const group=(world.groups || []).find(g=>Math.abs(p.x-g.x)<=g.width/2 && Math.abs(p.y-g.y)<=g.height/2);
      if(group) return {group:group.id};
    }
    return {};
  }

  function grid() {
    ctx.lineCap='butt';ctx.lineJoin='miter';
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
    avt:['#172932','#46636f','#a5c7d2'], intermediate:['#1b2b2b','#506c65','#a7c7b9'],
    gasoline:['#1b2b30','#466b74','#a6cfd1'], blend:['#252923','#5a715a','#b9ceaa'],
    diesel:['#1d2831','#4d6883','#afc6db'], coker:['#2d2726','#836549','#e1bf90'],
    utility:['#1f272c','#546674','#adc1d0'],offsites:['#202c29','#516f65','#acc5b7'],
    source: ['#19292c','#45675e','#a6c4a4'],
    column: ['#172932','#46636f','#a5c7d2'],
    cracker:['#292827','#71624b','#e2c68d'],
    tank:   ['#1b2b2b','#506c65','#a7c7b9'],
    market: ['#272a28','#6b6957','#d6c6a5'],
    design: ['#232631','#625d73','#c7b9d1']
  };
  function drawLot(g,offline) {
    const colors=palette[g.type] || palette.design;
    const left=g.x-g.width/2, top=g.y-g.height/2;
    const active=g.id===selected || g.id===hover?.group;
    ctx.fillStyle=offline?'#272428':colors[0]; ctx.strokeStyle=active?'#ceab72':offline?'#a56f63':colors[1];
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

  function drawLotName(g,offline) {
    const colors=palette[g.type] || palette.design;
    const w=g.width*scale;
    if(w<30) return;
    const size=clamp(w/16,9,13), left=g.x-g.width/2, top=g.y-g.height/2;
    ctx.save();ctx.translate(left,top);ctx.scale(1/scale,1/scale);
    let title=(offline?'Стоп · ':'')+(g.label || g.type);
    const available=Math.max(12,w-17);
    ctx.font='600 '+size+'px Inter, system-ui, sans-serif';
    if(ctx.measureText(title).width>available) {
      const shortened={source:'Приём',column:'Атмосферная перегонка',cracker:'Висбрекинг',tank:'Товарный парк',market:'Отгрузка'};
      title=offline ? 'Стоп · '+(g.shortLabel || g.label) : g.shortLabel || shortened[g.type] || title;
    }
    while(title.length>2 && ctx.measureText(title).width>available) title=title.slice(0,-2)+'…';
    const tx=clamp(w*.03,4,10), tw=ctx.measureText(title).width+8;
    ctx.fillStyle=colors[0];ctx.fillRect(tx,1,tw+4,size+9);
    ctx.fillStyle=colors[1];ctx.fillRect(tx,4,2,size);
    ctx.textAlign='left';ctx.textBaseline='top';
    ctx.fillStyle=offline?'#e7ab95':colors[2];ctx.fillText(title,tx+6,3);
    ctx.restore();
    return [left+tx/scale,top,left+(tx+tw+4)/scale,top+(size+11)/scale];
  }

  function tile(type) {
    const physicalScale=scale*ratio;
    const density=physicalScale<.6 ? .5 : physicalScale<1.2 ? 1 : physicalScale<2.2 ? 2 : 3;
    const key=type+':'+density;
    if (!sprites.has(key)) sprites.set(key,makeSprite(type,density));
    return sprites.get(key);
  }

  function worldTransform(c,dpr) {
    c.setTransform(dpr*scale,0,0,dpr*scale,(width/2-cx*scale)*dpr,(height/2-cy*scale)*dpr);
  }
  function markWorld(damage,x0,y0,x1,y1) {
    damage.mark((x0-cx)*scale+width/2-2,(y0-cy)*scale+height/2-2,
      (x1-cx)*scale+width/2+2,(y1-cy)*scale+height/2+2);
  }

  function paintPipeSurface(item) {
    const {edge,r,highlight,idle}=item;
    ctx.globalAlpha=idle && !highlight ? .45 : 1;
    if(scale<.3 || edge.schematic) {
      ctx.lineWidth=(highlight?3.5:edge.groupId?1:1.5)/scale;
      ctx.strokeStyle=highlight?'#ffe399':pipeInk(edge);
      if(edge.schematic) ctx.setLineDash([6/scale,3/scale]);
      ctx.stroke(r.path);ctx.setLineDash([]);
    } else drawPipe(ctx,r,edge,highlight,scale);
    if(highlight && r.spans.length) {
      const first=r.spans[0],end=r.spans[r.spans.length-1];
      ctx.lineWidth=1.5/scale;ctx.strokeStyle='#ffe399';ctx.fillStyle='#13222b';
      ctx.beginPath();ctx.arc(first.x,first.y,3.8/scale,0,Math.PI*2);ctx.fill();ctx.stroke();
      const x=end.x+end.ux*end.length,y=end.y+end.uy*end.length;
      ctx.save();ctx.translate(x,y);ctx.transform(end.ux,end.uy,-end.uy,end.ux,0,0);
      ctx.fillStyle='#ffe399';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-8/scale,-4/scale);
      ctx.lineTo(-8/scale,4/scale);ctx.closePath();ctx.fill();ctx.restore();
    }
    ctx.globalAlpha=1;
  }

  function paintNodeLabels(n,chosen,idle,grouped,calloutPipe) {
      if(idle && scale>.25) {
        ctx.fillStyle='#9e6652';ctx.fillRect(22,-45,15,14);
        ctx.fillStyle='#f8e1c4';ctx.fillRect(26,-42,2,8);ctx.fillRect(31,-42,2,8);
      }
      if (selected===n.id || hover?.node===n.id) brackets(ctx);
      else if(calloutPipe && (n.id===calloutPipe.from || n.id===calloutPipe.to)) {
        const source=n.id===calloutPipe.from;
        brackets(ctx,source?'#9acbb8':'#e7c084');
      }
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
  }

  function paintGauge(n,chosen) {
      if(storesMaterial(n) && n.capacity>0 && scale>.18) {
        const percent=fillPercent(n), color=COLORS[n.inputs?.[0]] || '#accebb';
        // Physical fill in tonnes/capacity, visible even for isolated tanks.
        ctx.fillStyle='#122128';ctx.fillRect(-27,9,54,4);
        ctx.fillStyle=color;ctx.fillRect(-27,9,54*percent/100,4);
        ctx.lineWidth=.8;ctx.strokeStyle='#859e9b';ctx.strokeRect(-27,9,54,4);
        if(scale>.48 || chosen) {
          ctx.fillStyle='#d5e0dc';ctx.strokeStyle='#132025';ctx.lineWidth=2.8;
          ctx.textAlign='left';ctx.textBaseline='middle';ctx.font='600 10px ui-monospace, monospace';
          const value=(percent>0 && percent<1 ? '<1' : Math.round(percent))+'%';ctx.strokeText(value,31,11);ctx.fillText(value,31,11);
        }
      }
  }

  function paintCaption(calloutPipe) {
    if(calloutPipe && !placement) {
      const source=byId.get(calloutPipe.from),dest=byId.get(calloutPipe.to);
      if(source && dest) {
        const stream=calloutPipe.label || calloutPipe.materials?.map(i=>MATERIALS[i]).join(', ') || calloutPipe.kind;
        const rows=[calloutPipe.id+' · '+stream,'Из  '+source.id+' · '+source.label,'В    '+dest.id+' · '+dest.label];
        ctx.save();ctx.setTransform(ratio,0,0,ratio,0,0);
        const panelWidth=Math.max(120,Math.min(width-24,400)), top=height-88;
        ctx.font='500 11px Inter, system-ui, sans-serif';
        const content=Math.min(panelWidth,Math.max(...rows.map(t=>ctx.measureText(t).width))+20);
        ctx.fillStyle='#132027f2';ctx.fillRect(10,top,content,51);
        ctx.fillStyle='#d2af72';ctx.fillRect(10,top,2,51);
        ctx.textAlign='left';ctx.textBaseline='top';
        rows.forEach((text,i)=>{
          ctx.fillStyle=i?'#cedbd7':'#ead09c';
          ctx.fillText(text,19,top+5+14*i,content-16);
        });
        ctx.restore();
        const p=screenToWorld(10,top),q=screenToWorld(10+content,top+51);
        return [p.x,p.y,q.x,q.y];
      }
    }

  }

  function paintGhost() {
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
      for(const unit of placementSprites)
        ctx.drawImage(tile(unit.art),unit.x+LEFT,unit.y+TOP,WIDTH,HEIGHT);
      ctx.restore();
    }
  }

  function makeVisibleScene() {
    const x0=cx-width/(2*scale), x1=2*cx-x0, y0=cy-height/(2*scale), y1=2*cy-y0;
    const groups=world.groups || [],far=scale<.3,grouped=groups.length>0;
    const visibleGroups=groups.filter(g=>g.x+g.width/2>=x0 && g.x-g.width/2<=x1 && g.y+g.height/2>=y0 && g.y-g.height/2<=y1);
    const offGroups=new Set(groups.filter(g=>!effectiveGroupOnline(world,g)).map(g=>g.id));
    const offNodes=new Set(world.nodes.filter(n=>n.online===false || offGroups.has(n.groupId)).map(n=>n.id));
    const teaching=new Set(visibleGroups.filter(g=>g.showProcess).map(g=>g.id));
    const calloutPipe=world.edges.find(e=>e.id===selected) || world.edges.find(e=>e.id===hover?.edge);
    const pipes=[], units=[], gauges=[];
    const occluders=[];
    let closeup=null;
    ctx=base;ctx.setTransform(ratio,0,0,ratio,0,0);grid();worldTransform(ctx,ratio);
    for(const g of visibleGroups) drawLot(g,offGroups.has(g.id));
    for(const edge of world.edges) {
      const r=routes.get(edge.id);
      if(!r || r.minX>x1+10 || r.maxX<x0-10 || r.minY>y1+10 || r.maxY<y0-10) continue;
      const highlight=edge===calloutPipe, idle=offNodes.has(edge.from)||offNodes.has(edge.to);
      const item={edge,r,highlight,idle,teaching:teaching.has(edge.groupId)};
      pipes.push(item);
      if(!highlight) paintPipeSurface(item);
    }
    const selectedPipe=pipes.find(p=>p.highlight);
    if(selectedPipe) paintPipeSurface(selectedPipe);

    layers.beginArtwork();
    function occupied(x0,y0,x1,y1) {
      layers.markArtwork((x0-cx)*scale+width/2-2,(y0-cy)*scale+height/2-2,
        (x1-cx)*scale+width/2+2,(y1-cy)*scale+height/2+2);
    }
    ctx=art;ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);worldTransform(ctx,ratio);
    for(const n of world.nodes) {
      if(n.x-70>x1 || n.x+70<x0 || n.y-95>y1 || n.y+55<y0) continue;
      occupied(n.x-83,n.y-95,n.x+83,n.y+64);
      const kind=equipmentArtKey(n),chosen=n.id===selected,idle=offNodes.has(n.id);
      const cutaway=!isPort(n) && !n.offsiteId && kind!=='offsite' &&
        (chosen || scale>=.62 || (n.groupId===selected && scale>.26));
      const preferredDpr=budget.flowDetail===0 ? 1.5 : budget.flowDetail===1 ? 2 : 3;
      const localDpr=Math.min(window.devicePixelRatio || 1,preferredDpr,Math.sqrt(1_000_000/(WIDTH*HEIGHT*scale*scale)));
      const magnify=chosen && !placement && scale>=.6 && localDpr>Math.min(ratio,dynamicRatio)*1.12;
      if(magnify) closeup={n,kind,idle,cutaway,dpr:localDpr};
      ctx.save();ctx.translate(n.x,n.y);
      if(far && (!grouped || scale<.07) && !chosen) {
        ctx.fillStyle=idle?'#726765':n.type==='source'?'#bc8b5a':n.type==='market'?'#d8b576':'#9cb9b3';
        ctx.fillRect(-18,-16,36,22);
      } else if(cutaway) {
        if(!magnify) drawCutawayStatic(ctx,n);
        const item={node:n,offline:idle,teaching:teaching.has(n.groupId),
          detail:chosen?3:scale>1?2:1,local:magnify};
        if(n.type!=='design' || item.teaching) units.push(item);
      } else if(!magnify) {
        ctx.globalAlpha=idle ? .45 : 1;
        if(chosen || scale>=.85) drawEquipment(ctx,n);
        else ctx.drawImage(tile(kind),LEFT,TOP,WIDTH,HEIGHT);
        ctx.globalAlpha=1;
      }
      if(storesMaterial(n) && n.capacity>0 && scale>.18) gauges.push({node:n,chosen});
      paintNodeLabels(n,chosen,idle,grouped,calloutPipe);
      ctx.restore();
    }
    for(const g of visibleGroups) {
      const box=drawLotName(g,offGroups.has(g.id));
      if(box) {occluders.push(box);occupied(...box);}
    }
    // Occlusion of animated material by an equipment badge, a lot name or
    // the selected-line caption is resolved once per view.
    const captionBox=paintCaption(calloutPipe);
    if(captionBox) {occluders.push(captionBox);occupied(...captionBox);}
    for(const unit of units) {
      const n=unit.node;
      unit.masks=occluders.filter(b=>b[0]<n.x+50 && b[2]>n.x-50 && b[1]<n.y+18 && b[3]>n.y-82);
      if(unit.offline && scale>.25) unit.masks.push([n.x+22,n.y-45,n.x+37,n.y-31]);
    }
    for(const gauge of gauges) {
      const n=gauge.node;
      gauge.masks=occluders.filter(b=>b[0]<n.x+65 && b[2]>n.x-29 && b[1]<n.y+19 && b[3]>n.y+4);
    }
    if(closeup) {
      const {n,cutaway,idle,dpr}=closeup;
      const nx=(n.x-cx)*scale+width/2,ny=(n.y-cy)*scale+height/2;
      const x=Math.max(0,Math.floor(nx+LEFT*scale)),y=Math.max(0,Math.floor(ny+TOP*scale));
      const w=Math.min(width,Math.ceil(nx+(LEFT+WIDTH)*scale))-x,h=Math.min(height,Math.ceil(ny+(TOP+HEIGHT)*scale))-y;
      if(w>0 && h>0) {
        const masks=occluders.slice();
        if(idle && scale>.25) masks.push([n.x+22,n.y-45,n.x+37,n.y-31]);
        if(storesMaterial(n) && n.capacity>0) masks.push([n.x-29,n.y+8,n.x+65,n.y+18]);
        detailLayer.show({x,y,width:w,height:h,dpr,scale,dx:nx-x,dy:ny-y},c=>{
          clipOccluders(c,n,masks);
          if(cutaway) drawCutawayStatic(c,n);
          else {c.globalAlpha=idle ? .45 : 1;drawEquipment(c,n);}
        });
      } else detailLayer.hide();
    } else detailLayer.hide();
    layers.sealArtwork();
    stats.visiblePipes=pipes.length;stats.staticRedraws++;
    // These are tiny state stamps, independent of advancing stock and model time.
    const groupStates=groups.map(g=>[g.online,g.showProcess]);
    const nodeStates=world.nodes.map(n=>n.online);
    const dependencies=(world.serviceDependencies || []).slice();
    const pad=8/scale, bounds={x0:x0-pad,y0:y0-pad,x1:x1+pad,y1:y1+pad};
    const ribbons=createPipeFlows(pipes,scale,budget.flowDetail,bounds);
    const coverage=new MapDamage();coverage.resize(width,height);
    return {ribbons,coverage,units,gauges,groupStates,nodeStates,dependencies,cachedBands:false};
  }

  function plantStateChanged(view) {
    const groups=world.groups || [],deps=world.serviceDependencies || [];
    if(deps.length!==view.dependencies.length || deps.some((d,i)=>d!==view.dependencies[i])) return true;
    for(let i=0;i<groups.length;i++) if(groups[i].online!==view.groupStates[i][0] ||
      groups[i].showProcess!==view.groupStates[i][1]) return true;
    return world.nodes.some((n,i)=>n.online!==view.nodeStates[i]);
  }

  function clipOccluders(c,n,masks) {
    for(const b of masks) {
      c.beginPath();c.rect(-200,-200,400,400);c.rect(b[0]-n.x,b[1]-n.y,b[2]-b[0],b[3]-b[1]);
      c.clip('evenodd');
    }
  }

  function repaintDynamics(view,presentation) {
    const erased=flowDamage.count>0 || overlayDamage.count>0;
    if(view.ribbons.update(world.time)) {
      view.coverage.reset();
      view.ribbons.markContents((x0,y0,x1,y1)=>markWorld(view.coverage,x0,y0,x1,y1));
      // Many small coloured strokes are expensive to rasterize on an overview.
      // A focused WebKit view has few strokes and is faster drawing them directly.
      const cacheBands=layers.compact && scale<.62 && view.ribbons.occupiedSections>=24;
      if(cacheBands) layers.cacheBands(c=>{worldTransform(c,dynamicRatio);view.ribbons.paintBands(c);});
      else if(view.cachedBands) layers.cacheBands(null);
      view.cachedBands=cacheBands;
    }
    layers.beginMotion(flowDamage,overlayDamage,dynamicRatio);
    worldTransform(flow,dynamicRatio);
    stats.drawnPipes=view.ribbons.occupied;
    stats.occupiedSections=view.ribbons.occupiedSections;
    stats.visibleCutaways=view.units.length;
    if(view.ribbons.occupied) {
      if(!view.cachedBands) view.ribbons.paintBands(flow);
      view.ribbons.paintFronts(flow,presentation);
      flowDamage.merge(view.coverage);
    }
    layers.coverPipes(flowDamage);
    worldTransform(overlay,dynamicRatio);
    for(const item of view.units) {
      const n=item.node;
      const drawContents=c=>{
        clipOccluders(c,n,item.masks);
        drawCutawayOverlay(c,n,presentation,item.detail,{offline:item.offline,teaching:item.teaching});
      };
      if(item.local) detailLayer.paint(drawContents);
      else {
        overlay.save();overlay.translate(n.x,n.y);drawContents(overlay);overlay.restore();
        markWorld(overlayDamage,n.x-49,n.y-82,n.x+49,n.y+16);
      }
    }
    ctx=overlay;
    for(const {node:n,chosen,masks} of view.gauges) {
      ctx.save();ctx.translate(n.x,n.y);clipOccluders(ctx,n,masks);
      paintGauge(n,chosen);ctx.restore();
      markWorld(overlayDamage,n.x-29,n.y+4,n.x+65,n.y+19);
    }
    if(placement && lastPointer && !press) {
      paintGhost();
      const p=screenToWorld(lastPointer.x,lastPointer.y);
      markWorld(overlayDamage,p.x-placement.width/2-5/scale,p.y-placement.height/2-5/scale,
        p.x+placement.width/2+5/scale,p.y+placement.height/2+5/scale);
    }
    ctx=base;
    return erased || overlayDamage.count>0 || flowDamage.count>0 || (detailLayer.ratio>0 && view.units.some(n=>n.local));
  }

  function draw(interpolationSeconds=world.remainder ?? 0,presentation=world.time+interpolationSeconds) {
    updateSize();
    if(!width || !height) return false;
    if(updateRoutes() && autoFit) frameAll(focusId);
    if(!sceneDirty && cached && plantStateChanged(cached)) sceneDirty=true;
    const subtick=clamp(Number.isFinite(interpolationSeconds)?interpolationSeconds:0,0,1);
    const time=world.time+subtick;
    if(!sceneDirty && !overlayDirty && time===lastDrawTime && presentation===lastPresentation) return false;
    const rebuilt=sceneDirty || !cached;
    if(rebuilt) {cached=makeVisibleScene();sceneDirty=false;}
    const painted=repaintDynamics(cached,presentation);
    lastDrawTime=time;lastPresentation=presentation;overlayDirty=false;
    if(rebuilt || painted) stats.frames++;
    return rebuilt || painted;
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
    if(placement) invalidateOverlay();
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size===2) {pinchStart(); return;}
    press={p,cx,cy,drag:false,button:e.button};
  });
  canvas.addEventListener('pointermove',e=>{
    const p=mousePoint(e);lastPointer=p;
    if(placement) invalidateOverlay();
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId,p);
    if (pinch && pointers.size>=2) {
      const [a,b]=pointers.values();
      scale=clamp(pinch.scale*Math.hypot(b.x-a.x,b.y-a.y)/pinch.dist,Math.min(fitScale,MIN_SCALE),MAX_SCALE);
      cx=pinch.anchor.x-((a.x+b.x)/2-width/2)/scale;
      cy=pinch.anchor.y-((a.y+b.y)/2-height/2)/scale;
      autoFit=false;invalidate();handlers.onZoom?.(scale); return;
    }
    if (press) {
      const dx=p.x-press.p.x,dy=p.y-press.p.y;
      if (Math.hypot(dx,dy)>4) press.drag=true;
      if (press.drag) {
        cx=press.cx-dx/scale; cy=press.cy-dy/scale;autoFit=false;
        canvas.style.cursor='grabbing';hover=null;invalidate();
      }
    } else {
      const next=pick(screenToWorld(p.x,p.y));
      if(next.node!==hover?.node || next.group!==hover?.group || next.edge!==hover?.edge) invalidate();
      hover=next;
      canvas.style.cursor=mode==='pan'?'grab':mode==='select'?(hover.node || hover.edge || hover.group?'pointer':'grab'):'crosshair';
    }
  });
  function release(e,fire) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if(placement) invalidateOverlay();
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
  canvas.addEventListener('pointerleave',()=>{lastPointer=null;if(hover || placement)invalidate();hover=null;});
  canvas.addEventListener('dblclick',e=>{
    if(mode!=='select') return;
    const p=mousePoint(e),hit=pick(screenToWorld(p.x,p.y));
    if (hit.node!==undefined) focus(hit.node);
    else if (hit.group!==undefined) focus(hit.group);
    else if (hit.edge!==undefined) focus(hit.edge);
  });
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    const p=mousePoint(e),delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1);
    zoom(Math.exp(-clamp(delta,-200,200)*.0025),p.x,p.y);
  },{passive:false});

  function onResize() {sizeDirty=true;invalidate();}
  const resizeObserver=typeof ResizeObserver==='function' ? new ResizeObserver(onResize) : null;
  if(resizeObserver) resizeObserver.observe(canvas);
  window.addEventListener('resize',onResize);
  updateSize();
  return {
    draw,invalidate,setRenderBudget,
    getRenderStats() {return {...stats,compact:layers.compact,pixelRatio:ratio,flowPixelRatio:dynamicRatio,selectedPixelRatio:detailLayer.ratio};},
    setWorld(nextWorld) {
      world=nextWorld;selected=null;hover=null;press=null;pinch=null;lastPointer=null;
      pointers.clear();placement=null;placementSprites=[];mode='select';canvas.style.cursor='grab';
      cached=null;lastDrawTime=-1;lastPresentation=-1;focus(null);
    },
    zoomBy(factor) {if (factor>0) zoom(factor);},
    fit(precomputed) {if(precomputed instanceof Map) updateRoutes(precomputed);focus(null);},
    focus, focusGroup:focus, focusNode:focus,
    select(id) {if(selected!==id) {selected=id;invalidate();}},
    setMode(next) {
      mode=next || 'select';invalidate();
      placement=isBlueprintType(mode) ? designGroupSpec(mode) : GROUP_TYPES[mode] || null;
      placementSprites=(placement?.nodes || placement?.units || []).map(unit=>({x:unit.x,y:unit.y,
        art:equipmentArtKey({...unit,type:mode,offsiteId:placement.offsiteId})}));
      canvas.style.cursor=mode==='select' || mode==='pan'?'grab':'crosshair';}
  };
}

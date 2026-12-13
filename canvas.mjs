import { COLORS, TYPES, fillPercent, effectiveGroupOnline } from './engine.mjs';
import { drawEquipment, equipmentArtKey } from './sprites.mjs';
import { drawMiniature, miniatureFamily } from './map-miniatures.mjs';
import { GROUP_TYPES } from './plant.mjs';
import { designGroupSpec, isBlueprintType } from './blueprint.mjs';
import { layoutPipes, visiblePipeRoutes } from './pipe-routing.mjs';
import { hiddenUtilities } from './map-streams.mjs';
import { offsiteFrames } from './offsite-layout.mjs';
import { relocationIssue } from './group-relocation.mjs';
import { bindMapInput } from './map-input.mjs';
import { createMapLayers, createDetailLayer, MapDamage } from './map-layers.mjs';
import { createPipeFlows, markUnderpasses } from './map-flow.mjs';
import { inheritFlowPhase } from './flow-fields.mjs';
import { drawCutawayStatic, drawCutawayOverlay } from './flow-renderer.mjs';
import { cutawayGeometry } from './cutaway-shell.mjs';
import { streamColor } from './qualitative-animation.mjs';
import { layoutAnnotations, paintAnnotations, watchStreamNames, streamName } from './map-labels.mjs';

const WIDTH = 124;
const HEIGHT = 120;
const LEFT = -62;
const TOP = -95;
const GRID = 25;
const MIN_SCALE = 0.04;
const MAX_SCALE = 4;
const PIPE_INK = {design:'#a08bce',gas:'#69d2c8',liquid:'#729dc9',heavy:'#be8db5',solid:'#b99e8d',all:'#8297b2'};

const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
function makeSprite(type,density,miniature=false) {
  const tile = document.createElement('canvas');
  tile.width = WIDTH * density;
  tile.height = HEIGHT * density;
  const ctx = tile.getContext('2d');
  ctx.scale(density,density);
  ctx.translate(-LEFT, -TOP);
  if(miniature) drawMiniature(ctx,type); else drawEquipment(ctx,type);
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
  ctx.strokeStyle = active ? '#49cadd' : '#040911';
  ctx.lineWidth = active ? 11 : 9;
  ctx.stroke(route.path);
  ctx.strokeStyle = active ? '#9bf0ff' : pipeInk(edge);
  ctx.lineWidth = 5;
  ctx.stroke(route.path);
  ctx.strokeStyle = '#213547';
  ctx.lineWidth = 2.5;
  ctx.stroke(route.path);
  // Flanges and flow chevrons keep the direction legible when paused or empty.
  for (const span of route.spans) {
    if (span.length < 48 || span.length*scale<28) continue;
    const x = span.x + span.ux * span.length / 2, y = span.y + span.uy * span.length / 2;
    ctx.save();
    ctx.translate(x,y);
    ctx.transform(span.ux,span.uy,-span.uy,span.ux,0,0);
    // Split collars remain visible outside the liquid band. The centre of
    // the conduit is reserved for its measured material and thermal overlay.
    if(scale>.7) {
      ctx.fillStyle='#0b1728';ctx.fillRect(-8,-4.9,4,9.8);
      ctx.fillStyle='#7890a5';ctx.fillRect(-8,-4.9,1.5,9.8);
      ctx.fillStyle='#b5c6d1';ctx.fillRect(-7.8,-4.9,3.3,1);
    }
    ctx.strokeStyle = active?'#c1fcff':'#a5c2ce';
    ctx.lineWidth = 1.25;
    ctx.beginPath();ctx.moveTo(-.5,-3.8);ctx.lineTo(3,.1);ctx.lineTo(-.5,3.8);ctx.stroke();
    ctx.restore();
  }
}

function brackets(ctx,color='#70e9ff') {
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
  const stats={frames:0,staticRedraws:0,visiblePipes:0,drawnPipes:0,occupiedSections:0,visibleCutaways:0,streamLabels:0,visibleStreams:0,groupLabels:0,labelLayoutRuns:0};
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
  let allRoutes=routes, hidden=null;
  const isObjectVisible=id=>!hidden?.has(id);
  let locations=[], endpoints=[], lotBounds=[], routingMode;
  let width = 0, height = 0, ratio = 1;
  let cx=0, cy=0, scale=1, autoFit=true, mode='select', selected=null;
  let hover=null, lastPointer=null, press=null, pinch=null, focusId=null;
  let movingId=null;
  const miniatureSize=()=>1+clamp((.39-scale)*3,0,.44);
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
    if (autoFit && !press && !pinch) frameAll(focusId);
  }

  function frameAll(id=null) {
    updateRoutes();
    if(!isObjectVisible(id))return false;
    const group=(world.groups || []).find(g=>g.id===id);
    const node=world.nodes.find(n=>n.id===id);
    const edge=world.edges.find(e=>e.id===id);
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    function include(left,top,right,bottom) {
      x0=Math.min(x0,left); y0=Math.min(y0,top);
      x1=Math.max(x1,right); y1=Math.max(y1,bottom);
    }
    if(!id)for(const z of offsiteFrames(world))include(z.x-z.width/2,z.y-z.height/2,z.x+z.width/2,z.y+z.height/2);
    if (!node && !edge) for (const g of world.groups || []) {
      if (!id || g===group) include(g.x-g.width/2,g.y-g.height/2,g.x+g.width/2,g.y+g.height/2);
    }
    for (const n of world.nodes) {
      if (!isObjectVisible(n.id))continue;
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

  function updateRoutes(precomputed,rebind=false) {
    const groups=world.groups || [];
    const same=!precomputed && routingMode===world.layoutRouting &&
      lastEdges.length===world.edges.length && lastEdges.every((e,i)=>{
        const next=world.edges[i];
        return (rebind?e.id===next.id && e.groupId===next.groupId:e===next) &&
          endpoints[2*i]===next.from && endpoints[2*i+1]===next.to;
      }) && lastNodes.length===world.nodes.length && lastNodes.every((n,i)=>{
        const next=world.nodes[i];
        return (rebind?n.id===next.id:n===next) && locations[4*i]===next.x && locations[4*i+1]===next.y &&
          locations[4*i+2]===next.groupId && locations[4*i+3]===next.equipmentType;
      }) && previousGroups.length===groups.length && previousGroups.every((g,i)=>{
        const next=groups[i];
        return (rebind?g.id===next.id:g===next) && lotBounds[4*i]===next.x && lotBounds[4*i+1]===next.y &&
          lotBounds[4*i+2]===next.width && lotBounds[4*i+3]===next.height;
      });
    if(same && !rebind)return;
    routingMode=world.layoutRouting;
    lastEdges=world.edges.slice();lastNodes=world.nodes.slice();previousGroups=groups.slice();
    locations=lastNodes.flatMap(n=>[n.x,n.y,n.groupId,n.equipmentType]);endpoints=lastEdges.flatMap(e=>[e.from,e.to]);
    lotBounds=groups.flatMap(g=>[g.x,g.y,g.width,g.height]);
    byId.clear();
    for(const n of world.nodes) byId.set(n.id,n);
    if(same){
      if(hidden)filterRoutes();
      return;
    }
    // Keep worker geometry reusable: crossing gaps and browser Path2D objects
    // belong to this canvas, not to the result shown in the layout comparison.
    allRoutes=precomputed ? new Map(Array.from(precomputed,([id,r])=>[id,{...r,spans:r.spans.map(s=>({...s}))}])) : layoutPipes(world);
    preparePaths(allRoutes);
    routes=allRoutes;
    if(hidden)filterRoutes(true);
    sceneDirty=true;
    return true;
  }

  function preparePaths(paths) {
    markUnderpasses(paths);
    for(const route of paths.values()) {
      route.path=new Path2D();
      route.points.forEach(([x,y],i)=>i ? route.path.lineTo(x,y) : route.path.moveTo(x,y));
    }
  }

  function filterRoutes(force=false) {
    const next=hiddenUtilities(world);
    if(!force && next.size===hidden.size && [...next].every(id=>hidden.has(id)))return;
    hidden=next;
    routes=hidden.size?visiblePipeRoutes(allRoutes,hidden):allRoutes;
    if(routes!==allRoutes)preparePaths(routes);
    if(hidden.has(focusId)){focusId=null;autoFit=false;}
    if(hidden.has(selected))selected=null;
    if(hidden.has(hover?.edge)||hidden.has(hover?.node))hover=null;
  }

  function setUtilitiesVisible(visible) {
    if(visible===!hidden)return;
    updateRoutes();
    if(visible){hidden=null;routes=allRoutes;}
    else filterRoutes(true);
    invalidate();
  }

  function pick(p) {
    for (let i=world.nodes.length-1;i>=0;i--) {
      const n=world.nodes[i];
      if (!isObjectVisible(n.id))continue;
      if (isPort(n)) {
        if (Math.abs(p.x-n.x)<30 && p.y>n.y-16 && p.y<n.y+38) return {node:n.id};
        continue;
      }
      const size=scale<.39&&miniatureFamily(equipmentArtKey(n))?miniatureSize():1;
      if (Math.abs(p.x-n.x)<=51*size && p.y>=n.y-82*size && p.y<=n.y+36) return {node:n.id};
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
    ctx.fillStyle='#070d18';ctx.fillRect(0,0,width,height);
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
    lines(pitch,'#0d1726');lines(pitch*4,'#17283b');
    ctx.strokeStyle='#2b4154'; ctx.beginPath();
    for(let x=ox%(pitch*4);x<width;x+=pitch*4) for(let y=oy%(pitch*4);y<height;y+=pitch*4) {
      ctx.moveTo(x-2,y);ctx.lineTo(x+2,y);ctx.moveTo(x,y-2);ctx.lineTo(x,y+2);
    }
    ctx.stroke();
  }

  // Tint follows service. Muted yard surfaces sit below routes, while the
  // installation name and survey corners carry its stronger identifying ink.
  const palette={
    avt:['#0e2030','#2d536a','#77d7f4'],intermediate:['#0e202b','#32566a','#88c6d6'],
    gasoline:['#191c32','#49446a','#bcb0f5'],blend:['#151d30','#434968','#a6b8ed'],
    diesel:['#10212c','#305766','#83dacd'],coker:['#231d23','#654d48','#e6ad80'],
    utility:['#0c202b','#285060','#81cec9'],offsites:['#111c2b','#33465e','#99b8d0'],
    source:['#0f2229','#315a60','#79d8c5'],column:['#0e2030','#2d536a','#77d7f4'],
    cracker:['#231d23','#654d48','#e6ad80'],tank:['#101b2d','#3d4a68','#a4c8ec'],
    market:['#141d2a','#465366','#c1c9d7'],design:['#171a2c','#4a476a','#c3aff0']
  };
  // Parks are survey overlays, never selectable substitutes for the actual
  // process lots. Paint on the cached background beneath all pipe strokes.
  function drawPark(z) {
    const x=z.x-z.width/2,y=z.y-z.height/2;
    ctx.save();
    ctx.strokeStyle=z.color;ctx.fillStyle=z.color;ctx.lineWidth=1/scale;
    ctx.globalAlpha=.055;ctx.fillRect(x,y,z.width,z.height);
    ctx.globalAlpha=.74;
    ctx.setLineDash([5/scale,4/scale]);ctx.strokeRect(x,y,z.width,z.height);
    ctx.setLineDash([]);ctx.lineWidth=1.8/scale;
    const lip=Math.min(14/scale,z.width*.18,z.height*.18);
    ctx.beginPath();
    for(const dx of [0,1])for(const dy of [0,1]){
      const a=x+dx*z.width,b=y+dy*z.height;
      ctx.moveTo(a+lip*(dx?-1:1),b);ctx.lineTo(a,b);ctx.lineTo(a,b+lip*(dy?-1:1));
    }
    ctx.stroke();ctx.restore();
  }

  function drawLot(g,offline) {
    const colors=palette[g.type] || palette.design;
    const left=g.x-g.width/2, top=g.y-g.height/2;
    const active=g.id===selected || g.id===hover?.group || g.id===movingId;
    const right=left+g.width, bottom=top+g.height;
    const cut=Math.min(g.width/11,g.height/11,8/scale),rim=active?'#59deeb':offline?'#aa6777':colors[1];
    const yard=ctx.createLinearGradient(left,top,left+g.width*.65,bottom);
    yard.addColorStop(0,offline?'#291d29':colors[0]);yard.addColorStop(1,offline?'#151321':'#0a1321');
    ctx.fillStyle=yard;ctx.strokeStyle=rim;ctx.lineWidth=(active?1.65:1)/scale;
    ctx.beginPath();ctx.moveTo(left+cut,top);ctx.lineTo(right,top);ctx.lineTo(right,bottom-cut);
    ctx.lineTo(right-cut,bottom);ctx.lineTo(left,bottom);ctx.lineTo(left,top+cut);ctx.closePath();ctx.fill();ctx.stroke();
    // Survey marks identify the lot even where several installations abut.
    ctx.strokeStyle=offline?'#c07a8b':colors[2];ctx.lineWidth=1.25/scale;ctx.globalAlpha=active ? .9 : .62;
    const lip=Math.min(25/scale,g.width*.13);
    ctx.beginPath();ctx.moveTo(left,top+cut);ctx.lineTo(left+cut,top);ctx.lineTo(left+cut+lip,top);
    ctx.moveTo(right,bottom-cut);ctx.lineTo(right-cut,bottom);ctx.lineTo(right-cut-lip*.4,bottom);ctx.stroke();
    ctx.globalAlpha=1;
    if(scale>.4){
      // Yard expansion joints are aligned to the site's world coordinates.
      // Kept well below the luminance of empty and occupied conduits.
      const pad=12,step=120;
      ctx.strokeStyle='#7594a6';ctx.globalAlpha=.09;ctx.lineWidth=.7/scale;ctx.beginPath();
      for(let x=Math.ceil((left+pad)/step)*step;x<right-pad;x+=step){ctx.moveTo(x,top+pad);ctx.lineTo(x,bottom-pad);}
      for(let y=Math.ceil((top+pad)/step)*step;y<bottom-pad;y+=step){ctx.moveTo(left+pad,y);ctx.lineTo(right-pad,y);}
      ctx.stroke();ctx.globalAlpha=1;
    }
  }

  function tile(type,miniature=false) {
    const physicalScale=scale*ratio;
    const density=miniature?1:physicalScale<.6 ? .5 : physicalScale<1.2 ? 1 : physicalScale<2.2 ? 2 : 3;
    const key=(miniature?'plan:':'')+type+':'+density;
    if (!sprites.has(key)) sprites.set(key,makeSprite(type,density,miniature));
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
      if(!edge.schematic){
        ctx.lineWidth=(highlight?4:edge.groupId?2.15:2.7)/scale;
        ctx.strokeStyle='#070d18';ctx.stroke(r.path);
      }
      ctx.lineWidth=(highlight?2.5:edge.groupId ? .78 : 1.04)/scale;
      ctx.strokeStyle=highlight?'#b1f4ff':pipeInk(edge);
      if(!highlight&&!edge.schematic)ctx.globalAlpha*=.56;
      if(edge.schematic) ctx.setLineDash([6/scale,3/scale]);
      ctx.stroke(r.path);ctx.setLineDash([]);
    } else drawPipe(ctx,r,edge,highlight,scale);
    if(highlight && r.spans.length) {
      const first=r.spans[0],end=r.spans[r.spans.length-1];
      ctx.lineWidth=1.5/scale;ctx.strokeStyle='#9bf0ff';ctx.fillStyle='#13222b';
      ctx.beginPath();ctx.arc(first.x,first.y,3.8/scale,0,Math.PI*2);ctx.fill();ctx.stroke();
      const x=end.x+end.ux*end.length,y=end.y+end.uy*end.length;
      ctx.save();ctx.translate(x,y);ctx.transform(end.ux,end.uy,-end.uy,end.ux,0,0);
      ctx.fillStyle='#9bf0ff';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-8/scale,-4/scale);
      ctx.lineTo(-8/scale,4/scale);ctx.closePath();ctx.fill();ctx.restore();
    }
    ctx.globalAlpha=1;
  }

  function paintNodeLabels(n,chosen,idle,grouped,calloutPipe,pipes) {
      if(idle && scale>.25) {
        ctx.fillStyle='#974f68';ctx.fillRect(22,-45,15,14);
        ctx.fillStyle='#ffcbcf';ctx.fillRect(26,-42,2,8);ctx.fillRect(31,-42,2,8);
      }
      if (selected===n.id || hover?.node===n.id) brackets(ctx);
      else if(calloutPipe && (n.id===calloutPipe.from || n.id===calloutPipe.to)) {
        const source=n.id===calloutPipe.from;
        brackets(ctx,source?'#57d2ee':'#b6a2ff');
      }
      if(scale<=(grouped ? .48 : .35) && !((chosen || hover?.node===n.id) && scale>.2)) return;
      const labelScale=clamp(1.05/scale,.33,1.45),id=String(n.id);
      ctx.translate(0,22);ctx.scale(labelScale,labelScale);
      ctx.textAlign='center';ctx.textBaseline='top';
      const idFont='600 10px ui-monospace, monospace',nameFont='500 12px Inter, system-ui, sans-serif';
      ctx.font=idFont;
      let textWidth=ctx.measureText(id).width;
      const rows=[],maxWidth=Math.min(137/labelScale,176/(labelScale*scale));
      if(scale>.72 || chosen || hover?.node===n.id) {
        ctx.font=nameFont;
        let line='';
        const label=(n.label || TYPES[n.type]?.label || n.type)+(n.equipmentCount>1?' ×'+n.equipmentCount:'');
        for(const word of label.split(' ')) {
          const joined=line?line+' '+word:word;
          if(line && rows.length===0 && ctx.measureText(joined).width>maxWidth) {rows.push(line);line=word;}
          else line=joined;
        }
        if(line)rows.push(line);
        for(const row of rows) textWidth=Math.max(textWidth,Math.min(maxWidth,ctx.measureText(row).width));
      }
      const textHeight=12+rows.length*12;
      const box=[n.x-(textWidth/2+3)*labelScale,n.y+22-labelScale,
        n.x+(textWidth/2+3)*labelScale,n.y+22+(textHeight+1)*labelScale];
      // Give type a quiet backing wherever a process line runs under it.
      if(pipes.some(({r})=>r.minX<box[2] && r.maxX>box[0] && r.minY<box[3] && r.maxY>box[1] &&
        r.spans.some(v=>{const x=v.x+v.ux*v.length,y=v.y+v.uy*v.length;
          return Math.min(v.x,x)<box[2] && Math.max(v.x,x)>box[0] && Math.min(v.y,y)<box[3] && Math.max(v.y,y)>box[1];}))) {
        ctx.fillStyle='#0c1525';ctx.fillRect(-textWidth/2-3,-1,textWidth+6,textHeight+2);
      }
      ctx.font=idFont;ctx.strokeStyle='#070d18';ctx.lineWidth=2.6;
      ctx.strokeText(id,0,0);ctx.fillStyle=chosen?'#8aefff':'#9ab9d9';ctx.fillText(id,0,0);
      ctx.font=nameFont;ctx.fillStyle='#d3deef';
      rows.forEach((row,i)=>{ctx.strokeText(row,0,12+i*12,maxWidth);ctx.fillText(row,0,12+i*12,maxWidth);});
      return box;
  }

  function paintGauge(n,chosen) {
      if(storesMaterial(n) && n.capacity>0 && scale>.18) {
        const percent=fillPercent(n), color=COLORS[n.inputs?.[0]] || '#accebb';
        // Physical fill in tonnes/capacity, visible even for isolated tanks.
        ctx.fillStyle='#0c1629';ctx.fillRect(-27,9,54,4);
        ctx.fillStyle=color;ctx.fillRect(-27,9,54*percent/100,4);
        ctx.lineWidth=.8;ctx.strokeStyle='#667c98';ctx.strokeRect(-27,9,54,4);
        if(scale>.48 || chosen) {
          ctx.fillStyle='#c7d9eb';ctx.strokeStyle='#0b1423';ctx.lineWidth=2.8;
          ctx.textAlign='left';ctx.textBaseline='middle';ctx.font='600 10px ui-monospace, monospace';
          const value=(percent>0 && percent<1 ? '<1' : Math.round(percent))+'%';ctx.strokeText(value,31,11);ctx.fillText(value,31,11);
        }
      }
  }

  function paintCaption(calloutPipe) {
    if(calloutPipe && !placement) {
      const source=byId.get(calloutPipe.from),dest=byId.get(calloutPipe.to);
      if(source && dest) {
        const stream=streamName(calloutPipe).text;
        const rows=[calloutPipe.id+' · '+stream,'Из  '+source.id+' · '+source.label,'В    '+dest.id+' · '+dest.label];
        ctx.save();ctx.setTransform(ratio,0,0,ratio,0,0);
        const panelWidth=Math.max(120,Math.min(width-24,400)), top=height-88;
        ctx.font='500 11px Inter, system-ui, sans-serif';
        const content=Math.min(panelWidth,Math.max(...rows.map(t=>ctx.measureText(t).width))+20);
        ctx.fillStyle='#0c192cf7';ctx.fillRect(10,top,content,51);
        ctx.fillStyle='#56d9ef';ctx.fillRect(10,top,2,51);
        ctx.textAlign='left';ctx.textBaseline='top';
        rows.forEach((text,i)=>{
          ctx.fillStyle=i?'#cfddf1':'#a1f2ff';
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
      const tint=overlaps?'#fb99ac':'#78d8ea';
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

  // Preview from the current drawing, including an already optimized one.
  // Keep the real apparatus and routes intact until a validated drop.
  function lotAt(p) {
    return world.groups?.find(g=>Math.abs(g.x-p.x)<=g.width/2 && Math.abs(g.y-p.y)<=g.height/2);
  }
  function moveTarget(p) {
    const group=world.groups?.find(g=>g.id===(press?.move?.id || movingId));
    if(!group || !p || p.x<0 || p.y<0 || p.x>width || p.y>height)return null;
    const worldPoint=screenToWorld(p.x,p.y);
    const x=Math.round(worldPoint.x-(press?.move?.dx || 0));
    const y=Math.round(worldPoint.y-(press?.move?.dy || 0));
    const issue=relocationIssue(world,group,x,y);
    return {group,x,y,issue};
  }
  function paintMove(target,controls) {
    const {group:g,x,y,issue}=target;
    const left=x-g.width/2,top=y-g.height/2;
    const tint=issue?'#ff8b9e':'#60f1dc';
    ctx.save();
    ctx.fillStyle=issue?'#431826dc':'#0e3042e6';ctx.fillRect(left,top,g.width,g.height);
    ctx.strokeStyle=tint;ctx.lineWidth=1.6/scale;
    ctx.setLineDash([6/scale,4/scale]);ctx.strokeRect(left,top,g.width,g.height);ctx.setLineDash([]);
    ctx.beginPath();ctx.rect(left,top,g.width,g.height);ctx.clip();
    ctx.translate(x-g.x,y-g.y);
    ctx.globalAlpha=.7;ctx.lineWidth=1.2/scale;
    for(const edge of world.edges)if(edge.groupId===g.id) {
      const route=routes.get(edge.id);
      if(route){ctx.strokeStyle=pipeInk(edge);ctx.stroke(route.path);}
    }
    ctx.globalAlpha=.93;
    for(const n of world.nodes)if(n.groupId===g.id && isObjectVisible(n.id)) {
      const kind=equipmentArtKey(n),mini=scale<.39 && miniatureFamily(kind);
      const size=mini?miniatureSize():1;
      ctx.drawImage(tile(mini || kind,!!mini),n.x+LEFT*size,n.y+TOP*size,WIDTH*size,HEIGHT*size);
    }
    ctx.restore();
    markWorld(overlayDamage,left-3/scale,top-3/scale,left+g.width+3/scale,top+g.height+3/scale);
    // Use CSS pixels for the caption, even on a whole-refinery overview.
    ctx.save();ctx.setTransform(dynamicRatio,0,0,dynamicRatio,0,0);
    ctx.font='600 12px system-ui, sans-serif';
    const label=issue || g.id+' · '+g.label;
    const w=Math.min(Math.ceil(ctx.measureText(label).width)+18,width-12,300);
    let sx=clamp(Math.round((x-cx)*scale+width/2-w/2),6,width-w-6);
    let sy=clamp(Math.round((top-cy)*scale+height/2-31),6,height-29);
    for(const [x0,y0,x1,y1] of controls) {
      if(sy+23<y0 || sy>y1 || sx+w<x0 || sx>x1)continue;
      if(x1+w+5<=width)sx=x1+5;
      else if(x0-w-5>=0)sx=x0-w-5;
      else sy=y1+27<=height?y1+4:y0-27;
    }
    ctx.fillStyle='#071524f7';ctx.fillRect(sx,sy,w,23);
    ctx.fillStyle=tint;ctx.fillRect(sx,sy,2,23);ctx.textBaseline='middle';
    ctx.fillText(label,sx+9,sy+11.5,w-16);ctx.restore();
    overlayDamage.mark(sx-2,sy-2,sx+w+2,sy+25);
  }

  function makeVisibleScene() {
    const x0=cx-width/(2*scale), x1=2*cx-x0, y0=cy-height/(2*scale), y1=2*cy-y0;
    const groups=world.groups || [],grouped=groups.length>0;
    const visible=g=>g.x+g.width/2>=x0 && g.x-g.width/2<=x1 && g.y+g.height/2>=y0 && g.y-g.height/2<=y1;
    const visibleGroups=groups.filter(visible),parks=offsiteFrames(world).filter(visible);
    const offGroups=new Set(groups.filter(g=>!effectiveGroupOnline(world,g)).map(g=>g.id));
    const offNodes=new Set(world.nodes.filter(n=>n.online===false || offGroups.has(n.groupId)).map(n=>n.id));
    const teaching=new Set(visibleGroups.filter(g=>g.showProcess).map(g=>g.id));
    const calloutPipe=world.edges.find(e=>e.id===selected && routes.has(e.id)) || world.edges.find(e=>e.id===hover?.edge && routes.has(e.id));
    const pipes=[], units=[], gauges=[];
    const occluders=[],obstacles=[];
    const screenX=x=>(x-cx)*scale+width/2,screenY=y=>(y-cy)*scale+height/2;
    const project=b=>[screenX(b[0]),screenY(b[1]),screenX(b[2]),screenY(b[3])];
    let closeup=null;
    ctx=base;ctx.setTransform(ratio,0,0,ratio,0,0);grid();worldTransform(ctx,ratio);
    for(const park of parks)drawPark(park);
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
      if(!isObjectVisible(n.id) || n.x-83>x1 || n.x+83<x0 || n.y-132>y1 || n.y+55<y0) continue;
      const kind=equipmentArtKey(n),chosen=n.id===selected,idle=offNodes.has(n.id);
      const cutaway=!isPort(n) && !n.offsiteId && kind!=='offsite' &&
        (chosen || scale>=.62 || (n.groupId===selected && scale>.26));
      const preferredDpr=budget.flowDetail===0 ? 1.5 : budget.flowDetail===1 ? 2 : 3;
      const localDpr=Math.min(window.devicePixelRatio || 1,preferredDpr,Math.sqrt(1_000_000/(WIDTH*HEIGHT*scale*scale)));
      const magnify=chosen && !placement && mode!=='move' && scale>=.6 && localDpr>Math.min(ratio,dynamicRatio)*1.12;
      if(magnify) closeup={n,kind,idle,cutaway,dpr:localDpr};
      ctx.save();ctx.translate(n.x,n.y);
      const mini=scale<.39 && !cutaway ? miniatureFamily(kind) : null;
      const size=mini?miniatureSize():1;
      occupied(n.x-83,n.y-95*size,n.x+83,n.y+64);
      if(mini) {
        ctx.globalAlpha=idle ? .48 : 1;
        ctx.drawImage(tile(mini,true),LEFT*size,TOP*size,WIDTH*size,HEIGHT*size);
        ctx.globalAlpha=1;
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
      const textBounds=paintNodeLabels(n,chosen,idle,grouped,calloutPipe,pipes);
      const small=isPort(n);
      if(cutaway) {
        const [gx,gy,gw,gh]=cutawayGeometry(n).box;
        obstacles.push(project([n.x+gx-6,n.y+gy-5,n.x+gx+gw+6,n.y+gy+gh+9]));
      } else obstacles.push(project(small?[n.x-16,n.y-18,n.x+16,n.y+15]:[n.x-47*size,n.y-79*size,n.x+47*size,n.y+17]));
      if(textBounds) obstacles.push(project(textBounds));
      if(storesMaterial(n) && n.capacity>0 && scale>.18) obstacles.push(project([n.x-29,n.y+7,n.x+61,n.y+16]));
      ctx.restore();
    }
    const controls=[];
    const canvasRect=canvas.getBoundingClientRect();
    // A short status chip below the action row only covers its own width.
    // Keep the area to its left available for the product park label.
    for(const tool of canvas.parentElement.querySelectorAll('.map-tools,.layout-buttons,#layout-status,#layout-requirement,.map-zoom,#map-hint,#fps-readout')) {
      const r=tool.getBoundingClientRect();
      if(r.width && r.height) controls.push([r.left-canvasRect.left-2,r.top-canvasRect.top-2,
        r.right-canvasRect.left+2,r.bottom-canvasRect.top+2]);
    }
    const captionBox=paintCaption(calloutPipe);
    if(captionBox) {controls.push(project(captionBox));occluders.push(captionBox);occupied(...captionBox);}
    ctx.save();ctx.setTransform(ratio,0,0,ratio,0,0);
    const annotations=layoutAnnotations(ctx,{width,height,scale,screenX,screenY,pipes,obstacles,controls,
      groups:[
        ...parks.map(group=>({group,zone:true,color:group.color})),
        ...visibleGroups.filter(g=>scale>=.35||!parks.some(p=>p.ids.has(g.id)&&p.ids.size===1)||offGroups.has(g.id)||
          g.id===selected||g.id===hover?.group).map(group=>({group,offline:offGroups.has(group.id),
          active:group.id===selected || group.id===hover?.group,color:(palette[group.type] || palette.design)[2]}))
      ]});
    paintAnnotations(ctx,annotations);
    ctx.restore();
    for(const tag of [...annotations.plots,...annotations.streams]) {
      const b=tag.box,p=screenToWorld(b[0]-1,b[1]-1),q=screenToWorld(b[2]+1,b[3]+1);
      occluders.push([p.x,p.y,q.x,q.y]);occupied(p.x,p.y,q.x,q.y);
      if(tag.edge) layers.markArtwork(Math.min(tag.x,tag.fx)-2,Math.min(tag.y,tag.fy)-2,
        Math.max(tag.x,tag.fx)+2,Math.max(tag.y,tag.fy)+2);
    }
    stats.streamLabels=annotations.streams.length;stats.visibleStreams=annotations.watched.length;
    stats.offsiteContours=parks.length;stats.groupLabels=annotations.plots.length;stats.labelLayoutRuns++;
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
    return {ribbons,coverage,units,gauges,groupStates,nodeStates,dependencies,controls,cachedBands:false,
      namesChanged:watchStreamNames(annotations.watched,calloutPipe),labelTick:world.time};
  }

  function plantStateChanged(view) {
    if(view.labelTick!==world.time) {
      view.labelTick=world.time;
      if(view.namesChanged()) return true;
    }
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
      // With only a few visible pipe sections it costs less to repaint them.
      const cacheBands=layers.compact && view.ribbons.occupiedSections>=(scale<.62?24:10);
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
    if(!pinch && (press ? press.drag && press.move : movingId)) {
      const target=moveTarget(lastPointer);
      if(target)paintMove(target,view.controls);
    }
    ctx=base;
    return erased || overlayDamage.count>0 || flowDamage.count>0 || (detailLayer.ratio>0 && view.units.some(n=>n.local));
  }

  function draw(interpolationSeconds=world.remainder ?? 0,presentation=world.time+interpolationSeconds) {
    updateSize();
    if(!width || !height) return false;
    if(updateRoutes() && autoFit && !press && !pinch) frameAll(focusId);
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
  function beginPinch(a,b) {
    const x=(a.x+b.x)/2, y=(a.y+b.y)/2;
    pinch={anchor:screenToWorld(x,y), dist:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)), scale};
    press=null;lastPointer=null;hover=null;autoFit=false;
    invalidate();
  }
  function pinchMove(a,b) {
    if(!pinch)return;
    scale=clamp(pinch.scale*Math.hypot(b.x-a.x,b.y-a.y)/pinch.dist,Math.min(fitScale,MIN_SCALE),MAX_SCALE);
    cx=pinch.anchor.x-((a.x+b.x)/2-width/2)/scale;
    cy=pinch.anchor.y-((a.y+b.y)/2-height/2)/scale;
    invalidate();handlers.onZoom?.(scale);
  }
  function resumePan(p) {
    // Anchor to the final pinch position. Lifting the remaining finger
    // cannot select, build or relocate anything, even in construction mode.
    pinch=null;lastPointer=p;
    press={p,cx,cy,drag:true};
    canvas.style.cursor='grabbing';
  }
  function startPress(p,button,shiftKey){
    pinch=null;
    if(placement || movingId) invalidateOverlay();
    press={p,cx,cy,drag:false,button};
    if(button===0 && (mode==='move' || (mode==='select' && shiftKey && handlers.onMove))) {
      const at=screenToWorld(p.x,p.y);
      const group=movingId?world.groups.find(g=>g.id===movingId):lotAt(at);
      if(group){
        const grab=!movingId;
        press.move={id:group.id,grab,dx:grab?at.x-group.x:0,dy:grab?at.y-group.y:0};
        lastPointer=p;
      }
    }
  }
  function movePointer(p) {
    lastPointer=p;
    if(placement) invalidateOverlay();
    if (press) {
      const dx=p.x-press.p.x,dy=p.y-press.p.y;
      if (Math.hypot(dx,dy)>4) press.drag=true;
      if (press.drag) {
        if(press.move){
          canvas.style.cursor=moveTarget(p)?.issue?'not-allowed':'grabbing';
          invalidateOverlay();return;
        }
        cx=press.cx-dx/scale; cy=press.cy-dy/scale;autoFit=false;
        canvas.style.cursor='grabbing';hover=null;invalidate();
      }
    } else {
      if(mode==='move' && movingId){
        canvas.style.cursor=moveTarget(p)?.issue?'not-allowed':'move';
        invalidateOverlay();return;
      }
      const at=screenToWorld(p.x,p.y);
      const next=mode==='move'?{group:lotAt(at)?.id}:pick(at);
      if(next.node!==hover?.node || next.group!==hover?.group || next.edge!==hover?.edge) invalidate();
      hover=next;
      canvas.style.cursor=mode==='move'?(next.group?'move':'grab'):mode==='pan'?'grab':mode==='select'?(hover.node || hover.edge || hover.group?'pointer':'grab'):'crosshair';
    }
  }
  function cancelPress() {
    press=null;pinch=null;lastPointer=null;hover=null;
    canvas.style.cursor=mode==='select'||mode==='pan'?'grab':mode==='move'?'move':'crosshair';
    invalidate();
  }
  function release(p) {
    if(!press){cancelPress();return;}
    if(placement)invalidateOverlay();
    // Some browsers coalesce a short drag into a down/up pair.
    if(!press.drag && Math.hypot(p.x-press.p.x,p.y-press.p.y)>4)movePointer(p);
    if(press?.move){
      const {move,drag}=press;
      const target=moveTarget(p);
      press=null;lastPointer=null;hover=null;
      canvas.style.cursor=mode==='move'?'move':'grab';
      invalidate();
      if(!target)return;
      if(!drag && move.grab){
        // Tapping a lot first makes a second tap a placement operation.
        if(mode==='move')movingId=move.id;
      }else if(target.issue)handlers.onMoveError?.(target.issue);
      else handlers.onMove?.(move.id,target.x,target.y);
      return;
    }
    const click=!press.drag && press.button===0 && mode!=='pan';
    press=null;
    canvas.style.cursor=mode==='select' || mode==='pan'?'grab':'crosshair';
    if (!click || mode==='move') return;
    const w=screenToWorld(p.x,p.y), hit=pick(w);
    if (placement) handlers.onGround?.(w.x,w.y);
    else if (hit.node!==undefined) handlers.onNode?.(hit.node);
    else if (hit.edge!==undefined && !TYPES[mode] && mode!=='build') handlers.onEdge?.(hit.edge);
    else if (hit.group!==undefined) handlers.onGroup?.(hit.group);
    else handlers.onGround?.(w.x,w.y);
  }
  const resetInput=bindMapInput(canvas,{
    start:startPress,move:movePointer,end:release,cancel:cancelPress,
    beginPinch,pinch:pinchMove,resumePan,
    leave(){lastPointer=null;if(hover || placement)invalidate();hover=null;},
    doubleClick(p){
      if(mode!=='select')return;
      const hit=pick(screenToWorld(p.x,p.y));
      if(hit.node!==undefined)focus(hit.node);
      else if(hit.group!==undefined)focus(hit.group);
      else if(hit.edge!==undefined)focus(hit.edge);
    },
    wheel(p,e){
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1);
      zoom(Math.exp(-clamp(delta,-200,200)*.0025),p.x,p.y);
    }
  });

  function onResize() {sizeDirty=true;invalidate();}
  const resizeObserver=typeof ResizeObserver==='function' ? new ResizeObserver(onResize) : null;
  if(resizeObserver) {
    resizeObserver.observe(canvas);
    for(const element of canvas.parentElement.querySelectorAll('.map-zoom,.map-tools,.layout-tools,#map-hint,#fps-readout'))
      resizeObserver.observe(element);
  }
  window.addEventListener('resize',onResize);
  updateSize();
  return {
    draw,invalidate,setRenderBudget,setUtilitiesVisible,isObjectVisible,
    // Reuse the current centre lines, including optimized layouts.
    pipeRoutes(){updateRoutes();return allRoutes;},
    getRenderStats() {return {...stats,compact:layers.compact,pixelRatio:ratio,flowPixelRatio:dynamicRatio,selectedPixelRatio:detailLayer.ratio};},
    replaceSnapshot(nextWorld) {
      // A forecast can replace all model objects while the operator is panning
      // or placing equipment. Rebind identical geometry without moving the camera.
      for(const n of nextWorld.nodes)inheritFlowPhase(byId.get(n.id),n);
      const lines=new Map(lastEdges.map(e=>[e.id,e]));
      for(const e of nextWorld.edges)inheritFlowPhase(lines.get(e.id),e);
      world=nextWorld;
      updateRoutes(undefined,true);
      cached=null;lastDrawTime=-1;lastPresentation=-1;invalidate();
    },
    setWorld(nextWorld) {
      resetInput();world=nextWorld;selected=null;
      placement=null;placementSprites=[];mode='select';movingId=null;canvas.style.cursor='grab';
      cached=null;lastDrawTime=-1;lastPresentation=-1;focus(null);
    },
    zoomBy(factor) {if (factor>0) zoom(factor);},
    geometryChanged() {
      // Keep the destination beneath the cursor. Rebuild pipe paths once,
      // in draw(), without invoking auto-fit or restarting the forecast.
      autoFit=false;hover=null;press=null;movingId=null;invalidate();
    },
    fit(precomputed) {if(precomputed instanceof Map) updateRoutes(precomputed);focus(null);},
    focus, focusGroup:focus, focusNode:focus,
    select(id) {if(selected!==id) {selected=id;invalidate();}},
    setMode(next,moveId=null) {
      if(mode==='move' || press?.move || next==='move'){press=null;hover=null;lastPointer=null;}
      mode=next || 'select';movingId=mode==='move'?moveId:null;invalidate();
      placement=GROUP_TYPES[mode] || (isBlueprintType(mode) ? designGroupSpec(mode) : null);
      placementSprites=(placement?.nodes || placement?.units || []).map(unit=>({x:unit.x,y:unit.y,
        art:equipmentArtKey({...unit,type:mode,offsiteId:placement.offsiteId})}));
      canvas.style.cursor=mode==='move'?'move':mode==='select' || mode==='pan'?'grab':'crosshair';}
  };
}

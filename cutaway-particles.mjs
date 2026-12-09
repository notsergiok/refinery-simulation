// Display particles carry shares of the solver's inventory. Positions are local
// to one vessel: there is no plant-wide particle search or particle-pair force.
import { COLORS, M, MATERIAL_PHASES } from './scenario-data.mjs';
import { cards } from './catalog.mjs';
import { QUALITATIVE_COLORS } from './qualitative-animation.mjs';

const MAX_PARCELS = 36;
const DT = 1 / 12;
const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
const mix = (a,b,t) => a+(b-a)*t;
const BANDS = [[.18,.43],[.52,.77]];
const inCatalyst = y => y>=BANDS[0][0] && y<BANDS[0][1] || y>=BANDS[1][0] && y<BANDS[1][1];
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const frac = v => v - Math.floor(v);
const massOf = stock => stock?.reduce((a,b) => a + b, 0) || 0;
const stores = new WeakMap();
const appearances = new Map(cards.flatMap(card => card.apparatus.map(a => [card.id + '/' + a.id, a.visuals])));
const families = {
  column:'tower', stripper:'tower', splitter:'tower', absorber:'tower', extractor:'tower',
  exchanger:'coil', cooler:'coil', furnace:'coil', heater:'coil', boiler:'coil',
  reactor:'bed', filter:'bed', regenerator:'bed', psa:'bed', electro:'bed',
  vessel:'settler', separator:'settler', desalter:'settler', drum:'settler',
  crudeTank:'tank', productTank:'tank', tank:'tank', sphere:'sphere', heatedTank:'tank',
  cokeSilo:'silo', rackSolid:'conveyor', conveyor:'conveyor',
  mixer:'mixer', pump:'pump', turbine:'pump', compressor:'pump',
};

function familyOf(n) {
  const shape = n.equipmentType || n.type;
  if (shape === 'cokeDrum' || /коксовая камера|камера коксования|коксовый барабан/i.test(n.label)) return 'coker';
  if (/депарафин|гидроочист|гидрирован|риформинг|изомеризац/i.test(n.label) && n.recipe) return 'bed';
  return families[shape] || 'pipe';
}

// x, y, width, height of the cut plane. Capsule ends and nozzles are functional
// features of the diagrams; the normalized coordinates also bound the particles.
const boxes = {
  tower:[-19,-73,38,72], bed:[-24,-69,48,66], coker:[-25,-71,50,68],
  tank:[-37,-55,74,54], sphere:[-29,-61,58,58], settler:[-39,-47,78,43],
  mixer:[-27,-55,54,51], coil:[-37,-51,74,48],
  pump:[-29,-44,58,40], pipe:[-39,-36,78,26],
  silo:[-29,-59,58,56], conveyor:[-39,-30,78,19],
};
const bound = (x, v) => x <= .035 && v < 0 || x >= .965 && v > 0;
function weightedIndex(weights, q) {
  let total = 0;
  for (const w of weights) total += w;
  if (total <= 0) return -1;
  let m = q * total;
  for (let i=0;i<weights.length;i++) if ((m -= weights[i]) <= 0 && weights[i]>0) return i;
  return weights.length - 1;
}
function blendIndex(pairs, q) {
  let total = 0;
  for (const pair of pairs) total += pair[1];
  let m = total*q;
  for (const [i,w] of pairs) if ((m -= w) <= 0 && w > 0) return i;
  return pairs[pairs.length-1]?.[0] ?? -1;
}
function phase(material) {
  if(typeof material === 'string') return ({gas:'gas',steam:'gas',h2:'gas',solid:'solid',heavy:'heavy',water:'water'})[material] || 'liquid';
  if (material===M.water || material===M.brine) return 'water';
  return MATERIAL_PHASES[material] || 'liquid';
}
const colorOf = material => typeof material === 'number' ? COLORS[material] : QUALITATIVE_COLORS[material];
function seedFor(id) {
  let h=0;
  for (const c of String(id)) h = (h*31+c.charCodeAt(0))|0;
  return (h>>>0)/4294967296;
}

function makeStore(n) {
  // Structure of arrays, allocated once on first inspection of this apparatus.
  const s = {x:new Float32Array(MAX_PARCELS), y:new Float32Array(MAX_PARCELS),
    vx:new Float32Array(MAX_PARCELS), vy:new Float32Array(MAX_PARCELS),
    life:new Float32Array(MAX_PARCELS), contact:new Float32Array(MAX_PARCELS),
    previousX:new Float32Array(MAX_PARCELS), previousY:new Float32Array(MAX_PARCELS),
    fraction:0, tick:null, seed:seedFor(n.id),
    feed:[], product:[], family:familyOf(n), count:0, mass:0, level:0};
  for(let i=0;i<MAX_PARCELS;i++) {
    s.x[i]=.05+.9*frac((i+.5)*.618034+s.seed);
    s.y[i]=.05+.9*frac((i+.5)*.754878+s.seed);
    s.life[i]=frac((i+.5)*.381966+s.seed);
    // Initial mobile material is distributed through an already operating vessel.
    s.contact[i]=(clamp(s.y[i]-.18,0,.25)+clamp(s.y[i]-.52,0,.25))*1.9;
    s.previousX[i]=s.x[i]; s.previousY[i]=s.y[i];
  }
  return s;
}

function updateMixture(s,n,options) {
  s.mass = massOf(n.stock);
  s.level = n.capacity > 0 ? clamp(s.mass/n.capacity,0,1) : 0;
  const demo = n.process === 'design';
  const traces = demo && options.teaching ? appearances.get(n.cardId+'/'+n.apparatusId) : null;
  s.count = demo ? (traces?.length ? MAX_PARCELS : 0) : (s.mass>1e-10 ? MAX_PARCELS : 0);
  // Stratification produces samples of small cuts without claiming a minimum
  // physical output when the solver reports none. Position jitter is fixed per unit.
  const recipe = n.recipe;
  const reacting = recipe?.inputs?.length && recipe?.outputs?.length && n.rate>0;
  for(let i=0;i<s.count;i++) {
    const q=frac((i+.5)*.618034+s.seed);
    if(traces) {
      const t=traces[i%traces.length]; s.feed[i]=t.k; s.product[i]=t.k2 || t.k;
    } else {
      const local=weightedIndex(n.stock,q);
      s.feed[i]=reacting ? blendIndex(recipe.inputs,q) : local;
      s.product[i]=reacting ? blendIndex(recipe.outputs,frac(q+.347)) : local;
    }
  }
}

// Relative draw-off heights in the cutaway, not predicted boiling temperatures.
const levels = new Map([
  [M.lightNaphtha,.16], [M.heavyNaphtha,.6], [M.lpg,.12], [M.vgo,.46],
  ...[M.naphtha,M.sweetNaphtha,'light'].map(m=>[m,.24]),
  ...[M.distillate,M.sweetDiesel,M.diesel,'oil'].map(m=>[m,.55]),
]);
function drawOffHeight(m) {
  const layer=phase(m);
  if(layer==='gas') return .08;
  return levels.get(m) ?? (layer==='heavy' || layer==='solid' ? .92 : .66);
}

function advect(s, remember) {
  const f=s.family;
  for(let i=0;i<s.count;i++) {
    let x=s.x[i], y=s.y[i], age=s.life[i];
    if(remember) { s.previousX[i]=x; s.previousY[i]=y; }
    const seed=frac(i*.618034+s.seed);
    const kind=phase(s.product[i]);
    let u=0,v=0;
    let atOutlet=false;
    if(f==='tower') {
      // Alternating tray downcomers for liquids; gas traverses the trays upward.
      const target=drawOffHeight(s.product[i]);
      const light=target < y;
      v=clamp((target-y)*.95,-.23,.16);
      const tray=Math.floor(y*6);
      u=(tray%2 ? -1:1)*.31;
      const inDowncomer=tray%2 ? x<.19:x>.81;
      if(!light && !inDowncomer) v*=.15;
      u+=.08*Math.sin((x+y+age)*TAU);
      if(Math.abs(target-y)<.065) {
        u=.28;
        atOutlet=x>.955;
      }
    } else if(f==='silo') {
      v=.19; u=.13*(.5-x);
    } else if(f==='conveyor') {
      v=.13*(.72-y);u=.23;
    } else if(f==='settler' || f==='coker') {
      const depth=kind==='gas' ? .14 : (kind==='solid' || kind==='heavy' || kind==='water' ? .84:.48);
      v=.9*(depth-y);
      u=f==='coker' && (kind==='solid'||kind==='heavy') ? .015 : .15;
    } else if(f==='bed') {
      // Drag in packed catalyst; deterministic lateral dispersion in successive pores.
      const packed=inCatalyst(y);
      const pore=(x*3.1+y*2+seed*.8)*TAU;
      u=(packed ? .09 : .025)*Math.sin(pore);
      v=packed ? .105+.055*Math.cos(pore) : .24;
      if(packed) s.contact[i]=Math.min(1,s.contact[i]+DT*(.17+.065*seed));
    } else if(f==='tank' || f==='sphere' || f==='mixer' || f==='pump') {
      const speed=(f==='mixer'||f==='pump')?.85:.22;
      u=(.5-y)*speed+.025; v=(x-.5)*speed + (kind==='gas'?-.065:.012);
    } else {
      // Axial transport: center parcels outrun those near the wall.
      u=.10+.22*(1-(2*y-1)**2); v=.04*Math.sin((x+seed)*TAU);
    }
    const drag = f==='bed' ? .37 : .22;
    s.vx[i]+=(u-s.vx[i])*drag; s.vy[i]+=(v-s.vy[i])*drag;
    x+=s.vx[i]*DT; y+=s.vy[i]*DT; age+=DT*(.08+seed*.035);
    const escaped = f==='tower' ? atOutlet : f==='bed' ? y>=.965 :
      (f==='pipe'||f==='coil'||f==='settler'||f==='coker') && x>=.97;
    if(escaped || age>=1) {
      age=0; s.contact[i]=0;
      if(f==='tower') {x=.12+.76*seed;y=.52+.19*seed;}
      else if(f==='bed') {x=.11+.78*seed;y=.035;}
      else {x=.035; y=.12+.76*seed;}
      // Do not interpolate a discharged parcel through the wall to its inlet.
      if(remember) {s.previousX[i]=x; s.previousY[i]=y;}
    }
    if(bound(x,s.vx[i])) s.vx[i]*=-.45;
    if(bound(y,s.vy[i])) s.vy[i]*=-.45;
    s.x[i]=clamp(x,.025,.975);s.y[i]=clamp(y,.025,.975);s.life[i]=age;
  }
}

// Only actual material travel advances active plant motion. A closed valve,
// suspended unit and a paused clock therefore stop their corresponding tracers.
export function sampleCutaway(n,subtick=0,options={}) {
  let s=stores.get(n);
  if(!s){s=makeStore(n);stores.set(n,s);}
  const demo=n.process==='design';
  const t=demo ? (options.time || 0) : Math.max(0,(n.travel || 0)-(1-clamp(subtick,0,1))*(n.travelRate || 0));
  const tick=Math.floor(t/DT+1e-8);
  // Material may arrive at a closed outlet. Refresh the inventory even if
  // advective travel is zero; only its visualization can be motionless.
  const stamp=Math.floor(options.time ?? t);
  if(s.stamp!==n.travel || s.sampleTime!==stamp || s.teaching!==Boolean(options.teaching) || s.tick===null) {
    updateMixture(s,n,options);
    s.stamp=n.travel;
    s.sampleTime=stamp;
    s.teaching=Boolean(options.teaching);
  }
  // Returning after a hidden period only needs a small motion transition. All
  // physical stock was advanced separately by the fixed-step material solver.
  const steps=options.offline ? 0 : Math.min(12,Math.max(0,tick-(s.tick ?? tick)));
  if(s.tick===null && !options.offline && (demo || n.travelRate>0)) advect(s,true);
  for(let i=0;i<steps;i++) advect(s,i===steps-1);
  if(!options.offline) s.fraction=clamp(t/DT-tick,0,1);
  s.tick=tick;
  return s;
}

const wall='#c7c6ae', steel='#778e91', dark='#12232b';
const statics=new Map();
function line(c,x0,y0,x1,y1,color,width=1) {
  c.beginPath();c.moveTo(x0,y0);c.lineTo(x1,y1);c.strokeStyle=color;c.lineWidth=width;c.stroke();
}
function shellPath(f) {
  const [x,y,w,h]=boxes[f], p=new Path2D();
  if(f==='sphere') {p.ellipse(0,y+h/2,w/2,h/2,0,0,TAU);return p;}
  if(f==='silo') {p.moveTo(x,y);p.lineTo(x+w,y);p.lineTo(x+w,y+h*.68);p.lineTo(x+w*.6,y+h);p.lineTo(x+w*.4,y+h);p.lineTo(x,y+h*.68);p.closePath();return p;}
  const radius=f==='pipe' || f==='conveyor' ? 3 : f==='coil' ? 3.5 : Math.min(w*.33,h*.28);
  p.moveTo(x+radius,y);p.lineTo(x+w-radius,y);
  p.quadraticCurveTo(x+w,y,x+w,y+radius);p.lineTo(x+w,y+h-radius);
  p.quadraticCurveTo(x+w,y+h,x+w-radius,y+h);p.lineTo(x+radius,y+h);
  p.quadraticCurveTo(x,y+h,x,y+h-radius);p.lineTo(x,y+radius);
  p.quadraticCurveTo(x,y,x+radius,y);p.closePath();
  return p;
}
function coilPath(c,x,y,w,h) {
  c.beginPath();
  const left=x+w*.1,right=x+w*.9,top=y+h*.2,dy=h*.21;
  c.moveTo(left,top);
  for(let j=0;j<4;j++) {
    const exit=j%2 ? left:right;
    c.lineTo(exit,top+j*dy);
    if(j<3)c.quadraticCurveTo(exit+(j%2?-4:4),top+(j+.5)*dy,exit,top+(j+1)*dy);
  }
  c.strokeStyle='#657f83';c.lineWidth=3.1;c.stroke();
}
function paintStatic(c,f,hot,shape) {
  const [x,y,w,h]=boxes[f], bottom=y+h, right=x+w;
  line(c,x+6,bottom,x+4,5,steel,2.4);line(c,right-6,bottom,right-4,5,steel,2.4);
  line(c,x,6,right,6,'#465c60',2);
  const mid=y+h*.5;
  for(const a of [-1,1]) {
    const at=a<0?x:right;
    line(c,at+4*a,mid,at,mid,steel,3.8);
    line(c,at+4*a,mid-3,at+4*a,mid+3,wall,1);
  }
  c.fillStyle=dark;c.fill(shape);
  c.save();c.clip(shape);
  const grad=c.createLinearGradient(x,y,x+w,y+h);
  grad.addColorStop(0, hot?'#514239':'#304851');grad.addColorStop(.4,'#1b2c33');grad.addColorStop(1,'#101c22');
  c.fillStyle=grad;c.fillRect(x,y,w,h);
  if(f==='tower') {
    for(let i=1;i<7;i++) {
      const row=y+i*h/7, dir=i%2, a=x+(dir?0:8), b=right-(dir?8:0);
      line(c,a,row,b,row,'#8e9e9c',1.6);
      const lip=dir?b:a;line(c,lip,row,lip,row+3,steel,1);
      for(let xx=a+3;xx<b-1;xx+=5) line(c,xx,row-1.6,xx+1,row-1.6,'#bfd0c3',1);
    }
  } else if(f==='bed') {
    for(const start of [.18,.52]){
      const by=y+h*start, bh=h*.25;
      c.fillStyle='#594d3b';c.fillRect(x,by,w,bh);
      for(let j=0;j<3;j++)for(let i=0;i<8;i++){
        c.fillStyle=(i+j)%3?'#8a7950':'#b39a69';
        c.beginPath();c.arc(x+2+(i+(j%2)*.5)*w/8,by+2+j*bh/3,1.1,0,TAU);c.fill();
      }
      line(c,x,by+bh,right,by+bh,'#a8a482',1);
    }
  } else if(f==='coil') {
    coilPath(c,x,y,w,h);
    if(hot) {
      const heat=c.createLinearGradient(0,bottom-12,0,bottom);
      heat.addColorStop(0,'rgba(211,125,62,0)');heat.addColorStop(1,'#de944d');
      c.fillStyle=heat;c.fillRect(x,bottom-12,w,12);
    }
  } else if(f==='conveyor'){
    line(c,x+3,bottom-5,right-3,bottom-5,steel,2.4);
    for(let i=0;i<6;i++) {c.beginPath();c.arc(x+5+i*(w-10)/5,bottom-4,2.2,0,TAU);c.strokeStyle=wall;c.lineWidth=.8;c.stroke();}
  } else if(f==='settler'){
    line(c,x+w*.24,y,x+w*.24,y+h*.42,steel,1.5);
    line(c,right-w*.19,y+h*.55,right-w*.19,bottom,steel,1.5);
    if(hot)for(let i=0;i<6;i++)line(c,x+w*(.32+i*.08),y+9,x+w*(.32+i*.08),y+23,'#b3a568',1);
  } else if(f==='coker') {
    for(let i=0;i<5;i++)line(c,x+2,bottom-3-i*2.7,right-2,bottom-3-i*2.7,'#4e4b46',1);
  } else if(f==='pump' || f==='mixer') {
    const cx=x+w*.5,cy=y+h*.5;
    c.strokeStyle='#81999e';c.lineWidth=1.5;c.beginPath();c.arc(cx,cy,h*.26,0,TAU);c.stroke();
    for(let i=0;i<4;i++)line(c,cx,cy,cx+h*.24*Math.cos(i*HALF_PI+.6),cy+h*.24*Math.sin(i*HALF_PI+.6),'#81999e',1.6);
  } else if(f==='tank' || f==='sphere') {
    for(let i=1;i<5;i++)line(c,right-8,bottom-i*h/5,right,bottom-i*h/5,'#8eabad');
  }
  c.restore();c.lineWidth=2;c.strokeStyle=wall;c.stroke(shape);
  line(c,x+w*.24,y-1,right-w*.24,y-1,'#f1e4c2',.7);
}

function staticArt(f,hot) {
  const key=f+(hot?'/hot':'');
  if(statics.has(key))return statics.get(key);
  const shape=shellPath(f), tile=document.createElement('canvas');
  tile.width=192;tile.height=192;
  const c=tile.getContext('2d');c.scale(2,2);c.translate(48,81);
  paintStatic(c,f,hot,shape);
  const asset={tile,shape};
  statics.set(key,asset);
  return asset;
}

function massLayer(c,level,n,box) {
  if(level<=0)return;
  const [x,y,w,h]=box;
  const fillHeight=h*level;
  const by=y+h-fillHeight;
  const m=weightedIndex(n.stock,.5);
  c.save();c.globalAlpha=.48;c.fillStyle=COLORS[m] || '#77969a';
  c.fillRect(x,by,w,fillHeight);c.restore();
  line(c,x,by,x+w,by,'#b9d1c6',1.1);
}

// A packet is one advected mass cohort. Its ink combines a translucent body,
// entrained fines and a few larger droplets/bubbles/grains. Rasterize each
// material and orientation once, so a moving packet still costs one image blit.
const SPRITE = 40, VARIANTS = 5, HEADINGS = 12;
const packetAtlases = new Map();
function noise(sequence) {
  let bits=sequence|0;
  bits=Math.imul(bits^(bits>>>16),0x45d9f3b);
  bits=Math.imul(bits^(bits>>>16),0x45d9f3b);
  return ((bits^(bits>>>16))>>>0)/4294967296;
}
function texturePacket(ctx,material,variant) {
  const kind=phase(material), tint=colorOf(material) || '#c3c9b8';
  const gas=kind==='gas', solid=kind==='solid', viscous=kind==='heavy';
  const ry=gas ? 9.2 : solid ? 7.3 : viscous ? 6.3 : 5.2;
  if(!solid && !gas) {
    // The carrier remains visible between the dense core and the fine droplets.
    ctx.save();ctx.scale(1,ry/14);
    const body=ctx.createRadialGradient(0,0,1.5,0,0,14.4);
    body.addColorStop(0,tint);body.addColorStop(.55,tint);body.addColorStop(1,'transparent');
    ctx.fillStyle=body;ctx.globalAlpha=viscous ? .32 : .22;
    ctx.fillRect(-15,-15,30,30);ctx.restore();
  }
  const total=gas ? 16 : solid ? 24 : 30;
  for(let i=0;i<total;i++) {
    const salt=variant*179+i*11+23;
    const offset=Math.sqrt(noise(salt+1)), theta=noise(salt+2)*TAU;
    const large=i>=total-3;
    const x=Math.cos(theta)*(large ? 9 : 15)*offset;
    const y=Math.sin(theta)*ry*(large ? .64 : 1)*offset;
    const r=large ? 2.1+2*noise(salt+3) : (.5+(gas ? 2 : 1.6)*noise(salt+3))*(1.2-.45*offset);
    ctx.fillStyle=tint;ctx.strokeStyle=tint;ctx.globalAlpha=.52+.43*noise(salt+5);
    ctx.beginPath();
    if(gas) {
      ctx.arc(x,y,r,0,TAU);ctx.lineWidth=.85;ctx.stroke();
      ctx.beginPath();ctx.arc(x-.25,y-.25,r*.73,Math.PI,Math.PI*1.52);
      ctx.strokeStyle='#e7f2eb';ctx.lineWidth=.65;ctx.stroke();
    } else if(solid) {
      ctx.moveTo(x-r,y+.3*r);ctx.lineTo(x-r*.35,y-r);
      ctx.lineTo(x+r*.86,y-r*.55);ctx.lineTo(x+r,y+r*.7);ctx.lineTo(x-r*.35,y+r);ctx.fill();
    } else {
      ctx.ellipse(x,y,r*(1.04+.26*noise(salt+4)),r*.88,0,0,TAU);
      if(large) {ctx.strokeStyle='#282e2d';ctx.lineWidth=1.2;ctx.stroke();}
      ctx.fill();
      if(large || i%4===0) {
        ctx.fillStyle='#f8efd2';ctx.globalAlpha=large ? .83 : .55;
        ctx.beginPath();ctx.ellipse(x-r*.16,y-r*.38,r*.41,r*.18,-.34,0,TAU);ctx.fill();
      }
    }
  }
  ctx.globalAlpha=1;
}
function atlasFor(material) {
  let atlas=packetAtlases.get(material);
  if(atlas) return atlas;
  const sheet=document.createElement('canvas'), strip=document.createElement('canvas');
  sheet.width=strip.width=SPRITE*VARIANTS;sheet.height=SPRITE*HEADINGS;strip.height=SPRITE;
  const source=strip.getContext('2d'), ctx=sheet.getContext('2d');
  for(let v=0;v<VARIANTS;v++) {
    source.save();source.translate((v+.5)*SPRITE,SPRITE/2);
    texturePacket(source,material,v);source.restore();
  }
  for(let d=0;d<HEADINGS;d++) for(let v=0;v<VARIANTS;v++) {
    ctx.save();ctx.translate((v+.5)*SPRITE,(d+.5)*SPRITE);ctx.rotate(d*TAU/HEADINGS);
    ctx.drawImage(strip,v*SPRITE,0,SPRITE,SPRITE,-SPRITE/2,-SPRITE/2,SPRITE,SPRITE);ctx.restore();
  }
  packetAtlases.set(material,sheet);
  return sheet;
}
function drawPacket(ctx,material,variant,heading,x,y,size,stretch=1) {
  const dir=(Math.round(heading*HEADINGS/TAU)+HEADINGS)%HEADINGS;
  const w=size*stretch,h=size/stretch;
  ctx.drawImage(atlasFor(material),variant*SPRITE,dir*SPRITE,SPRITE,SPRITE,x-w/2,y-h/2,w,h);
}

export function drawCutawayStatic(c,node) {
  const f=familyOf(node), [x,y,w,h]=boxes[f];
  const hot=/heater|furnace|desalter/i.test(node.equipmentType || '');
  const art=staticArt(f,hot);
  c.drawImage(art.tile,-48,-81,96,96);
  if(f==='tower' && node.recipe) {
    for(const [material] of node.recipe.outputs) {
      const elevation=y+h*drawOffHeight(material);
      line(c,x+w,elevation,x+w+4,elevation,steel,2.4);
      line(c,x+w+4,elevation-1.6,x+w+4,elevation+1.6,COLORS[material],1);
    }
  }
}

export function drawCutawayOverlay(c,node,subtick=0,allowance=24,options={}) {
  const f=familyOf(node),box=boxes[f], [x,y,w,h]=box;
  const hot=/heater|furnace|desalter/i.test(node.equipmentType || '');
  c.save();c.clip(staticArt(f,hot).shape);
  const s=allowance>0 ? sampleCutaway(node,subtick,options) : null;
  if(f==='tank'||f==='sphere'||f==='silo') {
    const level=s?.level ?? (node.capacity>0 ? clamp(massOf(node.stock)/node.capacity,0,1) : 0);
    massLayer(c,level,node,box);
  }
  if(f==='coker' && node.capacity>0 && node.stock?.[M.coke]>0) {
    // Deeper bed while filling; only actual retained coke contributes to height.
    const top=y+h*(1-clamp(node.stock[M.coke]/node.capacity,0,1));
    c.fillStyle='#77777c';c.fillRect(x,top,w,y+h-top);
    line(c,x,top,x+w,top,'#b4b1ba',1);
    c.fillStyle='#a5a1a7';
    for(let cy=top+3;cy<y+h;cy+=5)
      for(let cx=x+2;cx<x+w;cx+=6) c.fillRect(cx+(Math.floor(cy)%3),cy,1.8,1.2);
  }
  if((f==='tank' || f==='sphere' || f==='silo') && node.process!=='design' && s) {
    c.beginPath();c.rect(x,y+h*(1-s.level),w,h*s.level);c.clip();
  }
  if(options.offline)c.globalAlpha*=.5;
  const count=Math.max(0,Math.min(s?.count || 0,Math.floor(allowance)));
  for(let j=0;j<count;j++){
    const i=Math.floor((j+.5)*s.count/count);
    let u=mix(s.previousX[i],s.x[i],s.fraction), v=mix(s.previousY[i],s.y[i],s.fraction);
    let progress=s.life[i];
    if(f==='bed')progress=s.contact[i];
    if(f==='coker')progress=Math.min(1,.4*v+.8*progress);
    const seed=frac(i*.618034+s.seed), front=.20+.6*seed;
    let material=progress>front ? s.product[i]:s.feed[i];
    if(f==='tower') material=progress<.075 ? s.feed[i] : s.product[i];
    let heading=Math.atan2(s.vy[i]*h,s.vx[i]*w);
    if(f==='tank'||f==='sphere'||f==='silo') {
      if(node.process!=='design')v=1-s.level+v*s.level;
    } else if(f==='coil') {
      // The material traverses each successive coil pass before changing rows.
      const distance=u*4, row=Math.min(3,Math.floor(distance));
      u=.1+.8*(row%2 ? 1-frac(distance):frac(distance));
      v=.2+row*.21+(v-.5)*.045;
      heading=row%2 ? Math.PI : 0;
    }
    const px=x+w*u, py=y+h*v, size=(f==='coil' ? 7.5 : 10.5)*(1+.70*seed);
    const variant=i%VARIANTS, strain=1+.09*Math.sin((u+2*v+seed)*TAU);
    drawPacket(c,material,variant,heading,px,py,size,strain);
    // While contacting the catalyst, part of the cohort detaches as product.
    // Its color comes from this recipe's product distribution.
    const distance=progress-front;
    if(f==='bed' && s.feed[i]!==s.product[i] && distance>-.12 && distance<.1) {
      const bud=(distance+.12)/.22;
      const other=material===s.feed[i] ? s.product[i] : s.feed[i];
      drawPacket(c,other,(variant+2)%VARIANTS,heading,px+2*Math.sin(i),py+2.6,size*(.28+.32*(1-Math.abs(2*bud-1))));
    }
  }
  c.restore();
  return count;
}

export function drawCutaway(c,node,subtick=0,allowance=24,options={}) {
  drawCutawayStatic(c,node);
  return drawCutawayOverlay(c,node,subtick,allowance,options);
}

// Positions use the previous completed mass transfer and one interpolated local
// displacement. Slower near-wall bands shear apart packets in the fast core.
const PIPE_LIMIT=80;
const pipeSamples={count:0, x:new Float32Array(PIPE_LIMIT),y:new Float32Array(PIPE_LIMIT),
  size:new Float32Array(PIPE_LIMIT),angle:new Float32Array(PIPE_LIMIT),stretch:new Float32Array(PIPE_LIMIT),
  cell:new Uint8Array(PIPE_LIMIT),material:new Uint8Array(PIPE_LIMIT),variant:new Uint8Array(PIPE_LIMIT)};
const pipeInventory=new WeakMap();
function pipeMass(stock,materials) {
  if(!materials) return massOf(stock);
  let mass=0;
  for(const material of materials) mass+=stock[material];
  return mass;
}
function pipeMaterial(stock,materials,total,q) {
  if(!materials) return weightedIndex(stock,q);
  if(materials.length===1) return materials[0];
  let target=total*q;
  for(const material of materials) if((target-=stock[material])<=0 && stock[material]>0) return material;
  return materials[materials.length-1];
}
function inventoryFor(edge) {
  let inventory=pipeInventory.get(edge);
  if(!inventory || inventory.weight.length!==edge.cells.length) {
    inventory={weight:new Float64Array(edge.cells.length),fill:new Float64Array(edge.cells.length),mass:new Float64Array(edge.cells.length),
      total:0,occupied:0,seed:noise(Math.floor(seedFor(edge.id)*2**31))};
    pipeInventory.set(edge,inventory);
  }
  inventory.total=0;inventory.occupied=0;
  for(let j=0;j<edge.cells.length;j++) {
    const mass=pipeMass(edge.cells[j],edge.materials);
    inventory.mass[j]=mass;
    const fill=clamp(mass/Math.max(1e-9,edge.cellCapacity),0,1);
    inventory.fill[j]=fill;
    const weight=mass>1e-10 ? Math.sqrt(fill) : 0;
    inventory.weight[j]=weight;
    inventory.total+=weight;
    if(weight>0) inventory.occupied++;
  }
  return inventory;
}

// Borrowed scratch arrays are consumed immediately. The next pipe can reuse
// them, independent of plant size and the number of segments outside the map.
export function samplePipePackets(route,edge,subtick,allowance,radius=1.8,options={}) {
  const result=pipeSamples;
  result.count=0;
  if(allowance<1 || !edge.cells?.length || !route.spans.length || !route.length) return result;
  const inv=inventoryFor(edge);
  if(inv.total<=0) return result;
  const detailed=options.detailed===true, halfWidth=options.halfWidth ?? radius;
  const density=detailed ? 21 : 5;
  const count=Math.floor(Math.min(allowance,detailed ? PIPE_LIMIT : 20,Math.ceil(inv.total*density)));
  const cellLength=route.length/edge.cells.length;
  const tick=clamp(subtick,0,1);
  let quota=0,assigned=0;
  // At overview scales a line may receive fewer cohorts than it has occupied
  // volumes. Shift systematic sampling through those volumes with real travel.
  const activity=(edge.travel[0] || 0)-(1-tick)*(edge.travelRate[0] || 0);
  const start=count<inv.occupied ? frac(.5+inv.seed+activity*.43) : .5;
  for(let j=0;j<edge.cells.length;j++) {
    if(inv.weight[j]===0) continue;
    quota+=count*inv.weight[j]/inv.total;
    const end=Math.min(count,Math.floor(quota+1-start+1e-9));
    const inCell=end-assigned;
    const travel=Math.max(0,(edge.travel[j] || 0)-(1-tick)*(edge.travelRate[j] || 0));
    for(let i=0;i<inCell;i++) {
      const p=assigned+i, seed=i*67+j*139+Math.floor(inv.seed*1000);
      // A low-discrepancy sequence samples genuinely rare feed components
      // without systematically associating one component with the pipe wall.
      const material=pipeMaterial(edge.cells[j],edge.materials,inv.mass[j],frac((i+.5)/inCell+inv.seed));
      const kind=phase(material);
      const random=noise(seed+7);
      const band=(i+.5)/inCell, shuffled=frac(i*.618034+inv.seed+j*.19);
      let depth=clamp((shuffled*2-1)*.86+.13*Math.sin((travel*.26+random)*TAU),-.96,.96);
      if(kind==='gas') depth=-.42+depth*.52;
      if(kind==='solid') depth=.56+depth*.35;
      const speed=(kind==='solid' ? .79 : 1.22)-.57*depth*depth;
      // Irregular injections form compact packets separated by clear carrier.
      const along=frac(band+inv.seed+(noise(seed+11)-.5)*.8/inCell+travel*speed);
      const distance=(j+along)*cellLength;
      let k=0;
      while(k<route.spans.length-1 && distance>route.spans[k].end) k++;
      const span=route.spans[k], d=distance-span.end+span.length;
      const size=Math.min(cellLength*.65, (detailed ? 12 : 3.8)*radius*(.72+.65*random)*(.68+.32*inv.fill[j]));
      const offset=depth*Math.max(0,halfWidth-size*.25);
      result.x[p]=span.x+span.ux*d-span.uy*offset;
      result.y[p]=span.y+span.uy*d+span.ux*offset;
      result.angle[p]=Math.atan2(span.uy,span.ux);
      result.size[p]=size;
      result.stretch[p]=1+.13*Math.abs(span.ux)*(1-Math.abs(depth));
      result.material[p]=material;result.variant[p]=seed%VARIANTS;result.cell[p]=j;
    }
    assigned=end;
  }
  result.count=assigned;
  return result;
}

const channelRGB=COLORS.map(hex=>[parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5,7),16)]);
function mixtureColor(stock,total) {
  let r=0,g=0,b=0;
  for(let i=0;i<stock.length;i++) if(stock[i]>0) {
    const share=stock[i]/total, rgb=channelRGB[i];
    r+=rgb[0]*share;g+=rgb[1]*share;b+=rgb[2]*share;
  }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}
function channelStroke(c,s,from,to,offset,width) {
  const x=s.x-s.uy*offset,y=s.y+s.ux*offset;
  c.beginPath();c.moveTo(x+s.ux*from,y+s.uy*from);c.lineTo(x+s.ux*to,y+s.uy*to);
  c.lineWidth=width;c.stroke();
}
// Enlarged pipe samples expose carrier and striations. In a filled liquid
// section the carrier is continuous across the bore. Local mass and composition
// set optical density and tint; gas occupies its own lighter, translucent band.
function drawChannel(c,route,edge,subtick,halfWidth) {
  c.save();c.lineCap='butt';
  const opacity=c.globalAlpha,cellLength=route.length/edge.cells.length;
  for(let j=0;j<edge.cells.length;j++) {
    const stock=edge.cells[j], mass=massOf(stock);
    if(mass<=1e-10) continue;
    const fill=clamp(mass/edge.cellCapacity,0,1), tint=mixtureColor(stock,mass);
    const kind=phase(weightedIndex(stock,.5)), gas=kind==='gas', solid=kind==='solid';
    const travel=Math.max(0,(edge.travel[j] || 0)-(1-clamp(subtick,0,1))*(edge.travelRate[j] || 0));
    const start=j*cellLength, end=start+cellLength;
    for(const span of route.spans) {
      const base=span.end-span.length, a=Math.max(0,start-base), b=Math.min(span.length,end-base);
      if(b<=a) continue;
      c.strokeStyle=tint;
      c.globalAlpha=opacity*(gas ? .22 : solid ? .44 : .57)*(.58+.42*Math.sqrt(fill));
      channelStroke(c,span,a,b,solid ? .52*halfWidth : 0,(solid ? .88 : 2)*halfWidth);
      const bands=9;
      for(let lane=0;lane<bands;lane++) {
        const depth=(lane+.5)*2/bands-1;
        if(solid && depth<.12) continue;
        // Axial filaments shear at different velocities across the bore.
        const velocity=1.25-.71*depth*depth;
        const pulse=frac(j*.19+lane*.618034+travel*velocity);
        const center=start+pulse*cellLength-base;
        const tail=cellLength*(.12+.09*noise(lane*13+2));
        const lead=cellLength*(.09+.05*noise(lane*13+3));
        const left=Math.max(a,center-tail), right=Math.min(b,center+lead);
        if(left>=right) continue;
        const offset=depth*halfWidth;
        const g=c.createLinearGradient(span.x+span.ux*(center-tail),span.y+span.uy*(center-tail),
          span.x+span.ux*(center+lead),span.y+span.uy*(center+lead));
        g.addColorStop(0,'transparent');g.addColorStop(.58,tint);g.addColorStop(1,'transparent');
        c.strokeStyle=g;c.globalAlpha=opacity*(gas ? .36 : .63);
        channelStroke(c,span,left,right,offset,halfWidth*(.11+.10*noise(j+lane*11)));
      }
    }
  }
  c.restore();
}

export function drawPipeParcels(c,route,edge,subtick,allowance,radius=1.8,options={}) {
  const packets=samplePipePackets(route,edge,subtick,allowance,radius,options);
  if(options.detailed && packets.count) drawChannel(c,route,edge,subtick,options.halfWidth ?? radius);
  const onDraw=typeof options==='function' ? options : options.onDraw;
  const {x,y,angle,size,stretch,variant,material}=packets;
  const bounds=options.bounds;
  let visible=0;
  for(let i=0;i<packets.count;i++) {
    const margin=options.overview ? 1.65*radius : size[i]*.72*stretch[i];
    if(bounds && (x[i]+margin<bounds.x0 || x[i]-margin>bounds.x1 || y[i]+margin<bounds.y0 || y[i]-margin>bounds.y1)) continue;
    if(options.overview) {
      const cross=radius*(phase(material[i])==='gas' ? 1 : 1.24);
      const along=phase(material[i])==='solid' ? cross : cross*2.35;
      const horizontal=Math.abs(Math.cos(angle[i]))>.7;
      const w=horizontal ? along : cross,h=horizontal ? cross : along;
      c.fillStyle=COLORS[material[i]];c.fillRect(x[i]-w/2,y[i]-h/2,w,h);
    } else drawPacket(c,material[i],variant[i],angle[i],x[i],y[i],size[i],stretch[i]);
    if(onDraw) onDraw(x[i],y[i],margin);
    visible++;
  }
  return visible;
}

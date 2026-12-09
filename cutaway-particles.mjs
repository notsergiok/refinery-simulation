// Display particles carry shares of the solver's inventory. Positions are local
// to one vessel: there is no plant-wide particle search or particle-pair force.
import { COLORS, M, MATERIAL_PHASES } from './scenario-data.mjs';
import { cards } from './catalog.mjs';
import { QUALITATIVE_COLORS } from './qualitative-animation.mjs';

const MAX_PARCELS = 36;
const DT = 1 / 12;
const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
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
    life:new Float32Array(MAX_PARCELS), tick:null, seed:seedFor(n.id),
    feed:[], product:[], family:familyOf(n), count:0, mass:0, level:0};
  for(let i=0;i<MAX_PARCELS;i++) {
    s.x[i]=.05+.9*frac((i+.5)*.618034+s.seed);
    s.y[i]=.05+.9*frac((i+.5)*.754878+s.seed);
    s.life[i]=frac((i+.5)*.381966+s.seed);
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

function advect(s) {
  const f=s.family;
  for(let i=0;i<s.count;i++) {
    let x=s.x[i], y=s.y[i], age=s.life[i];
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
      u=.095*Math.sin((y*3+seed)*TAU);
      v=.13*(.7+.3*Math.cos((x*4+y*2)*TAU));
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
      age=0;
      if(f==='tower') {x=.12+.76*seed;y=.52+.19*seed;}
      else if(f==='bed') {x=.11+.78*seed;y=.035;}
      else {x=.035; y=.12+.76*seed;}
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
  for(let i=0;i<steps;i++) advect(s);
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

// Particle families have different shapes and optical densities: free gas is
// hollow, dispersed liquid has a filled nucleus and suspended solids are grainy.
function glyph(c,kind,x,y,r,color) {
  c.fillStyle=color || '#acbdba';
  if(kind==='solid') {c.fillRect(x-r,y-r,2*r,2*r);return;}
  c.beginPath();c.arc(x,y,r,0,TAU);
  if(kind==='gas'){c.strokeStyle=color || '#a5bcbc';c.lineWidth=.85;c.stroke();}
  else c.fill();
}

export function drawCutaway(c,node,subtick=0,allowance=24,options={}) {
  const f=familyOf(node),box=boxes[f];
  const hot=/heater|furnace|desalter/i.test(node.equipmentType || '');
  const art=staticArt(f,hot), [x,y,w,h]=box;
  c.drawImage(art.tile,-48,-81,96,96);
  if(f==='tower' && node.recipe) {
    for(const [material] of node.recipe.outputs) {
      const elevation=y+h*drawOffHeight(material);
      line(c,x+w,elevation,x+w+4,elevation,steel,2.4);
      line(c,x+w+4,elevation-1.6,x+w+4,elevation+1.6,COLORS[material],1);
    }
  }
  c.save();c.clip(art.shape);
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
  if(options.offline)c.globalAlpha=.5;
  const count=Math.max(0,Math.min(s?.count || 0,Math.floor(allowance)));
  for(let j=0;j<count;j++){
    const i=Math.floor((j+.5)*s.count/count);
    let u=s.x[i],v=s.y[i],progress=s.life[i];
    if(f==='bed')progress=v;
    if(f==='coker')progress=Math.min(1,.4*v+.8*progress);
    let material=progress> .25+.48*frac(i*.618034+s.seed) ? s.product[i]:s.feed[i];
    if(f==='tower') material=progress<.075 ? s.feed[i] : s.product[i];
    const kind=phase(material);
    if(f==='tank'||f==='sphere'||f==='silo') {
      if(node.process!=='design')v=1-s.level+v*s.level;
    } else if(f==='coil') {
      // The material traverses each successive coil pass before changing rows.
      const distance=u*4, row=Math.min(3,Math.floor(distance));
      u=.1+.8*(row%2 ? 1-frac(distance):frac(distance));
      v=.2+row*.21+(v-.5)*.045;
    }
    const size = kind==='gas' ? 1.65:kind==='solid'?1.2:1.45;
    glyph(c,kind,x+w*u,y+h*v,size,colorOf(material));
  }
  c.restore();
  return count;
}

// Sample stratified mass cohorts in each finite volume. Analytic advection in
// three streamlines resolves a faster core and slower wall layer without collision
// pairs. Phase and longitudinal travel come from the simulation, not wall time.
export function drawPipeParcels(c,route,edge,subtick,allowance,radius=1.8) {
  if(!edge.cells?.length || !route.spans.length || !route.length) return 0;
  const cells=edge.cells.length;
  const slots=Math.floor(Math.min(allowance,20)/cells);
  if(slots<1)return 0;
  let drawn=0;
  for(let j=0;j<cells;j++) {
    const stock=edge.cells[j],mass=massOf(stock);
    if(mass<=1e-10)continue;
    const count=Math.max(1,Math.min(slots,Math.ceil(slots*Math.sqrt(Math.min(1,mass/Math.max(edge.cellCapacity,1e-9))))));
    const travel=Math.max(0,(edge.travel[j] || 0)-(1-clamp(subtick,0,1))*(edge.travelRate[j] || 0));
    for(let i=0;i<count;i++) {
      const q=(i+.5)/count;
      const mat=weightedIndex(stock,q),kind=phase(mat);
      const depth=kind==='gas'?-.5:kind==='solid'?.65:2*frac(i*.618034+j*.381966)-1;
      const phaseSpeed=1.22-.61*depth*depth;
      const along=frac(q+travel*phaseSpeed);
      const distance=(j+along)*route.length/cells;
      let k=0;
      while(k<route.spans.length-1 && distance>route.spans[k].end)k++;
      const span=route.spans[k], d=distance-span.end+span.length;
      const offset=depth*radius*.7;
      const px=span.x+span.ux*d-span.uy*offset,py=span.y+span.uy*d+span.ux*offset;
      c.strokeStyle=COLORS[mat];c.fillStyle=COLORS[mat];
      if(kind==='gas' || kind==='solid')glyph(c,kind,px,py,radius*.7,COLORS[mat]);
      else {
        const extent=radius*(.75+Math.min(1,mass/(edge.cellCapacity || 1))*.9);
        c.beginPath();c.moveTo(px-span.ux*extent,py-span.uy*extent);c.lineTo(px+span.ux*extent,py+span.uy*extent);
        c.lineWidth=radius*1.35;c.lineCap='round';c.stroke();
      }
      drawn++;
    }
  }
  return drawn;
}

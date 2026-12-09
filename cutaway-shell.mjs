import { M, COLORS } from './scenario-data.mjs';
import { meshPath } from './flow-fields.mjs';
import { drawEquipment } from './sprites.mjs';

const TAU=Math.PI*2;
const shapes={
  tower:[-19,-73,38,72], vacuum:[-26,-73,52,72], bed:[-24,-69,48,66], coker:[-25,-71,50,68],
  tank:[-39,-53,78,52], sphere:[-29,-61,58,58], settler:[-39,-47,78,43],
  mixer:[-27,-55,54,51], coil:[-37,-51,74,48], firebox:[-32,-56,64,53],
  pump:[-24,-45,48,42],rail:[-40,-50,80,47],pipe:[-38,-34,76,23], conveyor:[-38,-31,76,21], silo:[-30,-61,60,58],
};
const types={
  column:'tower',stripper:'tower',splitter:'tower',absorber:'tower',extractor:'tower',
  reactor:'bed',filter:'bed',regenerator:'bed',psa:'bed',electro:'bed',
  exchanger:'coil',cooler:'coil',furnace:'firebox',heater:'firebox',boiler:'firebox',
  desalter:'settler',separator:'settler',drum:'settler',vessel:'settler',
  crudeTank:'tank',heatedTank:'tank',productTank:'tank',tank:'tank',sphere:'sphere',cokeSilo:'silo',
  rackLight:'rail',rackHot:'rail',rackLpg:'rail',pump:'pump',turbine:'pump',compressor:'pump',mixer:'mixer',conveyor:'conveyor',rackSolid:'conveyor',
};
function family(node) {
  const type=node.equipmentType || node.type;
  if(type==='column' && (node.key==='vac' || /вакуумн[а-яё]* колонн|колонн[а-яё]* вакуумн/i.test(node.label))) return 'vacuum';
  if(node.drumSlot!=null || type==='cokeDrum' || /камера коксования|коксовая камера/i.test(node.label)) return 'coker';
  return types[type] || 'pipe';
}
const levels=new Map([[M.lightNaphtha,.16],[M.fuelGas,.10],[M.hydrogen,.10],[M.acidGas,.10],
  [M.lpg,.16],[M.naphtha,.28],[M.sweetNaphtha,.28],[M.vgo,.46],[M.distillate,.55],[M.heavyNaphtha,.66],
  [M.sweetDiesel,.55],[M.diesel,.55],[M.atmosphericResidue,.88],[M.vacuumResidue,.88]]);
export const drawOffHeight=material=>levels.get(material) ?? .67;

function outline(f,[x,y,w,h]) {
  const p=new Path2D();
  if(f==='vacuum') {
    // Narrow packed rectification section above a broad, low-velocity flash
    // zone. The lower head leads into the vacuum residue boot.
    const u=n=>x+w*n,v=n=>y+h*n;
    p.moveTo(u(.35),y);p.quadraticCurveTo(u(.15),y,u(.15),v(.12));p.lineTo(u(.15),v(.55));
    p.quadraticCurveTo(u(.14),v(.59),u(.045),v(.65));p.quadraticCurveTo(x,v(.68),x,v(.72));
    p.lineTo(x,v(.80));p.quadraticCurveTo(x,v(.86),u(.10),v(.89));p.lineTo(u(.35),v(.95));
    p.lineTo(u(.35),v(.99));p.lineTo(u(.65),v(.99));p.lineTo(u(.65),v(.95));p.lineTo(u(.90),v(.89));
    p.quadraticCurveTo(u(1),v(.86),u(1),v(.80));p.lineTo(u(1),v(.72));
    p.quadraticCurveTo(u(1),v(.68),u(.955),v(.65));p.quadraticCurveTo(u(.86),v(.59),u(.85),v(.55));
    p.lineTo(u(.85),v(.12));p.quadraticCurveTo(u(.85),y,u(.65),y);p.closePath();return p;
  }
  if(f==='sphere' || f==='pump') {p.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,TAU);return p;}
  if(f==='silo') {p.moveTo(x,y+3);p.lineTo(x+w/2,y);p.lineTo(x+w,y+3);p.lineTo(x+w,y+h*.63);p.lineTo(x+w*.61,y+h);p.lineTo(x+w*.39,y+h);p.lineTo(x,y+h*.63);p.closePath();return p;}
  if(f==='tank') {p.moveTo(x,y+6);p.quadraticCurveTo(x+w/2,y-5,x+w,y+6);p.lineTo(x+w,y+h);p.lineTo(x,y+h);p.closePath();return p;}
  const r=f==='firebox'||f==='coil'||f==='conveyor'||f==='rail'||f==='pipe' ? 3 : Math.min(w*.38,h*.23);
  p.moveTo(x+r,y);p.lineTo(x+w-r,y);p.quadraticCurveTo(x+w,y,x+w,y+r);
  p.lineTo(x+w,y+h-r);p.quadraticCurveTo(x+w,y+h,x+w-r,y+h);p.lineTo(x+r,y+h);
  p.quadraticCurveTo(x,y+h,x,y+h-r);p.lineTo(x,y+r);p.quadraticCurveTo(x,y,x+r,y);p.closePath();return p;
}
export function line(ctx,x1,y1,x2,y2,color,width=1) {
  ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
}
function flange(c,x,y,side) {
  line(c,x,y,x+side*5,y,'#718b8e',3.6);
  line(c,x+side*5,y-2.7,x+side*5,y+2.7,'#c7c5ad',1.25);
}
function coordinates(box,points) {
  const [x,y,w,h]=box;
  return points.map(([u,v])=>[x+w*u,y+h*v]);
}
function coilPoints() {
  return [[.035,.18],[.83,.18],[.91,.22],[.91,.34],[.84,.39],[.16,.39],[.08,.44],[.08,.55],
    [.16,.60],[.84,.60],[.91,.66],[.91,.77],[.84,.82],[.04,.82]];
}
function routes(f,box,kind) {
  const path=(points,step=3)=>meshPath(coordinates(box,points),step);
  if(f==='vacuum') return {
    feed:path([[.01,.73],[.15,.73],[.30,.72],[.41,.67]]),
    up:path([[.42,.72],[.52,.62],[.49,.54],[.47,.37],[.52,.28],[.52,.10]]),
    vgo:path([[.25,.33],[.47,.36],[.66,.35],[.85,.35]]),
    residue:path([[.27,.85],[.39,.90],[.49,.93],[.50,.99]])};
  if(f==='tower') {
    const trays=[];
    for(let i=1;i<7;i++) {
      const a=i%2 ? .06 : .93, b=i%2 ? .80 : .20, weir=i%2 ? .86 : .14, h=i/7;
      // A discrete liquid film and short spill on each tray leave the open
      // inter-tray vapour space unobstructed in the cut plane.
      trays.push({height:h,film:path([[a,h-.025],[b,h-.025],[weir,h-.017],[weir,h+.025]])});
    }
    return {trays,up:path([[.50,.82],[.52,.71],[.47,.58],[.51,.45],[.49,.29],[.52,.13],[.5,.025]])};
  }
  if(kind==='reform') return {feed:path([[.06,.12],[.19,.18],[.19,.40],[.41,.4],[.48,.46],[.48,.90]]),
    product:path([[.93,.11],[.82,.20],[.82,.67],[.59,.67],[.51,.74],[.51,.90]])};
  if(f==='bed') return {feed:path([[.09,.085],[.30,.12],[.37,.19],[.37,.45],[.49,.52],[.51,.76],[.64,.86],[.92,.91]]),
    product:path([[.07,.08],[.57,.14],[.66,.25],[.64,.44],[.59,.54],[.73,.65],[.72,.82],[.92,.91]])};
  if(f==='settler') return {up:path([[.035,.46],[.25,.45],[.45,.32],[.68,.29],[.96,.29]]),
    down:path([[.035,.46],[.27,.49],[.40,.64],[.58,.81],[.80,.81],[.96,.79]])};
  if(f==='coker') return {up:path([[.10,.77],[.34,.73],[.48,.54],[.54,.31],[.48,.08]]),
    down:path([[.1,.76],[.35,.65],[.58,.72],[.6,.89],[.49,.97]])};
  if(f==='coil'||f==='firebox') return {main:path(coilPoints())};
  if(f==='mixer'||f==='pump') return {main:path([[0,.44],[.23,.41],[.37,.20],[.59,.17],[.75,.31],[.79,.53],[.68,.73],[.48,.80],[.31,.68],[.30,.48],[.48,.39],[.70,.47],[1,.55]])};
  if(f==='conveyor') return {main:path([[.02,.37],[.98,.37]])};
  if(f==='rail') return {main:path([[.015,.15],[.28,.15],[.49,.20],[.59,.30],[.59,.43],[.59,kind==='rackLpg'?.52:.72]])};
  return {main:path([[.025,.49],[.975,.49]])};
}
function rail(ctx,mesh,width,color) {
  ctx.beginPath();for(let i=0;i<mesh.length;i++){const {x,y}=mesh[i];if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}
  ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke();
}
function drawInternals(c,geometry,kind) {
  const {f,box:[x,y,w,h],paths}=geometry, right=x+w,bottom=y+h;
  const u=n=>x+w*n, v=n=>y+h*n;
  if(f==='vacuum') {
    for(const [top,base] of [[.135,.285],[.415,.555]]) {
      const left=u(.19),right=u(.81),dy=h*(base-top);
      c.fillStyle='#414f4b';c.fillRect(left,v(top),right-left,dy);
      c.save();c.beginPath();c.rect(left,v(top),right-left,dy);c.clip();
      for(let xx=left-dy;xx<right+dy;xx+=4.4){
        line(c,xx,v(top),xx+dy*.82,v(base),'#bbac89',.9);
        line(c,xx,v(top),xx-dy*.82,v(base),'#7d978f',.55);
      }
      c.restore();line(c,left,v(top),right,v(top),'#bdba9e',1);
      line(c,left,v(base),right,v(base),'#b2b9a2',1);
      const trough=base+.05;
      line(c,u(.19),v(trough-.016),u(.48),v(trough+.016),'#b6b5a2',1.2);
      line(c,u(.48),v(trough+.016),u(.82),v(trough),'#b6b5a2',1.2);
      for(const lift of [.32,.66]){
        line(c,u(lift),v(trough),u(lift),v(trough-.036),'#90a69f',.9);
        line(c,u(lift-.027),v(trough-.036),u(lift+.027),v(trough-.036),'#90a69f',.85);
      }
    }
    // Feed diffuser in the expanded flash chamber. Open space above it
    // accommodates the large specific volume of vapour under vacuum.
    line(c,u(.01),v(.77),u(.27),v(.77),'#bdac8c',1.1);
    line(c,u(.27),v(.77),u(.34),v(.73),'#bdac8c',1.1);
  } else if(f==='tower') {
    for(let i=1;i<7;i++) {
      const a=i%2?u(.03):u(.20), b=i%2?u(.80):u(.97), row=v(i/7), weir=i%2?b:a;
      line(c,a,row,b,row,'#b4beb2',1.4);
      line(c,weir,row-2,weir,row+.3,'#c9c7af',.95);
      line(c,i%2?b+2:a-2,row+.4,i%2?b+2:a-2,row+3.1,'#889a9d',.8);
      for(let xx=a+3;xx<b-2;xx+=5.5)line(c,xx,row+.2,xx+1.6,row+.2,'#344e53',.95);
    }
  } else if(f==='bed') {
    const layers=kind==='iso' ? [[.22,.58]] : kind==='dewax' ? [[.16,.13],[.38,.40]] : kind==='psa' ? [[.17,.23],[.40,.19],[.59,.20]] : [[.18,.24],[.52,.24]];
    if(kind==='reform') {
      for(const [a,b] of [[.22,.43],[.57,.78]]) {
        c.fillStyle='#685441';c.fillRect(u(a),v(.16),w*(b-a),h*.65);
        for(const n of [a,b])line(c,u(n),v(.16),u(n),v(.81),'#cfb987',1.2);
        for(let i=0;i<13;i++)line(c,u(a),v(.19+i*.045),u(b),v(.21+i*.045),'#ad8f64',.7);
      }
      line(c,u(.46),v(.17),u(.46),v(.91),'#99a9a0',1);line(c,u(.54),v(.17),u(.54),v(.91),'#99a9a0',1);
      return;
    }
    for(const [start,fraction] of layers) {
      const by=v(start),bh=h*fraction;c.fillStyle=kind==='dewax' ? '#464e46' : '#504b3a';c.fillRect(x,by,w,bh);
      c.save();c.beginPath();c.rect(x,by,w,bh);c.clip();
      for(let a=x-bh;a<right+bh;a+=4.2) {
        line(c,a,by,a+bh,by+bh,'#817457',.65);line(c,a,by,a-bh,by+bh,'#6a644e',.55);
      }
      c.restore();line(c,x,by,right,by,'#b3a27a',1);line(c,x,by+bh,right,by+bh,'#bbad88',1.4);
    }
    for(const height of kind==='iso' ? [.17,.84] : kind==='dewax' ? [.12,.33,.82] : [.13,.47,.81]) {
      line(c,u(.07),v(height),u(.93),v(height),'#889fa0',1.1);
      for(let i=0;i<7;i++) line(c,u(.13+i*.12),v(height),u(.13+i*.12),v(height)+2,'#9caaa0',.75);
    }
  } else if(f==='coil'||f==='firebox') {
    rail(c,paths.main,5.5,'#54686a');rail(c,paths.main,3.8,'#202e30');
    if(f==='coil') for(let i=0;i<4;i++) line(c,u(.25+i*.16),i%2?y:v(.29),u(.25+i*.16),i%2?v(.70):bottom,'#657c77',.6);
    else for(let i=0;i<5;i++){line(c,u(.2+i*.15),bottom-2,u(.2+i*.15),bottom-6,'#ad8466',2);line(c,u(.16+i*.15),bottom-2,u(.24+i*.15),bottom-2,'#b6a281',1.3);}
  } else if(f==='settler') {
    for(let i=0;i<7;i++) if(kind==='desalter') line(c,u(.25+i*.078),v(.19),u(.25+i*.078),v(i%2?.54:.45),'#c4ae79',1.1);
    line(c,u(.20),y,u(.20),v(.40),'#97aaa5',1.7);line(c,u(.79),v(.58),u(.79),bottom,'#9aa59f',1.7);
    for(let i=0;i<5;i++)line(c,u(.81+i*.026),v(.19),u(.85+i*.026),v(.35),'#75888a',.65);
  } else if(f==='mixer') {
    line(c,u(.5),y,u(.5),v(.78),'#a2b3aa',2.2);
    for(const n of [.4,.72]) {line(c,u(.29),v(n)-2,u(.5),v(n)+1,'#a7ac9a',2.3);line(c,u(.5),v(n)+1,u(.71),v(n)-2,'#8d9f9b',2.3);}
    for(const n of [.12,.87])line(c,u(n),v(.21),u(n),v(.81),'#6b8989',1.2);
  } else if(f==='pump') {
    const cx=u(.5),cy=v(.48);c.strokeStyle='#8caaa9';c.lineWidth=1.2;c.beginPath();c.arc(cx,cy,h*.19,0,TAU);c.stroke();
    for(let i=0;i<6;i++) {const a=i*TAU/6;c.beginPath();c.moveTo(cx+3*Math.cos(a),cy+3*Math.sin(a));c.quadraticCurveTo(cx+h*.23*Math.cos(a+.4),cy+h*.23*Math.sin(a+.4),cx+h*.27*Math.cos(a+.8),cy+h*.27*Math.sin(a+.8));c.stroke();}
  } else if(f==='coker'||f==='silo') {
    line(c,u(.09),v(.79),u(.43),v(.94),'#74817c',.9);line(c,u(.91),v(.79),u(.57),v(.94),'#74817c',.9);
    line(c,u(.43),v(.94),u(.57),v(.94),'#bdad93',1.2);
  } else if(f==='tank'||f==='sphere') {
    for(let i=1;i<7;i++) {const yy=v(i/7);line(c,right-(i%2?5:8),yy,right,yy,'#a7b2a1',.85);}
    if(kind==='heatedTank') for(let i=0;i<4;i++)line(c,u(.18),bottom-3-i*2.5,u(.73),bottom-3-i*2.5,'#a38364',.85);
  } else if(f==='rail') {
    // The loading arm carries product to the wagon fitting. The wagon is
    // mechanical context; sales inventory belongs to the loading node.
    c.beginPath();c.moveTo(u(.26),v(.45));c.lineTo(u(.83),v(.45));
    c.bezierCurveTo(u(.99),v(.45),u(.99),v(.86),u(.83),v(.86));c.lineTo(u(.26),v(.86));
    c.bezierCurveTo(u(.10),v(.86),u(.10),v(.45),u(.26),v(.45));c.closePath();
    c.fillStyle='#283c40';c.fill();c.strokeStyle='#9aa79e';c.lineWidth=1.3;c.stroke();
    rail(c,paths.main,kind==='rackHot'?6.5:4.7,'#8e9e96');rail(c,paths.main,3.8,'#273b3b');
    for(const n of [.30,.82]){c.beginPath();c.arc(u(n),v(.90),2.7,0,TAU);c.strokeStyle='#b8b8a2';c.lineWidth=1;c.stroke();}
    line(c,u(.18),v(.86),u(.91),v(.86),'#a5a99d',1.3);
    if(kind==='rackLpg') {line(c,u(.51),v(.45),u(.66),v(.45),'#c4b38b',2.5);line(c,u(.53),v(.40),u(.64),v(.40),'#b2b4a1',1.7);}
    if(kind==='rackHot') for(let i=0;i<6;i++)line(c,u(.24+i*.1),v(.73),u(.30+i*.1),v(.79),'#af8565',.8);
  } else if(f==='conveyor') {
    line(c,u(.02),v(.58),u(.98),v(.58),'#b2aa90',1.8);
    for(let i=0;i<8;i++){c.beginPath();c.arc(u(.07+i*.123),v(.74),2.1,0,TAU);c.strokeStyle='#b4b8aa';c.lineWidth=.85;c.stroke();}
  } else {
    for(const n of [.12,.87])line(c,u(n),y,u(n),bottom,'#8e9e9a',1.1);
    if(kind==='meter') {line(c,u(.41),v(.15),u(.53),v(.4),'#a2ada1',1.4);line(c,u(.41),v(.85),u(.53),v(.6),'#a2ada1',1.4);}
  }
}
const baseShapes=new Map();
function makeShape(f,kind) {
  const box=shapes[f], [x,y,w,h]=box, right=x+w,bottom=y+h;
  const outlinePath=outline(f,box), paths=routes(f,box,kind);
  const tile=document.createElement('canvas');tile.width=tile.height=288;
  const c=tile.getContext('2d');c.scale(3,3);c.translate(48,81);
  const geometry={f,kind,box,shape:outlinePath,paths,tile};
  // Cut steel and the internals are painted once. Directional flow and
  // temperatures subsequently pass over them on a separate clipped layer.
  if(f==='vacuum') {
    line(c,x+w*.18,y+h*.89,x+3,5,'#8e9b90',2.2);line(c,x+w*.82,y+h*.89,right-3,5,'#8e9b90',2.2);
  } else {
    line(c,x+5,bottom,x+2,5,'#8e9b90',2.2);line(c,right-5,bottom,right-2,5,'#8e9b90',2.2);
  }
  line(c,x,6,right,6,'#657978',2.2);
  if(f==='bed'||f==='tower'||f==='vacuum'||f==='coker') {
    line(c,0,y,0,y-3.8,'#9bada4',3.3);line(c,-2.8,y-3.8,2.8,y-3.8,'#c7c8b3',1.1);
    const ladder=f==='vacuum' ? x+w*.88 : right+3;
    const height=f==='vacuum' ? .37 : .63;
    line(c,ladder,y+h*.19,ladder,y+h*(.19+height),'#819491',.7);
    for(let i=0;i<8;i++)line(c,ladder-2,y+h*(.20+i*height/8),ladder+1,y+h*(.20+i*height/8),'#a8b1a1',.65);
  }
  flange(c,x,y+h*(f==='bed'?.09:f==='rail'?.15:f==='vacuum'?.73:kind==='atmospheric'?.73:.49),-1);
  if(f==='vacuum'){
    flange(c,x+w*.85,y+h*.35,1);
    line(c,0,bottom-.5,0,bottom+3,'#a7aea0',2.9);line(c,0,bottom+3,7,bottom+3,'#a7aea0',2.9);flange(c,7,bottom+3,1);
  }
  if(f!=='tower' && f!=='rail' && f!=='vacuum')flange(c,right,y+h*(f==='bed'?.88:.49),1);
  c.save();c.clip(outlinePath);
  const light=c.createLinearGradient(x,y,right,bottom);
  light.addColorStop(0,'#2c424a');light.addColorStop(.55,'#1c3038');light.addColorStop(1,'#111f28');
  c.fillStyle=light;c.fillRect(x,y,w,h);
  drawInternals(c,geometry,kind);c.restore();
  c.lineWidth=2.5;c.strokeStyle='#7d8f8d';c.stroke(outlinePath);
  c.lineWidth=.85;c.strokeStyle='#ddd8bd';c.stroke(outlinePath);
  const brace=f==='tower'||f==='bed'||f==='coker';
  if(brace)for(const level of [.24,.76]) {
    line(c,x-1,y+h*level,x+1.6,y+h*level,'#d7c6a9',1.4);
    line(c,right-1.6,y+h*level,right+1,y+h*level,'#d7c6a9',1.4);
  }
  return geometry;
}
export function cutawayGeometry(node) {
  const f=family(node);
  let kind=node.equipmentType || node.type;
  if(f==='tower' && (node.key==='tower' || /атмосферн[а-яё]* колонн/i.test(node.label))) kind='atmospheric';
  if(f==='bed') {
    const label=node.label || '';
    if(node.key==='reform' || /риформинг/i.test(label))kind='reform';
    else if(node.key==='iso' || /изомеризац/i.test(label))kind='iso';
    else if(node.key==='dewax' || /депарафин/i.test(label))kind='dewax';
  }
  const key=f+'/'+kind;
  let geometry=baseShapes.get(key);
  if(!geometry){geometry=makeShape(f,kind);baseShapes.set(key,geometry);}
  return geometry;
}
export function drawCutawayStatic(ctx,node) {
  if(node.offsiteId){drawEquipment(ctx,node);return;}
  const {f,kind,box:[x,y,w,h],tile}=cutawayGeometry(node);
  ctx.drawImage(tile,-48,-81,96,96);
  if(f==='vacuum') for(const [material] of node.recipe?.outputs || []) {
    if(material===M.vgo) line(ctx,x+w*.85,y+h*.35,x+w*.85+4.5,y+h*.35,COLORS[material],1.25);
    if(material===M.vacuumResidue) line(ctx,0,y+h+3,11.6,y+h+3,COLORS[material],1.25);
  }
  if(f==='tower') for(const [material] of node.recipe?.outputs || []) {
    if(kind==='atmospheric' && material===M.naphtha){
      line(ctx,0,y,0,y-3.5,COLORS[material],1.1);continue;
    }
    const yy=y+h*drawOffHeight(material);flange(ctx,x+w,yy,1);
    line(ctx,x+w+1,yy,x+w+4.4,yy,COLORS[material],1);
  }
}

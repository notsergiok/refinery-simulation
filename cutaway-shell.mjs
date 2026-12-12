import { M, COLORS } from './scenario-data.mjs';
import { meshPath } from './flow-fields.mjs';
import { drawEquipment } from './sprites.mjs';
import { drawChassis,drawTubeSheet,drawVesselSkin } from './cutaway-hardware.mjs';

const TAU=Math.PI*2;
// The vessel casing and internal hardware are static. Material and temperature
// use their own scales on top of this cool steel palette.
const metal = {
  navy:'#0a1322',
  chamber:'#152334',
  chamberLight:'#253d50',
  cutEdge:'#c8e4eb',
  rim:'#415970',
  structural:'#65859b',
  steel:'#9bb9cd',
  tray:'#b2cdd5',
  coolAccent:'#78cccf',
  channels:'#29435e',
  catalyst:'#292845',
  catalystMesh:'#887eac',
  catalystRim:'#b9a8d9',
  heating:'#dc9b68',
};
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
  if(f==='coker') {
    p.moveTo(x+w*.43,y);p.quadraticCurveTo(x+w*.06,y,x+w*.04,y+h*.16);
    p.lineTo(x+w*.04,y+h*.75);p.quadraticCurveTo(x+w*.04,y+h*.79,x+w*.14,y+h*.83);
    p.lineTo(x+w*.39,y+h*.96);p.lineTo(x+w*.39,y+h);p.lineTo(x+w*.61,y+h);
    p.lineTo(x+w*.61,y+h*.96);p.lineTo(x+w*.86,y+h*.83);p.quadraticCurveTo(x+w*.96,y+h*.79,x+w*.96,y+h*.75);
    p.lineTo(x+w*.96,y+h*.16);p.quadraticCurveTo(x+w*.94,y,x+w*.57,y);p.closePath();return p;
  }
  if(f==='tower'||f==='bed'||f==='settler') {
    const cap=f==='settler'?w*.18:w*.5, rise=f==='settler'?h*.5:h*.13;
    p.moveTo(x+cap,y);p.lineTo(x+w-cap,y);p.bezierCurveTo(x+w-cap*.44,y,x+w,y+rise*.44,x+w,y+rise);
    p.lineTo(x+w,y+h-rise);p.bezierCurveTo(x+w,y+h-rise*.44,x+w-cap*.44,y+h,x+w-cap,y+h);
    p.lineTo(x+cap,y+h);p.bezierCurveTo(x+cap*.44,y+h,x,y+h-rise*.44,x,y+h-rise);
    p.lineTo(x,y+rise);p.bezierCurveTo(x,y+rise*.44,x+cap*.44,y,x+cap,y);p.closePath();return p;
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
  line(c,x,y,x+side*5,y,metal.structural,3.6);
  line(c,x,y-1,x+side*5,y-1,metal.coolAccent,.65);
  line(c,x+side*5,y-2.7,x+side*5,y+2.7,metal.cutEdge,1.25);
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
  const path=(points,step=3)=>{
    const knots=coordinates(box,points);
    if(knots.length<3)return meshPath(knots,step);
    // Rounded bends through the feed distributors, draw-off nozzles and impeller.
    // Keep both physical endpoints. Build the mesh once per apparatus family.
    const smooth=[knots[0]];
    for(let i=1;i<knots.length;i++){
      const [a,b]=knots[i-1],[x,y]=knots[i];
      smooth.push([a*.84+x*.16,b*.84+y*.16],[a*.16+x*.84,b*.16+y*.84]);
    }
    smooth.push(knots.at(-1));return meshPath(smooth,step);
  };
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
  if(kind==='reform') return {feed:path([[.005,.1],[.15,.1],[.18,.2],[.18,.40],[.32,.40],[.5,.43]]),
    product:path([[.99,.1],[.83,.1],[.81,.20],[.81,.65],[.64,.65],[.5,.69],[.5,.93]])};
  if(f==='bed'){
    const columns=[.25,.50,.74].map((u,i)=>path([[.50,.12],[u,.15],[u,.34],
      [u+.026*(i-1),.45],[u-.024*(i-1),.53],[u,.76],[u,.81],[.50,.875]]));
    return {feed:path([[.015,.092],[.29,.092],[.50,.12]]),columns,
      product:path([[.50,.875],[.67,.9],[.98,.9]])};
  }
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
      c.fillStyle=metal.channels;c.fillRect(left,v(top),right-left,dy);
      c.save();c.beginPath();c.rect(left,v(top),right-left,dy);c.clip();
      for(let xx=left-dy;xx<right+dy;xx+=4.4){
        line(c,xx,v(top),xx+dy*.82,v(base),metal.coolAccent,.9);
        line(c,xx,v(top),xx-dy*.82,v(base),metal.coolAccent,.55);
      }
      c.restore();line(c,left,v(top),right,v(top),metal.tray,1);
      line(c,left,v(base),right,v(base),metal.tray,1);
      const trough=base+.05;
      line(c,u(.19),v(trough-.016),u(.48),v(trough+.016),metal.tray,1.2);
      line(c,u(.48),v(trough+.016),u(.82),v(trough),metal.tray,1.2);
      for(const lift of [.32,.66]){
        line(c,u(lift),v(trough),u(lift),v(trough-.036),metal.coolAccent,.9);
        line(c,u(lift-.027),v(trough-.036),u(lift+.027),v(trough-.036),metal.coolAccent,.85);
      }
    }
    // Feed diffuser in the expanded flash chamber. Open space above it
    // accommodates the large specific volume of vapour under vacuum.
    line(c,u(.01),v(.77),u(.27),v(.77),metal.tray,1.1);
    line(c,u(.27),v(.77),u(.34),v(.73),metal.tray,1.1);
  } else if(f==='tower') {
    for(let i=1;i<7;i++) {
      const a=i%2?u(.03):u(.20), b=i%2?u(.80):u(.97), row=v(i/7), weir=i%2?b:a;
      c.fillStyle=metal.channels;c.fillRect(a,row,b-a,1.9);
      line(c,a,row,b,row,metal.tray,1);
      line(c,weir,row-2,weir,row+.3,metal.coolAccent,1.0);
      line(c,i%2?b+2:a-2,row+.4,i%2?b+2:a-2,row+3.8,metal.steel,.74);
      for(let xx=a+2.4;xx<b-2;xx+=6.3){
        line(c,xx,row-1.25,xx+2.8,row-1.25,metal.steel,.75);
        line(c,xx+1.4,row-1.25,xx+1.4,row,metal.steel,.65);
      }
    }
  } else if(f==='bed') {
    const layers=kind==='iso' ? [[.22,.58]] : kind==='dewax' ? [[.16,.13],[.38,.40]] : kind==='psa' ? [[.17,.23],[.40,.19],[.59,.20]] : [[.18,.24],[.52,.24]];
    if(kind==='reform') {
      for(const [a,b] of [[.22,.43],[.57,.78]]) {
        c.fillStyle=metal.catalyst;c.fillRect(u(a),v(.16),w*(b-a),h*.65);
        for(const n of [a,b])line(c,u(n),v(.16),u(n),v(.81),metal.catalystRim,1.2);
        for(let i=0;i<13;i++)line(c,u(a),v(.19+i*.045),u(b),v(.21+i*.045),metal.catalystMesh,.7);
      }
      line(c,u(.46),v(.17),u(.46),v(.91),metal.steel,1);line(c,u(.54),v(.17),u(.54),v(.91),metal.steel,1);
      return;
    }
    for(const [start,fraction] of layers) {
      const by=v(start),bh=h*fraction,left=u(.065),width=w*.87;
      const cool=kind==='dewax';
      const bedLight=c.createLinearGradient(left,by,left+width,by+bh);
      bedLight.addColorStop(0,cool?'#173e45':'#3d3158');bedLight.addColorStop(.55,cool?'#22545b':'#524264');
      bedLight.addColorStop(1,cool?'#173642':'#302941');c.fillStyle=bedLight;c.fillRect(left,by,width,bh);
      // Pellet cross-sections in a fixed catalyst bed, retained between two
      // supported screens. Offset rows avoid a misleading woven packing.
      c.beginPath();
      for(let row=0,yy=by+1.6;yy<by+bh-.75;row++,yy+=2.8){
        for(let xx=left+1.3+(row%2)*1.7;xx<left+width-.6;xx+=3.4){
          c.moveTo(xx+.68,yy);c.ellipse(xx,yy,.68,.53,0,0,TAU);
        }
      }
      c.fillStyle=cool?'#86b5b5':'#afa2bc';c.fill();
      line(c,left,by,left+width,by,metal.steel,.85);
      line(c,left,by+bh,left+width,by+bh,cool?metal.coolAccent:metal.catalystRim,1.25);
      for(let xx=left+2;xx<left+width-1;xx+=5)line(c,xx,by+bh+.5,xx,by+bh+1.7,metal.structural,.65);
    }
    for(const height of kind==='iso' ? [.17,.84] : kind==='dewax' ? [.12,.33,.82] : [.13,.47,.81]) {
      line(c,u(.07),v(height),u(.93),v(height),metal.steel,1.1);
      for(let i=0;i<7;i++) line(c,u(.13+i*.12),v(height),u(.13+i*.12),v(height)+2,metal.steel,.75);
    }
  } else if(f==='coil'||f==='firebox') {
    if(f==='coil')drawTubeSheet(c,x,y,w,h);
    else {
      // Refractory lining and recessed burner tiles at the radiant floor.
      const lining=c.createLinearGradient(x,y,x,bottom);
      lining.addColorStop(0,'#262630');lining.addColorStop(.6,'#342d34');lining.addColorStop(1,'#654135');
      c.fillStyle=lining;c.fillRect(x,y,w,h);
      for(let row=0;row<6;row++){
        const yy=v((row+1)/7);line(c,x,yy,right,yy,'#2c2731',.48);
        for(let xx=x+3+(row%2)*5;xx<right;xx+=12)line(c,xx,yy-h/7,xx,yy,'#342a32',.44);
      }
      for(let i=0;i<5;i++){
        const xx=u(.17+i*.165);
        line(c,xx,bottom-2,xx,bottom-5,metal.heating,1.7);
        line(c,xx-1.6,bottom-4.8,xx+1.6,bottom-4.8,'#efb67d',.9);
        line(c,xx-2.4,bottom-2,xx+2.4,bottom-2,metal.steel,1);
      }
    }
    rail(c,paths.main,5.7,metal.rim);rail(c,paths.main,3.6,metal.navy);
  } else if(f==='settler') {
    for(let i=0;i<7;i++) if(kind==='desalter') line(c,u(.25+i*.078),v(.19),u(.25+i*.078),v(i%2?.54:.45),metal.catalystRim,1.1);
    line(c,u(.20),y,u(.20),v(.40),metal.steel,1.7);line(c,u(.79),v(.58),u(.79),bottom,metal.steel,1.7);
    for(let i=0;i<5;i++)line(c,u(.81+i*.026),v(.19),u(.85+i*.026),v(.35),metal.structural,.65);
  } else if(f==='mixer') {
    line(c,u(.5),y,u(.5),v(.78),metal.steel,2.2);
    for(const n of [.4,.72]) {line(c,u(.29),v(n)-2,u(.5),v(n)+1,metal.steel,2.3);line(c,u(.5),v(n)+1,u(.71),v(n)-2,metal.steel,2.3);}
    for(const n of [.12,.87])line(c,u(n),v(.21),u(n),v(.81),metal.coolAccent,1.2);
  } else if(f==='pump') {
    const cx=u(.5),cy=v(.48),diameter=Math.min(w,h),r=diameter*.32;
    c.beginPath();c.arc(cx,cy,r+1,0,TAU);c.fillStyle=metal.channels;c.fill();
    c.strokeStyle=metal.rim;c.lineWidth=1.6;c.stroke();
    const blades=kind==='compressor'?11:kind==='turbine'?13:6;
    for(let i=0;i<blades;i++) {
      const a=i*TAU/blades;
      c.save();c.translate(cx,cy);c.rotate(a);c.beginPath();c.moveTo(2,1.4);
      c.quadraticCurveTo(r*.74,-1,r,-r*.17);c.quadraticCurveTo(r*.90,r*.24,2.7,2.4);c.closePath();
      c.fillStyle=i%2?metal.structural:metal.steel;c.fill();c.restore();
    }
    c.beginPath();c.arc(cx,cy,r*.23,0,TAU);c.fillStyle=metal.navy;c.fill();c.strokeStyle=metal.steel;c.lineWidth=.8;c.stroke();
  } else if(f==='coker'||f==='silo') {
    line(c,u(.09),v(.79),u(.43),v(.94),metal.structural,.9);line(c,u(.91),v(.79),u(.57),v(.94),metal.structural,.9);
    line(c,u(.43),v(.94),u(.57),v(.94),metal.steel,1.2);
    if(f==='coker'){
      for(const top of [.20,.43,.67])line(c,u(.06),v(top),u(.94),v(top),'#334a5d',.55);
      line(c,u(.46),y,u(.46),v(.065),metal.structural,.85);line(c,u(.54),y,u(.54),v(.065),metal.structural,.85);
      line(c,u(.43),v(.07),u(.57),v(.07),metal.tray,1);
    }
  } else if(f==='tank'||f==='sphere') {
    if(f==='tank'){
      const roof=v(.12);
      line(c,u(.07),roof,u(.93),roof,metal.structural,.72);
      for(let i=0;i<5;i++){
        const xx=u(.1+i*.16);line(c,xx,roof,xx+w*.075,v(.06),'#5c7586',.60);
        line(c,xx+w*.075,v(.06),xx+w*.15,roof,'#5c7586',.60);
      }
      for(let i=1;i<5;i++){
        const yy=v(.15+i*.145);line(c,x+1.5,yy,right-1.5,yy,'#253c4c',.48);
      }
      line(c,u(.13),v(.85),u(.30),v(.85),metal.structural,1.45);line(c,u(.13),v(.85),u(.13),v(.97),metal.structural,1.45);
    }
    for(let i=1;i<7;i++) {const yy=v(i/7);line(c,right-(i%2?5:8),yy,right,yy,metal.steel,.85);}
    if(kind==='heatedTank') for(let i=0;i<4;i++)line(c,u(.18),bottom-3-i*2.5,u(.73),bottom-3-i*2.5,metal.heating,.85);
  } else if(f==='rail') {
    // The loading arm carries product to the wagon fitting. The wagon is
    // mechanical context; sales inventory belongs to the loading node.
    c.beginPath();c.moveTo(u(.26),v(.45));c.lineTo(u(.83),v(.45));
    c.bezierCurveTo(u(.99),v(.45),u(.99),v(.86),u(.83),v(.86));c.lineTo(u(.26),v(.86));
    c.bezierCurveTo(u(.10),v(.86),u(.10),v(.45),u(.26),v(.45));c.closePath();
    const car=c.createLinearGradient(x,v(.43),x,v(.86));
    car.addColorStop(0,'#718d9d');car.addColorStop(.25,'#486070');car.addColorStop(.7,'#273b4d');car.addColorStop(1,'#18283a');
    c.fillStyle=car;c.fill();c.strokeStyle=metal.steel;c.lineWidth=1.1;c.stroke();
    for(const band of [.30,.78]){
      line(c,u(band),v(.455),u(band),v(.845),'#728b9b',1.6);
      line(c,u(band)+.7,v(.457),u(band)+.7,v(.842),'#2d4254',.63);
    }
    line(c,u(.22),v(.485),u(.87),v(.485),'#a5bcc4',.48);
    rail(c,paths.main,kind==='rackHot'?6.5:4.7,metal.steel);rail(c,paths.main,3.8,metal.navy);
    for(const n of [.30,.82]){c.beginPath();c.arc(u(n),v(.90),2.7,0,TAU);c.strokeStyle=metal.steel;c.lineWidth=1;c.stroke();}
    line(c,u(.18),v(.86),u(.91),v(.86),metal.steel,1.3);
    if(kind==='rackLpg') {line(c,u(.51),v(.45),u(.66),v(.45),metal.coolAccent,2.5);line(c,u(.53),v(.40),u(.64),v(.40),metal.steel,1.7);}
    if(kind==='rackHot') for(let i=0;i<6;i++)line(c,u(.24+i*.1),v(.73),u(.30+i*.1),v(.79),metal.heating,.8);
  } else if(f==='conveyor') {
    line(c,u(.02),v(.58),u(.98),v(.58),metal.steel,1.8);
    for(let i=0;i<8;i++){c.beginPath();c.arc(u(.07+i*.123),v(.74),2.1,0,TAU);c.strokeStyle=metal.steel;c.lineWidth=.85;c.stroke();}
  } else {
    for(const n of [.12,.87])line(c,u(n),y,u(n),bottom,metal.steel,1.1);
    if(kind==='meter') {line(c,u(.41),v(.15),u(.53),v(.4),metal.steel,1.4);line(c,u(.41),v(.85),u(.53),v(.6),metal.steel,1.4);}
  }
}
const baseShapes=new Map();
function shellTile(geometry,density) {
  const {f,kind,box:[x,y,w,h],shape:outlinePath}=geometry, right=x+w,bottom=y+h;
  const tile=document.createElement('canvas');tile.width=tile.height=96*density;
  const c=tile.getContext('2d');c.scale(density,density);c.translate(48,81);
  c.lineJoin='round';drawChassis(c,geometry);
  flange(c,x,y+h*(f==='bed'?.09:f==='rail'?.15:f==='vacuum'?.73:kind==='atmospheric'?.73:.49),-1);
  if(f==='vacuum'){
    flange(c,x+w*.85,y+h*.35,1);
    line(c,0,bottom-.5,0,bottom+3,metal.steel,2.9);line(c,0,bottom+3,7,bottom+3,metal.steel,2.9);flange(c,7,bottom+3,1);
  }
  if(f!=='tower' && f!=='rail' && f!=='vacuum')flange(c,right,y+h*(f==='bed'?.88:.49),1);
  if(f==='rail'){
    drawInternals(c,geometry,kind);
    return tile;
  }
  c.save();c.clip(outlinePath);
  const light=c.createLinearGradient(x,y,right,bottom);
  light.addColorStop(0,metal.chamberLight);light.addColorStop(.55,metal.chamber);light.addColorStop(1,metal.navy);
  c.fillStyle=light;c.fillRect(x,y,w,h);
  drawInternals(c,geometry,kind);drawVesselSkin(c,geometry);c.restore();
  // Three concentric strokes read as a section through a steel wall.
  // All bevel work stays in the cached equipment tile.
  const bevel=c.createLinearGradient(x,y,right,bottom);
  bevel.addColorStop(0,'#e1f4ed');bevel.addColorStop(.16,metal.steel);bevel.addColorStop(.32,metal.structural);
  bevel.addColorStop(.53,'#476073');bevel.addColorStop(.78,'#6d91a5');bevel.addColorStop(1,'#bfd1d4');
  const rim=f==='bed'||f==='coker'?3.2:2.45;
  c.lineWidth=rim+1.9;c.strokeStyle=metal.navy;c.stroke(outlinePath);
  c.lineWidth=rim;c.strokeStyle=bevel;c.stroke(outlinePath);
  c.lineWidth=.52;c.strokeStyle='#608094';c.stroke(outlinePath);
  const brace=f==='tower'||f==='bed'||f==='coker';
  if(brace)for(const level of [.24,.76]) {
    line(c,x-1,y+h*level,x+1.6,y+h*level,metal.cutEdge,1.4);
    line(c,right-1.6,y+h*level,right+1,y+h*level,metal.cutEdge,1.4);
  }
  return tile;
}
const detailTiles=new Map();
function imageFor(geometry,ctx){
  if(Math.abs(ctx.getTransform().a)<=3.2)return geometry.tile;
  let tile=detailTiles.get(geometry);
  if(!tile){
    // Only the few close-ups visible at once receive a second resolution.
    // Six 576 px tiles occupy less than 8 MiB of RGBA buffers in total.
    if(detailTiles.size>=6)detailTiles.delete(detailTiles.keys().next().value);
    tile=shellTile(geometry,6);detailTiles.set(geometry,tile);
  }
  return tile;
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
  if(!geometry){
    const box=shapes[f];geometry={f,kind,box,shape:outline(f,box),paths:routes(f,box,kind)};
    geometry.tile=shellTile(geometry,3);baseShapes.set(key,geometry);
  }
  return geometry;
}
export function drawCutawayStatic(ctx,node) {
  if(node.offsiteId){drawEquipment(ctx,node);return;}
  const geometry=cutawayGeometry(node),{f,kind,box:[x,y,w,h]}=geometry;
  ctx.drawImage(imageFor(geometry,ctx),-48,-81,96,96);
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

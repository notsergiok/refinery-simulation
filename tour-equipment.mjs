import {chemicalArt} from './tour-chemical.mjs';
import {furnaceArt} from './tour-furnaces.mjs';
import {conversionArt} from './tour-conversion.mjs';
import {refiningArt} from './tour-refining.mjs';
import {fractionArt} from './tour-fractions.mjs';
import {serviceArt} from './tour-services.mjs';
import {drawing,project} from './tour-kit.mjs';
import {drawMachine} from './tour-machines.mjs';
import {drawHeat,heatOutlets} from './tour-heat.mjs';
import {drawProcess} from './tour-process.mjs';
import {drawRail} from './tour-rail.mjs';
import {drawStorage} from './tour-storage.mjs';
import {equipmentArtKey} from './sprites.mjs';

const towers=new Set(['column','stripper','splitter','absorber','extractor','reactor','reformer','dewaxReactor','regenerator','cokerDrum','drum','vacuumTower']);
const storage=new Set(['crudeTank','heatedTank','productTank','tank','sphere','silo','cokeSilo']);
const rail=new Set(['rackLight','rackLpg','rackSolid','rackHot','rack','roadRack','jetty','market','conveyor']);
const machines=new Set(['exchanger','desalter','vessel','meter','mixer','compressor','pump','filter','cooler','separator']);
function service(p,type){
  const h=type==='controlRoom'?44:32;
  const color=type==='fireStation'?'#b75039':'#537b9c';
  p.box(0,0,0,126,78,4,'#4b6179');
  p.box(0,0,4,118,70,h,'#566b83');
  p.box(0,0,h-4,119,71,5,color);
  for(let x=-54;x<50;x+=14){
    p.box(x,36,h-15,10,1,7,x%4?'#ffce89':'#1c374e');
    p.box(x+6,36,4,1,2,h-8,'#90acc3');
  }
  for(const y of [-16,8]){
    p.box(60,y,4,1,16,17,'#142636');
    for(let z=5;z<20;z+=2)p.box(61,y,z,1,16,.8,'#364c62');
    p.lamp(63,y,22,'#ffce99',14);
  }
  p.box(0,0,h+4,122,74,2,'#71849c');
  for(let x=-57;x<=57;x+=5)p.line([[x,-36,h+6],[x,36,h+6]],'#657c94',1.2);
  for(const x of [-33,-7,19]){
    p.box(x,-6,h+6,21,31,6,'#4c657d');
    for(const y of [-13,1]){p.disk(x,y,h+12,6,'#203142','#bdcbdc');p.disk(x,y,h+12,3,'#42546a');}
  }
  p.pipe([[-50,20,h+7],[40,20,h+7],[40,38,h+7],[40,38,9]],'#a2b9ce',4);
  p.line([[-48,-27,h+7],[-48,-27,h+37]],'#8da6b6',2);
  p.lamp(-48,-27,h+37,'#fb6458',7);
}
function basin(p){
  p.cyl(0,0,0,59,16,'#53778c');
  p.disk(0,0,16,56,'#155b71','#99a6bb',2);
  for(const r of [30,36,41,46,50])p.disk(0,0,16,r,null,'#53a6c269',1);
  p.cyl(0,0,16,8,11,'#8ca4b4');
  p.box(0,0,26,123,9,2,'#5f7588');
  p.rail([[-60,5,28],[61,5,28]],6);
  p.box(0,0,27,18,14,11,'#779db9');
  p.lamp(7,6,33);
}
function battery(p){
  for(let i=0;i<2;i++)for(let j=0;j<4;j++){
    const x=j*30-45,y=i*38-19;
    p.cyl(x,y,0,14,10,'#455772');p.cyl(x,y,10,12,83,'#83a6c3');
    for(const z of [19,45,87])p.cyl(x,y,z,12.6,2,'#325571');
    p.cyl(x,y,93,4,7,'#879db3');
    p.pipe([[x,y,100],[x,y,104],[x,y+15,107],[x,y+15,11]],'#a0c2d4',3);
  }
  for(const z of [17,74]){
    p.box(0,36,z,116,11,2,'#647f94');
    p.rail([[-58,41,z+2],[58,41,z+2]],7);p.lamp(50,42,z+7);
  }
}
function header(p){
  p.box(0,0,0,38,34,4,'#456077');
  for(const i of [-9,1,11]){
    p.pipe([[-15,i,23],[-4,i,23],[0,i,19],[0,i,7],[3,i,5],[17,i,5]],'#8aadc7',5);
    p.cyl(-9,i,23,3,5,'#c16845');p.disk(-9,i,29,4,null,'#ea7d50',1.6);
  }
}
function family(n){
  const key=equipmentArtKey(n);
  // Some compact trains use a common feed/unit/out template in the
  // flowsheet. Draw the actual duty of the combined section in the tour.
  if(n.type==='gasoline'&&n.key==='isoSep'||n.type==='diesel'&&n.key==='finish')return 'stripper';
  if(n.key==='feed'){
    if(n.type==='train:hydrocrack')return 'compressor';
    if(n.type==='train:calcine')return 'conveyor';
  }
  if(n.key==='out'){
    if(['train:fcc','train:needle','train:hydrocrack'].includes(n.type))return 'column';
    if(n.type?.startsWith('train:jet'))return 'stripper';
    if(n.type==='train:asphalt'||/^train:(atm|vac)/.test(n.type))return 'cooler';
    if(n.type==='train:steamCracker')return 'splitter';
  }
  if(key==='cooler'&&['W06','W08'].includes(n.offsiteId))return 'coolingTower';
  if(key==='cracker')return 'furnace';
  if(key==='manifold')return 'meter';
  if(n.type?.startsWith('train:vac')&&key==='column')return 'vacuumTower';
  if(n.type==='train:winter'&&key==='reactor')return 'dewaxReactor';
  if(n.type==='train:reforming'&&key==='reactor')return 'reformer';
  if(key==='inlet'||key==='outlet')return 'port';
  if(key==='gasBank'||(n.type==='train:smr'&&n.key==='out'))return 'psa';
  if(key==='waterworks')return 'clarifier';
  return key;
}

// Resolve the process and the apparatus role first. A single 'reactor'
// slot in a reference train can represent very different physical equipment.
function genericArt(type){
  const tank=storage.has(type),outlets=heatOutlets[type],port=type==='port';
  const painter=towers.has(type)?drawProcess:tank?drawStorage:outlets?drawHeat:rail.has(type)?drawRail:
    type==='psa'?battery:type==='clarifier'?basin:port?header:machines.has(type)?drawMachine:service;
  const large=!!outlets||towers.has(type)||rail.has(type);
  const height=port?30:outlets?outlets[0][2]:type==='column'?307:
    type==='vacuumTower'||type==='cokerDrum'?264:towers.has(type)?204:tank?114:81;
  return {type,large,tank,port,painter,height,outlets};
}
const duties={
  'train:jet':'Гидроочистка керосина','train:nht':'Гидроочистка нафты','train:dhds':'Гидроочистка ДТ',
  'train:fccHds':'Реактор ГО бензина КК','train:rhds':'Гидроочистка остатка','train:winter':'Депарафинизация ДТ',
  'train:iso':'Изомеризация C₅–C₆','train:butane':'Изомеризация бутанов','train:alkylate':'Контактор алкилирования',
  'train:ether':'Синтез МТБЭ','train:polyethylene':'Газофазный реактор ПЭ','train:polypropylene':'Петлевой реактор ПП',
  'train:reforming':'Реакторы риформинга и регенератор','train:propylene':'Пропан-пропиленовый сплиттер',
  'train:split':'Сплиттер нафты','train:btx':'Ректификация БТК',
};
function caption(n){
  if(n.key==='unit'){
    if(n.type?.startsWith('train:jet'))return duties['train:jet'];
    if(duties[n.type])return duties[n.type];
  }
  return n.label||n.id;
}
export function itemFor(node,group){
  // Older stored blueprints identify the same role with apparatusId.
  const role=node.key==null&&node.apparatusId?{...node,key:node.apparatusId}:node;
  const base=family(role);
  const art=conversionArt(role,group,base)??refiningArt(role,group,base)??
    fractionArt(role,group,base)??furnaceArt(role,group,base)??chemicalArt(role,group,base)??
    serviceArt(role,group,base)??genericArt(base);
  const [x,y]=project(node.x,node.y);
  // Keep short pipe runs visible between densely spaced storage/loading
  // pairs and through the second row of a combined atmospheric/vacuum unit.
  const secondRow=node.type==='avt'&&['vac','vacHeater','strip','kero'].includes(node.key);
  const size=node.type?.startsWith('dispatch:') ? .78 : secondRow ? .81 : 1;
  const height=art.height*size;
  return {x,y,group,node,label:caption(node),...art,height,size,hot:!!art.outlets?.length,
    top:y-height*.71-50,bottom:y+80,left:x-123,right:x+123,off:group?.off||node.online===false};
}

// The tour owns the atlas. No atlas allocations while the 2D editor is open.
// Reproject at native resolution for a close-up rather than scaling bitmaps.
export function spriteAtlas(){
  const sprites=new Map();
  // Bound the high-resolution cache on a long visit to a 30 Mt/y plant.
  // The smaller overview tiles can all stay resident.
  const highRes=new Set(),limit=20;
  // Read a small stencil once per sprite, independent of screen resolution.
  // Bands leave space for a label beside a slender chimney or stair tower.
  const mask=document.createElement('canvas');
  const ink=mask.getContext('2d',{willReadFrequently:true});
  function outline(tile,w,h,left,top){
    mask.width=Math.ceil(w/4);mask.height=Math.ceil(h/4);
    ink.drawImage(tile,0,0,w/4,h/4);
    const data=ink.getImageData(0,0,mask.width,mask.height).data;
    const rows=[];
    for(let row=0;row<mask.height;row++){
      let lo=mask.width,hi=-1;
      for(let i=0;i<mask.width;i++)if(data[(row*mask.width+i)*4+3]>85){
        lo=Math.min(lo,i);hi=Math.max(hi,i);
      }
      if(lo<=hi)rows.push([lo*4-left,row*4-top,(hi+1)*4-left,(row+1)*4-top]);
    }
    const width=mask.width;
    // Retain alpha only, so open frames and gaps between columns can
    // be tapped through as well. Never read pixels during a gesture.
    const pixels=new Uint8Array(width*mask.height);
    for(let i=0;i<pixels.length;i++)pixels[i]=data[i*4+3];
    return {rows,contains(x,y){
      const i=Math.floor((x+left)/4),j=Math.floor((y+top)/4);
      return i>=0&&i<width&&pixels[j*width+i]>64;
    }};
  }
  function render(p,u,resolution,detail,allowHigh){
    const {ctx}=p;
    if(u.off)ctx.globalAlpha=.46;
    const vector=detail&&resolution>2.05;
    const ratio=detail&&allowHigh&&resolution>.8&&!vector?2:1;
    let s=sprites.get(u.type);
    if(!s||s.ratio<ratio){
      const w=u.port?68:246,h=u.port?84:u.large?370:227;
      const left=w/2,top=h-(u.port?32:80);
      const tile=document.createElement('canvas');
      tile.width=w*ratio;tile.height=h*ratio;
      const ctx=tile.getContext('2d');ctx.scale(ratio,ratio);ctx.translate(left,top);
      u.painter(drawing(ctx),u.type);
      if(s)s.tile.width=0;
      s={tile,left,top,w,h,ratio,stencil:s?.stencil??outline(tile,w,h,left,top)};sprites.set(u.type,s);
    }
    if(ratio===2){
      highRes.delete(u.type);highRes.add(u.type);
      if(highRes.size>limit){
        const key=highRes.values().next().value,old=sprites.get(key);
        highRes.delete(key);
        const tile=document.createElement('canvas');
        tile.width=old.w;tile.height=old.h;
        tile.getContext('2d').drawImage(old.tile,0,0,old.w,old.h);
        old.tile.width=0;old.tile=tile;old.ratio=1;
      }
    }
    const k=u.size;
    if(!u.outline){
      u.outline=k===1?s.stencil.rows:s.stencil.rows.map(row=>row.map(v=>v*k));
      u.contains=s.stencil.contains;
    }
    if(vector){
      ctx.save();ctx.translate(u.x,u.y);ctx.scale(k,k);u.painter(p,u.type);ctx.restore();
    }else{
      ctx.drawImage(s.tile,u.x-s.left*k,u.y-s.top*k,s.w*k,s.h*k);
    }
    if(u.off)ctx.globalAlpha=1;
  }
  return {
    paint(p,list,resolution,detail){
      const allowHigh=detail&&(list.length<=limit||new Set(list.map(u=>u.type)).size<=limit);
      for(const u of list)render(p,u,resolution,detail,allowHigh);
    },
    dispose(){
      mask.width=0;highRes.clear();
      for(const s of sprites.values())s.tile.width=0;
      sprites.clear();
    }
  };
}

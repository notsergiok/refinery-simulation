import {shell} from './tour-machines.mjs';

// Fixed beds share details, but their envelopes and associated pipework
// distinguish the different services. These are illustrative configurations.
const beam='#47647e',steel='#8eabbf',silver='#b3c9d8',blue='#257b9f',gold='#ebb357',navy='#1d3449';
const arc=(x,y,z,r)=>Array.from({length:17},(_,i)=>{
  const t=Math.PI*i/16-.35;
  return [x+r*Math.cos(t),y+r*Math.sin(t),z];
});

function base(p){
  p.box(0,0,0,140,95,4,['#344963','#263853','#1b2d42']);
  for(const x of [-63,63])p.box(x,0,4,3,86,1,steel);
}
function ladder(p,x,y,low,high){
  for(const d of [-4,4])p.line([[x+d,y,low],[x+d,y,high+6],[x+d,y-4,high+6]],steel,1.7);
  for(let z=low+3;z<=high;z+=4)p.line([[x-4,y,z],[x+4,y,z]],silver,1);
  for(let z=low+14;z<=high;z+=11)p.line(arc(x,y,z,5.5),gold,1);
}
function rack(p,x,y,z,width,depth){
  const a=x-width/2,b=x+width/2,c=y-depth/2,d=y+depth/2;
  for(const X of [a+2,b-2]){
    for(const Y of [c+2,d-2])p.box(X,Y,4,3,3,z-4,beam);
    p.line([[X,c+2,5],[X,d-2,z],[X,c+2,z],[X,d-2,5]],steel,1.7);
  }
  p.box(x,y,z-4,width,depth,4,beam);
  p.line([[a,d,z],[b,d,z],[b,c,z]],silver,1.5);
  p.rail([[a,c,z],[a,d,z],[b,d,z],[b,c,z]],7);
  p.lamp(a+6,d,z+3,'#ffd398',11);
}

function bed(p,x,y,r,h,walks,metal=steel){
  p.cyl(x,y,4,r+5,5,beam);
  p.cyl(x,y,9,r-1,18,navy);
  for(let t=-.35;t<2.9;t+=.52){
    const X=k=>x+k*Math.cos(t),Y=k=>y+k*Math.sin(t);
    p.line([[X(r+4),Y(r+4),9],[X(r-1),Y(r-1),27]],beam,3);
    p.disk(X(r+3),Y(r+3),9,1,silver);
  }
  p.cyl(x,y,26,r,h-26,metal);
  for(let z=27;z<h;z+=12){
    p.line(arc(x,y,z,r),'#12294378',.9);
    p.line(arc(x,y,z+1,r),'#e0ecf685',.6);
  }
  for(const t of [.4,1.25,2.1,2.6]){
    const X=x+r*Math.cos(t),Y=y+r*Math.sin(t);
    p.line([[X,Y,27],[X,Y,h]],'#2d47644a',1);
  }
  // Elliptical head, bolted closure and inlet neck.
  const [u,v]=p.pt(x,y,h);
  const g=p.ctx.createRadialGradient(u-r*.35,v-r*.42,.5,u,v,r);
  g.addColorStop(0,'#fbffff');g.addColorStop(.52,metal);g.addColorStop(1,'#3c526d');
  p.disk(x,y,h,r,g,'#dae6f3',1);
  p.cyl(x,y,h+1,r*.4,4,beam);
  p.cyl(x,y,h+5,r*.48,3,silver);
  for(let i=0;i<12;i++)p.disk(x+r*.4*Math.cos(i*Math.PI/6),y+r*.4*Math.sin(i*Math.PI/6),h+8,1,navy);
  p.cyl(x,y,h+8,r*.23,5,steel);

  for(const z of walks){
    for(let i=0;i<5;i++){
      const t=i*Math.PI/5;
      p.line([[x+r*Math.cos(t),y+r*Math.sin(t),z-13],[x+(r+9)*Math.cos(t),y+(r+9)*Math.sin(t),z]],beam,2.2);
    }
    const rim=arc(x,y,z,r+9);
    p.poly([...rim,...arc(x,y,z,r).reverse()],beam,steel,.7);
    p.line(rim,navy,3);p.rail(rim,7,gold,6);
    p.lamp(...rim[11],'#ffbc75',11);
    p.pipe([[x,y+r,z+7],[x,y+r+4,z+7]],beam,6);
    p.line([[x,y+r+4,z+7],[x,y+r+5,z+7]],silver,4);
  }
}

function feed(p,x,y,h,out,d=6){
  const s=Math.sign(out-x);
  p.pipe([[x,y,h+12],[x,y,h+20],[x+4*s,y,h+24],[out-5*s,y,h+24],
    [out,y,h+19],[out,y,23],[out,y+5,18],[out,43,18],[69*s,43,18]],silver,d);
  for(let z=29;z<h+9;z+=34)p.cyl(out,y,z,d*.68,2.4,beam);
}

function hydrotreaters(p,type){
  base(p);
  const diesel=type==='dieselHds',jet=type==='jetHds';
  const x=jet?15:-6,y=-7,r=diesel?29:jet?17:21,h=diesel?213:jet?171:131;
  bed(p,x,y,r,h,diesel?[66,124,h-8]:[61,h-8],diesel?'#a4bbc9':steel);
  feed(p,x,y,h,jet?55:43,diesel?8:6);
  ladder(p,x+r*.6,y+r+8,6,h-7);
  // Insulated injection header and smaller branches to the bed levels.
  const hx=x-r-18;
  p.pipe([[-69,33,15],[hx,33,15],[hx,33,h-26]],blue,4);
  for(let z=h-26;z>39;z-=diesel?58:48){
    p.pipe([[hx,33,z],[x-r*.6,33,z],[x-r*.6,y+r*.78,z]],steel,3);
    p.cyl(hx,33,z-8,3.8,4,'#b86e46');
  }
  if(diesel){
    for(const X of [-62,-44])for(const Y of [-20,1])p.box(X,Y,4,2.5,2.5,199,beam);
    for(let z=16;z<196;z+=25){
      p.box(-53,-10,z,21,22,2,beam);
      if(z===191)break;
      p.line([[-62,1,z],[-44,1,z+23],[-62,1,z+23],[-44,1,z]],silver,1.3);
    }
    ladder(p,-53,3,4,196);
    p.line([[-61,1,196],[-61,1,233],[-41,1,233]],steel,2);
    p.lamp(-41,1,232,'#a6efff',15);
  }else if(jet){
    // Short trim exchanger on a separate pair of saddles.
    for(const X of [-52,-26])p.box(X,-20,4,7,28,16,beam);
    shell(p,-39,-20,33,48,13,undefined,false,4);
    p.pipe([[-61,-20,33],[-67,-20,33],[-67,-20,55],[-2,-20,55],[-2,-7,55]],silver,4.5);
    p.pipe([[-39,-20,44],[-39,-20,77],[-28,-20,83],[-9,-20,83],[-9,-6,83],[0,-6,83]],steel,4);
    p.cyl(-39,-20,50,3.8,3,blue);
  }else{
    // A small service platform for catalyst unloading.
    rack(p,-47,-11,35,33,36);
    ladder(p,-59,11,4,35);
    p.box(-54,-14,35,3,3,116,steel);
    p.line([[-54,-14,113],[-33,-14,151],[-54,-14,151],[-14,-14,151]],gold,2.6);
    p.lamp(-54,-14,153,'#ff7549',10);
    for(const X of [14,48])p.box(X,32,4,4,18,8,beam);
    shell(p,32,32,18,54,9,undefined,true,3);
    p.pipe([[21,32,26],[21,32,48],[21,19,48],[4,19,48],[4,11,48]],steel,3.5);
    p.cyl(21,32,33,4.5,4,blue);
    p.lamp(-32,8,37,'#ffbc70',12);
  }
}

function pretreatment(p,type){
  base(p);
  const guard=type==='metalGuard',h=guard?135:98;
  const xs=guard?[-32,32]:[-27];
  // Paired guard vessels or a short selective hydrogenation bed with
  // a recirculation skid. Keep the common header clear of the access side.
  p.pipe([[-66,-32,20],[-66,-32,h+24],[60,-32,h+24],[60,-32,17]],steel,6);
  for(const x of xs){
    bed(p,x,-4,guard?24:26,h,[h-7],guard?'#738ea6':silver);
    p.pipe([[x,-4,h+12],[x,-4,h+19],[x,-9,h+24],[x,-32,h+24]],silver,6);
    p.pipe([[x,-4,16],[x,42,16],[guard?(x<0?32:68):0,42,16]],steel,6);
    p.cyl(x,31,16,5,6,blue);
    p.disk(x,31,23,6,null,gold,2.1);
    ladder(p,x-11,27,6,h-7);
  }
  if(guard){
    rack(p,0,31,64,112,14);
    for(const x of [-60,60])p.lamp(x,-32,h+24,'#90edff',12);
  }else{
    rack(p,32,-6,58,55,44);
    for(const x of [20,43])p.box(x,-6,58,6,23,10,beam);
    shell(p,32,-6,76,48,11,undefined,true,4);
    p.box(30,17,5,45,22,8,beam);
    shell(p,36,17,22,32,9,['#365973','#258ab8','#87ceea','#17628f','#134669','#1c2b49']);
    p.pipe([[20,17,22],[11,17,22],[11,17,82],[20,17,82],[20,-6,82]],silver,5);
    p.pipe([[17,17,22],[17,42,22],[0,42,22],[0,42,16]],blue,5);
  }
}

function heavyBed(p,type){
  base(p);
  const resid=type==='residueHds',n=resid?3:2;
  for(let i=0;i<n;i++){
    const x=(i-(n-1)/2)*(resid?47:65),h=resid?194+i*14:201-i*22;
    bed(p,x,-12,resid?19:26,h,[h-8],resid?'#8097a9':silver);
    const side=i===0?-1:1;
    feed(p,x,-12,h,resid&&i===1?23:side*66,6);
    for(let j=0;j<2;j++){
      const X=x-7+j*5,Z=h-32-j*61;
      p.pipe([[X,resid?5:12,Z],[X,19+j*4,Z],[X,19+j*4,13],[X,43,13]],j?blue:steel,3.5);
    }
  }
  const levels=resid?[40,103,171]:[58,115,164];
  for(const z of levels)rack(p,0,31,z,132,15);
  if(resid){
    // A common maintenance gantry spans the catalyst hatches.
    for(const x of [-66,66])p.box(x,35,165,4,4,104,beam);
    p.box(0,35,265,137,10,5,beam);
    p.line([[-68,40,269],[68,40,269]],gold,1.5);
    for(const x of [-54,-12,39]){
      p.box(x,35,270,14,13,8,'#c88044');
      p.line([[x,35,265],[x,35,237]],steel,1.3);
      p.cyl(x,35,233,2,4,gold);
    }
    p.lamp(-65,39,269,'#ff6a44',12);
  }
  ladder(p,resid?21:0,41,5,levels[2]);
}

function dewax(p){
  base(p);
  bed(p,9,-13,24,179,[46,145],'#9eb6ca');
  feed(p,9,-13,179,-36,7);
  ladder(p,29,11,6,147);
  rack(p,0,19,60,86,30);
  for(const x of [-24,1,26]){
    p.box(x,24,60,24,23,11,steel);
    p.disk(x,24,71,10,navy,silver,1);
    for(let i=0;i<6;i++){
      const t=i*Math.PI/3;
      p.line([[x,24,71],[x+7*Math.cos(t),24+7*Math.sin(t),71]],steel,3.5);
    }
    p.disk(x,24,72,3,blue);
  }
  // A dedicated bypass around the catalytic reactor and an outlet cooler.
  p.pipe([[-69,41,16],[-55,41,16],[-55,41,89],[-48,41,96],[47,41,96],[54,41,89],
    [54,41,16],[68,41,16]],blue,6);
  for(const x of [-55,54]){
    p.cyl(x,41,45,6,11,steel);p.cyl(x,41,56,5,2,navy);
    p.cyl(x,41,58,2,6,steel);p.disk(x,41,64,7,null,gold,2.2);
  }
  p.lamp(-52,42,91,'#76deff',15);
}

function isomer(p,type){
  base(p);
  const c4=type==='butaneIso',h=c4?192:129;
  const beds=c4?[0]:[-27,27];
  for(const x of beds){
    bed(p,x,-15,c4?23:17,h,[h-5]);
    feed(p,x,-15,h,x<0?-60:60);
  }
  for(const z of [41,86,h-7])rack(p,0,23,z,c4?82:119,18);
  for(let z=16;z<=30;z+=7)p.pipe([[-67,41,z],[64,41,z],[64,-4,z]],z===23?blue:steel,4);
  for(const x of c4?[0]:[-27,27]){
    p.pipe([[x,-12,14],[x,16,14],[x+15,16,14],[x+15,16,65],
      [x+8,16,72],[x,16,72],[x,0,72]],silver,4.5);
    p.cyl(x+15,16,56,4,3,blue);
  }
  ladder(p,0,36,7,h-7);
  if(c4){
    for(const x of [-52,50])bed(p,x,0,10,69,[],blue);
  }else{
    for(const x of [-46,45]){
      p.lamp(x,30,h-4,'#85dbff',12);
      for(const z of [41,86])p.line([[x-10,31,z],[x+10,31,z+36],[x-10,31,z+36],[x+10,31,z]],beam,1.6);
    }
    for(const x of [-27,27]){
      p.box(x,1,5,32,31,23,blue);
      for(let i=0;i<5;i++)p.box(x-10+i*5,17,11,1,2,12,steel);
    }
  }
}

function contactor(p){
  base(p);
  // A horizontal acid contactor with end drive under a raised settling drum.
  rack(p,0,-21,78,123,51);
  for(const x of [-29,28])p.box(x,-22,78,10,34,12,steel);
  shell(p,0,-22,99,90,16,undefined,true,3);
  p.pipe([[25,-22,113],[25,-22,127],[19,-22,132],[-56,-22,132],[-63,-22,126],[-63,-22,25],[-37,-22,25]],silver,8);
  p.pipe([[43,-22,100],[62,-22,100],[67,-17,100],[67,17,100],[67,22,94],[67,22,35],[36,22,35]],steel,7);
  p.lamp(54,-22,110,'#ffba66',15);
  for(const x of [-21,25])p.box(x,19,4,11,39,16,beam);
  shell(p,4,19,37,75,23,undefined,false,3);
  p.box(-51,18,5,27,26,21,beam);
  p.box(-51,18,26,23,23,22,blue);
  for(let x=-61;x<=-41;x+=3)p.box(x,18,28,1,25,21,steel);
  p.pipe([[-39,18,37],[-31,18,37]],gold,11);
  p.pipe([[-11,19,57],[-11,19,65],[-11,-22,65],[-11,-22,84]],silver,7);
  p.pipe([[-26,35,34],[-26,45,34],[31,45,34],[31,35,34]],steel,4);
  for(const x of [-22,2,26]){
    p.cyl(x,45,33,4,7,navy);p.cyl(x,45,40,2,5,steel);
    p.disk(x,45,45,5,null,x===2?'#ed6d43':gold,1.7);
    p.line([[x-5,45,45],[x+5,45,45]],gold,1.1);
  }
  for(const [x,y,w] of [[47,-22,50],[-42,-23,42]]){
    p.cyl(x,y,5,7,w,beam);p.cyl(x,y,w+5,7,2,silver);
    p.pipe([[x,y,w+7],[x,y,w+13],[x,4,w+13],[x,4,37]],silver,3);
  }
  ladder(p,-53,3,5,78);p.lamp(-25,42,46,'#ffc474',15);
}

const families={
  'train:nht':'naphthaHds','train:jet':'jetHds','train:dhds':'dieselHds','train:fccHds':'naphthaHds',
  'train:rhds':'residueHds','train:iso':'naphthaIso','train:butane':'butaneIso','train:alkylate':'acidContactor',
  'train:winter':'dieselDewax',
  '2.01':'naphthaHds','2.02':'naphthaHds','2.03':'jetHds','2.04':'dieselHds','2.05':'dieselHds',
  '2.06':'gasOilHds','2.07':'gasOilHds','2.08':'residueHds','3.03':'naphthaIso','3.04':'butaneIso',
  '3.05':'acidContactor','6.01':'dieselHds','6.02':'dieselHds'
};
const art={
  dieneHds:[pretreatment,122],metalGuard:[pretreatment,159],
  naphthaHds:[hydrotreaters,155],jetHds:[hydrotreaters,195],dieselHds:[hydrotreaters,237],
  gasOilHds:[heavyBed,225],residueHds:[heavyBed,278],dieselDewax:[dewax,203],
  naphthaIso:[isomer,153],butaneIso:[isomer,216],acidContactor:[contactor,132]
};

export function refiningArt(node,group,baseType){
  if(baseType!=='reactor'&&baseType!=='dewaxReactor')return null;
  const key=node.type??group?.type;
  const code=node.cardId??group?.cardId??(key?.startsWith('card:')?key.split(':')[1]:null);
  let type=families[key]??families[code];
  if(key==='gasoline')type=({hds:'naphthaHds',iso:'naphthaIso'})[node.key];
  if(key==='diesel')type=({hds:'dieselHds',dewax:'dieselDewax'})[node.key];
  if(key?.startsWith('train:jet'))type='jetHds';
  if(code==='2.02'&&node.key==='a')type='dieneHds';
  if(code==='2.08'&&node.key==='d')type='metalGuard';
  if(code==='6.01'&&node.key==='i')type='dieselDewax';
  if(!Object.prototype.hasOwnProperty.call(art,type))return null;
  const [painter,height]=art[type];
  return {type,painter,height,large:true};
}

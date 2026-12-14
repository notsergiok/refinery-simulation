// Utility skids have different physical silhouettes even when the process
// model represents all of them as a single meter, filter or transfer node.
const steel='#85a4bd',blue='#287cb2',ivory='#b4c9d8',slate='#435d75',dark='#172d44';
const slab=p=>p.box(0,0,0,134,90,4,slate);
function cabinet(p,x,y,z){
  p.box(x,y,z,22,12,27,'#7d96a6');
  p.box(x,y+6,z+16,15,1,8,dark);
  for(let d=-1;d<2;d++)p.lamp(x+d*5,y+7,z+20,d===1?'#f9b054':'#43e9ff',4);
  for(let i=0;i<4;i++)p.line([[x-8,y+6.6,z+4+2*i],[x+4,y+6.6,z+4+2*i]],slate,1);
  p.box(x,y,z+27,24,14,1.5,ivory);
}
function vessel(p,x,y,r,h,paint){
  p.cyl(x,y,4,r+1,4,slate);
  p.cyl(x,y,8,r-2,6,dark);
  p.cyl(x,y,14,r,2,paint);
  p.cyl(x,y,16,r+.8,2,steel);
  p.cyl(x,y,18,r,h-6,paint);
  p.cyl(x,y,12+h,r+.8,2,steel);
  const [u,v]=p.pt(x,y,h+14);
  const cap=p.ctx.createRadialGradient(u-r*.3,v-r*.42,0,u,v,r);
  cap.addColorStop(0,'#d9f2ff');cap.addColorStop(.48,paint);cap.addColorStop(1,slate);
  p.disk(x,y,h+14,r,cap,steel,.85);
  p.cyl(x,y,h+14,4,4,paint);
  p.cyl(x,y,18+h,4,3,ivory);
  p.disk(x,y,21+h,4.5,slate,steel);
}

// Duty and standby flowmeters with isolation valves on the common headers.
function waterMeter(p){
  slab(p);
  for(const x of [-52,52]){
    for(const y of [-20,18])p.box(x,y,4,15,17,12,slate);
    p.pipe([[x,-31,21],[x,31,21]],blue,12);
    p.pipe([[x,0,21],[x*1.33,0,21]],blue,11);
  }
  for(const y of [-20,18]){
    p.pipe([[-52,y,21],[52,y,21]],ivory,10);
    p.pipe([[-16,y,21],[16,y,21]],blue,16);
    for(const x of [-16,16])p.pipe([[x-1,y,21],[x+1,y,21]],steel,18);
    for(const x of [-36,36]){
      p.cyl(x,y,16,7,15,blue);
      p.cyl(x,y,31,2,10,steel);
      p.disk(x,y,41,7,null,'#f48643',2);
      p.line([[x-7,y,41],[x+7,y,41]],'#ec9764',1.6);
      p.line([[x,y-7,41],[x,y+7,41]],'#ec9764',1.6);
    }
    p.cyl(0,y,27,3,9,ivory);
    p.box(0,y,36,14,10,10,'#4491a7');
    p.box(0,y+5,39,11,1,5,dark);
    p.lamp(-3,y+6,41,'#59e5ff',5);
  }
  p.rail([[-65,-34,4],[-65,38,4],[65,38,4],[65,-34,4]],9);
  p.lamp(59,37,14);
}

// Aggregate filters and receiver station.
function waterBank(p,type){
  slab(p);
  const air=type==='airReceivers',filters=type==='waterFilters';
  const xs=filters?[-43,0,43]:[-26,26],h=air?84:filters?49:38;
  for(const x of xs){
    vessel(p,x,-9,filters?18:21,h,air?steel:blue);
    p.pipe([[x,-9,h+21],[x,-9,h+29],[x-13,-9,h+29],[x-13,14,h+29],[x-13,14,11]],ivory,4.6);
    p.cyl(x-13,14,36,4,4,'#e09053');
    p.pipe([[x+7,9,18],[x+7,12,18],[x+7,12,h+8],[x+7,9,h+8]],dark,2.6);
    p.line([[x+7,12,22],[x+7,12,h]],'#50ecff',1.3);
    p.pipe([[x,6,24],[x,28,24],[x,28,14]],steel,6);
    p.cyl(x,18,24,4,6,blue);
    p.disk(x,18,31,5,null,'#f18248',1.8);
  }
  p.pipe([[-66,28,14],[64,28,14]],air?steel:blue,8);
  p.pipe([[-58,14,11],[-58,14,8],[59,14,8]],ivory,4);
  cabinet(p,-45,32,4);
  p.lamp(47,25,18,'#ffbd72',13);
}

function clarifier(p){
  p.cyl(0,0,0,64,16,'#71879a');
  p.disk(0,0,16,60,dark);
  p.disk(0,0,16,58,'#236075','#9dc1cf',1.4);
  for(const r of [23,26,32,44,45,53])p.disk(0,0,16,r,null,'#85d0d750',.85);
  p.cyl(0,0,16,17,5,slate);
  p.disk(0,0,21,14,'#134558',steel);
  p.cyl(0,0,21,6,6,steel);
  p.box(-31,0,24,66,12,3,steel);
  for(const y of [-6,6]){
    for(let i=0;i<6;i++){
      const x=-60+i*10;
      p.line([[x,y,24],[x+5,y,18],[x+10,y,24]],ivory,1.4);
    }
    p.rail([[-63,y,27],[0,y,27]],6);
  }
  p.box(-61,0,16,7,12,8,slate);
  p.box(0,0,26,15,13,9,blue);
  p.cyl(0,0,35,4,5,steel);
  p.pipe([[0,61,18],[0,70,18],[0,70,8],[24,70,8]],steel,6);
  p.lamp(-61,6,32);
  p.lamp(-5,7,34);
}

function basin(p,type){
  const bubbles=type==='floatCell';
  slab(p);
  p.box(0,-4,4,130,77,23,'#6f8393');
  for(const x of [-31,31]){
    p.box(x,-4,27,58,70,1,dark);
    p.box(x,-3,28,56,68,.3,bubbles?'#386878':'#25475a');
    for(let j=0;j<54;j++){
      const X=x+((j*17)%49)-24,Y=(j*23)%61-34;
      const c=j%3?'#80d1dc50':'#eff8ff99';
      if(bubbles)p.disk(X,Y,29,(j%5)*.42+.4,c);
      else p.line([[X-2,Y,29],[X+2,Y,29]],c,.7);
    }
    for(const X of [x-24,x+24])p.line([[X,-35,30],[X,29,30]],steel,2.1);
    for(const Y of [-24,16]){
      p.box(x,Y,29,49,2,3,bubbles?ivory:'#bc8457');
      for(const X of [x-24,x+24])p.box(X,Y,30,4,4,4,slate);
    }
  }
  p.box(0,-7,32,132,10,3,steel);
  p.rail([[-65,-12,35],[65,-12,35]],7);
  p.rail([[-65,-2,35],[65,-2,35]],7);
  p.box(0,-7,35,14,12,8,blue);
  if(bubbles)for(const x of [-32,32]){
    p.cyl(x,-28,29,8,16,steel);
    p.cyl(x,-28,45,9,1.5,ivory);
    p.pipe([[x,-28,45],[x,-28,52],[x+17,-28,52],[x+17,-28,29]],ivory,3.5);
    p.pipe([[x,-20,37],[x,-14,37],[x,-14,29]],blue,4);
  }
  p.pipe([[-69,36,13],[53,36,13],[53,36,34],[53,22,34],[53,22,29]],steel,6);
  p.rail([[-63,-41,27],[-63,33,27],[63,33,27],[63,-41,27]],8);
  for(const x of [-60,60])p.lamp(x,33,34,'#ffbd72',12);
}

function membranes(p){
  slab(p);
  // Pressure tubes arranged in rows in a cross-braced frame.
  for(let y=-27;y<=15;y+=14){
    for(let z=18;z<=73;z+=11){
      p.pipe([[-50,y,z],[50,y,z]],'#25578c',9);
      p.pipe([[48,y,z],[50,y,z]],ivory,8);
      p.pipe([[51,y,z],[55,y,z]],slate,3.6);
    }
    p.pipe([[56,y,11],[56,y,79]],steel,3.5);
  }
  for(const y of [-33,22]){
    for(const x of [-51,0,51])p.box(x,y,4,3,3,78,steel);
    for(const z of [11,80])p.box(0,y,z,105,3,2,steel);
  }
  for(const x of [-51,51]){
    p.box(x,-6,80,3,58,2,steel);
    p.line([[x,21,78],[0,21,12]],ivory,1.9);
  }
  p.pipe([[56,-33,11],[56,33,11],[-52,33,11]],blue,7);
  cabinet(p,-29,26,4);
  p.lamp(41,24,77,'#ffbd72',15);
}

function electrolyser(p){
  slab(p);
  for(const x of [-43,43]){
    p.box(x,0,4,15,58,12,dark);
    p.box(x,0,15,8,59,56,'#277798');
  }
  for(let i=0;i<22;i++)p.box(3.5*(i-10.5),0,17,2.5,52,50,i%2?'#7997a5':steel);
  for(const z of [20,42,64])p.pipe([[-51,30,z],[51,30,z]],steel,3);
  for(const y of [-18,18]){
    p.pipe([[-59,y,10],[-59,y,83],[59,y,83],[59,y,10]],ivory,5);
    for(let x=-32;x<=32;x+=8)p.line([[x,y,68],[x,y,83]],steel,2.4);
  }
  for(const x of [-41,41])p.box(x,0,72,9,16,5,'#cd7e50');
  cabinet(p,24,35,4);
  p.lamp(-56,27,66);
}

function chiller(p){
  slab(p);
  p.box(-5,-3,4,116,68,12,slate);
  p.box(-5,-3,16,116,68,35,dark);
  for(let x=-62;x<=51;x+=3)p.line([[x,31,18],[x,31,49]],'#6991a4',1.45);
  for(const x of [-61,-32,-4,24,51])p.box(x,32,16,3,4,36,ivory);
  p.box(-5,-3,51,117,69,3,steel);
  for(const y of [-19,13])for(const x of [-42,-5,32]){
    p.cyl(x,y,54,15,3,'#768b9a');
    p.disk(x,y,57,13,dark);
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3;
      p.line([[x,y,57],[x+10*Math.cos(a),y+10*Math.sin(a),57]],'#78a1b6',3.4);
    }
    p.cyl(x,y,57,2.5,2,ivory);
    for(const r of [6,10,13])p.disk(x,y,59,r,null,'#c8dfef73',.7);
  }
  for(const y of [-18,6])p.pipe([[53,y,32],[63,y,32],[63,y,10]],blue,6);
  cabinet(p,-43,38,4);
}

function substation(p){
  slab(p);
  // Incoming conductors on a portal gantry and transformer bushings.
  for(const x of [-58,58]){
    for(const X of [x-4,x+4])p.box(X,-36,4,2,3,98,steel);
    for(let z=4;z<=90;z+=12)for(const d of [-4,4])p.line([[x+d,-36,z],[x-d,-36,z+12]],slate,1.3);
  }
  for(const z of [94,102])p.box(0,-36,z,126,4,2,ivory);
  for(let i=0;i<16;i++)p.line([[-63+8*i,-36,i%2?94:102],[-55+8*i,-36,i%2?102:94]],steel,1.2);
  for(const x of [-32,32]){
    p.box(x,0,5,46,47,4,dark);
    p.box(x,0,9,41,41,34,'#778f97');
    for(let j=-19;j<=19;j+=3)p.box(x+j,22,12,1.6,10,29,steel);
    p.box(x,0,42,47,42,3,ivory);
    for(let i=-1;i<=1;i++){
      const X=x+i*15;
      p.cyl(X,-8,45,2,27,'#643d31');
      for(let z=46;z<71;z+=3)p.cyl(X,-8,z,4,1.2,'#976754');
      p.line([[X,-8,72],[X,-26,72],[X,-36,83]],ivory,1.35);
      p.cyl(X,-36,82,2,12,slate);
      for(let z=82;z<=92;z+=2.5)p.cyl(X,-36,z,3,1,steel);
    }
    p.pipe([[x-15,13,44],[x-15,13,55],[x+15,13,55]],steel,9);
  }
  cabinet(p,0,27,4);
  p.rail([[-64,12,4],[-64,41,4],[64,41,4],[64,-18,4]],12,steel,9);
  for(const x of [-60,60])p.lamp(x,36,17,'#ffcd84',13);
}

const models={
  washMeter:[waterMeter,46],waterBank:[waterBank,70],airReceivers:[waterBank,113],waterFilters:[waterBank,78],
  radialSettler:[clarifier,40],brineBasin:[basin,47],floatCell:[basin,54],membranes:[membranes,83],
  electroStack:[electrolyser,86],chiller:[chiller,60],switchyard:[substation,104]
};
const byService={
  W02:'waterFilters',W03:'waterBank',W04:'waterFilters',W05:'membranes',W08:'chiller',
  D02:'brineBasin',D06:'brineBasin',D07:'floatCell',D08:'floatCell',D09:'waterFilters',
  E01:'switchyard',E02:'switchyard',E03:'switchyard'
};
const byProcess={
  waterSupply:{water:'washMeter'},utility:{water:'washMeter'},
  wastewater:{brine:'brineBasin'},offsites:{brine:'brineBasin'},
  'import:air':{buffer:'airReceivers'},'import:water':{account:'washMeter'},
  'card:6.07':{f:'membranes',e:'electroStack'},
  'train:water':{feed:'radialSettler',unit:'floatCell',out:'waterBank'},
  'train:demin':{feed:'waterFilters',unit:'membranes',out:'waterBank'}
};
export function serviceArt(node,group,baseType){
  if(baseType==='port')return null;
  const card=node.cardId??group?.cardId;
  const type=byService[node.offsiteId]||byProcess[node.type]?.[node.key]||byProcess[group?.type]?.[node.key]||
    byProcess['card:'+card]?.[node.key];
  if(!Object.prototype.hasOwnProperty.call(models,type))return null;
  const [painter,height]=models[type];
  return {type,painter,height,large:true};
}

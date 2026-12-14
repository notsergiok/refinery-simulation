// Fixed-view equipment mounted on local steel skids. Coordinates are in the
// same ground plane as the pipe racks. Each type is painted once per atlas.
const steel='#94b4ce', white='#d3e4ed', beam='#38506b', dark='#102035';
const blue='#246d95', red='#c75636', gold='#f2b55f', cyan='#41edff', warm='#ffbe6a';
const tau=2*Math.PI;
const jacket=['#6282a2','#b7d2e5','#f1f9fc','#93b0c8','#48607b','#253853'];
const motor=['#123b57','#2894b3','#75d9e6','#297fa6','#174264','#0c2436'];
const guard=['#944223','#ec8c36','#ffd384','#f08a37','#9e401e','#452b28'];

function skid(p,w,d){
  p.box(4,5,.1,w+5,d+4,.2,['#081522aa','#081522aa','#081522aa']);
  p.box(0,0,.5,w,d,4,['#334863','#223954','#162943']);
  for(const y of [-1,1]){
    p.box(0,y*(d/2-3),4.5,w,3,2,'#5a7993');
    for(const x of [-1,1])p.box(x*(w/2-7),y*(d/2-3),6.5,8,3,.5,gold);
  }
}

function lantern(p,x,y,z,color=warm){
  p.box(x,y,4,2,2,z-4,beam);
  p.box(x,y+2,z,5,6,2,steel);
  p.lamp(x,y+5,z,color,14);
}

function ladder(p,x,y,top){
  for(const side of [-5,5])p.line([[x+side,y,5],[x+side,y,top+8],[x+side,y-4,top+8]],gold,1.6);
  for(let z=8;z<=top;z+=4)p.line([[x-4.5,y,z],[x+4.5,y,z]],white,1);
}

// Long horizontal shells are tangent to the projected circular end plates.
// The view vector determines their eccentricity, also used for flange bolts.
export function shell(p,x,y,z,length,r,paint=jacket,round=false,seams=0){
  const c=p.ctx,[u,v]=p.pt(x-length/2,y,z),[a,b]=p.pt(x+length/2,y,z);
  const l=Math.hypot(a-u,b-v);
  const k=Math.sqrt(Math.max(0,1-(l/length)**2)),cap=round ? .62 : k;
  c.save();
  c.translate(u,v);c.rotate(Math.atan2(b-v,a-u));
  const grad=c.createLinearGradient(0,-r,0,r);
  [0,.17,.29,.52,.76,1].forEach((t,i)=>grad.addColorStop(t,paint[i]));
  c.beginPath();
  c.ellipse(0,0,r*cap,r,0,Math.PI*.5,Math.PI*1.5);
  c.ellipse(l,0,r*cap,r,0,-Math.PI*.5,Math.PI*.5);
  c.closePath();c.fillStyle=grad;c.fill();
  c.lineWidth=.8;c.strokeStyle=dark;c.stroke();
  function seam(at,radius,color,w){
    c.beginPath();c.ellipse(at,0,k*radius,radius,0,Math.PI*.5,Math.PI*1.5);
    c.lineWidth=w;c.strokeStyle=color;c.stroke();
  }
  for(let i=0;i<=seams+1;i++){
    const t=l*i/(seams+1);
    seam(t,r,'#15294490',.85);
    seam(t+.8,r,'#deeffe8c',.6);
  }
  if(!round){
    c.beginPath();c.ellipse(l,0,r*k,r,0,0,tau);
    c.fillStyle=paint[4];c.fill();c.strokeStyle=paint[1];c.lineWidth=1;c.stroke();
    if(r>7){
      c.beginPath();c.ellipse(l,0,r*k*.68,r*.68,0,0,tau);
      c.strokeStyle=paint[5];c.lineWidth=1.25;c.stroke();
      for(let i=0;i<12;i++){
        const t=i*tau/12;
        c.fillStyle=i>6?white:steel;
        c.fillRect(l-.45+r*.85*k*Math.cos(t),-.6+r*.85*Math.sin(t),.9,1.2);
      }
    }
  }
  c.restore();
}

function valve(p,x,y,z){
  p.cyl(x,y,z,4,6,blue);
  p.cyl(x,y,z+6,1.5,6,steel);
  p.disk(x,y,z+12,5,dark,red,1.8);
  for(const [a,b] of [[4,0],[0,4]])p.line([[x-a,y-b,z+12],[x+a,y+b,z+12]],red,1);
}

function horizontalTrain(p,desalter){
  skid(p,116,84);
  const r=desalter?28:14,top=desalter?75:77;
  p.pipe([[-51,-22,8],[-51,-22,top+2],[-34,-22,top+2],[-34,0,top-8]],steel,6);
  lantern(p,-44,-32,top+13);
  for(const x of [-24,24]){
    p.box(x,0,5,13,r*2+6,6,'#5e738c');
    p.box(x,0,11,9,r*1.7,10,beam);
    if(!desalter)p.box(x,0,21,7,16,41,beam);
  }
  if(desalter){
    shell(p,0,0,46,75,r,jacket,true,6);
    // Transformer housings, high-voltage leads and maintenance walkway.
    p.box(0,-8,top-3,77,20,3,beam);
    p.rail([[-38,-17,top],[38,-17,top],[38,1,top]]);
    for(const x of [-19,17]){
      p.box(x,-7,top,18,16,13,blue);
      for(let i=-7;i<=7;i+=3)p.box(x+i,1,top+1,1,2,11,steel);
      p.cyl(x,-7,top+13,3,4,steel);
      p.pipe([[x,-7,top+17],[x+8,-7,top+17],[x+8,9,top+17],[x+8,9,top-1]],dark,2.5);
      p.cyl(x+8,9,top-2,3.8,6,white);
    }
    p.rail([[-38,-17,top],[-38,2,top],[38,2,top]]);
    for(const x of [-25,25])p.pipe([[x,25,36],[x,32,36],[x,32,13],[x,40,13]],steel,4);
    ladder(p,32,30,top);
    p.pipe([[-54,30,10],[-54,30,46],[-36,30,46],[-36,24,46]],blue,4);
    p.lamp(-33,4,top+4,warm,11);
  }else{
    for(const z of [26,62]){
      shell(p,-4,0,z,79,r,jacket,false,4);
      for(const x of [-38,31])shell(p,x,0,z,4,r+1.7,jacket);
      shell(p,40,0,z,10,r, motor);
      shell(p,45,0,z,3,r+1.4);
      p.pipe([[46,0,z],[54,0,z],[54,23,z],[54,23,12],[54,38,12]],steel,6);
      p.pipe([[-24,0,z+13],[-24,0,z+19],[-24,23,z+19],[-37,23,z+19],[-37,23,12],[-37,38,12]],steel,4.5);
      p.cyl(-24,0,z+13,4,3,beam);
    }
    p.box(0,28,38,97,14,3,beam);
    p.rail([[-48,20,41],[-48,35,41],[48,35,41],[48,21,41]]);
    for(const x of [-43,38])p.box(x,29,5,3,3,33,beam);
    ladder(p,27,36,41);
    p.lamp(43,32,42,cyan,10);
  }
  p.pipe([[-60,38,12],[58,38,12]],steel,5);
  valve(p,-19,38,12);
}

// The crown is a half-ellipsoid of height r/2. The far half projects to
// a deeper arc than the near tangent. Welds only occupy the visible side.
function drum(p,x,y,r,h,paint=steel){
  p.cyl(x,y,5,r+3,4,beam);
  p.cyl(x,y,9,r*.78,12,beam);
  p.cyl(x,y,18,r,h-18,paint);
  const c=p.ctx,[u,v]=p.pt(x,y,h);
  const ry=r*Math.SQRT1_2;
  function weld(z,width){
    const level=p.pt(x,y,z)[1];
    for(const [offset,color] of [[width*.68,'#0d2139cb'],[0,'#d2e6fa94']]){
      c.beginPath();
      c.ellipse(u,level+offset,r,ry,0,0,Math.PI);
      c.strokeStyle=color;c.lineWidth=width;c.stroke();
    }
  }
  weld(20,1.8);weld(h,1.3);
  for(let z=34;z<h-10;z+=17)weld(z,.7);
  const shine=c.createRadialGradient(u-.42*r,v-.4*r,0,u-.24*r,v-.25*r,1.12*r);
  shine.addColorStop(0,'#fcffff');shine.addColorStop(.3,'#c4d9ed');
  shine.addColorStop(.69,paint);shine.addColorStop(1,beam);
  c.beginPath();
  c.ellipse(u,v,r,ry,0,0,Math.PI);
  c.ellipse(u,v,r,ry*Math.sqrt(1.25),0,Math.PI,tau);
  c.closePath();c.fillStyle=shine;c.fill();
  p.cyl(x,y,h+r*.5,r*.29,4,beam);
  p.cyl(x,y,h+r*.5+4,r*.38,2,steel);
  const gx=x-r*.39,gy=y+r*.98;
  p.box(gx,gy,27,5,2,h-38,dark);
  p.line([[gx,gy+1,28],[gx,gy+1,h-15]],cyan,1.6);
  for(const z of [26,h-10])p.box(gx,gy,z,7,3,2,white);
}

function separators(p,single){
  skid(p,100,80);
  lantern(p,-38,-31,71,cyan);
  if(single){
    p.pipe([[-42,-16,10],[-42,-16,78],[-22,-16,78]],blue,6);
    drum(p,-4,-3,28,72);
    p.pipe([[-4,-3,92],[-4,-3,104],[33,-3,104],[33,-3,18],[51,-3,18]],white,6);
    p.box(-3,26,67,56,13,3,beam);
    p.rail([[-31,20,70],[-31,32,70],[25,32,70],[25,20,70]]);
    ladder(p,16,34,70);
    p.lamp(-25,31,75,warm,13);
  }else{
    drum(p,-21,-9,19,83);
    p.pipe([[-21,-9,98],[-21,-9,110],[21,-9,110],[21,-9,54]],white,6);
    drum(p,21,4,16,59);
    p.pipe([[21,4,73],[21,4,83],[42,4,83],[42,4,10]],steel,4);
    p.box(-21,18,48,44,12,3,beam);
    p.rail([[-42,13,51],[-42,24,51],[-1,24,51]]);
    ladder(p,-9,25,51);
    p.lamp(-36,22,53,warm,12);
  }
  for(const x of single?[-4]:[-21,21])p.pipe([[x,22,17],[x,22,11],[x,37,11]],steel,4);
  p.pipe([[-52,37,11],[54,37,11]],steel,5);
  valve(p,39,37,11);
}

function fan(p,x,y,z){
  p.cyl(x,y,z,22,4,steel);
  p.disk(x,y,z+4,20,'#091a2c');
  const point=(r,a)=>[x+r*Math.cos(a),y+r*Math.sin(a),z+4.2];
  for(let i=0;i<6;i++){
    const a=i*tau/6;
    p.poly([point(3,a),point(13,a-.05),point(18,a+.15),point(18,a+.45),point(5,a+.7)],'#577590');
    p.line([point(6,a+.05),point(13,a-.05),point(18,a+.15)],'#b3d0e5',1);
  }
  p.cyl(x,y,z+4,4,2,white);
  for(let i=0;i<4;i++){
    const a=i*Math.PI/4;
    p.line([point(20,a),point(-20,a)],'#0a152acc',.8);
  }
  for(const r of [7,12,16,20])p.disk(x,y,z+6,r,'transparent','#7aa5c77a',.65);
}

function cooler(p){
  skid(p,114,68);
  for(const y of [-23,23]){
    for(const x of [-49,0,49])p.box(x,y,5,4,4,48,beam);
    for(const x of [-49,0])for(const z of [8,49])
      p.line([[x,y,z],[x+49,y,57-z]],steel,2);
  }
  p.pipe([[-57,-10,5],[-57,-10,39],[-47,-10,39],[-47,-10,54]],white,6);
  p.box(0,0,50,113,61,17,['#526e8b','#172c46','#102036']);
  for(let x=-54;x<=54;x+=3)p.line([[x,31,52],[x,31,65]],'#6e8da9',1.2);
  for(let z=52;z<66;z+=4)p.line([[57,-30,z],[57,30,z]],'#5f7c98',1);
  p.box(0,0,66,115,63,3,steel);
  p.rail([[-56,31,69],[-56,-31,69],[56,-31,69],[56,31,69]],7);
  for(const x of [-27,27])fan(p,x,0,69);
  p.pipe([[58,5,5],[58,5,50],[58,27,50],[49,27,50]],blue,6);
  p.rail([[-56,31,69],[56,31,69]],7);
  ladder(p,0,33,69);
  p.lamp(-48,32,52,warm,13);p.lamp(48,32,52,warm,13);
}

function drive(p,y,big){
  const r=big?16:11,z=12+r,x=big?-24:-21;
  p.box(0,y,6,big?93:82,r*2+3,6,beam);
  shell(p,x,y,z,36,r,motor);
  shell(p,x-16,y,z,6,r+1,motor,false,3);
  for(let i=-1;i<=2;i++){
    const a=i*.42;
    p.line([[x-10,y+r*Math.sin(a),z+r*Math.cos(a)],[x+14,y+r*Math.sin(a),z+r*Math.cos(a)]],blue,1.5);
  }
  p.box(x+6,y,z+r-1,11,10,6,blue);
  shell(p,1,y,z,13,r*.57,guard);
  shell(p,22,y,z,28,r*1.13,big?jacket:motor,false,2);
  for(const u of [11,33])shell(p,u,y,z,3,r*1.25);
  p.pipe([[37,y,z],[50,y,z],[50,y,13],[50,33,13]],steel,r*.8);
  p.cyl(21,y,z+r,7,4,beam);
  const top=big?78:49;
  p.pipe([[21,y,z+r+3],[21,y,top-4],[17,y,top],[-7,y,top],[-11,y,top-4],[-11,y,top-9]],big?white:'#66aac2',big?9:6);
  p.cyl(21,y,top-11,big?7:5.5,3,red);
}

function pumping(p,big){
  skid(p,107,80);
  lantern(p,-45,-28,52);
  if(big){
    // Aftercooler on a raised service deck behind the compressor.
    p.box(-7,-20,5,75,25,34,beam);
    p.box(-7,-20,39,82,31,3,steel);
    shell(p,-5,-20,52,64,10,jacket,false,3);
    p.rail([[-48,-6,42],[-48,-35,42],[33,-35,42]]);
    p.pipe([[-36,-21,52],[-49,-21,52],[-49,-21,14]],white,6);
    drive(p,12,true);
    p.pipe([[-11,12,69],[-11,-20,69],[-11,-20,61]],steel,8);
  }else{
    drive(p,-16,false);
    drive(p,16,false);
    p.pipe([[-11,-16,40],[-11,16,40],[-11,32,40],[-11,32,13]],steel,5);
  }
  p.pipe([[-56,33,13],[54,33,13]],steel,5.5);
  valve(p,-28,33,13);
  p.lamp(36,32,13,cyan,10);
}

function mixer(p){
  skid(p,84,78);
  lantern(p,-33,-27,68);
  drum(p,-4,0,24,53);
  p.box(-4,0,69,26,19,3,beam);
  p.cyl(-4,0,72,8,16,blue);
  for(let i=0;i<8;i++){
    const x=8*Math.cos(i*Math.PI/8),y=8*Math.sin(i*Math.PI/8);
    p.line([[x-4,y,73],[x-4,y,88]],steel,1);
  }
  p.cyl(-4,0,88,9,3,blue);
  p.pipe([[43,8,14],[31,8,14],[31,8,70],[13,8,70],[13,8,57]],steel,5);
  ladder(p,8,24,65);
  p.pipe([[-44,32,11],[27,32,11],[27,0,11],[19,0,30]],steel,5);
  valve(p,-13,32,11);
}

function metering(p,filter){
  skid(p,92,69);
  lantern(p,-36,-24,45,cyan);
  if(filter){
    p.pipe([[-51,-20,20],[29,-20,20],[29,1,20]],steel,6);
    for(const x of [-21,15]){
      p.cyl(x,0,5,10,9,beam);
      p.cyl(x,0,14,14,40,steel);
      p.cyl(x,0,47,15,4,blue);
      p.cyl(x,0,54,16,3,white);
      for(let i=0;i<10;i++)p.cyl(x+13*Math.cos(tau*i/10),13*Math.sin(tau*i/10),57,1,2,beam);
      p.cyl(x,0,57,4,4,red);
      p.pipe([[x,14,25],[x,25,25],[x,25,11]],steel,5);
    }
    p.pipe([[-23,25,11],[50,25,11]],steel,6);
    valve(p,34,25,11);
  }else{
    p.box(-11,-19,5,46,18,38,beam);
    p.box(-11,-19,43,49,21,3,steel);
    for(const x of [-21,0]){
      p.box(x,-9,8,19,1,32,blue);
      p.box(x,-8,23,14,1,11,dark);
      p.lamp(x-4,-7,30,cyan,5);
      p.line([[x-4,-7,26],[x+4,-7,26]],steel,1);
    }
    for(const x of [-34,34])p.pipe([[x,-6,9],[x,-6,16],[x,25,16]],steel,5);
    for(const y of [3,24]){
      p.pipe([[-48,y,16],[48,y,16]],steel,5);
      shell(p,-5,y,16,26,7,motor);
      for(const x of [-18,8])shell(p,x,y,16,2,8);
      p.box(-4,y,22,11,7,8,blue);
      p.lamp(-4,y+4,26,cyan,5);
      valve(p,23,y,16);
    }
  }
}

export function drawMachine(p,type){
  switch(type){
    case 'exchanger':case 'desalter': return horizontalTrain(p,type==='desalter');
    case 'vessel':case 'separator': return separators(p,type==='vessel');
    case 'cooler':return cooler(p);
    case 'compressor':return pumping(p,true);
    case 'mixer':return mixer(p);
    case 'meter':case 'filter':return metering(p,type==='filter');
    default:return pumping(p,false);
  }
}

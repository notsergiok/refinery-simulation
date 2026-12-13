// A 21 m length of track lies along the local X axis. The traversing arm
// is drawn after the wagon so its end sits on the hatch, not behind the roof.
const steel='#476582',silver='#9bbbd0',dark='#16263b',safety='#efb251';

function track(p,road){
  if(road){
    p.box(0,19,0,210,55,.7,'#213046');
    for(const y of [-5,43])p.line([[-105,y,1],[105,y,1]],'#96a4ad',1.4);
    for(let x=-96;x<88;x+=27)p.line([[x,19,1],[x+13,19,1]],'#899096',1.4);
  }else{
    p.box(0,19,0,210,39,1,'#344053');
    for(let x=-102;x<=102;x+=6)p.box(x,19,1,3.3,31,1.5,'#495469');
    for(const y of [10.5,27.5]){
      p.box(0,y,2,210,2.9,1.5,'#1d2c42');
      p.box(0,y,3.5,210,1.6,1.1,silver);
    }
  }
  p.poly([[-71,4,4],[74,4,4],[84,9,4],[84,36,4],[68,40,4],[-71,36,4]],'#030d1faa');
}

function loadingDeck(p){
  for(const y of [-34,-12]){
    for(let x=-64;x<=64;x+=32){
      p.box(x,y,0,8,8,4,'#536179');
      p.box(x,y,4,2.7,2.7,40,steel);
      if(x<64)for(const dz of [0,19]){
        p.line([[x,y,5+dz],[x+32,y,23+dz]],steel,1.6);
        p.line([[x,y,23+dz],[x+32,y,5+dz]],steel,1.6);
      }
    }
    p.box(0,y,23,132,2,3,steel);
  }
  for(let i=0;i<3;i++){
    const y=-30+i*7;
    p.pipe([[-90,y,4],[-90,y,14],[-84,y,20],[72,y,20],[76,y,16],[76,y,6]],
      [silver,'#c09769','#74a5b1'][i],4);
    p.line([[-64,y,20],[-62,y,20]],dark,6);
  }
  // Stair to the loading platform and safety rails.
  for(let i=0;i<17;i++)p.box(-99+i*2,-24,1+i*2.6,2.6,13,2.6,steel);
  for(const y of [-31,-17])p.rail([[-99,y,4],[-66,y,46]],8,safety,9);
  p.box(0,-23,42,136,28,4,['#59718c','#263c59',dark]);
  for(let x=-62;x<=62;x+=5)p.line([[x,-36,46],[x,-10,46]],'#12203544',.75);
  p.line([[-64,-13,46],[64,-13,46]],'#d8d089',.8);
  p.line([[-68,-9,45],[68,-9,45]],safety,1.2);
  p.rail([[-68,-37,46],[68,-37,46],[68,-9,46],[16,-9,46]]);
  p.rail([[-68,-9,46],[-11,-9,46]]);
  for(const x of [-57,56]){
    p.line([[x,-32,46],[x,-32,76],[x,-18,76]],steel,2);
    p.box(x,-19,75,8,4,2,'#85a8c0');
    p.lamp(x,-19,74,'#ffc46d',15);
  }
  for(const x of [-39,39]){
    p.box(x,-24,46,8,9,8,'#28778b');
    p.pipe([[x,-34,48],[x,-34,58],[x,-26,58],[x,-26,55]],silver,2.8);
  }
}

function wheel(p,x,y,z,r){
  // Faces in the XZ plane are skewed, even on the nearest axle.
  for(const [k,paint] of [[1,'#071222'],[.61,'#63788c'],[.31,dark]]){
    p.poly(Array.from({length:14},(_,i)=>{
      const a=i*Math.PI/7;
      return [x+r*k*Math.cos(a),y,z+r*k*Math.sin(a)];
    }),paint);
  }
}
function truck(p){
  p.box(57,19,7,51,22,5,dark);
  p.box(68,19,12,23,27,18,'#c95335');
  p.box(68,19,22,23.5,27.5,8,'#182d45');
  p.box(67,19,30,24,28,3,'#cf5634');
  p.box(80,19,10,1.6,23,8,dark);
  for(const z of [12,14,16])p.line([[81,13,z],[81,25,z]],steel,1);
  p.box(60,33,18,7,1,2,dark);
  p.box(68,19,33,15,19,1,'#8f3524');
  for(const y of [10,28])p.lamp(81,y,12,'#9be6ff',7);
  for(const x of [-62,-51,-40,34,45,71])wheel(p,x,31,6,5.4);
  p.box(-11,19,11,123,23,4,steel);
}

function wagon(p){
  for(const x of [-47,47]){
    for(const dx of [-8,8])wheel(p,x+dx,29,9,5);
    p.box(x,29,8,23,3,4,'#3b5269');
    for(const dx of [-8,8])p.box(x+dx,31,7,3,2,4,'#8ca4b6');
    p.box(x,19,11,29,24,4,dark);
    p.box(x,19,16,9,23,7,steel);
  }
  p.box(0,19,13,146,24,4,dark);
  for(const x of [-74,74])p.box(x,19,12,11,4,4,'#47566a');
  for(const x of [-67,67])p.rail([[x,6,17],[x,32,17]],9,safety);
}

// Work in the projected longitudinal frame of a horizontal pressure vessel.
// The cylindrical shell and the two end caps share a smooth metal highlight.
function tanker(p,type,road){
  const {ctx}=p,x=road?-12:0,r=road?12:15,z=road?26:31;
  const hot=type==='rackHot',lpg=type==='rackLpg';
  const finish=hot?['#2a3a51','#8ca5b9','#485e77','#172437']:
    ['#608198','#e2f1fa','#98b4cb','#3f5971'];
  const band=lpg?'#ef7234':hot?'#df9e40':'#2c8094';
  const [u,v]=p.pt(x,19,z),[dx,dy]=p.pt(1,0,0);
  const w=(road?50:54)*Math.hypot(dx,dy);
  ctx.save();ctx.translate(u,v);ctx.rotate(Math.atan2(dy,dx));
  ctx.beginPath();ctx.ellipse(w,0,10,r,0,-Math.PI/2,Math.PI/2);
  ctx.ellipse(-w,0,9,r,0,Math.PI/2,Math.PI*1.5);ctx.closePath();
  const g=ctx.createLinearGradient(0,-r,0,r);
  for(const [i,t] of [0,.29,.58,1].entries())g.addColorStop(t,finish[i]);
  ctx.fillStyle=g;ctx.fill();ctx.strokeStyle=dark;ctx.lineWidth=.8;ctx.stroke();
  ctx.clip();
  ctx.fillStyle=band;ctx.fillRect(-w-10,1,w*2+20,lpg?4:2);
  ctx.fillStyle='#182e4855';ctx.beginPath();ctx.ellipse(w,0,9,r,0,0,2*Math.PI);ctx.fill();
  for(const f of [-1,-.84,-.45,.45,.84,1]){
    ctx.beginPath();ctx.ellipse(w*f,0,4,r,0,-Math.PI/2,Math.PI/2);
    ctx.lineWidth=Math.abs(f)===.84?2.2:.8;ctx.strokeStyle='#1a344caa';ctx.stroke();
    ctx.translate(1,0);ctx.lineWidth=.6;ctx.strokeStyle='#daebf477';ctx.stroke();ctx.translate(-1,0);
  }
  ctx.fillStyle=dark;ctx.fillRect(-.75*w,-4,10,4);
  ctx.fillStyle='#cad9dc';ctx.fillRect(-.75*w+1,-3,8,.7);ctx.fillRect(-.75*w+1,-1.6,6,.7);
  ctx.fillStyle='#ffb34c';ctx.fillRect(.54*w,-3,8,3);
  ctx.translate(.72*w,-1);ctx.rotate(Math.PI/4);
  ctx.fillStyle='#e04634';ctx.fillRect(-2.2,-2.2,4.4,4.4);
  ctx.strokeStyle='#fbe7ca';ctx.lineWidth=.5;ctx.strokeRect(-2.2,-2.2,4.4,4.4);
  ctx.restore();
  for(const i of [-3.8,3.8])p.pipe([[x+i,34,15],[x+i,34,z+6],[x+i,28,z+r+1]],steel,1.6);
  for(let j=18;j<z+7;j+=4)p.line([[x-4,34,j],[x+4,34,j]],silver,1.2);
  p.box(x,19,z+r,20,22,1.8,steel);
  p.cyl(x,19,z+r+1,5,3,dark);p.cyl(x,19,z+r+4,6,1.5,silver);
  p.rail([[x-10,29,z+r+2],[x-10,9,z+r+2],[x+10,9,z+r+2],[x+10,29,z+r+2]],6,safety);
  p.box(x,1,45,16,18,2,'#7189a3');
  p.pipe([[-25,-22,47],[-25,-22,67],[-7,-22,67],[x,6,67],[x,19,61],[x,19,z+r+5]],silver,4.4);
  p.cyl(x,19,59,3.7,3,band);
  if(lpg)p.pipe([[23,-20,47],[23,-20,62],[8,-19,62],[4,16,57],[4,16,50]],band,2.2);
}

function cokeHopper(p){
  p.box(0,19,17,131,27,20,'#366577');
  for(let x=-63;x<=64;x+=14)p.box(x,33,18,2,3,19,'#56829b');
  p.box(0,19,37,132,28,2,'#708b9c');
  p.box(0,19,39,129,24,.1,'#172130');
  for(let i=0;i<17;i++){
    const x=-64+i*7.5,h=42+(i*3)%5;
    const a=[x,19,h],b=[x+7.5,19,42+((i+1)*3)%5];
    p.poly([[x,8,39],[x+7.5,8,39],b,a],'#1d2e41');
    p.poly([a,b,[x+7.5,30,39],[x,30,39]],i%2?'#212d3d':'#26364a');
    p.poly([[x,26,40],a,[x+4,23,41]],'#3a4857');
  }
  p.box(0,0,63,27,56,10,'#305976');
  p.box(0,19,51,21,19,12,'#55758c');
  p.box(0,19,44,14,14,7,dark);
  p.rail([[-13,-28,73],[-13,28,73],[13,28,73],[13,-28,73]]);
  for(let y=-25;y<=25;y+=5)p.line([[-8,y,73],[8,y,73]],steel,2);
  p.lamp(11,26,79,'#ffb756',11);
}

function jetty(p){
  p.box(0,0,0,192,92,1,'#145067');
  for(let i=0;i<19;i++){
    const x=(i*31)%157-90,y=i*13%36+10;
    p.line([[x,y,1],[x+8,y,1],[x+17,y+1,1]],'#84deda66',1.1);
  }
  for(const x of [-75,-25,25,75])p.cyl(x,3,1,6,10,dark);
  p.box(0,-15,9,174,49,7,'#54667a');
  p.pipe([[-84,-26,20],[45,-26,20]],silver,5);
  p.rail([[-87,9,16],[-87,-39,16],[87,-39,16],[87,9,16]]);
  for(const x of [-76,76]){
    p.cyl(x,3,16,4,6,safety);
    p.lamp(x,3,23,'#80eafa',14);
  }
  for(const x of [-34,5,44]){
    p.pipe([[x,-26,20],[x,-14,20]],silver,4);
    p.cyl(x,-14,16,7,8,steel);
    p.pipe([[x,-14,23],[x,-14,52],[x,6,85],[x,29,43],[x,29,31]],silver,6);
    p.pipe([[x+7,-14,25],[x+7,-14,52],[x+7,6,85],[x+7,29,43]],'#cf753a',3);
    p.cyl(x,29,30,6,4,dark);
    p.rail([[x-9,-23,24],[x+9,-23,24],[x+9,-5,24],[x-9,-5,24],[x-9,-23,24]],7);
  }
}

function conveyor(p){
  for(const x of [-47,0,47])for(const y of [-11,11]){
    const h=38+x*.4;
    p.box(x,y,0,7,7,3,steel);
    p.box(x,y,3,3,3,h-3,steel);
    p.line([[x,y,h],[x,-y,3]],steel,1.8);
  }
  for(const y of [-11,11]){
    p.line([[-58,y,15],[58,y,61]],'#618198',5);
    p.rail([[-58,y,15],[58,y,61]],8);
  }
  p.poly([[-58,-8,16],[58,-8,62],[58,8,62],[-58,8,16]],dark);
  for(let x=-55;x<55;x+=6)p.line([[x,-8,39+x*.4],[x,8,39+x*.4]],'#61788d',1.7);
  p.box(58,0,42,17,27,27,steel);
  p.lamp(60,14,66,'#ffbe6a',10);
}

export function drawRail(p,type){
  if(type==='jetty')return jetty(p);
  if(type==='conveyor')return conveyor(p);
  const road=type==='roadRack';
  track(p,road);
  loadingDeck(p);
  if(road)truck(p);else wagon(p);
  if(type==='rackSolid')cokeHopper(p);
  else tanker(p,type,road);
}

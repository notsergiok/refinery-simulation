// Cylinders share the plant camera. Angle zero is the right tangent in
// projection, so the near half of a shell is always the first half turn.
const pi=Math.PI,turn=2*pi;
const steel='#94b4ce',light='#d3e4ed',slate='#38506b',dark='#102035',gold='#f2b55f';
const point=(r,a,z)=>[r*Math.cos(a-pi/9),r*Math.sin(a-pi/9),z];
const arc=(r,z,from=0,to=turn,n=Math.ceil(12*Math.abs(to-from)))=>
  Array.from({length:n+1},(_,i)=>point(r,from+(to-from)*i/n,z));

function gradient(g,colors){
  for(const [t,c] of colors)g.addColorStop(t,c);
  return g;
}
function ring(p,r,z,color,w=1,from=0,to=pi){
  p.line(arc(r,z,from,to),color,w);
}

// Shadow of the wind girder, rolled plates and the lower shell stiffener.
function shell(p,r,h,insulated,band){
  const c=p.ctx;
  const wall=gradient(c.createLinearGradient(-r,0,r,0),[
    [0,'#5f7c99'],[.09,'#a1bdce'],[.23,'#cfe0e9'],[.37,'#a1bed0'],
    [.63,'#6786a4'],[.83,'#405c7e'],[.97,'#273e60'],[1,'#527291']]);
  p.poly([...arc(r,4),...arc(r,h,pi,0)],wall);
  const count=insulated?72:14;
  for(let i=1;i<count;i++){
    const a=pi*i/count;
    p.line([point(r,a,4),point(r,a,h)],'#122d4d40',insulated ? .8 : .48);
    if(insulated)p.line([point(r,a+.013,4),point(r,a+.013,h)],'#dfecfb59',.55);
  }
  for(let z=12;z<h-4;z+=10){
    ring(p,r,z,'#09182955',.68);
    ring(p,r,z+.85,'#eef9ff66',.48);
  }
  ring(p,r,6,'#213c58',3);
  ring(p,r,8,steel,.9);
  if(band){
    ring(p,r,h-11,band,4.5);
    ring(p,r,h-8.2,'#d4e7f0',.7);
  }
  ring(p,r,h-2.4,'#102035aa',4);
  ring(p,r+1,h-1.2,'#405d75',2);
  ring(p,r+1,h,light,.95);
}

function floatingRoof(p,r,h){
  const c=p.ctx;
  p.disk(0,0,h,r,dark);
  // The shell hides the near side of the floating deck when it drops.
  c.save();
  c.beginPath();
  arc(r-1,h).forEach(([x,y,z])=>c.lineTo(...p.pt(x,y,z)));
  c.clip();
  const z=h-10,deck=r-3;
  p.disk(0,0,z,deck,'#6d8da8','#12283f',3);
  for(let y=-deck+7;y<deck;y+=8){
    const x=Math.sqrt(deck*deck-y*y);
    p.line([[-x,y,z],[x,y,z]],'#2d4c676e',.6);
  }
  for(let a=0;a<turn;a+=turn/24){
    p.line([point(deck-14,a,z),point(deck,a,z)],'#3e5c78',.85);
    p.line([point(deck-14,a+.012,z),point(deck,a+.012,z)],'#abc3d2',.7);
  }
  for(const s of [deck-14,deck-2])p.disk(0,0,z,s,'transparent','#1b344e',1.3);
  for(const s of [deck-13,deck-3])p.disk(0,0,z,s,'transparent','#c1d6e2',1.1);
  for(let i=0;i<8;i++)p.cyl(...point(r*.51,i*pi/4,z),1.8,1.4,slate);
  p.cyl(0,0,z,5,2,steel);
  // Rolling ladder and its cast shadow, from the rim onto the pontoon.
  const angle=pi+.72;
  const rung=(d,side,elevation)=>point(12+d*(r-12),angle+Math.atan2(side,12+d*(r-12)),elevation);
  p.line([rung(0,4,z),rung(1,6,z)],'#0c20386b',8);
  for(const side of [-3,3]){
    p.line([rung(0,side,z+2),rung(1,side,h+1)],dark,2);
    p.rail([rung(0,side,z+2),rung(1,side,h+1)],4,gold,10);
  }
  for(let i=0;i<20;i++)p.line([-3,3].map(s=>rung(i/20,s,z+2+9*i/20)),light,.92);
  c.restore();
}

function fixedRoof(p,r,z,rise,hot){
  // A folded conical roof with a bright strip towards the yard lights.
  const count=32,apex=[0,0,z+rise];
  for(let i=0;i<count;i++){
    const a=turn*i/count,b=turn*(i+1)/count;
    const l=Math.max(0,Math.cos(a-3.03)),v=Math.round((hot?125:158)+49*l+(i%2)*3);
    p.poly([apex,...arc(r,z,a,b,3)],'rgb('+v+','+(v+19)+','+(v+31)+')','#7896af',.45);
    p.line([apex,point(r,a,z)],'#e1f3ff7a',.5);
  }
  p.disk(0,0,z+rise,5,slate);
  p.line([[0,0,z+rise],[7,1,z+rise]],'#192b445e',7);
  p.cyl(0,0,z+rise,3.4,5,steel);
  p.cyl(0,0,z+rise+5,5,1.8,light);
  for(const a of [3.65,5.42,1.8]){
    const foot=point(r*.78,a,z+rise*.22);
    p.disk(foot[0]+1,foot[1],foot[2],4.2,'#1020356b');
    p.cyl(...foot,3.6,1.8,slate);
    p.disk(foot[0],foot[1],foot[2]+2,2.9,light);
  }
}

function stair(p,inner,outer,n){
  const path=(edge,steps=n)=>Array.from({length:steps+1},(_,i)=>edge(i/steps));
  const a=path(inner),b=path(outer);
  const shadow=a.map(([x,y,z])=>[x+2,y,z-4]);
  p.line(shadow,'#08132370',6);
  p.poly([...a,...b.slice().reverse()],dark);
  p.rail(path(inner,6),5.8,'#b68b54',12);
  for(let i=0;i<n;i++)p.line([a[i],b[i]],i%6===0?light:steel,1.25);
  p.line(b,slate,2.5);
  p.line(b,light,.75);
  p.rail(path(outer,7),6,gold,13);
}

function reservoir(p,type){
  const floating=type==='crudeTank',hot=type==='heatedTank';
  const [r,h,band]=floating?[61,49,null]:hot?[53,59,'#bb612e']:
    type==='tank'?[52,73,'#36789e']:[55,64,'#1b79a5'];
  p.disk(3,3,0,r+6,'#061021a1');
  p.cyl(0,0,0,r+2,4,['#7c95a9','#536478','#27384e']);
  shell(p,r,h,hot,band);
  if(floating)floatingRoof(p,r,h);
  else fixedRoof(p,r,h,hot?11:6,hot);

  // Perimeter catwalk, downcomers and inlet manifold.
  ring(p,r,h,'#ccdae6',1.4,0,turn);
  p.rail(arc(r,h,.35,turn+.17,42),6,floating?gold:'#d6cd9c',10);
  for(const a of [2.62,2.75]){
    const top=point(r+2,a,h+2);
    p.pipe([point(r-6,a,h+2),top,point(r+2,a,5),point(r+11,a,5)],steel,2.5);
    for(let z=9;z<h;z+=15)p.cyl(...point(r+2,a,z),2,1,slate);
  }
  const a=2.19;
  p.pipe([point(r,a,9),point(r+19,a,9),point(r+19,a,3)],'#6e9bbd',5);
  p.cyl(...point(r+10,a,9),2.6,3,dark);
  p.cyl(...point(r+10,a,12),1,4,steel);
  p.disk(...point(r+10,a,16),3,'transparent','#ff7651',1.4);
  if(hot)for(const z of [12,15])ring(p,r+1,z,'#d39656',1.5,.2,2.9);

  const rise=t=>3+(h-3)*t;
  const angle=t=>1.96-1.68*t;
  stair(p,t=>point(r+1,angle(t),rise(t)),t=>point(r+8,angle(t),rise(t)),Math.ceil(h/2));
  const start=point(r+4,angle(0),0);
  p.box(...start,8,9,3,slate);
  const end=point(r+4,angle(1),h-2);
  p.box(...end,10,9,2,steel);
  p.rail([point(r+8,.30,h),point(r+8,.18,h),point(r-1,.18,h)],6,gold,10);
  for(const angle of [.22,2.7]){
    p.line([point(r,angle,h),point(r,angle,h+12)],slate,1.5);
    p.lamp(...point(r,angle,h+12),angle<1?'#ffba66':'#92efff',10);
  }
}

function lpgSphere(p){
  const r=49,z=73,n=10,c=p.ctx;
  p.disk(5,3,0,r,'#071225a8');
  for(let i=0;i<n;i++){
    const a=turn*i/n,b=turn*(i+1)/n;
    p.cyl(...point(44,a,0),5,5,steel);
    p.cyl(...point(44,a,5),2.8,60,slate);
    for(const [u,v] of [[a,b],[b,a]]){
      p.line([point(44,u,6),point(44,v,52)],dark,2.4);
      p.line([point(44,u,6),point(44,v,52)],'#7692ad',1);
    }
  }
  p.pipe([[0,0,34],[0,0,10],[-48,27,10],[-48,46,10]],steel,5);
  const [u,v]=p.pt(0,0,z);
  c.save();
  c.beginPath();c.arc(u,v,r,0,turn);
  c.fillStyle=gradient(c.createRadialGradient(u-r*.43,v-r*.5,0,u-r*.18,v-r*.17,r*1.24),[
    [0,'#f5fcff'],[.28,'#d6e4ed'],[.55,'#95afca'],[.76,'#556e8d'],[.92,'#294663'],[1,'#6482a0']]);
  c.fill();
  c.clip();
  for(const t of [-.58,0,.58]){
    const latitude=Math.asin(t),a=Math.acos(Math.max(-1,-Math.tan(latitude)))-pi/2;
    ring(p,r*Math.cos(latitude),z+r*t,'#2e4a662e',1,-a,pi+a);
  }
  for(let i=0;i<12;i++){
    const a=turn*i/12;
    const start=-Math.atan(Math.sin(a));
    p.line(Array.from({length:24},(_,k)=>{
      const t=start+(pi/2-start)*k/23;
      return point(r*Math.cos(t),a,z+r*Math.sin(t));
    }),'#35567035',.75);
  }
  c.restore();
  const deck=z+r;
  p.cyl(0,0,deck-3,11,3,slate);
  p.rail(arc(11,deck,1.19,turn+.47,14),6,gold);
  p.cyl(0,0,deck,4,4,steel);
  p.pipe([[-5,0,deck],[-5,0,deck+8],[1,0,deck+8],[1,0,deck+12]],steel,2.5);
  p.line([[-7,3,deck],[-7,3,deck+16]],slate,1.2);
  p.lamp(-7,3,deck+16,'#ffbc67',10);

  // The stair is tangent to the shell, then turns onto the gallery.
  function route(t,side){
    if(t<.48){
      const q=t/.48;
      return point(62-11*q,2.98-q*1.33+side/54,3+(z-3)*q);
    }
    const q=(t-.48)/.52,angle=1.65-q*.82,b=q*1.36;
    const radius=51*Math.cos(b);
    return point(radius,angle+side/radius,z+50*Math.sin(b));
  }
  const base=route(0,0);
  p.box(base[0],base[1],0,10,12,3,slate);
  for(const t of [.17,.34]){
    const [x,y,z]=route(t,0);
    p.cyl(x,y,0,2.8,3,steel);
    p.cyl(x,y,3,1.45,z-3,slate);
  }
  stair(p,t=>route(t,-3),t=>route(t,3),55);
}

function silo(p,twin){
  const r=twin?26:39,h=twin?103:128;
  p.box(0,0,0,twin?126:94,76,4,slate);
  for(const x of twin?[-31,31]:[0]){
    function trestle(y){
      for(const side of [-1,1]){
        p.box(x+side*r*.77,y,3,4,5,38,steel);
        p.box(x+side*r*.77,y,3,8,8,3,slate);
        p.line([[x+side*r*.77,y,4],[x-side*r*.77,y,36]],'#59789a',2);
      }
      p.box(x,y,34,r*1.85,5,5,slate);
    }
    trestle(-r*.75);
    p.cyl(x,0,6,7,9,slate);
    for(let i=0;i<24;i++){
      const a=i*turn/24,b=(i+1)*turn/24;
      p.poly([[a,7,14],[b,7,14],[b,r,39],[a,r,39]].map(([t,s,z])=>[x+s*Math.cos(t),s*Math.sin(t),z]),i<7?'#6e8aa4':'#3c516f',slate,.5);
    }
    trestle(r*.75);
    p.cyl(x,0,38,r,h-38,twin?'#8099b2':'#b6cbda');
    for(let i=1;i<16;i++){
      const pos=point(r,pi*i/16,40);
      p.line([[x+pos[0],pos[1],40],[x+pos[0],pos[1],h-1]],'#11263c38',.65);
    }
    for(const z of [40,50,h-12,h-2])p.line(arc(r,z,0,pi).map(([u,v,w])=>[x+u,v,w]),z===h-12?'#c46237':slate,z===h-12?5:1.4);
    p.rail(arc(r,h,0,turn,18).map(([u,v,w])=>[x+u,v,w]),6,gold);
  }
  const width=twin?117:87;
  p.box(0,0,h,width,21,2,slate);
  p.box(0,-3,h+2,width-6,13,12,'#48627b');
  p.box(0,-3,h+14,width-2,16,2,'#9db4c5');
  for(let x=-width/2+8;x<width/2-4;x+=11)p.box(x,4,h+6,6,1,5,['#f9deb1','#ffbe6a',dark]);
  p.rail([[-width/2,11,h+2],[width/2,11,h+2]],6,gold);
  for(const x of [width/2-10,width/2-3])p.line([[x,11,4],[x,11,h+8]],gold,1.3);
  for(let z=4;z<h+6;z+=4)p.line([[width/2-10,11,z],[width/2-3,11,z]],steel,1);
  for(let z=18;z<h;z+=13){
    p.line(arc(4,z,-.3,pi+.3,10).map(([x,y])=>[x+width/2-6.5,y+12,z]),light,.95);
  }
  p.line([[width/2-6.5,16,18],[width/2-6.5,16,h]],steel,.8);
  p.lamp(-width/2+8,6,h+9,'#ffbc6e',13);
  p.lamp(width/2-7,11,h+7,'#a3edff',10);
}

export function drawStorage(p,type){
  if(type==='sphere')lpgSphere(p);
  else if(type==='cokeSilo'||type==='silo')silo(p,type==='cokeSilo');
  else reservoir(p,type);
}

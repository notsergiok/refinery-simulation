// Local coordinates of the discharge points, also used by the plume layer.
export const heatOutlets={
  heater:[[0,0,220]], furnace:[[-21,0,236],[21,0,236]],
  boiler:[[33,-18,195]], coolingTower:[[0,0,151]], flare:[[0,0,260]]
};

const deck=['#668297','#30465f','#182939'];
const steel='#98b6cb', gold='#f5b554', dark='#142438';
const arc=(x,y,z,r,start=0,count=20)=>Array.from({length:count+1},(_,i)=>{
  const a=start+i*Math.PI/10;
  return [x+r*Math.cos(a),y+r*Math.sin(a),z];
});

function ladder(p,x,y,bottom,top){
  for(const dx of [-3,3])p.line([[x+dx,y,bottom],[x+dx,y,top]],'#d6e6ed',1.3);
  for(let z=bottom;z<top;z+=4)p.line([[x-3,y,z],[x+3,y,z]],'#a6c2d6',1);
}

function stack(p,[x,y,top],bottom,r){
  p.cyl(x,y,bottom,r+3,12,'#38506b');
  p.cyl(x,y,bottom+12,r,top-bottom-77,'#acbdc8');
  for(let z=bottom+19;z<top-65;z+=13)p.line(arc(x,y,z,r,-.34,10),'#4c677d',1);
  // An annular service deck below the aviation markings. Draw from the
  // bottom up to occlude each stripe's top face with the next cylinder.
  p.cyl(x,y,top-65,r+6,2.5,'#50677e');
  p.cyl(x,y,top-62.5,r,14.5,'#d7dadd');
  for(const d of [48,24]){
    p.cyl(x,y,top-d,r,12,'#c5523c');
    p.cyl(x,y,top-d+12,r,12,'#e3e4e0');
  }
  p.rail(arc(x,y,top-62,r+5,-.34,10),7,gold,10);
  ladder(p,x-2,y+r+2,bottom,top-62);
  p.cyl(x,y,top-3,r+1,3,'#5b6877');
  p.disk(x,y,top+.2,r-.9,'#132236','#93b3c6',.9);
  p.lamp(x+r,y,top+1,'#ff452f',9);
}

function burner(p,x,y,z){
  p.line([[x,y,z-6],[x,y,z+6]],'#202636',8);
  p.line([[x,y,z-4],[x,y,z+4]],'#ee5421',5);
  p.line([[x,y,z-3],[x,y,z+3]],'#ffcc64',2.7);
  p.lamp(x,y,z,'#ff741d',15);
}

// A circular radiant chamber on piers with an upper convection bank.
function heater(p){
  p.disk(0,0,0,49,'#040c1877');
  p.cyl(0,0,0,45,4,'#516579');
  p.disk(0,0,4,34,'#342a30');
  for(let i=0;i<10;i++){
    const a=(i+1)*Math.PI/5;
    p.cyl(35*Math.cos(a),35*Math.sin(a),4,2.8,21,'#7391a4');
  }
  p.pipe([[-62,10,9],[-41,10,9],[-41,10,17],[0,10,17]],steel,5);
  for(const x of [-18,0,18])p.lamp(x,22,17,'#ff711a',22);
  p.cyl(0,0,24,47,4,'#45647b');
  p.cyl(0,0,28,40,68,'#7794ac');
  for(const z of [33,54,74,93])p.line(arc(0,0,z,40,-.34,10),'#405b70',2);
  for(let i=0;i<10;i++){
    const a=-.3+i*.34,x=41*Math.cos(a),y=41*Math.sin(a);
    p.line([[x,y,29],[x,y,94]],i<4?'#304966':'#9db3c0',1.5);
    if(i<9)burner(p,40*Math.cos(a+.17),40*Math.sin(a+.17),44);
  }
  p.rail(arc(0,0,28,46,-.34,10),8,gold,12);
  p.cyl(0,0,95,46,3,'#627f93');
  // Successive close rings describe the sloping hood.
  for(let i=0;i<6;i++)p.cyl(0,0,98+2*i,38-3*i,2,'#92a8b6');
  p.box(0,0,109,32,27,18,'#536980');
  for(let i=0;i<4;i++)p.box(0,14,111+i*4,31,2,1.6,steel);
  p.cyl(0,0,127,16,4,'#435a72');
  stack(p,heatOutlets.heater[0],131,10);
  p.rail(arc(0,0,98,46,-.34,10),8,gold,12);
  for(const x of [-19,-13]){
    p.pipe([[x,30,70],[x,46,70],[x,46,13],[x,59,13]],'#b0c9da',4);
    p.cyl(x,46,61,3.6,3,'#375876');
  }
  ladder(p,10,46,4,102);
  p.lamp(-35,30,104,'#ffbf69',15);
  p.lamp(37,24,32,'#ffc16c',15);
}

// Twin-cell box furnace. The return bends and service platform sit outside
// the insulated walls, with the stack breechings on the two sloped roofs.
function furnace(p){
  p.box(1,1,0,114,78,5,'#3b5064');
  p.box(0,0,5,88,51,13,dark);
  for(let x=-48;x<=48;x+=24){
    p.box(x,28,5,4,5,18,steel);
    if(x<48)p.lamp(x+12,28,14,'#ff8c34',17);
  }
  p.box(0,0,22,108,70,4,deck);
  p.box(0,0,26,95,54,63,['#889db3','#6a879e','#334b65']);
  for(const z of [28,51,69,87])p.box(0,0,z,98,57,2.5,'#3b546b');
  for(let x=-48;x<=48;x+=12){
    p.box(x,28,27,1.8,2,62,'#aec6d5');
    if(x<48){
      burner(p,x+6,28,41);
      p.line([[x+3,28,62],[x+9,28,62]],'#253644',5);
      p.line([[x+4,28,62],[x+8,28,62]],'#ffb353',2);
    }
  }
  for(let z=33;z<84;z+=8)p.pipe([[47,-21,z],[54,-21,z],[54,21,z],[47,21,z]],'#89a4b7',3);
  p.rail([[-53,34,26],[53,34,26],[53,-34,26]],8);
  p.box(0,0,89,112,72,3,deck);
  for(const outlet of heatOutlets.furnace){
    const x=outlet[0];
    p.poly([[x-21,29,92],[x+21,29,92],[x+16,13,109],[x-16,13,109]],'#93aabe');
    p.poly([[x+21,29,92],[x+21,-29,92],[x+16,-13,109],[x+16,13,109]],'#4a647e');
    for(let dx=-20;dx<=20;dx+=10)p.line([[x+dx,29,92],[x+dx*.76,13,109]],'#425d77',1.6);
    p.box(x,0,109,32,26,26,'#566d83');
    for(let z=112;z<135;z+=6)p.box(x,0,z,34,28,2,steel);
    stack(p,outlet,135,10);
    p.lamp(x,34,99,'#ffc379',14);
  }
  p.rail([[-55,35,92],[55,35,92],[55,-35,92]],8);
  ladder(p,-40,37,5,99);
  for(const dx of [0,7]){
    p.pipe([[21+dx,12,122],[21+dx,42,122],[21+dx,42,14+dx],[63,42,14+dx]],steel,4);
  }
  p.lamp(54,33,33,'#ffbc6e',16);
}

function boiler(p){
  p.box(0,0,0,123,94,4,'#394c64');
  p.cyl(33,-18,4,19,10,'#485c74');
  p.cyl(33,-18,14,15,51,'#849bad');
  p.box(12,-18,37,46,20,19,'#58728a');
  stack(p,heatOutlets.boiler[0],65,12);
  p.box(-19,-1,4,76,74,56,['#7b9bad','#496e8b','#294863']);
  for(let x=-55;x<=18;x+=6)p.line([[x,36,7],[x,36,58]],'#7391a8',1.1);
  for(let y=-35;y<=36;y+=8)p.line([[19,y,8],[19,y,59]],'#406182',1.1);
  for(const z of [27,45]){
    p.box(-19,36,z,71,1,9,dark);
    for(let x=-50;x<17;x+=10)p.box(x,37,z+1,8,1,6,x%30?'#ffb556':'#87d5e8');
  }
  p.box(-32,37,4,21,2,18,dark);
  for(let z=8;z<21;z+=3)p.line([[-41,38,z],[-23,38,z]],'#5983a0',1.5);
  p.box(-32,40,22,29,9,2,deck);
  p.lamp(-32,44,22,'#ffbd68',18);
  p.box(-19,-1,60,80,78,3,deck);
  for(let x=-55;x<=18;x+=7)p.line([[x,-38,63],[x,37,63]],'#9ab6c9',.9);
  for(const y of [-18,12]){
    p.box(-25,y,63,46,15,7,'#abc2ce');
    p.box(-25,y,70,42,12,1,'#36485a');
    for(let x=-44;x<-4;x+=4)p.line([[x,y-5,71],[x,y+5,71]],'#869bab',1.6);
  }
  p.rail([[-58,37,63],[20,37,63],[20,-39,63]],7);
  for(let y=5;y<=28;y+=8){
    p.pipe([[18,y,46],[39,y,46],[39,y,14],[63,y,14]],steel,6);
    p.cyl(39,y,29,4.2,3,'#355774');
  }
  ladder(p,12,38,4,69);
  p.lamp(21,36,67,'#ffbc68',18);
}

function flare(p){
  p.box(0,0,0,92,92,4,'#33465b');
  p.cyl(0,0,4,19,8,steel);
  p.pipe([[-61,0,12],[0,0,12],[0,0,39]],'#617a90',13);
  // Draw the far faces before the riser, then the near faces. The tower
  // narrows by the same amount along both axes up to the burner platform.
  const width=z=>36-z*.116;
  function face(swap,side,start=4,end=228){
    const point=(k,z)=>swap?[side*width(z),k*width(z),z]:[k*width(z),side*width(z),z];
    const color=side<0?'#405771':swap?'#67849b':'#acc5d2';
    for(const sign of [-1,1])p.line([point(sign,start),point(sign,end)],color,3.3);
    for(let z=start;z<end;z+=28){
      p.line([point(-1,z),point(1,z)],color,2.6);
      for(const k of [-1,1])p.line([point(k,z),point(-k,z+28)],color,1.5);
    }
  }
  face(false,-1);face(true,-1);
  let bottom=12,previous=4;
  for(const z of [88,172,228]){
    const r=width(z)+6;
    p.cyl(0,0,bottom,8,z-bottom,'#587089');
    p.pipe([[-9,-2,bottom],[-9,-2,z]],steel,3.5);
    face(true,1,previous,z);face(false,1,previous,z);
    p.box(0,0,z,2*r,2*r,3,deck);
    p.rail([[-r,r,z+3],[r,r,z+3],[r,-r,z+3]],7,gold,10);
    p.lamp(-r,r,z+10,z===228?'#fa513a':'#ffbe66',16);
    bottom=z+3;previous=z;
  }
  p.cyl(0,0,bottom,8,239-bottom,'#65819a');
  p.cyl(0,0,239,8,18,'#88665b');
  p.cyl(0,0,256,10,4,'#ce733f');
  const c=p.ctx;
  c.save();
  c.translate(...p.pt(...heatOutlets.flare[0]));
  const glow=c.createRadialGradient(4,-16,1,4,-16,56);
  glow.addColorStop(0,'#fff7ab');glow.addColorStop(.35,'#ff6b1ea3');glow.addColorStop(1,'#ff3f0000');
  c.fillStyle=glow;c.fillRect(-52,-72,112,112);
  for(const [scale,fill] of [[1,'#ff5716'],[.77,'#ffb429'],[.47,'#ffffbc']]){
    c.save();c.scale(scale,scale);c.fillStyle=fill;c.beginPath();
    c.moveTo(-7,1);c.bezierCurveTo(-18,-16,-5,-16,-6,-32);
    c.quadraticCurveTo(0,-29,-1,-24);c.bezierCurveTo(4,-38,15,-35,21,-50);
    c.bezierCurveTo(20,-39,11,-32,13,-21);c.lineTo(18,-29);
    c.bezierCurveTo(20,-19,16,-8,7,1);c.quadraticCurveTo(0,6,-7,1);
    c.fill();c.restore();
  }
  c.restore();
}

function coolingTower(p){
  const c=p.ctx,top=heatOutlets.coolingTower[0][2];
  p.cyl(0,0,0,62,7,'#536c83');
  p.disk(0,0,7,59,'#194659');
  p.disk(0,0,7,49,'#327790');
  p.cyl(0,0,7,47,17,'#19334b');
  for(let i=0;i<22;i++){
    const a=i*Math.PI/11;
    for(const d of [-.13,.13])p.line([[57*Math.cos(a),57*Math.sin(a),7],
      [53*Math.cos(a+d),53*Math.sin(a+d),25]],'#9bb5c7',2.6);
  }
  p.cyl(0,0,24,56,4,'#668198');
  // Hyperbolic shell. Draw horizontal sections from the bottom up.
  const radius=z=>Math.hypot(32,(z-111)*.52);
  const gradient=c.createLinearGradient(-52,0,52,0);
  for(const [at,color] of [[0,'#7594ac'],[.24,'#c4d5dc'],[.51,'#8ba4ba'],[.8,'#395975'],[1,'#22374e']]){
    gradient.addColorStop(at,color);
  }
  c.save();
  for(let z=28;z<top;z++){
    const r=radius(z),[x,y]=p.pt(0,0,z);
    c.fillStyle=gradient;
    c.beginPath();c.ellipse(x,y,r,r*Math.SQRT1_2,0,0,2*Math.PI);c.fill();
    if(z%9===0)p.disk(0,0,z,r,gradient,'#2e485940',1);
  }
  c.restore();
  p.cyl(0,0,top-3,radius(top)+1,3,'#b3c7d3');
  const throat=c.createLinearGradient(-30,0,30,0);
  throat.addColorStop(0,'#233446');throat.addColorStop(.4,'#0e192a');throat.addColorStop(1,'#415b73');
  p.disk(0,0,top,radius(top)-2,throat,'#d3e5ee',1.5);
  p.rail(arc(0,0,top,radius(top)),4,'#7895ab',14);
  for(const x of [-35,35])p.lamp(x,0,top+5,'#ff5138',11);
  p.lamp(-30,43,27,'#ffaf52',16);
}

export function drawHeat(p,type){
  switch(type){
    case 'heater':return heater(p);
    case 'furnace':return furnace(p);
    case 'boiler':return boiler(p);
    case 'flare':return flare(p);
    case 'coolingTower':return coolingTower(p);
  }
}

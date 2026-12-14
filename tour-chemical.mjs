// Representative configurations for the polymers and carbon products trains.
// This affects the illustration only, independently of the process model.
const steel='#7693a8',dark='#344e64',light='#b3cdd7',gold='#e8ac4d',teal='#36969f';
function base(p){
  p.box(0,0,0,162,100,4,'#485d72');
  for(const x of [-72,72])p.line([[x,-40,4],[x,40,4]],'#bcb78d',1.5);
}

// A collar surrounds an existing vessel. Only the visible semicircle
// should be painted, otherwise the cap cuts through the vertical shell.
function collar(p,x,y,z,r,w){
  const path=Array.from({length:21},(_,i)=>{
    const a=Math.PI*(i/20-1/9);
    return [x+r*Math.cos(a),y+r*Math.sin(a),z];
  });
  p.line(path,'#3b5267',w);
  p.line(path.map(([u,v])=>[u,v,z+1]),'#c8d9de',w*.48);
}

// Through a trussed rack one can see the bulged gas disengagement section of
// a fluidised-bed reactor or the U-shaped returns of a bulk loop reactor.
function polymer(p,kind){
  const pe=kind==='peFluidBed',h=pe?210:156;
  base(p);
  for(const x of [-59,59])p.box(x,-29,4,4,4,h,dark);
  for(let z=0;z<h;z+=h/4){
    p.box(0,-28,z+3,122,11,3,steel);
    for(let x=-58;x<58;x+=58)p.line([[x,-28,z+5],[x+58,-28,z+h/4]],steel,2.6);
  }
  if(pe){
    p.cyl(1,0,4,24,24,dark);
    p.cyl(1,0,28,22,136,light);
    for(let z=37;z<157;z+=14)collar(p,1,0,z,22,1.5);
    for(let j=0;j<7;j++)p.cyl(1,0,155+j*3,22+j*2,3.2,light);
    p.cyl(1,0,176,34,58,light);
    for(const z of [184,207,233])collar(p,1,0,z,34,2);
    p.cyl(1,0,235,33,3,light);
    p.disk(1,0,238,35,null,dark,1.4);
    p.disk(1,0,247,35,null,gold,1.1);
    for(let i=0;i<18;i++){
      const x=1+35*Math.cos(i*Math.PI/9),y=35*Math.sin(i*Math.PI/9);
      p.line([[x,y,237],[x,y,247]],gold,1);
    }
    p.pipe([[1,0,240],[1,0,264],[6,0,270],[40,0,270],[47,0,264],[47,0,20],[35,0,14],[8,0,14]],steel,13);
    for(let z=33;z<255;z+=43)collar(p,47,0,z,7,2);
    p.cyl(-43,5,8,11,120,steel);
    p.pipe([[-43,5,129],[-43,5,145],[-36,5,149],[-21,5,149]],light,7);
    p.lamp(43,0,273,'#ff6750',12);
  }else{
    for(const offset of [-30,30]){
      for(const y of [-13,11]){
        const left=offset-13,right=offset+13;
        p.pipe([[left,y,27],[left,y,176],[left+4,y,184],[right-4,y,184],[right,y,176],[right,y,27]],light,14);
        for(const x of [left,right]){
          p.cyl(x,y,33,8,133,y>0?light:steel);
          for(let z=32;z<172;z+=33)collar(p,x,y,z,8.7,2);
          p.cyl(x,y,16,8,12,dark);
        }
        p.pipe([[left,y,27],[left+4,y,18],[right-4,y,18],[right,y,27]],steel,13);
      }
      p.box(offset,26,20,18,12,11,teal);
      p.pipe([[offset-12,11,34],[offset-12,23,34],[offset,23,30]],light,4);
    }
    p.pipe([[-45,25,140],[38,25,140],[44,25,132],[44,25,19]],teal,5);
  }
  for(let i=1;i<=4;i++){
    const z=i*h/4;
    p.box(0,36,z,125,13,3,steel);
    p.rail([[-61,43,z+3],[61,43,z+3]],7);
    p.rail([[61,43,z+3],[61,-30,z+3]],7);
    p.box(60,5,z,8,67,3,dark);
    for(const x of [-58,58])p.box(x,42,z-3,7,1,5,'#547792');
    p.line([[60,-30,z-h/4+4],[60,35,z+2]],steel,2.8);
    p.line([[-59,37,z-h/4+3],[-20,37,z]],steel,2.4);
    p.line([[59,37,z-h/4+3],[20,37,z]],steel,2.4);
    p.lamp(i%2?51:-51,44,z+6,'#ffd480',15);
  }
  for(const x of [-59,59]){
    p.box(x,34,4,4,5,h,steel);
    p.box(x,34,4,8,9,9,light);
  }
  for(let x=-15;x<=15;x+=10){
    p.pipe([[x,8,25],[x,29,25],[x,31,21],[x,31,10],[x+6,38,10]],x===5?teal:steel,3.3);
    p.cyl(x,31,12,3,3,gold);
  }
  p.pipe([[-66,44,11],[-40,44,11],[-36,44,15],[-36,44,34]],teal,4);
}

// Horizontal shells run along x. Render their circular ends in the projected
// yz plane, with a longitudinal highlight across the cylindrical skin.
function barrel(p,x,y,z,length,r,colors,slope=0){
  const a=[x-length/2,y,z+slope*length/2],b=[x+length/2,y,z-slope*length/2];
  const start=p.pt(...a);
  const [dx,dy]=p.pt(1,0,-slope),[ux,uy]=p.pt(0,1,0),[,vz]=p.pt(0,0,1);
  const point=(v,t)=>[v[0],v[1]+r*Math.cos(t),v[2]+r*Math.sin(t)];
  // Find the tangent where the projected end cap meets the axis-aligned side.
  const t0=Math.atan2(dx*vz,dx*uy-dy*ux);
  const arc=(v,sign)=>Array.from({length:17},(_,i)=>point(v,t0+sign*i*Math.PI/16));
  const path=[...arc(a,1),...arc(b,1).reverse()];
  const offset=p.pt(...path[0]);
  const g=p.ctx.createLinearGradient(...offset,2*start[0]-offset[0],2*start[1]-offset[1]);
  colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
  p.poly(path,g,colors[0],.65);
  p.poly([...arc(b,1),...arc(b,-1).reverse()],colors[0],colors[2],.9);
}
const graphite=['#172333','#35404d','#7f91a3','#425060','#263343'];
const shell=['#324158','#7791a7','#e0e5dd','#91a6b2','#586e83'];
const band=['#283343','#46566e','#92a9be','#586674','#202f45'];
function kiln(p){
  base(p);
  const at=x=>58-x*.09;
  p.box(-67,-6,4,24,56,93,'#486b84');
  p.box(-67,-6,97,27,60,3,teal);
  p.rail([[-79,23,100],[-55,23,100],[-55,-36,100]],7);
  p.cyl(-69,-15,100,9,39,steel);
  p.cyl(-69,-15,137,10,5,'#c57a57');
  p.disk(-69,-15,142,8,'#193049');
  for(const x of [-40,39]){
    for(const y of [-18,10])p.box(x,y,4,13,10,at(x)-29,steel);
    p.box(x,-4,at(x)-26,20,47,5,'#7f8c97');
    for(const y of [-17,9])barrel(p,x,y,at(x)-18,12,6,band);
  }
  // Draw contiguous sections from the back towards the viewer. The girth
  // gear and tyres are slightly larger in diameter than the steel shell.
  const gear=['#594337','#aa7441','#f6c380','#b48357','#795536'];
  let start=-61;
  for(const [end,r,c] of [[-44,17,shell],[-36,20,band],[-17,17,shell],[-10,22,gear],
    [16,17,shell],[18,18,band],[35,17,shell],[43,20,band],[68,17,shell]]){
    const x=(start+end)/2;
    barrel(p,x,-4,at(x),end-start,r,c,.09);
    start=end;
  }
  p.box(-12,19,6,26,13,25,dark);
  p.box(-12,19,31,26,14,6,teal);
  p.box(68,-3,4,20,42,70,dark);
  p.box(68,-3,74,22,45,6,steel);
  for(const z of [21,35,49,63])p.box(68,18,z,17,2,2,steel);
  p.box(68,20,47,10,1,6,'#ff8554');
  p.lamp(68,21,50,'#ff833c',16);
  p.box(0,34,24,151,10,3,steel);
  p.rail([[-75,39,27],[75,39,27]],7);
  for(const x of [-69,-31,8,48,71])p.box(x,37,4,3,4,20,steel);
  p.lamp(-68,40,31);
}

function press(p){
  base(p);
  p.box(0,0,5,151,55,11,dark);
  for(let x=12;x<74;x+=10) p.box(x,0,16,5,52,8,steel);
  barrel(p,37,0,33,78,9,graphite);
  p.box(-43,-6,16,52,35,33,'#3a6d82');
  p.box(-43,-6,49,56,39,4,light);
  for(const z of [27,43])barrel(p,-37,15,z,54,4,shell);
  for(const x of [-66,-11]){
    p.box(x,0,16,10,52,47,teal);
    for(const z of [24,36,48,59])p.box(x,27,z,5,2,4,light);
  }
  p.cyl(-28,-11,53,7,12,steel);
  for(let j=0;j<9;j++)p.cyl(-28,-11,64+j*2,9+j*1.5,2.1,light);
  p.disk(-28,-11,82,19,dark);
  p.pipe([[-51,15,39],[-51,31,39],[-51,31,11],[-27,31,11]],gold,3.5);
  p.lamp(-10,27,65);
}

function furnace(p){
  base(p);
  p.box(0,-38,4,137,16,22,steel);
  for(const y of [-17,15]){
    p.box(0,y,5,147,29,16,'#8c6452');
    p.box(0,y,21,132,25,1,'#322d39');
    for(const x of [-71,71])p.box(x,y,18,12,31,22,'#718399');
    for(let x=-60;x<=60;x+=12){
      p.box(x,y,22,9,24,4,'#ac7150');
      p.box(x,y+15,6,5,2,14,dark);
    }
    for(const x of [-61,-25,23,59])p.lamp(x,y,27,'#ff652c',10);
  }
  for(const x of [-65,65]){
    for(const y of [-35,35])p.box(x,y,4,7,8,65,steel);
    p.box(x,0,69,9,84,4,dark);
    p.line([[x,0,72],[x,32,53]],steel,3);
  }
  for(const y of [-12,6])p.box(0,y,73,148,6,9,'#df9641');
  p.box(-23,-4,81,24,27,11,'#d7763e');
  p.rail([[-73,10,82],[73,10,82]],6);
  p.line([[-23,-3,74],[-23,-3,49]],light,1);
  p.box(-23,-3,47,15,3,4,steel);
  p.lamp(-23,10,86);
}

function billets(p,x,y,z,n){
  for(const X of [x-21,x+21])p.box(X,y,z,5,n*11,3,gold);
  for(let j=0;j<n;j++){
    const Y=y+11*(j-(n-1)/2);
    barrel(p,x,Y,z+8,52,5.4,graphite);
    barrel(p,x+26,Y,z+8,1,2.4,['#080f17','#111923','#111923']);
  }
}
function electrodeBay(p,kind){
  const loading=kind==='billetLoad';
  base(p);
  p.box(0,-42,4,150,5,71,'#53748b');
  for(let x=-71;x<72;x+=12)p.box(x,-38,4,3,3,71,steel);
  for(const x of [-74,0,74]){
    p.box(x,-12,70,4,78,6,'#ae8254');
    p.box(x,24,4,4,5,66,steel);
  }
  p.box(0,-20,76,158,58,3,teal);
  for(let x=-77;x<78;x+=5)p.line([[x,-49,79],[x,9,79]],'#7ec3cc',1);
  p.box(0,8,70,154,4,6,'#305671');
  for(const x of [-37,37]){
    p.lamp(x,12,71,'#fff1b4',15);
    billets(p,x,-13,6,4);
    billets(p,x,-13,20,3);
    if(!loading)billets(p,x,32,4,3);
  }
  if(loading){
    p.box(0,7,68,158,7,10,gold);
    p.box(-30,8,78,21,14,8,'#e28739');
    for(const x of [-47,-13])p.line([[-30,13,69],[x,19,44]],light,1.4);
    p.box(-30,20,42,44,7,4,gold);
    barrel(p,-30,20,36,54,6,graphite);
    billets(p,38,32,5,3);
  }
}
function silos(p,kind){
  const small=kind==='purgeBins',z=small?84:137,r=small?18:21;
  base(p);
  for(const x of [-45,0,45]){
    for(const X of [x-15,x+15])p.box(X,-18,4,3,3,36,steel);
    p.cyl(x,0,13,6,12,dark);
    for(let j=0;j<6;j++)p.cyl(x,0,22+3*j,6+(r-6)*j/6,3.1,steel);
    p.cyl(x,0,40,r,z-40,light);
    for(let t=42;t<z-3;t+=17)collar(p,x,0,t,r,1.4);
    p.cyl(x,0,z-2,r+.5,3,teal);
    p.disk(x,0,z+1,r,light);
    p.cyl(x,-4,z+1,5,7,dark);
    p.cyl(x,-4,z+8,5.8,2,steel);
    p.pipe([[x,0,z+10],[x,0,z+17],[x,8,z+20],[x,19,z+20]],light,4);
    for(const X of [x-15,x+15])p.box(X,15,4,4,4,36,steel);
    p.line([[x-14,15,4],[x+14,15,40]],steel,2.3);
    p.pipe([[x,14,12],[x,32,12],[x+12,32,12]],teal,5);
  }
  p.pipe([[-65,19,z+20],[60,19,z+20],[67,19,z+15],[67,19,12]],steel,6);
  p.box(0,23,z-1,139,11,3,steel);
  p.rail([[-69,29,z+2],[69,29,z+2]],8);
  for(const x of [-67,-59])p.box(x,28,5,2,2,z+5,steel);
  for(let t=12;t<z+7;t+=6)p.line([[-67,28,t],[-59,28,t]],light,1.3);
  p.lamp(59,28,z+9);
  if(small){
    p.box(0,32,4,121,20,12,'#3f747f');
    barrel(p,-11,32,22,85,6,shell);
    p.box(45,32,15,24,21,20,steel);
    for(let x=36;x<56;x+=4)p.box(x,43,17,2,1,14,dark);
  }
}
function packaging(p){
  base(p);
  p.box(-35,-10,4,82,68,51,'#678699');
  for(let x=-72;x<5;x+=6)p.box(x,24,6,2,1,46,steel);
  p.box(-35,-10,55,86,71,3,teal);
  p.box(-41,-16,58,37,31,6,steel);
  for(const x of [-49,-32])p.disk(x,-16,64,7,dark,light);
  p.box(-35,25,4,38,2,32,'#162936');
  p.box(-35,26,38,43,6,3,teal);
  p.lamp(-35,26,38,'#fff0ba',14);
  p.box(42,-12,4,60,29,26,'#347899');
  for(let x=15;x<71;x+=4){
    p.box(x,3,5,2,1,24,'#5292a8');
    p.line([[x,2,30],[x,-26,30]],'#70acc2',.7);
  }
  for(const x of [14,70])p.box(x,3,4,2,1,26,light);
  for(const y of [-21,-15,-9,-3])p.box(73,y,5,1,1,23,light);
  for(const x of [-48,-19,12,40]){
    p.box(x,31,4,22,22,3,'#b7855f');
    p.box(x,31,7,19,19,18,'#b4c2cc');
    for(const X of [x-7,x+7])p.line([[X,40,8],[X,40,26],[X,22,26]],teal,1.1);
    p.cyl(x,31,25,3,3,light);
  }
}

const styles={
  peFluidBed:[polymer,271],ppLoop:[polymer,191],rotaryKiln:[kiln,141,[[-69,-15,142]]],
  carbonPress:[press,84],graphitization:[furnace,97],billetStore:[electrodeBay,81],
  billetLoad:[electrodeBay,87],pelletSilos:[silos,158],purgeBins:[silos,105],
  pelletPacking:[packaging,66]
};
const routes={
  'train:polyethylene':{unit:'peFluidBed',out:'purgeBins'},
  'train:polypropylene':{unit:'ppLoop',out:'purgeBins'},
  'train:calcine':{unit:'rotaryKiln'},
  'train:electrodes':{feed:'carbonPress',unit:'graphitization',out:'billetLoad'},
  'dispatch:electrode':{buffer:'billetStore',account:'billetLoad'},
  'import:electrode':{buffer:'billetStore',account:'billetLoad'}
};
for(const material of ['polyethylene','polypropylene']){
  routes['dispatch:'+material]={buffer:'pelletSilos',account:'pelletPacking'};
  routes['import:'+material]={buffer:'pelletSilos'};
}
export function chemicalArt(node,group){
  const type=(routes[node.type]??routes[group?.type])?.[node.key];
  if(!type)return null;
  const [painter,height,outlets]=styles[type];
  return {type,painter,height,large:true,outlets};
}

// Fractionators, pressure vessels and access steelwork. Diameters and
// elevations here are illustrative. They never enter equipment sizing.
const amber='#f2b857', steel='#7796ad', pale='#acccde', navy='#253952';
const arc=(x,y,z,r,start=-.36,end=Math.PI-.36,n=19)=>Array.from({length:n+1},(_,i)=>{
  const a=start+(end-start)*i/n;
  return [x+r*Math.cos(a),y+r*Math.sin(a),z];
});
function catwalk(p,x,y,z,r,frame){
  p.cyl(x,y,z-2,r+8,2,navy);
  p.disk(x,y,z,r+8,'#587687','#b2cee1',.9);
  if(frame){
    p.box(x-r-14,y,z-2,22,14,2,steel);
    p.rail([[x-r-22,y+7,z],[x-r-6,y+7,z]],7,amber);
  }
}
function guard(p,x,y,z,r){
  const rim=arc(x,y,z,r+8);
  p.line(rim,'#bcc8be',1.6);
  for(let i=0;i<rim.length;i+=2){
    const [u,v]=rim[i];
    p.line([[u,v,z-1],[u,v,z+7]],amber,1.1);
    if(i%4===0)p.line([[u,v,z-1],[x+(u-x)*.74,y+(v-y)*.74,z-11]],'#597693',1.45);
  }
  for(const h of [3.6,7])p.line(arc(x,y,z+h,r+8),amber,1.05);
  p.lamp(...rim[13], '#ffb54e', 11);
}

// Alternating flights within an open cross-braced steel stair tower.
function stairs(p,x,y,h,floors,w=26,d=24){
  const a=x-w/2,b=x+w/2,c=y-d/2,f=y+d/2;
  for(const X of [a,b])p.box(X,c,0,2.6,2.6,h,navy);
  for(let i=1;i<=floors;i++){
    const u=h*(i-1)/floors,v=h*i/floors,m=(u+v)/2;
    for(let side=0;side<2;side++){
      const left=side?b-2:a+2,right=side?a+2:b-2,Y=side?f-6:c+6,z=side?m:u;
      p.line([[left,Y,z],[right,Y,z+(v-u)/2]],'#415e79',7);
      for(let j=0;j<9;j++){
        const X=left+(right-left)*j/8,Z=z+(v-u)/2*j/8;
        p.line([[X,Y-4,Z],[X,Y+4,Z]],'#bdc6c6',1.3);
      }
      p.rail([[left,Y+4,z],[right,Y+4,z+(v-u)/2]],6,amber);
    }
    p.box(x,y,v-3,w+2,d+2,3,steel);
    p.rail([[a,c,v],[a,f,v],[b,f,v]],7);
    p.line([[b,c,u],[b,f,v]],steel,1.3);
    p.line([[a,f,i%2?u:v],[b,f,i%2?v:u]],'#8199a6',1.45);
    if(i%2)p.lamp(a,f,v+2,'#ffd282',12);
  }
  for(const X of [a,b])p.box(X,f,0,2.4,2.4,h,steel);
}

function head(p,x,y,z,r){
  const [u,v]=p.pt(x,y,z),g=p.ctx.createRadialGradient(u-r*.46,v-r*.49,0,u-r*.14,v-r*.28,r*1.2);
  g.addColorStop(0,'#f5f8f4');g.addColorStop(.38,'#b0c6d2');
  g.addColorStop(.8,'#567390');g.addColorStop(1,'#203b55');
  p.disk(x,y,z,r,g,'#ccdce1',1.1);
  p.cyl(x,y,z+1,r*.29,5,'#7997ac');
  p.cyl(x,y,z+6,r*.34,2,'#c3d3da');
}

function tower(p,x,y,r,h,floors,{walk=false,dense=false,drum=false}={}){
  const base=drum?48:18;
  const metal=drum?'#7187a0':dense?'#a5b6c3':'#9ab7cb';
  const lip=h-5;
  const bottom=r*(drum?1.1:1.3);
  p.cyl(x,y,0,bottom,5,'#526981');
  p.cyl(x,y,5,r-1,base,'#2b4358');
  for(let i=0;i<8;i++){
    const t=-.2+i*.41;
    p.line([[x+bottom*Math.cos(t),y+bottom*Math.sin(t),5],[x+r*Math.cos(t),y+r*Math.sin(t),base+4]],steel,2.3);
  }
  const z1=drum?base:1;
  const body=(z,t)=>{
    p.cyl(x,y,z,r,t-z,metal);
    for(let k=z+11;k<t;k+=10){
      p.line(arc(x,y,k,r),'#2a425c80',.94);
      p.line(arc(x,y,k+.9,r),'#e2edf17f',.72);
    }
    for(const a of [.37,1.15,1.9,2.41]){
      const X=x+r*Math.cos(a),Y=y+r*Math.sin(a);
      p.line([[X,Y,z],[X,Y,t]],'#3c536965',.86);
    }
  };
  let prev=base;
  for(let i=1;i<=floors;i++){
    const z=z1+(lip-z1)*i/floors;
    body(prev,z);catwalk(p,x,y,z,r,walk);
    const py=y+r-1;
    if(z-prev>22){
      p.pipe([[x+3,py,z-15],[x+3,py+4,z-15]],navy,7);
      p.line([[x+3,py+5,z-15],[x+3,py+6,z-15]],'#d8cfc0',5.4);
      p.line([[x+3,py+6,z-15],[x+3,py+7,z-15]],'#364960',2.4);
    }
    if(i<floors)p.disk(x,y,z+.1,r,metal);
    else head(p,x,y,z,r);
    guard(p,x,y,z,r);prev=z;
  }
  // Insulated overhead vapour line with flange pairs, vertical returns
  // and side draws going into the exchanger bank.
  const exit=x+r+13;
  p.pipe([[x,y,lip+8],[x,y,lip+23],[x+4,y,lip+28],[exit-4,y,lip+28],
    [exit,y,lip+23],[exit,y,29],[exit+5,y,23],[exit+12,y,23]],pale,6.7);
  for(let z=40;z<h;z+=37)p.cyl(exit,y,z,4.5,2.5,'#5a7692');
  for(let j=0;j<3;j++){
    const X=x-r*.69+j*4,Y=y+r+10+j*3,Z=h*(.88-j*.23);
    p.pipe([[X,y+r*.7,Z],[X,Y-2,Z],[X,Y,Z-3],[X,Y,16+j*5],[X+27,Y,16+j*5]],
      [steel,pale,'#c69763'][j],j===0?4.4:2.9);
  }
  p.line([[x-r,y,h-3],[x-r,y,h+25]],steel,1.5);
  p.lamp(x-r,y,h+25,'#ff4b36',11);
}

export function drawProcess(p,type){
  const column=type==='column',vac=type==='vacuumTower',drum=type==='cokerDrum'||type==='drum';
  const twin=['reactor','reformer','regenerator','dewaxReactor'].includes(type);
  const height=vac?237:column?284:drum?219:twin?181:type==='absorber'?206:164;
  const r=vac?33:column?24:drum?29:twin?21:16;
  const x=twin?-25:6, y=twin?-13:0,levels=column?6:vac?5:twin?4:3;
  const frame=!twin&&r>20,offset=x-r-29;
  p.box(0,0,0,frame?148:127,101,4,'#364b60');
  if(frame)stairs(p,offset,0,height-5,levels);
  if(twin) {
    const n=type==='reformer'?3:2;
    for(let i=0;i<n;i++){
      const X=(i-(n-1)*.5)*(n===3?47:61);
      const h=height-(n===3?i*9:i*28);
      tower(p,X,y,n===3?15:r,h,levels,{dense:true});
    }
    for(let z=30;z<height-30;z+=39) {
      p.box(0,16,z-3,125,16,3,steel);
      p.rail([[-62,23,z],[62,23,z]],7);
      for(let X=-60;X<=60;X+=40)p.line([[X,22,z],[X,22,z-36]],'#63839f',3);
    }
    stairs(p,54,28,height-30,4,22,19);
  }else{
    tower(p,x,y,r,height,levels,{walk:frame,drum});
    if(drum)for(const X of [-37,48])p.box(X,34,0,5,5,235,steel);
    if(drum){
      p.box(6,25,235,92,28,4,steel);
      p.rail([[-40,39,239],[52,39,239]],9);
      p.box(4,25,239,19,19,14,'#d18a43');
    }else {
      // External reboiler and pipe bundle.
      const X=frame?48:-34;
      p.cyl(X,33,4,11,11,'#6d90a9');p.cyl(X,33,15,11.6,2,navy);
      p.cyl(X,33,17,11,34,'#6d90a9');head(p,X,33,51,11);
      p.pipe([[X,33,56],[X,33,74],[X-4,33,79],[x,33,79],[x,y+r,79]],'#90b4ce',4.8);
      if(!frame)stairs(p,-32,-9,height-5,3,18,14);
    }
  }
  for(let i=0;i<3;i++)p.pipe([[-66,42+i*4,13],[-28,42+i*4,13],[-24,38+i*4,13],[-24,23,13]],i===1?'#bb985e':steel,3.1);
  p.lamp(-20,47,19,'#ffd99b',13);
}

// Some process diagrams contain one node for a complete conversion section.
// Detailed engineering cards instead place its vessels at independent points.
const beam='#567892',shell='#a8c0d1',dark='#29455d',alloy='#829caf',gold='#f6b45d';
function rim(x,y,z,r){
  return Array.from({length:21},(_,i)=>{
    const a=i*Math.PI/20-.35;
    return [x+Math.cos(a)*r,y+Math.sin(a)*r,z];
  });
}
function head(p,x,y,z,r){
  const [u,v]=p.pt(x,y,z);
  const g=p.ctx.createRadialGradient(u-.33*r,v-.51*r,0,u-.1*r,v-.2*r,r*1.2);
  g.addColorStop(0,'#fcfcf2');g.addColorStop(.49,shell);g.addColorStop(1,dark);
  p.disk(x,y,z,r,g,'#b2ccda');
  p.cyl(x,y,z,r*.28,6,alloy);
  p.cyl(x,y,z+6,r*.33,2,'#b6c7d5');
}
function body(p,x,y,z,r,h,color=shell){
  p.cyl(x,y,z,r,h,color);
  for(let i=12;i<h-3;i+=13){
    p.line(rim(x,y,z+i,r),'#162d4861',1);
    p.line(rim(x,y,z+i+1,r),'#eef8fc55',.9);
  }
  for(const angle of [.2,.75,1.5,2.05]){
    const a=x+Math.cos(angle)*r,b=y+Math.sin(angle)*r;
    p.line([[a,b,z],[a,b,z+h]],'#2f43553e',.8);
  }
}
function structure(p,x,y,z,w,h,levels,thick=3){
  for(let i=0;i<levels;i++){
    const u=z+i*h/levels,v=u+h/levels;
    for(const d of [-1,1]){
      const a=x+d*w/2;
      p.box(a,y,u,thick,thick,v-u,beam);
      p.line([[a,y,u],[x-d*w/2,y,v]],'#7290aa',thick*.56);
    }
    p.box(x,y,v-thick,w+thick,thick,thick,alloy);
  }
}
function deck(p,x,y,z,width){
  const a=x-width/2,b=x+width/2;
  p.box(x,y,z-3,width,13,3,beam);
  p.rail([[a,y-6,z],[a,y+6,z],[b,y+6,z],[b,y-6,z]],6,gold,14);
  for(let i=a+6;i<b;i+=22)p.line([[i,y+6,z-2],[i,y-3,z-10]],beam,1.7);
  p.lamp(a+6,y+7,z+4,'#ffc171',11);
}
function ladder(p,x,y,lo,hi){
  for(const a of [x-3,x+3])p.line([[a,y,lo],[a,y,hi]],gold,1.2);
  for(let z=lo;z<hi;z+=4)p.line([[x-3,y,z],[x+3,y,z]],'#cbd7de',.9);
}
function collar(p,x,y,z,r){
  p.cyl(x,y,z-3,r+7,3,beam);
  p.disk(x,y,z,r,'#597387',shell);
  p.line(rim(x,y,z,r+7),shell,1.5);
  p.rail(rim(x,y,z,r+7).filter((_,i)=>i%2===0),6,gold,17);
  p.lamp(x-r*.43,y+r+4,z+5);
}
function band(p,x,y,z,r){
  p.line(rim(x,y,z,r),dark,3.1);
  p.line(rim(x,y,z+1,r),alloy,1.7);
}
function base(p,w=144){
  p.box(0,0,0,w,94,4,'#435b70');
  p.poly([[-w*.46,-40,4],[w*.46,-40,4],[w*.46,35,4],[-w*.46,28,4]],'#0a213795');
  for(const x of [-w/2+6,-29])p.box(x,39,4,4,14,5,beam);
  for(let i=0;i<3;i++)p.pipe([[-w/2,35+4*i,11],[-23,35+4*i,11],[-17,29+4*i,11],[-17,-18,11]],i===1?'#b38558':alloy,3.4);
}

// FCC. The riser terminates high above the catalyst return leg. A shorter,
// wider vessel with an overhead flue duct marks the regeneration side.
function cracking(p,type){
  const pair=type==='fccPair',reactor=type==='fccRiser'||pair;
  const X=pair?-33:0,Y=pair?35:0;
  base(p);
  if(reactor){
    structure(p,X,-23,5,48,265,6);
    p.cyl(X,-7,4,17,40,dark);
    for(const dx of [-24,24])p.box(X+dx,11,4,3,3,144,beam);
    p.pipe([[X,-7,20],[X+17,-7,20],[X+23,0,20],[X+23,31,20],[X+28,36,20],[68,36,20]],shell,5);
    p.cyl(X,-7,44,9,110,alloy);
    for(let i=0;i<3;i++){
      const z=145+34*i,r=21+i*2;
      body(p,X,-7,z,r,34,i===2?shell:alloy);collar(p,X,-7,z+34,r);
    }
    head(p,X,-7,247,24);
    const U=X-31;
    p.pipe([[X,-7,255],[X,-7,267],[X-5,-7,272],[U,-7,272],[U-6,-7,265],[U-6,-7,12]],alloy,8);
    for(let z=28;z<259;z+=27)band(p,U-6,-7,z,5);
    p.pipe([[X-17,3,15],[X-17,3,178],[X-11,3,183],[X,3,183]],'#8599a5',10);
    for(let z=58;z<=138;z+=40)deck(p,X,13,z,47);
    ladder(p,X+11,19,4,141);
  }
  if(pair)structure(p,-2,20,5,17,236,7);
  if(type!=='fccRiser'){
    const r=pair?26:34;
    structure(p,Y,-13,5,2*r,80,2);
    p.cyl(Y,0,5,r*.64,87,beam);
    for(let i=0;i<3;i++){
      const z=73+31*i;
      body(p,Y,0,z,r,31,i===1?'#b0a795':shell);
      collar(p,Y,0,z+31,r);
    }
    head(p,Y,0,166,r);
    const exit=Y+r+12;
    p.pipe([[Y,0,173],[Y,0,193],[Y+5,0,198],[exit-5,0,198],[exit,0,193],[exit,0,12]],shell,13);
    for(let z=17;z<195;z+=28)band(p,exit,0,z,7.8);
    ladder(p,Y+20,r+4,4,172);
    for(let z=27;z<80;z+=26)deck(p,Y,r-3,z,48);
    if(pair)p.pipe([[Y,16,79],[Y,16,63],[X-15,16,26],[X-15,16,18],[X-15,4,18]],alloy,11);
    else p.pipe([[Y,16,79],[Y,16,63],[-44,16,26],[-48,16,18],[-67,16,18]],alloy,11);
    if(pair)p.pipe([[X,12,158],[X,16,158],[X,21,152],[X,21,113],[X+12,21,101],[Y,21,93]],'#aa9887',9);
    p.pipe([[Y,17,41],[Y,37,41],[Y+6,43,41],[70,43,41]],'#819ca9',7);
  }
  if(reactor)p.lamp(X,-7,274,'#fc644c',10);
  else p.lamp(Y,0,199,'#fc644c',10);
}

function fluidBed(p){
  base(p,113);
  structure(p,0,-24,4,56,149,4);
  p.cyl(0,0,4,21,6,alloy);body(p,0,0,10,16,52,alloy);
  for(let j=0;j<8;j++)p.cyl(0,0,62+j*3,16+j*2,3,shell);
  body(p,0,0,86,30,52);collar(p,0,0,138,30);head(p,0,0,138,30);
  p.pipe([[0,0,146],[0,0,168],[7,0,174],[40,0,174],[45,0,168],[45,0,13]],shell,9);
  for(const x of [-11,11]){
    p.pipe([[x,4,78],[x,27,78],[x,32,72],[x,32,9]],alloy,6);
    band(p,x,32,62,4);
  }
  deck(p,0,34,87,72);deck(p,0,34,32,72);
  ladder(p,-31,35,4,140);
}

// Fixed-bed high-pressure trains. Long jacket panels, grouped quench
// connections, and an almost continuous catwalk over the heads.
function hydro(p,type){
  const ebullated=type==='hydroEbullated';
  const count=type==='hydroCascade'?3:type==='hydroGuard'||ebullated?1:2;
  const r=[0,29,24,17][count],h=[0,160,210,202][count];
  const step=2*r+8,span=step*count+5;
  base(p);structure(p,0,-30,4,span-2,h+14,5);
  p.pipe([[-span/2,-35,h+9],[span/2,-35,h+9],[span/2+6,-35,h+3],[span/2+6,-35,13]],alloy,7);
  for(let i=0;i<count;i++){
    const x=step*(i-(count-1)/2);
    p.cyl(x,0,4,r+3,7,alloy);
    p.cyl(x,0,11,r,30,dark);
    for(let y=12;y<40;y+=12)p.line(rim(x,0,y,r),'#8b9ebb',1.8);
    body(p,x,0,41,r,h-41,i%2?'#9aabba':'#c2cbd5');head(p,x,0,h,r);
    p.pipe([[x,0,h+8],[x,0,h+21],[x,-5,h+25],[x,-31,h+25],[x,-35,h+20],[x,-35,h+10]],alloy,6);
    for(let z=64;z<h-20;z+=31){
      const X=x+r*.45,Y=r*.9;
      p.pipe([[X,Y,z],[X,Y+9,z],[X+4,Y+13,z-6],[X+4,Y+13,z-15]],beam,3.6);
      band(p,X+4,Y+13,z-12,2.6);
    }
    p.pipe([[x+r*.45+4,r*.9+13,36],[x+r*.45+4,r*.9+13,h-10],[x+r*.45,r,h-7]],beam,2.4);
    p.pipe([[x-7,r,22],[x-7,r,30],[x-7,r+6,34],[x-7,r+11,34]],shell,7);
  }
  for(const x of [-span/2,span/2]){
    structure(p,x,0,4,10,h+8,5);
    p.box(x,r+9,4,4,4,h+9,beam);
    for(let z=15;z<h;z+=43)p.line([[x,-30,z],[x,r+9,z+21]],beam,2);
  }
  ladder(p,-span/2,r+12,4,h+14);
  for(const z of [55,h+12])deck(p,0,r+3,z,span+8);
  p.pipe([[-span/2,32,15],[span/2,32,15],[span/2+5,26,15],[span/2+5,-42,15]],alloy,6);
  if(ebullated){
    // Feed and withdrawal pots make continuous catalyst replacement visible.
    structure(p,49,-12,4,25,202,5);
    for(const z of [19,149]){
      const x=49;
      body(p,x,7,z,11,39,alloy);head(p,x,7,z+39,11);
      p.cyl(x,7,z+45,4,7,beam);
      deck(p,x,21,z+32,27);
    }
    p.pipe([[49,7,201],[49,7,219],[44,7,224],[6,7,224],[0,7,218],[0,0,168]],shell,5);
    p.pipe([[22,20,48],[32,20,48],[41,20,39],[49,20,39],[49,17,39]],alloy,6);
    p.pipe([[-27,0,122],[-53,0,122],[-59,0,116],[-59,0,24],[-53,0,18],[-30,0,18]],alloy,7);
    for(const z of [24,55,108])band(p,-59,0,z,4.7);
    p.lamp(49,7,223,'#ff8567',9);
  }
  for(let x=-span/2+9;x<span/2;x+=23){
    p.cyl(x,32,17,2.8,6,'#bb6a4e');p.disk(x,32,23,4,null,gold,1);
  }
}

// Semi-regenerative reformers have separate fixed-bed vessels. The catalyst
// charge grows towards the final reactor and there is no CCR lift tower.
function fixedBed(p){
  base(p);
  structure(p,0,-35,4,123,133,4);
  for(const x of [-62,62])p.box(x,22,4,4,4,133,beam);
  for(let i=0;i<3;i++){
    const x=[-47,-5,44][i],r=14+i*4,h=115+i*11;
    p.pipe([[x,-37,155],[x,-42,150],[x,-42,10]],shell,8);
    p.cyl(x,-3,4,r+2,9,alloy);
    p.cyl(x,-3,13,r*.89,26,dark);
    body(p,x,-3,39,r,h-39,i===1?'#99a9b8':shell);head(p,x,-3,h,r);
    for(const z of [41,h-6])band(p,x,-3,z,r);
    p.pipe([[x,-3,h+8],[x,-3,150],[x,-8,155],[x,-37,155]],shell,8);
    p.pipe([[x,4,24],[x,26,24],[x+4,31,24],[x+12,31,24],[x+15,31,21],[x+15,31,10]],alloy,7);
    for(let j=0;j<3;j++){
      const a=x-8+j*4,b=r+4,z=h-13-j*15;
      p.pipe([[a,r-5,z],[a,b,z],[a,b+4,z-4],[a,b+4,16]],j===0?'#ae845c':alloy,2.2);
    }
    p.box(x,25,h-12,36,11,2,beam);
    p.rail([[x-18,30,h-10],[x+18,30,h-10]],6);
    p.lamp(x+10,29,h-6);
    if(i)p.line([[x-24,30,h-21],[x-18,30,h-10]],gold,1.5);
  }
  deck(p,0,27,31,135);ladder(p,-61,32,4,109);
}

// Stacked catalytic reforming reactors and a modular CCR tower.
function reforming(p,type){
  base(p,130);
  if(type!=='ccrRegen'){
    const x=type==='ccrTrain'?-24:0;
    p.cyl(x,0,4,26,6,beam);p.cyl(x,0,10,17,39,dark);
    p.cyl(x,0,49,7,203,alloy);
    for(let i=0;i<4;i++){
      const X=x-(23-i*2)-18,z=39+i*53;
      p.pipe([[X,-21,z],[X,-26,z-5],[X,-26,12],[X-4,-30,8],[-63,-30,8]],alloy,4);
    }
    for(let i=0;i<4;i++){
      const z=36+i*53,r=23-i*2,X=x-r-13;
      collar(p,x,0,z+5,r);body(p,x,0,z+5,r,33);
      head(p,x,0,z+38,r);
      p.pipe([[x-r,0,z+16],[X,0,z+16],[X-5,0,z+12],[X-5,0,z+3],[X-5,-21,z+3]],'#99adbc',7);
      band(p,X-5,0,z+8,4.6);
      p.pipe([[x-6,r,z+31],[x-6,r+4,z+31],[x+9,r+4,z+31],[x+13,r+4,z+28],[x+13,r+4,z+9]],alloy,3);
    }
    p.cyl(x,0,240,10,25,alloy);head(p,x,0,265,10);
    ladder(p,x-17,22,11,232);
    p.pipe([[x+18,12,14],[x+28,12,14],[x+28,12,273],[x+23,12,277],[x,12,277],[x,0,273]],alloy,4);
    p.lamp(x,0,279,'#ff6757',11);
  }
  if(type!=='ccrStack'){
    const x=type==='ccrTrain'?38:0;
    structure(p,x,-24,4,42,282,8);
    for(let i=0;i<4;i++){
      const z=15+i*66;
      body(p,x,0,z,13,54,i%2?'#77929d':shell);head(p,x,0,z+54,13);
      p.pipe([[x,10,z+42],[x+18,10,z+42],[x+18,10,z+12],[x,10,z+12]],alloy,3);
    }
    structure(p,x,18,4,42,282,8,2.8);
    for(let i=0;i<8;i++){
      const z=286-i*35.25;
      deck(p,x,21,z,48);
      p.line([[x+21,-24,z],[x+21,18,z]],alloy,3);
      p.line([[x+21,-24,z],[x+21,18,z-35]],beam,1.8);
    }
    ladder(p,x+21,25,6,286);
    p.box(x,0,286,46,42,3,alloy);
    p.cyl(x,0,289,9,14,alloy);head(p,x,0,303,9);
    p.lamp(x,0,313,'#ff574f',12);
  }
}

// Each delayed-coking chamber sits over a discharge bay, with a tall open
// derrick above the cutting deck. The compact train combines two chambers.
function coking(p,type){
  const pair=type==='cokingBank',r=pair?24:32,w=pair?133:99;
  base(p,w+9);
  structure(p,0,-32,4,w,184,4);
  for(const x of pair?[-32,32]:[0]){
    p.pipe([[x+10,-41,204],[x+10,-41,12]],shell,7);
    p.cyl(x,0,5,13,6,dark);
    p.cyl(x,0,11,10,23,'#445762');
    p.cyl(x,0,26,13,4,'#ad683f');
    for(let j=0;j<8;j++)p.cyl(x,0,31+3*j,9+(r-9)*j/8,4,alloy);
    body(p,x,0,55,r,125,'#93a4b0');head(p,x,0,180,r);
    for(let j=0;j<3;j++)p.line(rim(x,0,68+45*j,r),'#405773',2.3);
    p.pipe([[x+10,0,178],[x+10,0,204],[x+10,-7,210],[x+10,-37,210],[x+10,-41,204]],shell,7);
    p.box(x,0,188,pair?64:92,65,5,alloy);
    for(let i=0;i<7;i++)p.line([[x-r+i*r/3,-31,193],[x-r+i*r/3,32,193]],'#668293',.9);
    if(x>=0)p.rail([[x+r+6,-29,193],[x+r+6,29,193]],6);
    p.cyl(x,0,193,10,8,'#ad683f');p.cyl(x,0,201,5,4,alloy);
    p.cyl(x,0,205,2.4,114,shell);
    const a=pair?27:36;
    structure(p,x,-12,193,a,121,5,2);
    for(const X of [x-a/2,x+a/2]){
      p.box(X,11,193,3,3,121,beam);
      for(let z=193;z<310;z+=24)p.line([[X,-12,z],[X,11,z+24]],alloy,1.6);
    }
    for(let z=217;z<314;z+=24)p.box(x,11,z,a,3,2,alloy);
    p.box(x,0,314,a+8,33,4,beam);
    p.rail([[x-a/2,-12,318],[x-a/2,12,318],[x+a/2,12,318],[x+a/2,-12,318]],6);
    p.box(x,0,318,12,13,7,'#cb7b34');p.lamp(x,0,329,'#ff6656',10);
    const a1=x-r+4;
    p.pipe([[a1,0,32],[a1,32,32],[a1,36,36],[a1,36,125],[a1+4,36,129],[x,36,129],[x,r,129]],shell,6);
  }
  for(const x of [-w/2,w/2])p.box(x,32,5,4,4,188,beam);
  for(const z of [53,193])deck(p,0,33,z,w+5);
  for(let z=89;z<=175;z+=42)p.box(0,33,z,w,3,2,beam);
  ladder(p,-w/2+5,36,4,193);
  if(pair){
    p.line([[-w/2+17,0,314],[w/2-17,0,314]],alloy,3.1);
    p.box(0,32,4,4,4,185,beam);
  }
}

const art=(type,painter,height)=>({type,painter,height,large:true});
export function conversionArt(node,group,baseType){
  const card=group?.cardId??node.type?.split(':')[1];
  if((node.type==='gasoline'&&node.key==='reform')||(card==='3.01'&&node.key==='r'))return art('fixedBedReformer',fixedBed,155);
  if(node.type==='train:reforming'&&baseType==='reformer')return art('ccrTrain',reforming,313);
  if(node.type==='train:hydrocrack'&&baseType==='reactor')return art('hydroCascade',hydro,227);
  if(node.type==='train:fcc'&&baseType==='regenerator')return art('fccPair',cracking,274);
  if(['train:coker','train:needle'].includes(node.type)&&baseType==='drum')return art('cokingBank',coking,329);
  if(baseType==='cokerDrum'||(card==='4.07'&&baseType==='drum'))return art('cokingCell',coking,329);
  if(card==='3.02'){
    if(node.key==='r')return art('ccrStack',reforming,279);
    if(node.key==='g')return art('ccrRegen',reforming,313);
  }
  if(['4.01','4.02','4.03'].includes(card)){
    if(node.key==='r')return art('fccRiser',cracking,274);
    if(node.key==='reg')return art('fccVessel',cracking,204);
    if(node.key==='bed')return art('fccBed',fluidBed,174);
  }
  if(['4.04','4.05','4.06'].includes(card)){
    if(node.key==='c'&&baseType==='reactor')return art('hydroGuard',hydro,185);
    if(node.key==='r')return card==='4.06'?art('hydroEbullated',hydro,224):art('hydroCracker',hydro,235);
  }
  return null;
}

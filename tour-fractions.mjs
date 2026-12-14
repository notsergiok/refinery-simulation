// The same fabrication details serve very different column profiles.
// View-space angles start at the right silhouette and increase toward us.
const pale='#b7cad4',steel='#6e90ab',frame='#3e566c',orange='#f0af53',teal='#418996';
const rim=(x,y,r,z,a=0,b=Math.PI,dz=0,n=20)=>Array.from({length:n+1},(_,i)=>{
  const t=a+(b-a)*i/n-Math.PI/9;
  return [x+Math.cos(t)*r,y+Math.sin(t)*r,z+dz*i/n];
});

function barrel(p,x,y,z,r,h,color,spacing=10){
  p.cyl(x,y,z,r,h,color);
  for(let v=z+spacing;v<z+h-1;v+=spacing){
    p.line(rim(x,y,r,v),'#18344882',.95);
    p.line(rim(x,y,r,v+.87),'#e2f6fc88',.72);
  }
  for(const a of [.35,.94,1.7,2.26,2.86]){
    const [u,v]=rim(x,y,r,z,a,a,0,1)[0];
    p.line([[u,v,z],[u,v,z+h]],'#233d5547',.83);
  }
}

// Only the front half of each hoop is visible around the continuous
// shell. Drawing a full top disk here would cut plugs out of the barrel.
function hoop(p,x,y,z,r){
  const n=r<6?9:19;
  p.line(rim(x,y,r,z,0,Math.PI,0,n),frame,2.4);
  p.line(rim(x,y,r,z+1.6,0,Math.PI,0,n),pale,1.1);
}

function clamp(p,x,y,z,r){
  const arc=rim(0,y,r,z,Math.PI/9,Math.PI+Math.PI/9,0,16);
  for(const [dx,color,d] of [[0,frame,3],[1.3,pale,1.1]]){
    p.line(arc.map(([u,v])=>[x+dx,v,z+u]),color,d);
  }
}

function base(p,x,y,r,h=18){
  p.cyl(x,y,1,r+6,5,'#54718c');
  p.cyl(x,y,6,r,h-6,frame);
  for(const [u,v] of rim(x,y,r+4,6,0,Math.PI,0,10)){
    p.line([[u,v,6],[x+(u-x)*.87,y+(v-y)*.87,h]],steel,2.1);
  }
  p.cyl(x,y,h-2,r+1,2,'#adc2ce');
}

// Polished torispherical head, raised above the last annular platform.
function dome(p,x,y,r,z){
  const [u,v]=p.pt(x,y,z);
  const g=p.ctx.createRadialGradient(u-r*.45,v-r*.52,0,u,v,r);
  g.addColorStop(0,'#f5f4e8');g.addColorStop(.28,'#becfd6');
  g.addColorStop(.8,'#5b7890');g.addColorStop(1,'#253d52');
  p.cyl(x,y,z,r,r*.19,'#7a94a7');
  p.disk(x,y,z+r*.19,r,g,'#adc5d5',.9);
  p.cyl(x,y,z+r*.22,r*.27,5,steel);
  p.cyl(x,y,z+r*.22+5,r*.3,2,pale);
}

function ledge(p,x,y,z,r,light=false){
  const reach=r+7;
  p.cyl(x,y,z-2,reach,2,frame);
  p.disk(x,y,z,reach,'#698293','#c0d0d6',.9);
  for(const [u,v] of rim(x,y,reach,z,.09,3,0,6)){
    p.line([[u,v,z-1],[x+(u-x)*r/reach,y+(v-y)*r/reach,z-9]],steel,1.6);
  }
  p.rail(rim(x,y,reach,z,0,Math.PI,0,Math.round(reach/3.8)),7,orange);
  if(light)p.lamp(x-reach*.65,y+reach*.76,z+5,'#ffc277',12);
}

// Two insulated elbows and a vertical drop with bolted joints.
function overhead(p,x,y,h,exit,d=6,stop=24){
  const a=Math.sign(exit-x);
  p.pipe([[x,y,h],[x,y,h+13],[x+a*5,y,h+18],[exit-a*5,y,h+18],
    [exit,y,h+13],[exit,y,stop+5],[exit+a*4,y,stop],[exit+a*11,y,stop]],pale,d);
  for(let z=h-5;z>stop+10;z-=43){
    hoop(p,exit,y,z,d*.59);
  }
}

function ladder(p,x,y,z,h){
  for(const dx of [-3,3])p.line([[x+dx,y,z],[x+dx,y,z+h+6]],steel,1.6);
  for(let v=z;v<=z+h;v+=4)p.line([[x-3,y,v],[x+3,y,v]],pale,1.2);
  for(let v=z+13;v<z+h;v+=14)p.line(rim(x,y,4,v,-.1,3.7,0,9),orange,.97);
}

function staircase(p,x,y,z,h,n){
  const w=11;
  for(const i of [-1,1])p.box(x+i*w,y-9,z,2,2,h,'#374e62');
  for(let i=0;i<n;i++){
    const t=z+i*h/n,s=h/(2*n);
    for(const [u,v] of [[t+s,-4],[t,4]]){
      const a=v>0?1:-1;
      p.line([[x+a*w,y+v,u],[x-a*w,y+v,u+s]],frame,6);
      for(let j=0;j<=8;j++){
        const X=x+a*w*(1-j/4),Z=u+s*j/8;
        p.line([[X,y+v-3.5,Z],[X,y+v+3.5,Z]],pale,1.2);
      }
      p.rail([[x+a*w,y+v+4,u],[x-a*w,y+v+4,u+s]],6);
    }
    p.box(x,y,t+s*2-2,26,22,2,steel);
    p.rail([[x-w,y+10,t+s*2],[x+w,y+10,t+s*2]],6);
    if(i%2===0)p.lamp(x+w,y+10,t+s*2+2);
  }
  for(const i of [-1,1])p.box(x+i*w,y+9,z,2.6,2.6,h,steel);
}

function jacket(p,x,y,z,r,h,color='#9dabb4'){
  barrel(p,x,y,z,r,h,color);
  // Access covers with a flange, gasket and shadow.
  for(let t=z+14;t<z+h-6;t+=36){
    p.line([[x,y+r,t],[x,y+r+5,t]],frame,8);
    p.line([[x,y+r+4,t],[x,y+r+5,t]],'#eaddc3',6.4);
    p.line([[x,y+r+5,t],[x,y+r+6,t]],'#415469',4);
  }
}

// A straight run ascends the front half of the shell, then disappears
// behind the vessel. The next flight emerges one half-turn further up.
function helical(p,x,y,r,z,dz){
  const a=rim(x,y,r+5,z,Math.PI,0,dz,28);
  p.line(a,frame,6);
  const inside=rim(x,y,r+1,z,Math.PI,0,dz,28),outside=rim(x,y,r+9,z,Math.PI,0,dz,28);
  for(let i=0;i<a.length;i++)p.line([inside[i],outside[i]],'#a6bbc7',1.15);
  p.rail(outside.filter((_,i)=>i%4===0),7);
}

function vacuum(p){
  const x=-9,y=-3;
  base(p,x,y,21,35);
  jacket(p,x,y,35,22,42);
  // Conical shoulder to the much wider low-pressure section.
  const lower=rim(x,y,22,77),upper=rim(x,y,36,103);
  for(let j=1;j<upper.length;j++){
    const c=96+Math.round(92*Math.exp(-((j-13)**2)/24));
    p.poly([lower[j-1],lower[j],upper[j],upper[j-1]],'rgb('+c+','+(c+17)+','+(c+27)+')','#91a9b9',.55);
  }
  for(const [a,b] of [[103,135],[135,166],[166,201],[201,237]]){
    jacket(p,x,y,a,36,b-a,'#b3bdc2');
    ledge(p,x,y,b,36,b!==166);
  }
  dome(p,x,y,36,237);
  for(const dx of [-22,22])p.box(x+dx,y,241,3,3,15,frame);
  p.box(x,y,255,66,28,3,teal);
  p.rail([[x-33,y-14,258],[x-33,y+14,258],[x+33,y+14,258],[x+33,y-14,258]],7);
  for(const [i,h] of [[-10,11],[8,32],[23,20]]){
    p.cyl(x+i,y,258,2,h,steel);p.cyl(x+i,y,258+h,3,2,pale);
  }
  p.lamp(x+8,y,290,'#ff4f36',13);
  overhead(p,x-10,y,265,-62,10,50);
  staircase(p,49,4,0,237,7);
  for(const [dx,z] of [[-22,224],[-14,155],[12,122]]){
    p.pipe([[x+dx,y+31,z],[x+dx,43,z],[x+dx,48,z-4],[x+dx,48,25],[x+dx-5,48,20],[x-32,48,20]],dx<0?steel:'#ce9659',4.3);
  }
  for(const z of [41,88]){
    p.pipe([[-59,9,z],[-51,9,z],[-46,9,z-5],[-46,9,13]],steel,4);
    p.pipe([[-71,9,z],[-77,9,z],[-77,9,z+8],[-73,6,z+12],[-63,0,z+12]],pale,5);
    p.pipe([[-74,9,z],[-58,9,z]],'#8099ac',12);
    for(const m of [-72,-60])clamp(p,m,9,z,6.4);
  }
  for(const m of [-72,-60])p.box(m,11,0,3,3,35,frame);
  p.pipe([[x,21,72],[x,31,72],[x+7,38,72],[59,38,72],[64,38,67],[64,38,10]],'#95a9bd',10);
  for(const u of [17,23,53])clamp(p,u,38,72,6);
  p.lamp(41,36,80);
}

function kettle(p,x,y,h,r=11){
  base(p,x,y,r,14);barrel(p,x,y,14,r,h-14,'#7095a8');
  for(const z of [19,h-9,h-6])hoop(p,x,y,z,r+1);
  dome(p,x,y,r,h);
  p.pipe([[x,y+r,22],[x,y+r+8,22],[x,y+r+8,9],[x+12,y+r+8,9]],steel,4);
}

// Small steam-stripped draws next to the crude tower. The kerosene
// stripper has a shorter shell, a distinct gallery and a separate riser.
function side(p,kerosene){
  const h=kerosene?117:153,r=kerosene?12:15,x=-6,y=-4;
  base(p,x,y,r);
  for(const [a,b] of [[18,h*.56],[h*.56,h]]){
    jacket(p,x,y,a,r,b-a,'#84adc0');
    ledge(p,x,y,b,r,true);
  }
  dome(p,x,y,r,h);
  overhead(p,x,y,h+9,32,5);
  ladder(p,x-r-6,3,4,h-4);
  const t=h*.56;
  p.box(1,20,t-3,87,13,3,teal);
  p.rail([[-42,27,t],[44,27,t]],7);
  for(const X of [-39,40])p.box(X,22,0,3,3,t,steel);
  p.line([[-39,22,11],[-6,22,t-5],[40,22,11]],frame,2.4);
  for(const v of [16,22]){
    p.pipe([[-49,34,v],[-5,34,v],[0,30,v],[0,12,v]],v===22?orange:pale,3.4);
  }
  if(kerosene)p.pipe([[-44,-2,9],[-44,-2,61],[-40,-2,65],[-16,-2,65]],pale,5.6);
  else {
    kettle(p,34,24,40,8);
    p.pipe([[x+11,8,63],[27,8,63],[34,15,58],[34,24,47]],steel,5);
  }
  p.lamp(-36,26,t+6);
}

// A tall C₃ splitter, an intermediate naphtha splitter and the more
// compact stabilizer share their helical access and reflux arrangement.
function splitter(p,type){
  const tall=type==='propyleneSplitter',small=type==='stabilizer';
  const h=tall?326:small?151:232,r=tall?18:small?14:19;
  const x=-9,y=-6,flights=tall?4:small?2:3;
  base(p,x,y,r);
  for(let i=0;i<flights;i++){
    const span=(h-18)/flights,z=18+span*i;
    barrel(p,x,y,z,r,span,tall?'#afbdc9':'#9faeba');
    for(const frac of [.27,.72]){
      const Z=z+span*frac;
      hoop(p,x,y,Z,r+.85);
    }
    if(!small)helical(p,x,y,r,z+1,span*.61);
    ledge(p,x,y,z+span,r,i%2===1);
  }
  dome(p,x,y,r,h);
  overhead(p,x,y,h+10,-43,tall?7:5,38);
  if(small){
    ladder(p,x+r+6,y+9,4,h-3);
    p.pipe([[x,8,121],[x,18,121],[x,23,116],[x,23,19]],'#b99a6b',4);
  }
  p.line([[x+r,y,h],[x+r,y,h+27]],steel,1.8);
  p.lamp(x+r,y,h+27,'#ff5641',11);
  const n=tall?2:1;
  for(let i=0;i<n;i++){
    const Y=-13+i*38,H=tall?100:small?55:72;
    p.pipe([[x+r,y,H+20],[34,y,H+20],[40,Y,H+15],[40,Y,H+4]],pale,tall?7:5);
    kettle(p,40,Y,H,tall?14:11);
    p.pipe([[x+r,y,24],[30,Y,24]],steel,6);
  }
  if(!tall){
    p.box(-12,32,1,92,21,4,frame);
    for(const x of [-39,11])p.box(x,31,5,5,17,11,steel);
    p.pipe([[-46,31,21],[17,31,21]],'#7b97b0',17);
    p.pipe([[-54,y,38],[-54,25,38],[-50,31,33],[-46,31,21]],pale,4.5);
    for(const x of [-44,-39,11,16])clamp(p,x,31,21,9.3);
    p.lamp(21,27,29);
  }
}

// Hot cracked vapours enter low on the main tower. Multiple side draws,
// a large vapour line and a narrower side vessel make this silhouette.
function cracked(p){
  const x=-14,y=-9,r=26;
  base(p,x,y,r,27);
  for(const z of [27,74,121,168,215]){
    jacket(p,x,y,z,r,47,'#9caab1');
    ledge(p,x,y,z+47,r,z===74||z===215);
  }
  dome(p,x,y,r,262);
  overhead(p,x,y,273,37,9,26);
  staircase(p,-57,-10,0,262,7);
  const X=44,Y=14;
  base(p,X,Y,14);
  for(const z of [18,64,110]){
    barrel(p,X,Y,z,14,46,'#86a2b5');
    ledge(p,X,Y,z+46,14,z===110);
  }
  dome(p,X,Y,14,156);
  p.pipe([[X,Y,164],[X,Y,192],[X-4,Y,197],[x+16,Y,197]],pale,6);
  p.pipe([[-68,39,17],[-68,39,62],[-62,39,69],[x,39,69],[x+5,34,69],[x+5,15,69]],'#b2967d',12);
  for(const [k,z] of [236,194,145].entries()){
    const X=x-15+k*8,Y=27+k*6;
    p.pipe([[X,y+22,z],[X,Y-4,z],[X,Y,z-4],[X,Y,34],[X+5,Y,29],[19,Y,29]],k===2?'#bc9165':steel,4.5);
    hoop(p,X,Y,z-16,2.9);
  }
  p.lamp(-46,36,74);
}

// Oxidation column with a compressed-air header and insulated hot-oil loop.
function oxidizer(p){
  const r=26;
  base(p,0,0,r,28);
  for(const z of [28,89]){
    jacket(p,0,0,z,r,61,'#b39678');
    ledge(p,0,0,z+61,r,true);
  }
  dome(p,0,0,r,150);
  staircase(p,-49,0,0,150,4);
  overhead(p,0,0,161,49,8);
  p.pipe([[20,20,111],[40,20,111],[46,20,105],[46,20,35],[41,20,30],[19,20,30]],'#c29870',9);
  for(const z of [41,45,88,92])hoop(p,46,20,z,5);
  p.pipe([[-53,44,22],[38,44,22]],'#69b7d0',6);
  for(let i=-1;i<=1;i++){
    const x=i*16;
    p.pipe([[x,44,22],[x,44,34],[x,40,38],[x,20,38]],pale,3.7);
    p.cyl(x,32,38,2,7,frame);p.disk(x,32,45,4,null,orange,1.4);
  }
  p.lamp(42,41,33);
}

// Tall extraction / absorption towers have a liquid return riser and
// lower surge drum. A compact BTX train represents multiple product cuts.
function contact(p,x,y,r,h,n,color){
  base(p,x,y,r);
  for(let i=0;i<n;i++){
    const dz=(h-18)/n,z=18+i*dz;
    barrel(p,x,y,z,r,dz,color);
    hoop(p,x,y,z+dz*.56,r+.8);
    ledge(p,x,y,z+dz,r,i===n-1);
  }
  dome(p,x,y,r,h);
  ladder(p,x+r+5,y+4,4,h-3);
}
function aromatics(p){
  for(const [x,y,r,h] of [[-46,0,14,246],[0,0,13,202],[44,0,12,167]]){
    contact(p,x,y,r,h,4,'#abc1c9');
    overhead(p,x,y,h+8,x-22,4);
  }
  for(const z of [45,118]){
    p.box(0,24,z-2,126,12,2,frame);
    p.rail([[-63,30,z],[63,30,z]],6);
    for(const x of [-53,4,53])p.box(x,27,z===45?0:45,2,2,z===45?45:73,steel);
  }
  for(const i of [-1,0,1]){
    const x=i*45,z=132-i*19;
    p.pipe([[x,12,z],[x,32,z],[x+5,36,z-4],[x+5,36,16],[x+10,36,12],[x+21,36,12]],pale,3.6);
  }
  p.lamp(2,29,124);
}
function extractor(p){
  const x=-10,y=-4;
  base(p,x,y,23);
  barrel(p,x,y,18,23,32,'#a5b4bd');
  ledge(p,x,y,50,23,true);
  barrel(p,x,y,50,15,91,'#abbcc8');
  for(const z of [62,94,125])hoop(p,x,y,z,16);
  barrel(p,x,y,141,23,30,'#a5b4bd');
  ledge(p,x,y,171,23,true);
  dome(p,x,y,23,171);
  overhead(p,x,y,181,38,6);
  staircase(p,-53,2,0,171,5);
  for(const [i,z] of [118,75].entries()){
    const u=x+i*11;
    p.pipe([[u,10,z],[u,28,z],[u+4,33,z-6],[u+4,33,18],[u+11,33,12],[56,33,12]],i?pale:teal,5);
  }
  p.pipe([[8,4,145],[38,4,145],[43,10,140],[43,10,63],[38,10,58],[6,10,58]],steel,6.4);
  p.lamp(34,9,64);
}
function absorber(p){
  const r=16,h=210,x=-8,y=-9;
  contact(p,x,y,r,h,3,'#6598ac');
  overhead(p,x,y,h+9,x-r-19,5);
  kettle(p,42,5,74,13);
  p.pipe([[x+5,y+r-1,h-23],[x+5,33,h-23],[x+10,38,h-23],[26,38,h-23],[31,38,h-28],
    [31,38,86],[35,34,82],[42,28,82],[42,5,82]],'#72abb8',5.6);
  for(const z of [93,h-35])hoop(p,31,38,z,3.3);
  for(const i of [0,1]){
    p.box(-25+i*27,34,1,20,24,5,frame);
    p.cyl(-25+i*27,34,6,8,17,teal);
    p.pipe([[-25+i*27,34,21],[-25+i*27,33,29],[-25+i*27,17,29],[x,12,29]],pale,4);
  }
  p.lamp(4,34,34);
}

// Steam regeneration is distinguished by a large reboiler pair and
// elevated condensate branches beside the stripper.
function desorber(p){
  contact(p,-12,-8,18,192,4,'#759fb0');
  overhead(p,-12,-8,201,-48,6);
  for(const y of [-17,20]){
    kettle(p,41,y,76,12);
    p.pipe([[41,y,84],[41,y,102],[36,y,107],[18,y,107],[2,-3,107]],pale,6);
    p.pipe([[41,y+12,43],[41,y+18,43],[49,y+23,43],[62,y+23,43]],'#caa678',4.5);
  }
  p.pipe([[-12,8,47],[-12,36,47],[-6,42,42],[24,42,42],[32,32,42]],steel,6);
  p.lamp(41,33,89);
}

// The two cryogenic columns of the air-separation unit are enclosed
// in a rectangular insulated cold box. Only their headers are outside.
function coldBox(p){
  p.box(-8,-6,0,75,66,6,frame);
  p.box(-8,-6,6,65,56,230,['#a6c7dd','#769cb8','#496786']);
  for(let i=0;i<65;i+=4){
    const x=i-40;
    p.line([[x,22,6],[x,22,235]],'#b9cfe6',1);
  }
  for(let i=0;i<56;i+=5)p.line([[25,i-34,6],[25,i-34,235]],'#2a4661',1);
  for(let z=9;z<235;z+=30)p.box(-8,-6,z,66,57,2,steel);
  for(const z of [97,190,236]){
    p.box(30,-1,z-3,15,65,3,frame);
    p.rail([[24,31,z],[37,31,z],[37,-32,z],[24,-32,z]],7);
    p.lamp(36,27,z+5);
  }
  p.rail([[25,-34,236],[-41,-34,236],[-41,22,236],[25,22,236]],7);
  ladder(p,31,18,4,233);
  for(const [x,z,leg] of [[-28,207,9],[-13,161,21],[10,88,33]]){
    p.pipe([[x,21,z],[x,33,z],[x,37,z-5],[x,37,leg+5],[x+6,37,leg],[50,37,leg]],pale,5);
    for(let k=leg+15;k<z;k+=44)hoop(p,x,37,k,3);
    p.cyl(x,0,236,3,17,steel);
    p.cyl(x,0,253,4,2,pale);
  }
  p.lamp(-34,-24,244,'#ff5e3c',13);
}

const art={
  vacuumFractionator:[290,vacuum],keroseneStripper:[144,p=>side(p,true)],dieselStripper:[180,p=>side(p,false)],
  propyleneSplitter:[354,splitter],naphthaSplitter:[260,splitter],stabilizer:[178,splitter],
  crackedFractionator:[291,cracked],bitumenOxidizer:[179,oxidizer],aromaticTrain:[272,aromatics],
  gasAbsorber:[237,absorber],liquidExtractor:[198,extractor],
  steamDesorber:[219,desorber],airColdBox:[255,coldBox],
};
function variant(node,group,base){
  const type=node.type??group?.type;
  const card=node.cardId??group?.cardId??type?.split(':')[1],key=node.apparatusId??node.key;
  if(base==='vacuumTower')return 'vacuumFractionator';
  if(base==='absorber')return 'gasAbsorber';
  if(base==='extractor')return 'liquidExtractor';
  if(base==='reactor'&&card==='5.02')return 'bitumenOxidizer';
  if(base==='splitter')return card==='5.06'?'airColdBox':'naphthaSplitter';
  if(base==='stripper'){
    if(['2.10','2.11','3.08','5.01','5.03','6.08'].includes(card)||node.offsiteId==='D03')return 'steamDesorber';
    if(key==='kero'||card==='2.03'||(card==='1.02'&&key==='k'))return 'keroseneStripper';
    if(type==='gasoline'||type?.startsWith('train:jet')||(type==='diesel'&&key==='finish')||['2.01','2.02','3.03','3.04','3.07','4.09'].includes(card))return 'stabilizer';
    return 'dieselStripper';
  }
  if(base!=='column')return;
  if(card==='1.03'||type==='train:oilcuts'||type==='train:pitch')return 'vacuumFractionator';
  if(card==='3.06'&&key==='s')return 'steamDesorber';
  if(type==='train:propylene')return 'propyleneSplitter';
  if(type==='train:asphalt')return 'bitumenOxidizer';
  if(type==='train:btx')return 'aromaticTrain';
  if(type==='coker'||type==='train:coker'||type==='train:needle'||type==='train:fcc'||['4.01','4.02','4.03','4.07','4.08','4.09','4.10'].includes(card))return 'crackedFractionator';
  if((card==='1.05'&&key==='s')||['3.01','3.02'].includes(card))return 'stabilizer';
  if(type==='train:split'||type==='gasoline'||['1.04','1.05','3.03','3.04','3.05','3.07','3.08'].includes(card))return 'naphthaSplitter';
}
export function fractionArt(node,group,baseType){
  const type=variant(node,group,baseType);
  if(!type)return null;
  const [height,painter]=art[type];
  return {type,painter,height,large:true};
}

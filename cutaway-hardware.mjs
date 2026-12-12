// Section hardware lives in the cached drawing of the apparatus. Its neutral
// linework stays visible behind the material and temperature overlays.
const tau=Math.PI*2;
const steel='#6e93ab',edge='#badde8',dark='#283d53',shadow='#101c30',mint='#9acfcf';
function stroke(c,points,ink,width){
  c.beginPath();c.moveTo(...points[0]);
  for(let i=1;i<points.length;i++)c.lineTo(...points[i]);
  c.strokeStyle=ink;c.lineWidth=width;c.stroke();
}
function panel(c,points,fill){
  c.beginPath();c.moveTo(...points[0]);for(let i=1;i<points.length;i++)c.lineTo(...points[i]);
  c.closePath();c.fillStyle=fill;c.fill();
}
function disk(c,x,y,r,fill){c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=fill;c.fill();}
function walkway(c,left,y,right){
  c.fillStyle='#293c4d';c.fillRect(left,y-.8,right-left,2.2);
  stroke(c,[[left,y-.85],[right,y-.85]],edge,.65);
  stroke(c,[[left,y-1.1],[left,y-4.1],[right,y-4.1],[right,y]],steel,.52);
  const middle=(left+right)/2;
  stroke(c,[[middle,y-4],[middle,y]],steel,.48);
  stroke(c,[[left+.7,y+1.5],[right-1,y+4.8],[right-1,y+1.5]],steel,.64);
}
function ladder(c,x,top,bottom){
  for(const xx of [x,x+2.8])stroke(c,[[xx,top],[xx,bottom]],steel,.68);
  c.beginPath();for(let y=top+1.9;y<bottom;y+=3.35){c.moveTo(x,y);c.lineTo(x+2.8,y);}
  c.strokeStyle=edge;c.lineWidth=.46;c.stroke();
}
function valve(c,x,y,r){
  disk(c,x,y,r+.5,shadow);disk(c,x,y,r,steel);disk(c,x,y,r*.64,dark);
  for(const a of [0,Math.PI/2]){
    const dx=Math.cos(a)*r*.81,dy=Math.sin(a)*r*.81;stroke(c,[[x-dx,y-dy],[x+dx,y+dy]],edge,.4);
  }
}
function pedestal(c,x,y,width){
  c.fillStyle=shadow;c.fillRect(x-width*.51,y,width*1.02,2.2);
  c.fillStyle=steel;c.fillRect(x-width*.5,y,width,.7);
}
export function drawChassis(c,g){
  const {f,kind,box:[x,y,w,h]}=g,right=x+w,bottom=y+h;
  const tall=['tower','vacuum','bed','coker','silo'].includes(f);
  const center=x+w/2;
  if(f==='tank'){
    panel(c,[[x-1,bottom],[right+1,bottom],[right+2.2,4.7],[x-2.2,4.7]],dark);
    pedestal(c,center,4.7,w+5);
  }else if(f==='rail'){
    stroke(c,[[x+1,3],[right-1,3]],steel,1.4);
    for(let xx=x+3;xx<right;xx+=8.5)stroke(c,[[xx,3.8],[xx+3.8,3.8]],dark,1.6);
    // Swivel mast and its counterbalance sit at the loading end of the rack.
    const mast=x+w*.13;
    panel(c,[[mast-1.8,y+h*.16],[mast+1.8,y+h*.16],[mast+1.3,0],[mast-1.2,0]],steel);
    stroke(c,[[mast,y+h*.28],[mast-3.7,y+h*.17],[mast+1,y+h*.14]],dark,1.3);
    pedestal(c,mast,0,6);
  }else if(tall || f==='sphere' || f==='settler' || f==='coil' || f==='firebox'){
    const spread=(f==='vacuum'?.30:.34)*w;
    const top=f==='sphere'||f==='vacuum'||f==='silo'?y+h*.80:f==='coker'?y+h*.79:bottom-5;
    for(const side of [-1,1]){
      const foot=center+side*spread;
      panel(c,[[foot-2,top],[foot+1.5,top],[foot+side*1.4+2.8,5],[foot+side*1.4-2.8,5]],dark);
      stroke(c,[[foot-1,top+.4],[foot+side*1.4-1.5,4.9]],steel,.85);
      pedestal(c,foot+side*1.4,5,8);
    }
    if(f==='coker'){
      stroke(c,[[center,bottom-1],[center,bottom+3.5]],steel,3.5);
      stroke(c,[[center-4,bottom+1.1],[center+4,bottom+1.1]],edge,1.1);
      stroke(c,[[center+2,bottom+2.6],[center+7,bottom+2.6]],steel,1);
    }
  }else{
    const width=f==='pump'?w*.59:w*.92;
    const left=center-width/2,rightFoot=center+width/2;
    panel(c,[[left+3,bottom-6],[rightFoot-3,bottom-6],[rightFoot,4.5],[left,4.5]],dark);
    pedestal(c,center,4.5,width);
  }
  if(tall && f!=='silo'){
    const side=f==='vacuum'?x+w*.17:x+1;
    // Keep platforms on the side opposite the product draw-offs.
    const left=side-7.9;
    ladder(c,left+1,y+h*.12,y+h*.87);
    for(const elevation of [.29,.70])walkway(c,left-1,y+h*elevation,side+1.2);
    stroke(c,[[center,y+1],[center,y-3.6]],steel,3);
    stroke(c,[[center-2.9,y-3.6],[center+2.9,y-3.6]],edge,1);
    if(f==='bed'||f==='coker'){
      const out=right+3.3;
      stroke(c,[[right-2,y+h*.28],[out,y+h*.28],[out,y+h*.77],[right-2,y+h*.77]],dark,2.8);
      stroke(c,[[right-2,y+h*.28],[out-.4,y+h*.28],[out-.4,y+h*.77],[right-2,y+h*.77]],steel,1.1);
      valve(c,out,y+h*.64,2.05);
    }
  }
  if(f==='tank'||f==='silo'){
    ladder(c,right+.75,y+h*.19,bottom+1);walkway(c,right-1,y+h*.24,right+4.8);
  }
  if(f==='firebox'){
    const stack=right-8;
    panel(c,[[stack-3,y+1],[stack-2.2,y-13],[stack+1.5,y-13],[stack+2.5,y+1]],steel);
    stroke(c,[[stack+1.3,y-12.8],[stack+1.4,y-.2]],dark,1.05);
    stroke(c,[[stack-2.8,y-13.1],[stack+2.1,y-13.1]],edge,1.05);
    ladder(c,x-4.5,y+h*.21,bottom+1);
    walkway(c,x-6,y+h*.35,x+.6);
  }
  if(f==='mixer'){
    c.fillStyle=dark;c.fillRect(center-4.6,y-6.7,9.2,7.8);
    for(let xx=center-3;xx<=center+3;xx+=1.6)stroke(c,[[xx,y-5.8],[xx,y-1.2]],steel,.6);
    stroke(c,[[center-5,y-6.6],[center+5,y-6.6]],edge,.8);
  }
  if(f==='settler'&&kind==='desalter'){
    const bx=x+w*.4;
    stroke(c,[[bx,y+1],[bx,y-5.6],[bx+10,y-5.6],[bx+10,y+1]],steel,.9);
    for(const post of [bx,bx+10])for(let i=0;i<3;i++)stroke(c,[[post-1.3,y-1-i*1.35],[post+1.3,y-1-i*1.35]],mint,.7);
  }
}
// A bolted tube sheet and the suspended baffles remain visible through the
// animated coils. The side entry and exit stay aligned with their pass lanes.
export function drawTubeSheet(c,x,y,w,h){
  for(const offset of [.055,.94]){
    const xx=x+w*offset;c.fillStyle=dark;c.fillRect(xx-1.5,y,3,h);
    stroke(c,[[xx-1,y],[xx-1,y+h]],steel,.8);
    for(let n=1;n<7;n++)disk(c,xx,y+h*n/7,.58,edge);
  }
  for(let i=0;i<4;i++){
    const xx=x+w*(.24+i*.17),top=i%2?y:y+h*.27,bt=i%2?y+h*.70:y+h;
    stroke(c,[[xx,top],[xx,bt]],dark,2.1);stroke(c,[[xx-.45,top],[xx-.45,bt]],steel,.68);
  }
}
export function drawVesselSkin(c,g){
  const {f,box:[x,y,w,h]}=g;
  if(f==='rail'||f==='pipe'||f==='conveyor')return;
  const optical=c.createLinearGradient(x,0,x+w,0);
  optical.addColorStop(0,'rgba(3,8,16,.83)');optical.addColorStop(.055,'rgba(6,12,24,.57)');
  optical.addColorStop(.15,'rgba(8,18,30,0)');optical.addColorStop(.75,'rgba(8,18,30,0)');
  optical.addColorStop(.93,'rgba(7,16,28,.42)');optical.addColorStop(1,'rgba(3,8,17,.68)');
  c.fillStyle=optical;c.fillRect(x,y,w,h);
  if(f==='tower'||f==='bed'||f==='coker'){
    const cx=x+w*.93;
    stroke(c,[[cx,y+h*.19],[cx,y+h*.79]],'#6e879d',.48);
    for(let y1=y+h*.20;y1<y+h*.78;y1+=5.5)stroke(c,[[cx-1.25,y1],[cx+.75,y1]],'#92a8b7',.4);
  }
}

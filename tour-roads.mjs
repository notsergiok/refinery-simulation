// Build a short orthogonal service-road network between the access rings.
// It is decoration, so it never introduces connections into the process graph.
function interval(a,b,u,v){
  if(b<u)return [b,u];
  if(v<a)return [a,v];
  const x=(Math.max(a,u)+Math.min(b,v))/2;
  return [x,x];
}
export function accessLanes(plots){
  const lots=plots.map(({x,y,width,height})=>{
    const r=width/2+19,d=height/2+19;
    return {left:x-r,right:x+r,top:y-d,bottom:y+d};
  });
  if(!lots.length)return [];
  const remaining=new Set(lots.slice(1)),best=new Map(),links=[];
  let start=lots[0];
  while(remaining.size){
    let closest,score=Infinity;
    for(const next of remaining){
      const [x,u]=interval(start.left,start.right,next.left,next.right);
      const [y,v]=interval(start.top,start.bottom,next.top,next.bottom);
      const d=Math.abs(x-u)+Math.abs(y-v);
      if(!best.has(next)||d<best.get(next).d)best.set(next,{x,y,u,v,d});
      if(best.get(next).d<score){closest=next;score=best.get(next).d;}
    }
    if(score>2)links.push(best.get(closest));
    remaining.delete(closest);start=closest;
  }
  return links;
}

export function crossRoads(ctx,lanes){
  ctx.lineJoin='round';ctx.lineCap='butt';
  ctx.beginPath();
  for(const {x,y,u,v} of lanes){ctx.moveTo(x,y);ctx.lineTo(u,y);ctx.lineTo(u,v);}
  for(const [color,width] of [['#07121d',38],['#4a6175',34],['#1c2838',31]]){
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  ctx.setLineDash([8,10]);ctx.strokeStyle='#bfcaaf93';ctx.lineWidth=1.2;ctx.stroke();ctx.setLineDash([]);
  for(const {x,y,u,v} of lanes){
    ctx.fillStyle='#1c2838';
    for(const [X,Y] of [[x,y],[u,v]])ctx.fillRect(X-15,Y-15,30,30);
  }
}

// Service vehicles give a sense of scale without adding units to the plant.
function vehicle(p,x,y,body){
  p.line([[x-14,y+3],[x+20,y+3]],'#060d19b8',16);
  for(const i of [-11,11])for(const j of [-7,7])p.box(x+i,y+j,0,6,3,6,'#101726');
  p.box(x,y,3,37,15,5,body);
  p.box(x-7,y,8,23,15,8,body);
  p.box(x+8,y,8,9,15,5,'#1c364b');
  p.box(x+8,y,13,9,15,1.5,body);
  p.line([[x-16,y+8,9],[x+2,y+8,9]],'#58bcc7',1.8);
  p.box(x-1,y,16,2,9,2,'#eb9644');
  p.lamp(x-1,y+3,18,'#ffb458',6);
  for(const j of [-5,5])p.lamp(x+19,y+j,6,'#ffe3be',6);
}

export function yardDetails(p,plot){
  const {x,y,width:w,height:h,items}=plot;
  if(w<350||h<210)return;
  // Use available space beside the perimeter only. No equipment moves.
  const open=(a,b)=>items.every(u=>Math.abs(u.node.x-a)>106||Math.abs(u.node.y-b)>90);
  for(const side of [-1,1]){
    const Y=y+side*(h/2-48),X=x-side*(w/2-94);
    if(!open(X,Y))continue;
    p.box(X,Y,0,103,44,1,'#2c4050');
    for(let i=-48;i<=48;i+=48){
      p.line([[X+i,Y-19,1],[X+i,Y+19,1]],'#bdc6be',1.15);
    }
    for(const j of [-18,18])p.line([[X-48,Y+j,1],[X+48,Y+j,1]],'#bdc6be',1.1);
    vehicle(p,X-23,Y,side===1?'#c5d9df':'#cf8134');
    for(const j of [-8,8]){
      p.box(X+18,Y+j,2,20,12,12,'#4a6981');
      for(let k=10;k<28;k+=4)p.box(X+k,Y+j,14,1,12,1,'#94abba');
    }
    break;
  }
  const Y=y+h/2-35;
  for(let i=0;i<Math.floor(w/365);i++){
    const x1=x-w/2+160+i*335;
    if(!open(x1,Y))continue;
    p.box(x1,Y,0,46,19,2,'#687983');
    for(const offset of [-14,0,14]){
      p.box(x1+offset,Y,2,13,15,18,'#4d6c86');
      p.box(x1+offset,Y,20,13,16,1,'#9dbbc7');
      p.box(x1+offset,Y+8,13,7,1,3,'#152b3e');
      p.lamp(x1+offset-2,Y+9,14,'#6df5d9',2.8);
    }
  }
}

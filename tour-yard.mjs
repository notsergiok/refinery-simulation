import {COLORS} from './engine.mjs';
import {groundAxes,project} from './tour-kit.mjs';
import {crossRoads,yardDetails} from './tour-roads.mjs';
import {buildRacks} from './tour-racks.mjs';

// Roads, slabs and access paths are illustrative scenery. The centre of
// each plot, its boundary, equipment and inter-plot routes come from the site.
const roadWidth=34;
function road(ctx,x,y,w,h){
  ctx.beginPath();ctx.rect(x,y,w,h);
  for(const [color,width] of [['#080f18',roadWidth+4],['#47586a',roadWidth+2],['#1b2533',roadWidth]]){
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  ctx.setLineDash([8,10]);ctx.lineWidth=1.15;ctx.strokeStyle='#c5c7ad8c';ctx.stroke();ctx.setLineDash([]);
}

function pad(ctx,plot){
  const {x,y,width:w,height:h}=plot;
  ctx.save();
  ctx.translate(x-w/2,y-h/2);
  const g=ctx.createLinearGradient(0,0,w*.7,h);
  g.addColorStop(0,'#273a4d');g.addColorStop(.56,'#202e40');g.addColorStop(1,'#1a2a39');
  ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#1422327a';ctx.lineWidth=1;
  ctx.beginPath();
  for(let x=3;x<w;x+=42){ctx.moveTo(x,0);ctx.lineTo(x,h);}
  for(let y=3;y<h;y+=42){ctx.moveTo(0,y);ctx.lineTo(w,y);}
  ctx.stroke();
  // Curb, verge and a narrow concrete maintenance walkway.
  ctx.strokeStyle='#4b5f70';ctx.lineWidth=3;ctx.strokeRect(1.5,1.5,w-3,h-3);
  ctx.strokeStyle='#0d1b2b';ctx.lineWidth=6;ctx.strokeRect(7,7,w-14,h-14);
  ctx.strokeStyle='#617888';ctx.lineWidth=1.7;ctx.strokeRect(11,11,w-22,h-22);
  ctx.strokeStyle='#cda36c88';ctx.lineWidth=1.25;ctx.strokeRect(16,16,w-32,h-32);
  // Breaks in the kerb and the warning stripes at the two access gates.
  for(const [X,Y] of [[w*.15,h],[w*.85,0]]){
    ctx.fillStyle='#243347';ctx.fillRect(X-25,Y-17,50,34);
    ctx.fillStyle='#c1c3ac85';
    for(let i=-19;i<20;i+=5)ctx.fillRect(X+i,Y===0?-16:4,2.8,12);
  }
  for(let i=20;i<w-30;i+=108){
    ctx.fillStyle='#070e18c0';ctx.fillRect(i,h-11,18,6);
    ctx.fillStyle='#9bacb36e';
    for(let j=i+1;j<i+17;j+=2.5)ctx.fillRect(j,h-11,1,5);
  }
  ctx.restore();
}

function lightPole(p,x,y,side){
  const q=y+side*11;
  p.line([[x,y,0],[x+20,y+6,0]],'#02091699',3);
  p.line([[x,y,0],[x,y,32],[x,q,35]],'#182b40',2.8);
  p.line([[x-1,y,0],[x-1,y,32],[x-1,q,35]],'#8397a2',1.25);
  p.line([[x,q,35],[x,q+side*5,35]],'#ffe4ae',2.4);
  p.lamp(x,q+side*3,34,'#ffb056',16);
}
function floorGlow(ctx,x,y,r,c){
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,c+'57');g.addColorStop(.45,c+'20');g.addColorStop(1,c+'00');
  ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
}

export function paintLots(p,plots,units,lanes){
  const ctx=p.ctx;
  ctx.save();ctx.transform(...groundAxes);
  for(const {x,y,width:w,height:h} of plots)road(ctx,x-w/2-19,y-h/2-19,w+38,h+38);
  crossRoads(ctx,lanes);
  for(const plot of plots)pad(ctx,plot);
  for(const {x,y,width:w,height:h} of plots)for(const side of [-1,1]){
    const n=Math.max(1,Math.round(w/245));
    for(let i=0;i<n;i++)floorGlow(ctx,x+w*((i+.43)/n-.5),y+side*(h/2+13),62,'#ffb757');
  }
  for(const u of units){
    const {x,y}=u.node;
    const w=(u.tank?132:u.large?124:90)*u.size,d=(u.tank?128:u.large?95:68)*u.size;
    if(u.port)continue;
    if(u.tank){
      ctx.fillStyle='#0f1c2a';ctx.fillRect(x-w/2-2,y-d/2-2,w+4,d+4);
      ctx.strokeStyle='#5f7282';ctx.lineWidth=3;ctx.strokeRect(x-w/2,y-d/2,w,d);
    }else{
      ctx.fillStyle='#33455a';ctx.fillRect(x-w/2,y-d/2,w,d);
      ctx.strokeStyle='#72818d';ctx.lineWidth=1.3;ctx.strokeRect(x-w/2,y-d/2,w,d);
    }
    if(!u.off)floorGlow(ctx,x-16,y-11,w,u.hot?'#ff9150':'#74c0e4');
  }
  // Elongated ground shadows, under every gantry and access structure.
  for(const u of units){
    if(u.port)continue;
    const {x,y}=u.node,dx=u.height*.44,r=u.tank?57:u.large?31:22;
    ctx.lineCap='round';ctx.lineWidth=r*1.9;
    ctx.strokeStyle='#0109148c';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+dx,y+dx*.36);ctx.stroke();
  }
  ctx.restore();
  for(const plot of plots)yardDetails(p,plot);
  for(const {x,y,width:w,height:h} of plots)for(const side of [-1,1]){
    const n=Math.max(1,Math.round(w/245));
    for(let i=0;i<n;i++)lightPole(p,x+w*((i+.43)/n-.5),y+side*(h/2-8),side);
  }
}

const level=([x,y],[X,Y])=>Math.abs(X-x)>=Math.abs(Y-y)?26:37;
const bounds=points=>{
  const path=points.map(p=>project(...p));
  const xs=path.map(p=>p[0]),ys=path.map(p=>p[1]);
  return {left:Math.min(...xs)-50,right:Math.max(...xs)+50,top:Math.min(...ys)-94,bottom:Math.max(...ys)+50};
};
export function pipeYard(world,routes){
  const {racks,pipes}=buildRacks(world,routes);
  const edges=new Map(world.edges.map(e=>[e.id,e])),spans=[];
  for(const r of racks)Object.assign(r,bounds([r.a,r.b]),{z:level(r.a,r.b)});
  for(const pipe of pipes){
    const {id,points}=pipe,e=edges.get(id);
    const tint=COLORS[e.materials?.[0]]??(e.kind==='gas'?'#36e2d7':'#ebac63');
    const metal=e.kind==='gas'?'#81b5b9':e.kind==='heavy'?'#b69685':e.schematic?'#7691a7':'#96adbe';
    const raised=pipe.raised=[];
    for(let j=1;j<points.length;j++){
      const a=points[j-1],b=points[j],z=level(a,b);
      const prev=raised[raised.length-1],first=[...a,z],last=[...b,z];
      if(prev&&prev[2]!==z)spans.push({a:prev,b:first,z:31,metal,tint,id,...bounds([a,b])});
      if(!prev||prev[2]!==z)raised.push(first);
      raised.push(last);
      spans.push({a:first,b:last,z,metal,tint,id,...bounds([a,b])});
    }
    pipe.screen=raised.map(p=>project(...p));
  }
  spans.sort((a,b)=>a.z-b.z);
  return {racks,pipes,spans};
}

function structure(p,{a,b,width:w,ids,z},detail){
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const dx=(b[0]-a[0])/length,dy=(b[1]-a[1])/length;
  const span=(t,v,h)=>[a[0]+t*dx-v*dy,a[1]+t*dy+v*dx,h];
  const X=(a[0]+b[0])/2,Y=(a[1]+b[1])/2;
  const half=w/2-1;
  if(!detail){
    p.line([[...a,z-5],[...b,z-5]],'#132438',w);
    return;
  }
  p.box(X,Y,z-7,dx?length:w,dy?length:w,4,['#4e6378','#28405a','#132338']);
  const n=Math.max(1,Math.ceil(length/91)),step=length/n;
  const shared=ids.length>1;
  for(let j=0;j<n;j++){
    const t=step*(j+.5);
    if(shared){
      for(const side of [-half,half]){
        const [x,y]=span(t,side,0);
        p.box(x,y,0,6,6,4,'#52677a');
        p.box(x,y,3,3.4,3.4,z-7,'#56748f');
        p.line([span(t,side,z-16),span(t,side*.25,z-6)],'#7892aa',2);
      }
      if(j%3===0)p.lamp(...span(t,half,z-5),'#ffd28b',8);
    }else{
      const [x,y]=span(t,0,0);
      p.box(x,y,0,3.4,3.4,z-5,'#4c647c');
    }
    p.line([span(t,-half-1,z-3),span(t,half+1,z-3)],'#8fa0ab',3.5);
  }
  if(shared)for(const side of [-half,half]){
    for(const h of [z-11,z-2])p.line([span(0,side,h),span(length,side,h)],'#506985',2);
    for(let j=0;j<length;j+=22){
      p.line([span(j,side,z-3),span(Math.min(length,j+11),side,z-11),span(Math.min(length,j+22),side,z-3)],'#65809b',1.5);
    }
  }
}

export function paintYard(p,yard,visible,detail){
  const spans=yard.spans.filter(visible),racks=yard.racks.filter(visible);
  for(const r of racks)p.line([[r.a[0]+13,r.a[1]+4,0],[r.b[0]+13,r.b[1]+4,0]],'#060d1b9e',r.width*.91);
  for(const h of [26,31,37]){
    for(const r of racks)if(r.z===h)structure(p,r,detail);
    for(const {a,b,z,metal,tint} of spans)if(z===h){
      if(detail){
        p.pipe([a,b],metal,4.4);
        const length=Math.hypot(a[0]-b[0],a[1]-b[1]);
        if(length>=34){
          const n=Math.ceil(length/129),point=t=>a.map((v,k)=>v+(b[k]-v)*t);
          for(let j=0;j<n;j++){
            const t=(j+.52)/n;
            p.line([point(t-5/length),point(t+5/length)],'#16273b',6);
            p.line([point(t-3/length),point(t+3/length)],tint,5);
          }
        }
      }else p.line([a,b],metal,4.5);
    }
  }
}

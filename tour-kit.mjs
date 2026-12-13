// Fixed orthographic camera. Azimuth 20°, elevation 45°. The same basis
// is used for equipment, ground footprints, pipe supports and hit testing.
const c=Math.cos(Math.PI/9),s=Math.sin(Math.PI/9),a=Math.SQRT1_2;
export const project=(x,y,z=0)=>[x*c-y*s,(x*s+y*c-z)*a];
export const onGround=(u,v)=>[u*c+v*s/a,v*c/a-u*s];
export const groundAxes=[c,s*a,-s,c*a,0,0];

export function shade(color,value){
  const rgb=parseInt(color.slice(1),16);
  const ch=x=>Math.min(255,Math.round((x&255)*value));
  return 'rgb('+[ch(rgb>>16),ch(rgb>>8),ch(rgb)].join(',')+')';
}

export function drawing(ctx){
  const pt=project;
  ctx.lineJoin='round';ctx.lineCap='round';
  function path(points){
    ctx.beginPath();
    for(let i=0;i<points.length;i++){
      const [x,y]=pt(...points[i]);
      if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
    }
  }
  function line(points,color,width=1){
    path(points);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  function paint(fill,stroke,width){
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke();}
  }
  function poly(points,fill,stroke=null,width=1){
    path(points);ctx.closePath();paint(fill,stroke,width);
  }
  function box(x,y,z,w,d,h,color){
    const [top,front,side]=Array.isArray(color)?color:[shade(color,1.26),color,shade(color,.54)];
    const i=x-w/2,j=x+w/2,k=y-d/2,l=y+d/2,t=z+h;
    poly([[i,l,z],[j,l,z],[j,l,t],[i,l,t]],front);
    poly([[j,k,z],[j,l,z],[j,l,t],[j,k,t]],side);
    poly([[i,k,t],[j,k,t],[j,l,t],[i,l,t]],top);
  }
  function disk(x,y,z,r,fill,stroke=null,width=1){
    ctx.beginPath();ctx.ellipse(...pt(x,y,z),r,r*a,0,0,2*Math.PI);paint(fill,stroke,width);
  }
  function cyl(x,y,z,r,h,color){
    const [cap,lit,dark]=Array.isArray(color)?color:[shade(color,1.19),color,shade(color,.38)];
    const [u,v]=pt(x,y,z),t=v-h*a;
    const g=ctx.createLinearGradient(u-r,0,u+r,0);
    g.addColorStop(0,dark);g.addColorStop(.14,lit);
    g.addColorStop(.32,Array.isArray(color)?cap:shade(color,1.24));
    g.addColorStop(.48,lit);g.addColorStop(.83,dark);g.addColorStop(.935,dark);g.addColorStop(1,lit);
    ctx.beginPath();ctx.ellipse(u,v,r,r*a,0,0,Math.PI);ctx.lineTo(u-r,t);
    ctx.ellipse(u,t,r,r*a,0,Math.PI,Math.PI*2);ctx.closePath();
    ctx.fillStyle=g;ctx.fill();
    disk(x,y,z+h,r,cap);
  }
  function pipe(points,color='#9bbad0',width=4){
    path(points);
    ctx.lineWidth=width+1.2;ctx.strokeStyle='#0a1525';ctx.stroke();
    ctx.lineWidth=width;ctx.strokeStyle=shade(color,.64);ctx.stroke();
    ctx.lineWidth=width*.58;ctx.strokeStyle=color;ctx.stroke();
    ctx.save();ctx.translate(-width*.13,-width*.23);
    line(points,shade(color,1.38),width*.23);ctx.restore();
  }
  function lamp(x,y,z,color='#ffbe6a',radius=10){
    const [u,v]=pt(x,y,z);
    const g=ctx.createRadialGradient(u,v,0,u,v,radius);
    g.addColorStop(0,color);g.addColorStop(.16,color+'96');
    g.addColorStop(.44,color+'3d');g.addColorStop(1,color+'00');
    ctx.fillStyle=g;ctx.fillRect(u-radius,v-radius,2*radius,2*radius);
    ctx.fillStyle='#fffeec';ctx.beginPath();ctx.arc(u,v,Math.max(.9,radius*.101),0,2*Math.PI);ctx.fill();
  }
  function rail(points,h=8,color='#f2b55f',spacing=12){
    for(let i=1;i<points.length;i++){
      const [x,y,z]=points[i-1],d=points[i].map((v,k)=>v-points[i-1][k]);
      const n=Math.max(1,Math.round(Math.hypot(...d)/spacing));
      for(let j=i===1?0:1;j<=n;j++){
        const b=x+d[0]*j/n,c=y+d[1]*j/n,t=z+d[2]*j/n;
        line([[b,c,t],[b,c,t+h]],color,.95);
      }
    }
    for(const f of [.47,1])line(points.map(([x,y,z])=>[x,y,z+f*h]),color,f===1?1.3:.75);
  }
  return {ctx,pt,box,cyl,disk,poly,line,pipe,lamp,rail};
}

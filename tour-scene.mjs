import {MATERIALS,effectiveGroupOnline} from './engine.mjs';
import {accessLanes} from './tour-roads.mjs';
import {hiddenUtilities} from './map-streams.mjs';
import {drawing,project,onGround,groundAxes} from './tour-kit.mjs';
import {paintLots,pipeYard,paintYard} from './tour-yard.mjs';
import {itemFor,spriteAtlas} from './tour-equipment.mjs';
import {heatOutlets} from './tour-heat.mjs';

function bounds(points){
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  return {left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)};
}
function merge(items,pad){
  if(!items.length)return {left:-300,right:300,top:-190,bottom:190};
  return {left:Math.min(...items.map(p=>p.left))-pad,right:Math.max(...items.map(p=>p.right))+pad,
    top:Math.min(...items.map(p=>p.top))-pad,bottom:Math.max(...items.map(p=>p.bottom))+pad};
}
function corners({x,y,width:w,height:h}){
  return [[x-w/2,y-h/2],[x+w/2,y-h/2],[x+w/2,y+h/2],[x-w/2,y+h/2]];
}
export function tourGeometry(world,routes){
  const plots=world.groups.map(g=>{
    const footprint=bounds(corners(g).map(p=>project(...p)));
    return {...g,...footprint,off:!effectiveGroupOnline(world,g),items:[]};
  });
  const byId=new Map(plots.map(p=>[p.id,p]));
  const units=world.nodes.map(n=>{
    const group=byId.get(n.groupId);
    const unit=itemFor(n,group);
    group?.items.push(unit);
    return unit;
  }).sort((a,b)=>a.y-b.y||a.x-b.x);
  for(const g of plots)g.frame=merge([g,...g.items],27);
  const lines=[];
  for(const r of routes.values())if(r.centerline?.length)lines.push(bounds(r.centerline.map(p=>project(...p))));
  const site=merge([...plots,...units,...lines],54);
  return {plots,units,site,byId};
}

function segmentDistance(p,[u,v],[x,y]){
  const du=x-u,dv=y-v;
  const t=Math.max(0,Math.min(1,((p.x-u)*du+(p.y-v)*dv)/(du*du+dv*dv||1)));
  return Math.hypot(p.x-u-du*t,p.y-v-dv*t);
}

function worldTransform(ctx,{cx,cy,scale,width,height},ratio){
  const k=scale*ratio;
  ctx.setTransform(k,0,0,k,width*ratio/2-cx*k,height*ratio/2-cy*k);
}
function field(ctx,cam){
  const {cx,cy,width,height,scale}=cam;
  const r=Math.hypot(width,height)/scale;
  const [x,y]=onGround(cx,cy);
  const step=scale<.1?500:scale<.44?200:65;
  ctx.save();ctx.transform(...groundAxes);
  ctx.fillStyle='#091623';
  ctx.fillRect(x-r,y-r,2*r,2*r);
  ctx.beginPath();
  for(let i=Math.floor((x-r)/step)*step;i<x+r;i+=step){ctx.moveTo(i,y-r);ctx.lineTo(i,y+r);}
  for(let i=Math.floor((y-r)/step)*step;i<y+r;i+=step){ctx.moveTo(x-r,i);ctx.lineTo(x+r,i);}
  ctx.strokeStyle='#142735';ctx.lineWidth=.8/scale;ctx.stroke();
  ctx.restore();
}
function plotLabel(ctx,x,y,label,active,boxes,width,height){
  const h=23,w=ctx.measureText(label).width+18,left=Math.round(x-w/2),top=Math.round(y);
  if(top<3||left<3||top+h>height-3||left+w>width-3)return;
  if(boxes.some(b=>left<b.x+b.w+5&&left+w>b.x-5&&top<b.y+h+4&&top+h>b.y-4))return;
  boxes.push({x:left,y:top,w});
  ctx.fillStyle='#07101ee6';ctx.strokeStyle=active?'#48f5ea':'#4a687e';
  ctx.beginPath();ctx.moveTo(left+5,top);ctx.lineTo(left+w,top);
  ctx.lineTo(left+w,top+h-5);ctx.lineTo(left+w-5,top+h);ctx.lineTo(left,top+h);
  ctx.lineTo(left,top+5);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.fillStyle=active?'#79fff1':'#d0e2f3';ctx.fillText(label,left+9,top+15.5);
}
function haze(p,u){
  // A few soft overlapping condensate volumes. No physics pass or frame loop.
  if(!u.hot||u.off||u.type==='flare'||!(u.node.rate>0||u.node.travelRate>0))return;
  const ctx=p.ctx;
  for(const outlet of heatOutlets[u.type]){
    const [x,y]=project(...outlet),size=u.type==='coolingTower'?2.5:1;
    for(let i=0;i<9;i++){
      const X=u.x+x+(2*i+i*i*.65)*size, Y=u.y+y-i*7*size, r=(8+i*3)*size;
      const g=ctx.createRadialGradient(X,Y,0,X,Y,r);
      g.addColorStop(0,'rgba(194,221,236,'+(.17-.016*i)+')');g.addColorStop(1,'#c2ddec00');
      ctx.fillStyle=g;ctx.fillRect(X-r,Y-r,r*2,r*2);
    }
  }
}

export function tourScene(canvas,world,routes,showUtilities){
  const {plots,units,site,byId}=tourGeometry(world,routes);
  const hidden=hiddenUtilities(world),atlas=spriteAtlas(),lanes=accessLanes(plots);
  const edges=new Map(world.edges.map(e=>[e.id,e])),nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const ctx=canvas.getContext('2d',{alpha:false});
  const overview=document.createElement('canvas');
  const options={utilities:showUtilities,labels:true,group:null,focus:null};
  let yard,items,coarse,cachedUtilities;
  const isVisible=(v,margin=0)=>obj=>obj.right>=v.left-margin&&obj.bottom>=v.top-margin&&obj.left<=v.right+margin&&obj.top<=v.bottom+margin;
  function prepare(){
    if(cachedUtilities===options.utilities)return;
    cachedUtilities=options.utilities;
    items=options.utilities?units:units.filter(u=>!hidden.has(u.node.id));
    const active=options.utilities?routes:new Map([...routes].filter(([id])=>!hidden.has(id)));
    yard=pipeYard(world,active);
    canvas.dataset.pipes=yard.pipes.length;
    canvas.dataset.racks=yard.racks.filter(r=>r.ids.length>1).length;
    const w=site.right-site.left,h=site.bottom-site.top;
    // The motion preview covers the site, never the full zoomed canvas.
    // Cap both dimensions for mobile Safari and keep its memory under 12 MB.
    const scale=Math.min(.56,3000/w,3000/h,Math.sqrt(2800000/(w*h)));
    overview.width=Math.max(1,Math.ceil(w*scale));overview.height=Math.max(1,Math.ceil(h*scale));
    const c=overview.getContext('2d');
    c.setTransform(scale,0,0,scale,-site.left*scale,-site.top*scale);
    const p=drawing(c);
    paintLots(p,plots,items,lanes);paintYard(p,yard,()=>true,false);
    coarse={w:overview.width/scale,h:overview.height/scale,scale};
  }
  function render(cam,moving){
    prepare();
    const {cx,cy,width,height,scale}=cam;
    const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(4700000/(width*height)),4096/Math.max(width,height));
    const W=Math.max(1,Math.round(width*ratio)),H=Math.max(1,Math.round(height*ratio));
    if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;}
    const r=width/scale/2,s=height/scale/2,v={left:cx-r,right:cx+r,top:cy-s,bottom:cy+s};
    const visible=isVisible(v),nearby=isVisible(v,105);
    const screen=(x,y)=>[width/2+(x-cx)*scale,height/2+(y-cy)*scale];
    const detail=!moving&&scale*ratio>coarse.scale*.86;
    worldTransform(ctx,cam,ratio);field(ctx,cam);
    const p=drawing(ctx);
    if(detail){
      paintLots(p,plots.filter(nearby),items.filter(nearby),lanes);
      paintYard(p,yard,nearby,scale>.29);
    }else ctx.drawImage(overview,site.left,site.top,coarse.w,coarse.h);
    if(options.group){
      const g=options.group;
      const cs=corners(g);
      p.poly(cs,'#46ffed06','#44dec68a',1.2/scale);
      for(const [x,y] of cs){
        const dx=Math.sign(g.x-x),dy=Math.sign(g.y-y),d=Math.min(46,15/scale);
        p.line([[x+dx*d,y],[x,y],[x,y+dy*d]],'#70fff4',2.3/scale);
      }
    }
    const list=items.filter(visible);
    for(const u of list)atlas.render(p,u,scale*ratio,detail);
    if(scale>.23)for(const u of list)haze(p,u);
    const focus=options.focus;
    if(focus?.pipe){
      p.line(focus.pipe.raised,'#021526b5',6/scale);
      p.line(focus.pipe.raised,'#56fff4',2.7/scale);
      for(const point of [focus.pipe.raised[0],focus.pipe.raised[focus.pipe.raised.length-1]])p.lamp(...point,'#73fff5',14/scale);
    }
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const labels=[];
    ctx.font='600 12px system-ui, sans-serif';ctx.lineWidth=1;
    if(options.labels){
      const ordered=plots.filter(nearby).sort((a,b)=>Number(b===options.group)-Number(a===options.group));
      for(const g of ordered){
        const active=g===options.group;
        if(!active&&(g.right-g.left)*scale<95)continue;
        const [x,y]=screen(...project(g.x,g.y+g.height/2+15));
        const label=(g.off?'Стоп · ':'')+(g.shortLabel||g.label);
        const count=Math.min(42,Math.floor((width-40)/8));
        plotLabel(ctx,x,y,label.length>count?label.slice(0,count-1)+'…':label,active,labels,width,height);
      }
    }
    if(options.labels&&scale>1.44){
      for(const u of list){
        if(u.port)continue;
        const [x,y]=screen(u.x,u.y+37);
        const label=(u.off?'Стоп · ':'')+(u.node.label||u.node.id);
        const max=Math.min(36,Math.floor(13*scale));
        plotLabel(ctx,x,y,label.length>max?label.slice(0,max-1)+'…':label,focus?.item===u,labels,width,height);
      }
    }
    if(focus?.item){
      const {x,y,height:h}=focus.item;
      const [u,t]=screen(x,y-h*.3);
      ctx.beginPath();ctx.arc(u,t,9,0,2*Math.PI);
      ctx.fillStyle='#0b2129';ctx.fill();ctx.strokeStyle='#66ffee';ctx.lineWidth=2;ctx.stroke();
      ctx.beginPath();ctx.arc(u,t,3,0,2*Math.PI);ctx.fillStyle='#66ffee';ctx.fill();
    }
  }
  function pipeInfo(id,ids){
    const e=edges.get(id),pipe=yard.pipes.find(p=>p.id===id);
    const describe=n=>byId.get(n.groupId)?.shortLabel||byId.get(n.groupId)?.label||n.label;
    const from=nodes.get(e.from),to=nodes.get(e.to);
    const pair=from.groupId&&from.groupId===to.groupId?[from.label,to.label]:[describe(from),describe(to)];
    return {pipe,id,ids,group:byId.get(from.groupId),
      title:(e.label||e.materials?.map(i=>MATERIALS[i]).join(', ')||'Трубопровод')+' · '+id,
      detail:pair.join(' → ')};
  }
  function inspect(point,scale){
    for(let i=items.length-1;i>=0;i--){
      const item=items[i],{x,y,height,group,node}=item;
      // Above the furnace body only the narrow chimney obscures a pipe.
      const chimney=item.hot&&item.type!=='coolingTower'&&point.y<y-height*.36;
      const radius=item.port?20:item.tank?57:chimney?24:item.large?53:44;
      if(Math.abs(point.x-x)<radius&&point.y>y-height*.71&&point.y<y+radius*.53)
        return {item,group,id:node.id,title:(node.label||node.id)+(node.equipmentCount>1?' × '+node.equipmentCount:''),detail:(group?.label??'Аппарат')+(item.off?' · отключён':'')};
    }
    let chosen,distance=Math.min(32,8/scale);
    for(const pipe of yard.pipes)for(let j=1;j<pipe.screen.length;j++){
      const d=segmentDistance(point,pipe.screen[j-1],pipe.screen[j]);
      if(d<distance){chosen=pipe;distance=d;}
    }
    if(chosen){
      // Test in the support plane, not the ground plane. A cross-pipe on a
      // higher deck is not a continuation of any line below it.
      const rack=yard.racks.find(r=>{
        if(r.ids.length<2||!r.ids.includes(chosen.id))return false;
        const [x,y]=onGround(point.x,point.y+Math.SQRT1_2*r.z);
        const i=r.a[0]===r.b[0]?1:0;
        const a=i?y:x,b=i?x:y;
        return a>=r.a[i]&&a<=r.b[i]&&Math.abs(b-r.a[1-i])<=r.width/2+2;
      });
      return pipeInfo(chosen.id,rack?.ids);
    }
    const [x,y]=onGround(point.x,point.y);
    const group=plots.find(g=>Math.abs(x-g.x)<g.width/2&&Math.abs(y-g.y)<g.height/2);
    return group?{group,id:group.id,title:group.label,detail:group.off?'Установка отключена':'Установка · '+group.id}:null;
  }
  return {options,plots,site,byId,render,inspect,pipeInfo,dispose(){
    overview.width=0;atlas.dispose();canvas.width=canvas.height=1;
    for(const k of ['cx','cy','scale','racks','pipes'])delete canvas.dataset[k];
  }};
}

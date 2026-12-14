import {effectiveGroupOnline} from './engine.mjs';
import {accessLanes} from './tour-roads.mjs';
import {hiddenUtilities} from './map-streams.mjs';
import {drawing,project,onGround,groundAxes} from './tour-kit.mjs';
import {paintLots,pipeYard,paintYard} from './tour-yard.mjs';
import {itemFor,spriteAtlas} from './tour-equipment.mjs';
import {namePipes,tourAnnotations,paintTourLabels} from './tour-labels.mjs';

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
function haze(p,u){
  // A few soft overlapping condensate volumes. No physics pass or frame loop.
  if(!u.hot||u.off||u.type==='flare'||!(u.node.rate>0||u.node.travelRate>0))return;
  const ctx=p.ctx;
  for(const outlet of u.outlets){
    const [x,y]=project(...outlet.map(v=>v*u.size)),size=u.type==='coolingTower'?2.5:1;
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
  let yard,items,coarse,cachedUtilities,last;
  const isVisible=(v,margin=0)=>obj=>obj.right>=v.left-margin&&obj.bottom>=v.top-margin&&obj.left<=v.right+margin&&obj.top<=v.bottom+margin;
  function prepare(){
    if(cachedUtilities===options.utilities)return;
    cachedUtilities=options.utilities;
    items=options.utilities?units:units.filter(u=>!hidden.has(u.node.id));
    const active=options.utilities?routes:new Map([...routes].filter(([id])=>!hidden.has(id)));
    yard=pipeYard(world,active);
    namePipes(yard,edges);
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

    const detail=!moving&&scale*ratio>coarse.scale*.86;
    worldTransform(ctx,cam,ratio);field(ctx,cam);
    const p=drawing(ctx);
    if(detail){
      paintLots(p,plots.filter(nearby),items.filter(nearby),lanes);
      paintYard(p,yard,nearby,scale>.29);
    }else ctx.drawImage(overview,site.left,site.top,coarse.w,coarse.h);
    for(const g of plots.filter(visible)){
      const cs=corners(g),active=g===options.group;
      const color=g.off?'#ffaf75':active?'#5dfaea':'#6ec5e8';
      p.poly(cs,color+(active?'0b':'04'),color+(active?'c9':'70'),(active?1.6:1)/scale);
      for(const [x,y] of cs){
        const dx=Math.sign(g.x-x),dy=Math.sign(g.y-y),d=Math.min(42,(active?17:9)/scale);
        p.line([[x+dx*d,y],[x,y],[x,y+dy*d]],color+(active?'ff':'ad'),(active?2.5:1.6)/scale);
      }
    }
    const list=items.filter(visible);
    atlas.paint(p,list,scale*ratio,detail);
    if(scale>.23)for(const u of list)haze(p,u);
    const focus=options.focus;
    if(focus?.pipe){
      p.line(focus.pipe.raised,'#021526b5',6/scale);
      p.line(focus.pipe.raised,'#56fff4',2.7/scale);
      for(const point of [focus.pipe.raised[0],focus.pipe.raised[focus.pipe.raised.length-1]])p.lamp(...point,'#73fff5',14/scale);
    }
    ctx.setTransform(ratio,0,0,ratio,0,0);
    if(options.labels){
      if(!moving){
        const controls=[];
        if(canvas.parentElement){
          const frame=canvas.getBoundingClientRect();
          for(const el of canvas.parentElement.querySelectorAll('.tour-zoom,#tour-detail:not([hidden])')){
            const r=el.getBoundingClientRect();
            controls.push([r.left-frame.left,r.top-frame.top,r.width,r.height]);
          }
        }
        const tags=tourAnnotations(ctx,cam,{plots:plots.filter(nearby),items:list,pipes:yard.pipes,controls,...options});
        last={tags,cx,cy,scale,width,height};
      }
      // Drag the settled labels with their anchors. No layout pass per frame.
      if(last&&last.scale===scale){
        ctx.save();ctx.translate((last.cx-cx)*scale,(last.cy-cy)*scale);
        paintTourLabels(ctx,last.tags);
        ctx.restore();
      }
    }else last=null;
    if(focus?.item){
      const {x,y,height:h}=focus.item;
      const u=width/2+(x-cx)*scale,t=height/2+(y-h*.3-cy)*scale;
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
      title:pipe.name.text+' · '+id,
      detail:pair.join(' → ')};
  }
  function inspect(point,scale){
    // An offset caption is also a touch target. Resolve it to the same
    // item or the same lane of the rack, independent of what lies beneath.
    let label;
    if(last&&options.labels&&scale===last.scale){
      const x=last.width/2+(point.x-last.cx)*scale,y=last.height/2+(point.y-last.cy)*scale;
      label=last.tags.find(t=>Math.abs((x-t.x)*t.c+(y-t.y)*t.s)<=t.a&&Math.abs((y-t.y)*t.c-(x-t.x)*t.s)<=t.b);
    }
    if(!label||label.kind==='unit')for(let i=items.length-1;i>=0;i--){
      const item=items[i],{x,y,height,group,node}=item;
      if(!label&&(point.x<item.left||point.x>item.right||point.y<item.top||point.y>item.bottom))continue;
      const dx=point.x-x,dy=point.y-y;
      const hit=item.contains
        ?item.contains(dx/item.size,dy/item.size)
        :Math.abs(dx)<(item.port?20:item.tank?57:dy<-height*.36?26:44)&&dy>=-height*.71&&dy<25;
      if(label?label.id===node.id:hit)
        return {item,group,id:node.id,title:item.label+(node.equipmentCount>1?' × '+node.equipmentCount:''),detail:(group?.label??'Аппарат')+(item.off?' · отключён':'')};
    }
    let chosen=label?.kind==='pipe'?yard.pipes.find(p=>p.id===label.id):null;
    if(chosen)point=label.anchor;
    let distance=Math.min(32,8/scale);
    if(!label)for(const pipe of yard.pipes)for(let j=1;j<pipe.screen.length;j++){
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
    const group=label?byId.get(label.id):plots.find(g=>Math.abs(x-g.x)<g.width/2&&Math.abs(y-g.y)<g.height/2);
    return group?{group,id:group.id,title:group.label,detail:group.off?'Установка отключена':'Установка · '+group.id}:null;
  }
  return {options,plots,site,byId,render,inspect,pipeInfo,dispose(){
    overview.width=0;atlas.dispose();canvas.width=canvas.height=1;
    for(const k of ['cx','cy','scale','racks','pipes'])delete canvas.dataset[k];
  }};
}

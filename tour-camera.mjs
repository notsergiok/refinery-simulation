import {bindMapInput} from './map-input.mjs';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const centre=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const distance=(a,b)=>Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));

export function frameTarget(bounds,width,height,site=false){
  const pad=site?20:8;
  const scale=Math.min(site?1.2:1.75,Math.max(1,width-2*pad)/Math.max(1,bounds.right-bounds.left),
    Math.max(1,height-2*pad)/Math.max(1,bounds.bottom-bounds.top));
  return {cx:(bounds.left+bounds.right)/2,cy:(bounds.top+bounds.bottom)/2,scale};
}
export function placeAnchor(camera,p,anchor,scale){
  const {width,height}=camera;
  camera.scale=clamp(scale,camera.min,4);
  camera.cx=anchor.x-(p.x-width/2)/camera.scale;
  camera.cy=anchor.y-(p.y-height/2)/camera.scale;
}
export function toScene({cx,cy,width,height,scale},p){
  return {x:cx+(p.x-width/2)/scale,y:cy+(p.y-height/2)/scale};
}

// Single pointer, two fingers, remaining finger and emulated click suppression
// use exactly the same event arbitration as the editor and Sankey.
export function tourCamera(canvas,siteBounds,target,paint,pick){
  const cam={cx:0,cy:0,width:0,height:0,scale:1,min:.01};
  const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let press,pinch,travel,frame,timer,manual=false,auto=target;
  const request=()=>{if(!frame)frame=requestAnimationFrame(render);};
  function render(now){
    frame=null;
    if(travel){
      const t=clamp((now-travel.time)/315,0,1);
      const u=t*t*(3-2*t);
      for(const key of ['cx','cy','scale'])cam[key]=travel.start[key]+(travel.end[key]-travel.start[key])*u;
      if(t===1)travel=null;else request();
    }
    const moving=!!(travel||timer);
    paint(cam,moving);
    canvas.dataset.cx=cam.cx;canvas.dataset.cy=cam.cy;canvas.dataset.scale=cam.scale;
  }
  function update(){
    manual=true;travel=null;
    clearTimeout(timer);
    timer=setTimeout(()=>{timer=null;request();},115);
    request();
  }
  function jump(bounds,animate=true){
    auto=bounds;manual=false;
    clearTimeout(timer);timer=null;
    const end=frameTarget(bounds,cam.width,cam.height,bounds===siteBounds);
    if(animate&&!still)travel={start:{...cam},end,time:performance.now()};
    else {travel=null;Object.assign(cam,end);}
    request();
  }
  function resize(){
    const {width,height}=canvas.getBoundingClientRect();
    if(!width||!height)return;
    cam.width=width;cam.height=height;
    cam.min=Math.min(.04,frameTarget(siteBounds,width,height,true).scale);
    if(!manual)jump(auto,false);
    else {cam.scale=clamp(cam.scale,cam.min,4);request();}
  }
  function zoom(factor,p={x:cam.width/2,y:cam.height/2}){
    placeAnchor(cam,p,toScene(cam,p),cam.scale*factor);
    update();
  }
  function start(p,button,drag=false){
    travel=pinch=null;
    press={p,cx:cam.cx,cy:cam.cy,drag,button};
    canvas.style.cursor='grabbing';
  }
  function cancel(){pinch=press=null;canvas.style.cursor='grab';}
  const input=bindMapInput(canvas,{
    start:(p,b)=>start(p,b),
    move(p){
      if(!press)return;
      if(distance(press.p,p)>4)press.drag=true;
      if(!press.drag)return;
      cam.cx=press.cx-(p.x-press.p.x)/cam.scale;
      cam.cy=press.cy-(p.y-press.p.y)/cam.scale;
      update();
    },
    beginPinch(a,b){
      press=null;travel=null;
      pinch={anchor:toScene(cam,centre(a,b)),span:distance(a,b),scale:cam.scale};
    },
    pinch(a,b){
      if(!pinch)return;
      placeAnchor(cam,centre(a,b),pinch.anchor,pinch.scale*distance(a,b)/pinch.span);
      update();
    },
    resumePan:p=>start(p,0,true),
    end(p){
      if(press&&!press.drag&&press.button===0&&distance(p,press.p)<6)pick(toScene(cam,p),cam.scale);
      cancel();
    },
    cancel,leave(){},
    doubleClick:p=>zoom(1.65,p),
    wheel(p,e){
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?cam.height:1);
      zoom(Math.exp(-clamp(delta,-200,200)*.0025),p);
    }
  });
  function keyboard(e){
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if(Object.prototype.hasOwnProperty.call(arrows,e.key)){
      const [x,y]=arrows[e.key];
      cam.cx+=x*75/cam.scale;cam.cy+=y*75/cam.scale;update();
    }else if(['+','=','-'].includes(e.key))zoom(e.key==='-' ? .8 : 1.25);
    else if(e.key==='0'||e.key==='Home')jump(siteBounds);
    else return;
    e.preventDefault();
  }
  canvas.addEventListener('keydown',keyboard);
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(resize):null;
  observer?.observe(canvas);
  window.addEventListener('resize',resize);
  resize();
  return {zoom,jump,request,dispose(){
    observer?.disconnect();window.removeEventListener('resize',resize);
    canvas.removeEventListener('keydown',keyboard);
    input.dispose();clearTimeout(timer);cancelAnimationFrame(frame);
  }};
}

import {bindMapInput} from './map-input.mjs';

const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

// Keep the SVG viewport fixed. A pan or pinch changes only the viewBox,
// never the layout of the bands, the annual calculation or the page zoom.
export function sankeyCamera(viewport,toolbar,select,clearHover){
  const output=toolbar.querySelector('output'),minus=toolbar.querySelector('[data-sk-zoom="-1"]'),
    plus=toolbar.querySelector('[data-sk-zoom="1"]');
  let svg,width,height,w,h,fit,minimum,x,y,scale,press,pinch;
  const centre=()=>({x:width/2,y:height/2});
  const world=p=>({x:(p.x-x)/scale,y:(p.y-y)/scale});
  const maximum=4;

  function paint(){
    svg.setAttribute('viewBox',[-x/scale,-y/scale,width/scale,height/scale].join(' '));
    const label=Math.round(scale*100)+'%';
    if(output.textContent!==label)output.textContent=label;
    minus.disabled=scale<=minimum;
    plus.disabled=scale>=maximum;
  }
  function frame(readable=false){
    scale=readable?Math.max(.8,fit):fit;
    x=Math.max(0,(width-w*scale)/2);
    y=Math.max(0,(height-h*scale)/2);
    paint();
  }
  function position(anchor,p,z){
    clearHover();
    scale=clamp(z,minimum,maximum);
    x=p.x-anchor.x*scale;
    y=p.y-anchor.y*scale;
    paint();
  }
  function zoom(direction){
    if(!svg)return;
    if(direction)position(world(centre()),centre(),scale*1.23**direction);
    else frame();
  }
  function resize(layout){
    // The layout can change proportions on rotation. Keep the relative
    // centre of a user's view, or re-fit if they used the Fit command.
    const fitted=svg&&scale===fit&&Math.abs(x-(width-w*scale)/2)<.01&&Math.abs(y-(height-h*scale)/2)<.01;
    const previous=svg&&!fitted?world(centre()):null;
    if(previous){previous.x/=w;previous.y/=h;}
    reset();
    svg=viewport.querySelector('svg');
    width=viewport.clientWidth;height=viewport.clientHeight;
    w=layout.width;h=layout.height;
    fit=Math.min(width/w,height/h);
    minimum=Math.min(.32,fit);
    if(!previous)frame(!fitted);
    else position({x:previous.x*w,y:previous.y*h},centre(),scale);
  }
  function cancel(){
    press=pinch=null;
    viewport.classList.remove('sk-drag');
    clearHover();
  }
  function move(p){
    if(!svg||!press)return;
    if(!press.drag&&distance(p,press.start)<=4)return;
    press.drag=true;
    viewport.classList.add('sk-drag');
    position(press.anchor,p,scale);
  }
  const reset=bindMapInput(viewport,{
    start(p,button){
      cancel();
      if(svg)press={start:p,anchor:world(p),button};
    },
    move,
    end(p){
      move(p);
      const tap=press&&!press.drag&&press.button===0;
      cancel();
      if(!tap)return;
      // Pointer capture retargets the up event to the viewport.
      const box=viewport.getBoundingClientRect();
      const target=viewport.ownerDocument.elementFromPoint(box.left+p.x,box.top+p.y);
      if(viewport.contains(target))select(target,p.x);
    },
    cancel,leave:clearHover,doubleClick(){},
    beginPinch(a,b){
      cancel();
      if(svg)pinch={anchor:world(midpoint(a,b)),span:Math.max(1,distance(a,b)),scale};
    },
    pinch(a,b){
      if(pinch)position(pinch.anchor,midpoint(a,b),pinch.scale*distance(a,b)/pinch.span);
    },
    resumePan(p){
      pinch=null;
      if(svg)press={start:p,anchor:world(p),drag:true};
    },
    wheel(p,e){
      if(!svg||press)return;
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1);
      position(world(p),p,scale*Math.exp(-clamp(delta,-200,200)*.0025));
    }
  });

  viewport.onkeydown=e=>{
    if(!svg||e.ctrlKey||e.metaKey||e.altKey)return;
    const step={ArrowLeft:[56,0],ArrowRight:[-56,0],ArrowDown:[0,-56],ArrowUp:[0,56]}[e.key];
    if(step){
      x+=step[0];y+=step[1];clearHover();paint();
    }else if(['+','=','-','0'].includes(e.key))zoom(e.key==='0'?0:e.key==='-'?-1:1);
    else return;
    e.preventDefault();
  };
  viewport.addEventListener('focusin',e=>{
    if(!svg||press||pinch||!e.target.hasAttribute('data-sk-node'))return;
    const node=e.target.getBoundingClientRect(),box=viewport.getBoundingClientRect();
    if(node.left<box.left||node.top<box.top||node.right>box.right||node.bottom>box.bottom){
      x+=box.left-node.left+(width-node.width)/2;
      y+=box.top-node.top+(height-node.height)/2;
      paint();
    }
  });
  return {
    resize,zoom,
    screenX:point=>x+point*scale,
    needsResize:()=>!svg||width!==viewport.clientWidth||height!==viewport.clientHeight,
    clear(){reset();svg=null;},
    get moving(){return !!(press||pinch);},
    dispose:reset.dispose
  };
}

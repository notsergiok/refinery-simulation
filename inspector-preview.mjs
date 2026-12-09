import { drawCutawayStatic, drawCutawayOverlay } from './cutaway-particles.mjs';
import { drawPipePreview } from './pipe-preview.mjs';

function drawGrid(ctx, width, height, density) {
  ctx.fillStyle='#121e22';
  ctx.fillRect(0,0,width,height);
  ctx.fillStyle='#182428';
  const unit=Math.max(1,Math.round(density));
  for(let x=0;x<width;x+=18*density)ctx.fillRect(Math.round(x),0,unit,height);
  for(let y=height-1;y>=0;y-=18*density)ctx.fillRect(0,Math.round(y),width,unit);
}

// The shell, fraction outlets and grid are static until the selection or
// resolution changes. Keep only the rectangle around the vessel for the next
// frame. The pipe renderer already caches its own opaque moving-channel bed.
function prepareSurface(target, width, height, density) {
  const {canvas,ctx,object,isPipe}=target;
  canvas.width=width;
  canvas.height=height;
  drawGrid(ctx,width,height,density);
  if(isPipe){
    // Put the opaque background back before the translucent pipe labels and
    // antialiased flanges. Repeated frames then keep exactly the same edges.
    const backdrop=canvas.ownerDocument.createElement('canvas');
    backdrop.width=width;
    backdrop.height=height;
    backdrop.getContext('2d',{alpha:false}).drawImage(canvas,0,0);
    target.surface={backdrop};
    return;
  }
  const scale=Math.min(width/104,height/104);
  const x=width/2, y=height/2+34*scale;
  ctx.setTransform(scale,0,0,scale,x,y);
  drawCutawayStatic(ctx,object);
  const left=Math.max(0,Math.floor(x-48*scale));
  const top=Math.max(0,Math.floor(y-81*scale));
  const right=Math.min(width,Math.ceil(x+48*scale));
  const bottom=Math.min(height,Math.ceil(y+16*scale));
  const backdrop=canvas.ownerDocument.createElement('canvas');
  backdrop.width=right-left;
  backdrop.height=bottom-top;
  backdrop.getContext('2d',{alpha:false}).drawImage(canvas,-left,-top);
  target.surface={scale,x,y,left,top,backdrop};
}

// Observe the clipped, scrollable panel. Its geometry is stable across most
// frames even while the simulated material moves at display refresh rate.
export function createInspectorPreview(onChange) {
  let target=null, visible=false, width=0, height=0, dirty=true;
  const resize=new ResizeObserver(entries=>{
    for(const entry of entries) if(entry.target===target?.canvas){
      width=entry.contentRect.width;
      height=entry.contentRect.height;
      dirty=true;
      onChange();
    }
  });
  const visibility=new IntersectionObserver(entries=>{
    for(const entry of entries) if(entry.target===target?.canvas){
      visible=entry.isIntersecting;
      dirty=true;
      if(visible)onChange();
    }
  });

  function clear(){
    resize.disconnect();
    visibility.disconnect();
    target=null;
    visible=false;
    width=height=0;
  }
  return {
    clear,
    set(canvas, object, isPipe, offline, teaching) {
      clear();
      target={canvas,ctx:canvas.getContext('2d',{alpha:false}),surface:null,object,isPipe,options:{offline,teaching,time:0,allowance:0}};
      resize.observe(canvas);
      visibility.observe(canvas);
      dirty=true;
    },
    invalidate(){dirty=true;},
    draw(world,animating,budget){
      if(!visible || !target || width<=0 || height<=0)return;
      if(!dirty && (!animating || target.options.offline))return;
      const {canvas,ctx,object,isPipe,options}=target;
      const ratio=Math.min(window.devicePixelRatio || 1,budget.maxPixelRatio);
      const w=Math.max(1,Math.round(width*ratio)), h=Math.max(1,Math.round(height*ratio));
      if(!target.surface || canvas.width!==w || canvas.height!==h){
        prepareSurface(target,w,h,ratio);
      }
      options.time=world.time+world.remainder;
      if(isPipe){
        ctx.setTransform(1,0,0,1,0,0);
        ctx.drawImage(target.surface.backdrop,0,0);
        ctx.setTransform(w/width,0,0,h/height,0,0);
        options.allowance=budget.previewPipe;
        drawPipePreview(ctx,object,world.remainder,width,height,options);
      }else{
        const {scale,x,y,left,top,backdrop}=target.surface;
        ctx.setTransform(1,0,0,1,0,0);
        ctx.drawImage(backdrop,left,top);
        ctx.setTransform(scale,0,0,scale,x,y);
        drawCutawayOverlay(ctx,object,world.remainder,budget.previewUnit,options);
      }
      dirty=false;
    }
  };
}

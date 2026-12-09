// WebKit can spend more time compositing several full-sized transparent
// canvases than drawing their changing content. Its single-surface path
// restores small rectangles from an opaque picture of the static factory.
export function createMapLayers(canvas,compact) {
  const parent=canvas.parentElement;
  const make=()=>document.createElement('canvas');
  const surfaces=compact ? [make(),canvas,make(),canvas] : [canvas,make(),make(),make()];
  if(!compact) for(let i=1;i<surfaces.length;i++) {
    const layer=surfaces[i];
    layer.className='refinery-map-layer';layer.dataset.layer=['','flow','equipment','cutaways'][i];
    layer.setAttribute('aria-hidden','true');
    Object.assign(layer.style,{position:'absolute',display:'block',pointerEvents:'none'});
    if(parent) parent.insertBefore(layer,surfaces[i-1].nextSibling);
  }
  const contexts=surfaces.map((surface,i)=>surface.getContext('2d',{alpha:i!==0 && !(compact && surface===canvas)}));
  const [base,output,art]=contexts;
  const occupied=new MapDamage();
  let activeDpr=1, fresh=false,restoration=base.canvas,bandCache=null;

  function patch(source,damage,mask=null) {
    if(!damage.count) return;
    output.setTransform(1,0,0,1,0,0);
    output.globalAlpha=1;
    damage.eachSpan((x,y,w,h)=>{
      const left=Math.round(x*activeDpr),top=Math.round(y*activeDpr);
      const right=Math.min(source.width,Math.round((x+w)*activeDpr));
      const bottom=Math.min(source.height,Math.round((y+h)*activeDpr));
      if(right>left && bottom>top) output.drawImage(source,left,top,right-left,bottom-top,left,top,right-left,bottom-top);
    },mask);
  }
  return {
    contexts,compact,
    resize(w,h,ratio,dynamicRatio) {
      const left=canvas.offsetLeft,top=canvas.offsetTop;
      activeDpr=ratio;occupied.resize(w,h);
      surfaces.forEach((layer,i)=>{
        if(compact && i===3) return;
        const dpr=!compact && (i===1 || i===3) ? dynamicRatio : ratio;
        const width=Math.max(1,Math.round(w*dpr)), height=Math.max(1,Math.round(h*dpr));
        if(layer.width!==width) layer.width=width;
        if(layer.height!==height) layer.height=height;
        if(!compact && i) Object.assign(layer.style,{left:left+'px',top:top+'px',width:w+'px',height:h+'px'});
      });
    },
    beginArtwork() {if(compact) occupied.reset();},
    markArtwork(x0,y0,x1,y1) {if(compact) occupied.mark(x0,y0,x1,y1);},
    sealArtwork() {
      if(!compact) return;
      restoration=base.canvas;
      base.setTransform(1,0,0,1,0,0);base.drawImage(art.canvas,0,0);
      // The mask contains the FINAL colour of every foreground pixel and
      // its coverage. Reapplying it cannot darken translucent outlines.
      art.save();art.setTransform(1,0,0,1,0,0);art.globalCompositeOperation='source-in';
      art.drawImage(base.canvas,0,0);art.restore();
      output.setTransform(1,0,0,1,0,0);output.drawImage(base.canvas,0,0);fresh=true;
    },
    cacheBands(paint) {
      if(!compact) return;
      restoration=base.canvas;
      if(paint) {
        if(!bandCache) bandCache=make().getContext('2d',{alpha:false});
        const target=bandCache.canvas;
        if(target.width!==base.canvas.width) target.width=base.canvas.width;
        if(target.height!==base.canvas.height) target.height=base.canvas.height;
        bandCache.setTransform(1,0,0,1,0,0);bandCache.drawImage(base.canvas,0,0);
        paint(bandCache);restoration=target;
      }
      output.setTransform(1,0,0,1,0,0);output.drawImage(restoration,0,0);fresh=true;
    },
    beginMotion(pipes,units,dpr) {
      if(!compact) {pipes.clear(output,dpr);units.clear(contexts[3],dpr);return;}
      if(!fresh) {pipes.merge(units);patch(restoration,pipes);}
      fresh=false;pipes.reset();units.reset();
    },
    coverPipes(dirty) {if(compact) patch(art.canvas,dirty,occupied);}
  };
}

// A tile records damage in CSS pixels, independent of the current camera or
// backing scale. Adjacent dirty tiles clear as one span. A dense overlay uses
// one clear over its occupied bounds.
export class MapDamage {
  constructor() {this.resize(0,0);}
  resize(w,h) {
    this.width=w;this.height=h;
    this.cols=Math.ceil(w/64);this.rows=Math.ceil(h/64);
    this.tiles=new Uint8Array(this.cols*this.rows);
    this.count=0;
  }
  mark(x0,y0,x1,y1) {
    if(x1<0 || y1<0 || x0>=this.width || y0>=this.height) return;
    const c0=Math.max(0,Math.floor(x0/64)),r0=Math.max(0,Math.floor(y0/64));
    const c1=Math.min(this.cols-1,Math.floor(x1/64)),r1=Math.min(this.rows-1,Math.floor(y1/64));
    for(let row=r0;row<=r1;row++) {
      const offset=row*this.cols;
      for(let col=c0;col<=c1;col++) {
        const i=offset+col;
        if(!this.tiles[i]) {this.tiles[i]=1;this.count++;}
      }
    }
  }
  reset() {this.count=0;this.tiles.fill(0);}
  merge(other) {
    if(!other.count) return;
    for(let i=0;i<this.tiles.length;i++) {
      if(other.tiles[i] && !this.tiles[i]) {this.count++;this.tiles[i]=1;}
    }
  }
  eachSpan(visit,mask=null) {
    for(let r=0;r<this.rows;r++) {
      const offset=r*this.cols;
      for(let col=0;col<this.cols;) {
        const used=i=>this.tiles[offset+i] && (!mask || mask.tiles[offset+i]);
        if(!used(col)) {col++;continue;}
        const start=col;
        while(col<this.cols && used(col))col++;
        visit(start*64,r*64,(col-start)*64,64);
      }
    }
  }
  clear(ctx,ratio) {
    if(!this.count) return;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    if(this.count>this.tiles.length*.42) {
      ctx.clearRect(0,0,this.width,this.height);
    } else this.eachSpan((x,y,w,h)=>ctx.clearRect(x,y,w,h));
    this.tiles.fill(0);this.count=0;
  }
}

// A selected unit can cover several hundred CSS pixels. Give only this small
// area native display resolution while the rest of the map keeps its budget.
export function createDetailLayer(map) {
  let surface=null,picture=null,ctx=null,buffer=null,view=null;
  function local(c) {c.setTransform(view.dpr*view.scale,0,0,view.dpr*view.scale,view.dx*view.dpr,view.dy*view.dpr);}
  return {
    hide() {
      if(!view) return;
      view=null;surface.style.display='none';surface.width=surface.height=picture.width=picture.height=1;
    },
    show(config,drawStatic) {
      if(!surface) {
        surface=document.createElement('canvas');picture=document.createElement('canvas');
        surface.className='refinery-map-layer';surface.dataset.layer='selected-detail';
        surface.setAttribute('aria-hidden','true');
        Object.assign(surface.style,{position:'absolute',pointerEvents:'none'});
        const last=map.parentElement.querySelector('[data-layer="cutaways"]') || map;
        map.parentElement.insertBefore(surface,last.nextSibling);
        ctx=surface.getContext('2d');buffer=picture.getContext('2d');
      }
      view=config;
      const w=Math.ceil(view.width*view.dpr),h=Math.ceil(view.height*view.dpr);
      if(w!==surface.width || h!==surface.height) {surface.width=picture.width=w;surface.height=picture.height=h;}
      Object.assign(surface.style,{display:'block',left:(map.offsetLeft+view.x)+'px',top:(map.offsetTop+view.y)+'px',
        width:view.width+'px',height:view.height+'px'});
      buffer.setTransform(1,0,0,1,0,0);buffer.clearRect(0,0,w,h);
      buffer.save();local(buffer);drawStatic(buffer);buffer.restore();
      this.paint();
    },
    paint(drawOverlay) {
      if(!view) return;
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,surface.width,surface.height);ctx.drawImage(picture,0,0);
      if(drawOverlay) {ctx.save();local(ctx);drawOverlay(ctx);ctx.restore();}
    },
    get ratio() {return view?.dpr || 0;}
  };
}

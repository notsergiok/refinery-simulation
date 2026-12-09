// WebKit can spend more time compositing several full-sized transparent
// canvases than drawing their changing content. Its single-surface path
// restores small rectangles from an opaque picture of the static factory.
export function createMapLayers(canvas,compact) {
  const parent=canvas.parentElement;
  const make=()=>document.createElement('canvas');
  const surfaces=compact ? [make(),canvas,make(),canvas] : [canvas,make(),make(),make()];
  if(!compact) for(let i=1;i<surfaces.length;i++) {
    const layer=surfaces[i];
    layer.className='refinery-map-layer';layer.dataset.layer=['','flow','equipment','particles'][i];
    layer.setAttribute('aria-hidden','true');
    Object.assign(layer.style,{position:'absolute',display:'block',pointerEvents:'none'});
    if(parent) parent.insertBefore(layer,surfaces[i-1].nextSibling);
  }
  const contexts=surfaces.map((surface,i)=>surface.getContext('2d',{alpha:i!==0 && !(compact && surface===canvas)}));
  const [base,output,art]=contexts;
  const occupied=new MapDamage();
  let activeDpr=1, fresh=false;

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
      base.setTransform(1,0,0,1,0,0);base.drawImage(art.canvas,0,0);
      // The mask contains the FINAL colour of every foreground pixel and
      // its coverage. Reapplying it cannot darken translucent outlines.
      art.save();art.setTransform(1,0,0,1,0,0);art.globalCompositeOperation='source-in';
      art.drawImage(base.canvas,0,0);art.restore();
      output.setTransform(1,0,0,1,0,0);output.drawImage(base.canvas,0,0);fresh=true;
    },
    beginMotion(pipes,units,dpr) {
      if(!compact) {pipes.clear(output,dpr);units.clear(contexts[3],dpr);return;}
      if(!fresh) {pipes.merge(units);patch(base.canvas,pipes);}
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

export function assignQuotas(items,limit,phase=0) {
  const count=items.length;
  if(!count) return;
  let assigned=0,totalWeight=0;
  for(const item of items) {
    item.quota=0;
    totalWeight+=item.weight;
  }
  if(limit<=0) return;
  // With very low hand-set budgets, sample across the whole visible network.
  // Change the sampled rows at simulation-time boundaries, never on pause.
  if(limit<count) {
    const start=((Math.floor(phase)%count)+count)%count;
    for(let i=0;i<limit;i++) items[(start+Math.floor(i*count/limit))%count].quota=1;
    return;
  }
  for(const item of items) {item.quota=1;assigned++;}
  let available=limit-assigned;
  for(const item of items) {
    const extra=Math.min(item.max-1,Math.floor(available*item.weight/totalWeight));
    item.quota+=extra;assigned+=extra;
  }
  // Caps redirect unused shares to other visible pipes and vessels.
  while(assigned<limit) {
    const before=assigned;
    for(const item of items) {
      if(item.quota<item.max) {item.quota++;assigned++;}
      if(assigned>=limit) break;
    }
    if(before===assigned) break;
  }
}

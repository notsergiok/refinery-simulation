import {flowPhase, materialBands, mixtureColor} from './flow-fields.mjs';
import {flowHighlight} from './flow-renderer.mjs';
import {pipeTemperature, temperatureColor} from './thermal.mjs';
import {streamColor} from './qualitative-animation.mjs';

// The later pipe jumps the earlier one. Interrupt the lower ribbon at the
// crossing so even a full pipe cannot obscure the casing of an empty bridge.
export function markUnderpasses(routes) {
  const axes=[new Map(),new Map()];
  for(const route of routes.values()) {
    for(const [x,y] of route.bridges) {
      for(const [axis,key,coordinate] of [[0,y,x],[1,x,y]]) {
        for(const s of axes[axis].get(key) || []) {
          const local=(coordinate-(axis===0?s.x:s.y))*(axis===0?s.ux:s.uy);
          if(local>4 && local<s.length-4) (s.gaps??=[]).push(local);
        }
      }
    }
    for(const s of route.spans) {
      const axis=s.uy===0?0:s.ux===0?1:-1;
      if(axis===-1) continue;
      const list=axes[axis],key=axis===0?s.y:s.x;
      if(!list.has(key)) list.set(key,[]);
      list.get(key).push(s);
    }
  }
}

// Clip once per camera change. Distances remain relative to the upstream
// port so fronts keep their direction through elbows and viewport boundaries.
export function visibleSections(route,n,bounds) {
  const sections=Array.from({length:n},(_,i)=>({i,parts:[],path:new Path2D()}));
  if(!route.length || !n) return [];
  const cellLength=route.length/n;
  for(const s of route.spans) {
    const start=s.end-s.length;
    let lo=0,hi=s.length;
    for(const [p,v,min,max] of [[s.x,s.ux,bounds.x0,bounds.x1],[s.y,s.uy,bounds.y0,bounds.y1]]) {
      if(!v) {if(p<min || p>max) hi=-1;continue;}
      const a=(min-p)/v,b=(max-p)/v;
      lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
    }
    if(hi<=lo) continue;
    function append(a,b) {
      if(a>=b) return;
      let i=Math.min(n-1,Math.floor((start+a)/cellLength));
      for(;i<n && a<b;i++) {
        const end=Math.min(b,(i+1)*cellLength-start);
        if(end<=a) continue;
        const section=sections[i],x=s.x+s.ux*a,y=s.y+s.uy*a;
        const x1=s.x+s.ux*end,y1=s.y+s.uy*end;
        section.path.moveTo(x,y);section.path.lineTo(x1,y1);
        section.parts.push({x,y,x1,y1,ux:s.ux,uy:s.uy,start:start+a,end:start+end});
        a=end;
      }
    }
    if(s.gaps) for(const gap of s.gaps.sort((a,b)=>a-b)) {
      if(gap+8<=lo || gap-8>=hi) continue;
      append(lo,Math.min(hi,gap-8));lo=Math.max(lo,gap+8);
    }
    append(lo,hi);
  }
  return sections.filter(s=>s.parts.length);
}

function batch(passes,layer,color,width,path,idle) {
  const pass=passes[layer]??=new Map(),key=color+'|'+width+'|'+idle;
  let ink=pass.get(key);
  if(!ink) {ink={color,width,opacity:(idle ? .5 : 1)*(layer===0 ? .68 : .93),path:new Path2D()};pass.set(key,ink);}
  ink.path.addPath(path);
}

export function createPipeFlows(pipes,scale,detail,bounds) {
  const visible=[];
  for(const item of pipes) {
    const edge=item.edge,reference=Boolean(edge.schematic);
    if(reference && !item.teaching) continue;
    const cells=visibleSections(item.r,reference?1:edge.cells?.length || 0,bounds);
    if(!cells.length) continue;
    const emphasis=item.highlight || scale>.68;
    const core=Math.max(emphasis?3.6:2.8,Math.min(5.5,(item.highlight?2.2:.95)/scale));
    const shell=core+Math.max(1.3,Math.min(3,.8/scale));
    const length=item.r.length;
    // One wave remains visible on short connections. Long lines carry a train
    // of broad fronts, all connected by the permanent material band.
    const period=Math.min(length/1.5,Math.max(27,(item.highlight?48:68)/scale));
    const detailed=item.highlight || (detail>0 && scale>.68);
    visible.push({...item,cells,reference,core,shell,period,detailed});
  }
  let passes=[],lastTick=NaN,occupied=0,occupiedSections=0;
  const frontBrushes=new Map();
  function frontBrush(color,detailed,idle) {
    const key=color+(detailed?' wave':' face')+(idle?' idle':'');
    let brush=frontBrushes.get(key);
    if(!brush) {
      brush={color:flowHighlight(color),path:null,cap:detailed?'round':'butt',opacity:idle ? .52 : 1,
        width:detailed?Math.max(.7,Math.min(2.2,.9/scale)):Math.max(.85,Math.min(3.2,.7/scale))};
      frontBrushes.set(key,brush);
    }
    return brush;
  }
  function update(worldTime) {
    if(worldTime===lastTick) return false;
    lastTick=worldTime;
    let changed=false;
    occupied=0;occupiedSections=0;
    for(const line of visible) {
      let hasContents=false;
      for(const section of line.cells) {
        const b=line.reference?null:materialBands(line.edge.cells[section.i],line.edge.materials);
        const present=line.reference || b.length>0;
        if(present) {hasContents=true;occupiedSections++;}
        const temp=present&&!line.reference?pipeTemperature(line.edge,section.i):null;
        // The small map needs discrete bands. The inspector retains the
        // numeric temperature and the complete unquantized composition.
        const step=line.highlight||scale>1?4:12;
        const heat=Number.isFinite(temp)?temperatureColor(Math.round(temp/step)*step):null;
        const layers=[];
        if(present) {
          let crestColor;
          if(line.reference) crestColor=streamColor(line.edge.streamType);
          else {
            let dominant=b[0];
            for(let i=1;i<b.length;i++) if(b[i].mass>dominant.mass) dominant=b[i];
            crestColor=dominant.color;
          }
          section.brush=frontBrush(crestColor,line.detailed,line.idle);
          if(line.reference) layers.push([crestColor,line.core]);
          else if(!line.highlight && (scale<.65 || detail===0)) layers.push([mixtureColor(b),line.core]);
          else {
            let remaining=1;
            for(const band of b) {
              if(band.share>.015) layers.push([band.color,line.core*Math.round(remaining*64)/64]);
              remaining-=band.share;
            }
            if(!layers.length) layers.push([mixtureColor(b),line.core]);
          }
        }
        const stamp=String(heat)+'|'+layers.join('|');
        if(section.stamp!==stamp) {changed=true;section.stamp=stamp;section.layers=layers;section.heat=heat;}
        section.present=present;
      }
      if(hasContents) occupied++;
    }
    if(changed) {
      passes=[];
      for(const line of visible) for(const cell of line.cells) {
        if(!cell.present) continue;
        if(cell.heat) batch(passes,0,cell.heat,line.shell,cell.path,line.idle);
        for(const [i,[color,width]] of cell.layers.entries()) batch(passes,i+1,color,width,cell.path,line.idle);
      }
    }
    return changed;
  }
  return {
    update,
    get occupied() {return occupied;},
    get occupiedSections() {return occupiedSections;},
    paintBands(c) {
      c.lineCap='round';c.lineJoin='round';
      for(const pass of passes) if(pass) for(const ink of pass.values()) {
        c.strokeStyle=ink.color;c.lineWidth=ink.width;c.globalAlpha=ink.opacity;c.stroke(ink.path);
      }
      c.globalAlpha=1;
    },
    markContents(mark) {
      for(const line of visible) for(const cell of line.cells) if(cell.present) for(const s of cell.parts) {
        const r=line.shell/2;
        mark(Math.min(s.x,s.x1)-r,Math.min(s.y,s.y1)-r,Math.max(s.x,s.x1)+r,Math.max(s.y,s.y1)+r);
      }
    },
    paintFronts(c,time) {
      for(const brush of frontBrushes.values()) brush.path=null;
      for(const line of visible) for(const cell of line.cells) {
        if(!cell.present) continue;
        const e=line.edge, rate=line.reference?1:(e.travelRate?.[cell.i] || 0)*e.transit/e.cells.length;
        const speed=line.idle || e.gateClosed ? 0 : rate;
        const phase=flowPhase(e,time,speed,cell.i);
        const path=cell.brush.path??=new Path2D();
        const sinPhase=line.detailed?Math.sin(phase*2*Math.PI):0,cosPhase=line.detailed?Math.cos(phase*2*Math.PI):0;
        const spacing=line.period,offset=phase*spacing,face=spacing*(detail===0?.22:.29);
        // On wide pipes the highlight is a connected, asymmetric wave. At a
        // distance only its broad leading faces are perceptible on the band.
        for(const s of cell.parts) {
          if(line.detailed) {
            const length=s.end-s.start;
            if(!s.wave){
              const steps=Math.max(1,Math.ceil(length/(spacing/10)));
              s.wave=new Float32Array((steps+1)*2);
              for(let k=0;k<=steps;k++){
                const angle=(s.start+length*k/steps)*2*Math.PI/spacing;
                s.wave[k*2]=Math.sin(angle);s.wave[k*2+1]=Math.cos(angle);
              }
            }
            const steps=s.wave.length/2-1;
            for(let k=0;k<=steps;k++) {
              const d=length*k/steps,baseSin=s.wave[k*2],baseCos=s.wave[k*2+1];
              const sin=baseSin*cosPhase-baseCos*sinPhase,cos=baseCos*cosPhase+baseSin*sinPhase;
              const lift=line.core*sin*(.19-.09*cos);
              const x=s.x+s.ux*d-s.uy*lift,y=s.y+s.uy*d+s.ux*lift;
              if(k===0) path.moveTo(x,y);else path.lineTo(x,y);
            }
            // A shallow front spans the bore on close inspection. It travels
            // along the same physical phase as the continuous moving film.
            if(line.highlight && scale>=1.15 && detail>0){
              for(let head=Math.ceil((s.start-offset)/spacing)*spacing+offset;head<s.end;head+=spacing){
                const d=head-s.start,x=s.x+s.ux*d,y=s.y+s.uy*d;
                const rx=-s.uy*line.core*.32,ry=s.ux*line.core*.32;
                path.moveTo(x-rx-s.ux*.7,y-ry-s.uy*.7);path.lineTo(x,y);
                path.lineTo(x+rx-s.ux*.7,y+ry-s.uy*.7);
              }
            }
            continue;
          }
          let a=Math.floor((s.start-offset)/spacing)*spacing+offset;
          for(;a<s.end;a+=spacing) {
            const first=Math.max(s.start,a),last=Math.min(s.end,a+face);
            if(first>=last) continue;
            path.moveTo(s.x+s.ux*(first-s.start),s.y+s.uy*(first-s.start));
            path.lineTo(s.x+s.ux*(last-s.start),s.y+s.uy*(last-s.start));
          }
        }
      }
      for(const brush of frontBrushes.values()) if(brush.path) {
        c.lineCap=brush.cap;c.lineWidth=brush.width;c.strokeStyle=brush.color;c.globalAlpha=brush.opacity;c.stroke(brush.path);
      }
      c.globalAlpha=1;
    }
  };
}

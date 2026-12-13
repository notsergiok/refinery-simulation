import { optimizedCenterlines } from './optimized-routing.mjs';
import {referenceCenterlines} from './reference-layout.mjs';

// Orthogonal tracks are reserved once per topology. Adjacent runs have a full
// casing of clearance. Crossings get a jump on the later (upper) pipe.
const PITCH=12;
const portNode=n=>n.equipmentType==='inlet' || n.equipmentType==='outlet';
const last=a=>a[a.length-1];
const horizontal=(p,q)=>Math.abs(p[1]-q[1])<1e-8;

function contacts(world, nodes) {
  const sides=new Map(), ends=new Map();
  function add(edge,node,other,side) {
    const key=node.id+'|'+side;
    if(!sides.has(key)) sides.set(key,[]);
    const terminal={edge,node,other,side};
    sides.get(key).push(terminal);
    return terminal;
  }
  for(const edge of world.edges) {
    const a=nodes.get(edge.from), b=nodes.get(edge.to);
    if(!a || !b) continue;
    const dx=b.x-a.x, stacked=Math.abs(dx)<92;
    const aSide=stacked ? 1 : Math.sign(dx);
    ends.set(edge.id,[add(edge,a,b,aSide),add(edge,b,a,stacked?1:-aSide)]);
  }
  for(const terminals of sides.values()) {
    // Sort fans in the order of the destinations, including pipes returning
    // through the same side of an apparatus.
    terminals.sort((a,b)=>a.other.y-b.other.y || a.other.x-b.other.x || a.edge.id.localeCompare(b.edge.id));
    const port=portNode(terminals[0].node);
    const spacing=Math.min(port?6:11,(port?16:44)/Math.max(1,terminals.length-1));
    terminals.forEach((t,index)=>{
      const offset=(index-(terminals.length-1)/2)*spacing;
      const elevation=port ? -6 : t.node.equipmentType==='rackSolid' ? -21 : -25;
      // The short lead begins inside the shell and fans out to a separate
      // socket. Tall and low vessels both meet their pipes when cut open.
      t.anchor=[t.node.x+t.side*(port?8:7),t.node.y+elevation+offset*.38+2.7];
      t.start=[t.node.x+t.side*(port?27:55),t.node.y+elevation+offset];
    });
  }
  return ends;
}

function simplify(points) {
  const out=[];
  for(const p of points) {
    if(out.length && last(out)[0]===p[0] && last(out)[1]===p[1]) continue;
    if(out.length>=2) {
      const a=out[out.length-2], b=last(out);
      if((a[0]===b[0] && b[0]===p[0]) || (a[1]===b[1] && b[1]===p[1])) out.pop();
    }
    out.push(p);
  }
  return out;
}

function segment(p,q) {
  const axis=horizontal(p,q)?0:1, level=p[1-axis];
  return {axis,level,min:Math.min(p[axis],q[axis]),max:Math.max(p[axis],q[axis])};
}

// Bucket by ordinate to check near-parallel spans in the local corridor.
function trackIndex() {
  const bins=[new Map(),new Map()];
  function bin(level) {return Math.floor(level/PITCH);}
  return {
    add(s) {
      const map=bins[s.axis],key=bin(s.level);
      if(!map.has(key)) map.set(key,[]);
      map.get(key).push(s);
    },
    overlap(s,extra=0) {
      let overlap=0;
      const map=bins[s.axis],key=bin(s.level);
      for(let k=key-1;k<=key+1;k++) {
        const bucket=map.get(k);
        if(!bucket) continue;
        for(const v of bucket) {
          if(Math.abs(s.level-v.level)>=PITCH-.01) continue;
          overlap+=Math.max(0,Math.min(s.max+extra,v.max)-Math.max(s.min-extra,v.min));
        }
      }
      return overlap;
    }
  };
}

function obstacles(world,a,b) {
  const boxes=[];
  const xmin=Math.min(a.x,b.x)-160,xmax=Math.max(a.x,b.x)+160;
  const ymin=Math.min(a.y,b.y)-160,ymax=Math.max(a.y,b.y)+160;
  function box(left,top,right,bottom) {
    if(left<xmax && right>xmin && top<ymax && bottom>ymin) boxes.push([left,top,right,bottom]);
  }
  if(a.groupId!==b.groupId) for(const g of world.groups||[]) {
    if(g.id!==a.groupId && g.id!==b.groupId) box(g.x-g.width/2-5,g.y-g.height/2-6,g.x+g.width/2+5,g.y+g.height/2+6);
  }
  for(const n of world.nodes) {
    if(n===a || n===b || (n.groupId!==a.groupId && n.groupId!==b.groupId)) continue;
    const port=portNode(n);
    box(n.x-(port?16:46),n.y-(port?19:76),n.x+(port?16:46),n.y+(port?15:19));
  }
  return boxes;
}

function obstructed(s,boxes) {
  let total=0;
  for(const b of boxes) {
    if(s.level>b[1-s.axis] && s.level<b[3-s.axis]) {
      total+=Math.max(0,Math.min(s.max,b[2+s.axis])-Math.max(s.min,b[s.axis]));
    }
  }
  return total;
}

function guide(start,finish,boxes,tracks,stacked) {
  const [x0,y0]=start,[x1,y1]=finish;
  let best=null,score=Infinity;
  function consider(points) {
    const corners=simplify(points);
    if(corners.length<2) return;
    let cost=corners.length*7;
    for(let i=1;i<corners.length;i++) {
      const s=segment(corners[i-1],corners[i]);
      cost+=s.max-s.min+obstructed(s,boxes)*100+tracks.overlap(s)*7;
      if(cost>=score) return;
    }
    score=cost;best=corners;
  }
  const xs=new Set([stacked?Math.max(x0,x1)+20:(x0+x1)/2]);
  const ys=new Set([(y0+y1)/2]);
  if(!stacked && y0===y1) consider([start,finish]);
  for(const x of xs) consider([start,[x,y0],[x,y1],finish]);
  if(score<=Math.abs(x1-x0)+Math.abs(y1-y0)+28) return best;
  for(const b of boxes) {
    xs.add(b[0]-PITCH);xs.add(b[2]+PITCH);
    ys.add(b[1]-PITCH);ys.add(b[3]+PITCH);
  }
  for(const x of xs) consider([start,[x,y0],[x,y1],finish]);
  for(const y of ys) consider([start,[x0,y],[x1,y],finish]);
  // Opposite sides of an obstructing unit can be joined through a service
  // aisle. This also handles long external lines that pass an entire plot.
  if(score>Math.abs(x1-x0)+Math.abs(y1-y0)+150) {
    const ax=x0+(stacked?1:Math.sign(x1-x0))*18;
    const bx=x1+(stacked?1:Math.sign(x0-x1))*18;
    for(const y of ys) consider([start,[ax,y0],[ax,y],[bx,y],[bx,y1],finish]);
  }
  return best || [start,finish];
}

function reserve(points,tracks,boxes) {
  const spans=[];
  for(let i=1;i<points.length;i++) spans.push(segment(points[i-1],points[i]));
  const desired=spans.map(s=>s.level);

  function coordinates() {
    const p0=points[0].slice(),pn=last(points).slice();
    p0[1-spans[0].axis]=spans[0].level;
    pn[1-last(spans).axis]=last(spans).level;
    const result=[p0];
    for(let i=1;i<spans.length;i++) {
      const a=spans[i-1],b=spans[i];
      result.push(a.axis===0?[b.level,a.level]:[a.level,b.level]);
    }
    result.push(pn);
    return result;
  }

  // Moving a vertical run lengthens adjacent horizontal runs (and vice
  // versa). Recheck the actual extents after each pass. In a congested
  // corridor reserve a track over its entire axis to settle the last clash.
  for(let pass=0; ;pass++) {
    let moved=false;
    const actual=coordinates();
    for(let i=0;i<spans.length;i++) {
      const s=spans[i],a=actual[i],b=actual[i+1];
      s.min=Math.min(a[s.axis],b[s.axis]);s.max=Math.max(a[s.axis],b[s.axis]);
      if(!tracks.overlap(s,pass===0?36:0)) continue;
      const probe={...s};
      if(pass>=3) {probe.min=-Infinity;probe.max=Infinity;}
      let nearest=null;
      for(let d=0;nearest===null;d++) {
        for(const sign of [-1,1]) {
          probe.level=desired[i]+sign*PITCH*d;
          if(tracks.overlap(probe,pass<3?24:0)) continue;
          if(nearest===null) nearest=probe.level;
          if(!obstructed({...s,level:probe.level},boxes)) {nearest=probe.level;break;}
        }
      }
      s.level=nearest;moved=true;
    }
    if(!moved) return simplify(actual);
  }
}

function jumpCrossings(points,previous) {
  const result=[points[0]], bridges=[];
  for(let i=1;i<points.length;i++) {
    const a=points[i-1], b=points[i];
    if(a[0]!==b[0] && a[1]!==b[1]) {result.push(b);continue;}
    const s=segment(a,b), sign=Math.sign(b[s.axis]-a[s.axis]), cuts=[];
    for(const other of previous[1-s.axis]) {
      const at=other.level;
      if(at>s.min+6 && at<s.max-6 && s.level>other.min+5 && s.level<other.max-5) cuts.push(at);
    }
    cuts.sort((x,y)=>(x-y)*sign);
    let lastAt=-Infinity;
    for(const at of cuts) {
      if(Math.abs(at-lastAt)<11) continue;
      const base=s.axis===0?[at,s.level]:[s.level,at];
      bridges.push(base);lastAt=at;
      for(const [along,across] of [[-5,0],[-3,3],[0,4],[3,3],[5,0]]) {
        const p=base.slice();
        p[s.axis]+=along*sign;p[1-s.axis]+=across*(s.axis===0?-1:1);
        result.push(p);
      }
    }
    result.push(b);
  }
  return {points:result,bridges};
}

function geometry(points,bridges) {
  let length=0,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  const spans=[];
  for(let i=0;i<points.length;i++) {
    const [x,y]=points[i];
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);
    minY=Math.min(minY,y);maxY=Math.max(maxY,y);
    if(!i) continue;
    const [px,py]=points[i-1],len=Math.hypot(x-px,y-py);
    if(!len) continue;
    length+=len;
    spans.push({x:px,y:py,ux:(x-px)/len,uy:(y-py)/len,length:len,end:length});
  }
  return {points,spans,bridges,length,minX,minY,maxX,maxY};
}

function routeGeometry(corners,earlier,tracks){
  const jumps=jumpCrossings(corners,earlier);
  for(let i=1;i<corners.length;i++) {
    const a=corners[i-1],b=corners[i];
    if(a[0]!==b[0] && a[1]!==b[1]) continue;
    const s=segment(a,b);
    tracks?.add(s);earlier[s.axis].push(s);
  }
  return {...geometry(jumps.points,jumps.bridges),centerline:corners};
}

// Preserve all sockets and lanes from the full drawing. Rebuild only the
// crossings so a hidden pipe leaves neither a hump nor a gap in a ribbon.
export function visiblePipeRoutes(routes,hidden){
  const visible=new Map(),earlier=[[],[]];
  for(const [id,r] of routes)if(!hidden.has(id))
    visible.set(id,routeGeometry(r.centerline,earlier));
  return visible;
}

export function layoutPipes(world,{mode=world.layoutRouting}={}) {
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const optimized=mode==='optimized'?optimizedCenterlines(world,nodes):
    mode===world.layoutRouting?referenceCenterlines(world):null;
  const ports=contacts(world,nodes), tracks=trackIndex(), earlier=[[],[]], routes=new Map();
  for(const e of world.edges) {
    const pair=ports.get(e.id);
    if(!pair) continue;
    let centerline=optimized?.get(e.id);
    if(!centerline) {
      const [source,target]=pair, boxes=obstacles(world,source.node,target.node);
      const stacked=source.side===target.side;
      const guides=guide(source.start,target.start,boxes,tracks,stacked);
      centerline=[source.anchor,...reserve(guides,tracks,boxes),target.anchor];
    }
    routes.set(e.id,routeGeometry(simplify(centerline),earlier,tracks));
  }
  return routes;
}

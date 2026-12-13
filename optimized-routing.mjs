import { apparatusBounds } from './layout-quality.mjs';

// A track is one outer pipe casing plus working clearance. The graph retains
// this resolution around equipment; a kilometre of empty space is one link.
const TILE=32;
const STEPS=[[1,0],[-1,0],[0,1],[0,-1]];
const axisOf=side=>side<2?0:1;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const port=n=>n.equipmentType==='inlet' || n.equipmentType==='outlet';

function makeSockets(world,nodes,bodies,pitch) {
  const snap=v=>Math.round(v/pitch)*pitch;
  const outside=(v,sign)=>pitch*(sign>0?Math.ceil(v/pitch):Math.floor(v/pitch));
  const sockets=new Map(),fans=new Map();
  for(const n of world.nodes) fans.set(n.id,[[],[],[],[]]);
  function socket(node,other,edge) {
    const fan=fans.get(node.id),box=bodies.get(node.id);
    const dx=other.x-node.x,dy=other.y-node.y,d=Math.max(1,Math.hypot(dx,dy));
    let side=0,best=Infinity;
    for(let i=0;i<4;i++) {
      const [vx,vy]=STEPS[i],axis=axisOf(i),isPort=port(node);
      const count=fan[i].length,capacity=isPort?2:axis===0?6:5;
      const score=80*(1-(vx*dx+vy*dy)/d)+count*5+Math.max(0,count-capacity+1)*95;
      if(score<best) {best=score;side=i;}
    }
    const s={node,other,edge,side,box};fan[side].push(s);return s;
  }
  for(const edge of world.edges) {
    const a=nodes.get(edge.from),b=nodes.get(edge.to);
    if(a && b) sockets.set(edge.id,[socket(a,b,edge),socket(b,a,edge)]);
  }
  const claimed=new Map();
  for(const fan of fans.values()) for(const group of fan) {
    if(!group.length) continue;
    const {node,side,box}=group[0],axis=axisOf(side),sign=STEPS[side][axis];
    const small=port(node),elevation=node.y-(small?6:25),cx=node.x;
    group.sort((a,b)=>(axis===0?a.other.y-b.other.y:a.other.x-b.other.x) || String(a.edge.id).localeCompare(String(b.edge.id)));
    const center=axis===0?elevation:cx;
    const first=snap(center-(group.length-1)*pitch/2);
    group.forEach((s,i)=>{
      const slot=first+i*pitch,offset=slot-center;
      let radial=outside((axis===0?(sign>0?box.right:box.left):(sign>0?box.bottom:box.top))+sign*4,sign);
      const xy=(r,t)=>axis===0?[r,t]:[t,r];
      let gate=xy(radial,slot);
      while(claimed.has(gate.join(',')) && claimed.get(gate.join(','))!==s.edge.id) {
        radial+=sign*pitch;gate=xy(radial,slot);
      }
      claimed.set(gate.join(','),s.edge.id);
      const origin=axis===0?cx:elevation;
      // Each tap has its own short orthogonal fan inside the vessel. Only the
      // last straight section leaves the shell, exactly on its reserved track.
      const halfTap=small?5:axis===0?17:/column|stripper|splitter|absorber/.test(node.equipmentType || '')?9:19;
      if(Math.abs(offset)<=halfTap) s.lead=[xy(origin+sign*(small?2:6),slot),gate];
      else {
        const inner=center+clamp(offset,-halfTap,halfTap),elbow=origin+sign*((small?6:13)+i*.8);
        s.lead=[xy(origin+sign*(small?2:6),inner),xy(elbow,inner),xy(elbow,slot),gate];
      }
      s.gate=gate;
    });
  }
  return sockets;
}

function lowerBound(a,v) {
  let l=0,r=a.length;
  while(l<r) {const m=(l+r)>>>1;if(a[m]<v) l=m+1;else r=m;}
  return l;
}

function terrain(world,sockets,bodies,pitch) {
  const coordinates=[new Set(),new Set()],boxes=[],plots=[],zoneIds=new Map();
  function addRange(axis,lo,hi) {
    const c=coordinates[axis];
    for(let i=Math.floor(lo/pitch)-3;i<=Math.ceil(hi/pitch)+3;i++) c.add(i*pitch);
  }
  for(const b of bodies.values()) {
    addRange(0,b.left,b.right);addRange(1,b.top,b.bottom);
    boxes.push({left:b.left-3,right:b.right+3,top:b.top-3,bottom:b.bottom+3});
  }
  for(const pair of sockets.values()) for(const s of pair) {
    addRange(0,s.gate[0],s.gate[0]);addRange(1,s.gate[1],s.gate[1]);
  }
  for(const g of world.groups || []) {
    const left=g.x-g.width/2,right=g.x+g.width/2,top=g.y-g.height/2,bottom=g.y+g.height/2;
    addRange(0,left,left);addRange(0,right,right);addRange(1,top,top);addRange(1,bottom,bottom);
    zoneIds.set(g.id,plots.length+1);plots.push({left,right,top,bottom,zone:plots.length+1});
  }
  const [xs,ys]=coordinates.map(values=>{
    const a=[...values].sort((a,b)=>a-b);
    const n=Math.min(19,3+Math.ceil(Math.sqrt(sockets.size)));
    const left=a[0]??0,right=a[a.length-1]??0;
    for(let i=1;i<=n;i++) {a.unshift(left-i*pitch);a.push(right+i*pitch);}
    return a;
  });
  const width=xs.length,height=ys.length,tiles=new Map(),cols=Math.ceil(width/TILE);
  function indexed(b) {return {x0:lowerBound(xs,b.left),x1:lowerBound(xs,b.right+1e-6)-1,
    y0:lowerBound(ys,b.top),y1:lowerBound(ys,b.bottom+1e-6)-1,zone:b.zone};}
  const solids=boxes.map(indexed),areas=plots.map(indexed);
  function buildTile(tx,ty,w=TILE,h=TILE) {
    const size=w*h,blocked=new Uint8Array(size),zones=new Uint32Array(size);
    function raster(b,array,value) {
      const x0=Math.max(b.x0,tx),y0=Math.max(b.y0,ty),x1=Math.min(b.x1,tx+w-1),y1=Math.min(b.y1,ty+h-1);
      if(x0>x1) return;
      for(let y=y0;y<=y1;y++) {const p=(y-ty)*w-tx;array.fill(value,p+x0,p+x1+1);}
    }
    for(const b of solids) raster(b,blocked,1);
    for(const b of areas) raster(b,zones,b.zone);
    return {blocked,zones,traffic:new Uint8Array(size),taps:new Uint8Array(size),owner:new Uint32Array(size),
      stamp:new Uint32Array(2*size),cost:new Float64Array(2*size),parent:new Float64Array(2*size)};
  }
  function sparseTile(x,y) {
    const tx=Math.floor(x/TILE),ty=Math.floor(y/TILE),key=ty*cols+tx;
    let t=tiles.get(key);
    if(!t) {t=buildTile(tx*TILE,ty*TILE);tiles.set(key,t);}
    return t;
  }
  // An ordinary plant fits a contiguous slab. Widely separated groups allocate
  // only the 32×32 blocks reached by a search, independent of world distances.
  const dense=width*height<=420000 ? buildTile(0,0,width,height) : null;
  const tile=dense ? ()=>dense : sparseTile;
  const cell=dense ? (x,y)=>y*width+x : (x,y)=>(y%TILE)*TILE+x%TILE;
  for(const [index,edge] of world.edges.entries()) for(const s of sockets.get(edge.id) || []) {
    const x=lowerBound(xs,s.gate[0]),y=lowerBound(ys,s.gate[1]);
    s.x=x;s.y=y;tile(x,y).owner[cell(x,y)]=index+1;
    // Reserve the fixed fan, including the fraction of a track between the
    // shell and its gate. Other pipes can cross but cannot run along it.
    const inward=s.side^1,axis=axisOf(inward),sign=STEPS[inward][axis];
    const end=s.lead[s.lead.length-2][axis],coords=axis===0?xs:ys;
    let ix=x,iy=y;
    while((end-coords[axis===0?ix:iy])*sign>0) {
      const nx=ix+STEPS[inward][0],ny=iy+STEPS[inward][1];
      tile(ix,iy).taps[cell(ix,iy)]|=1<<inward;
      tile(nx,ny).taps[cell(nx,ny)]|=1<<(inward^1);
      ix=nx;iy=ny;
    }
  }
  return {xs,ys,width,height,tile,cell,zoneIds,large:world.edges.length>250};
}

// Binary heap of (estimated cost, state). The second key biases equal-cost
// routes towards their target, keeping open service corridors cheap to search.
class Frontier {
  scores=[];states=[];
  push(state,score) {
    let i=this.states.length;
    while(i>0) {
      const parent=(i-1)>>1;
      if(this.scores[parent]<=score) break;
      this.states[i]=this.states[parent];this.scores[i]=this.scores[parent];i=parent;
    }
    this.states[i]=state;this.scores[i]=score;
  }
  pop() {
    const state=this.states[0],tail=this.states.pop(),score=this.scores.pop();
    const n=this.states.length;
    if(n) {
      let i=0;
      while(i*2+1<n) {
        let c=i*2+1;if(c+1<n && this.scores[c+1]<this.scores[c]) c++;
        if(this.scores[c]>=score) break;
        this.states[i]=this.states[c];this.scores[i]=this.scores[c];i=c;
      }
      this.states[i]=tail;this.scores[i]=score;
    }
    return state;
  }
}

function findPath(grid,from,to,owner,stamp,relax) {
  const {xs,ys,width,height,cell,tile,zoneIds}=grid;
  const start=from.y*width+from.x,goal=to.y*width+to.x;
  const az=zoneIds.get(from.node.groupId),bz=zoneIds.get(to.node.groupId);
  const large=grid.large;
  const estimate=(x,y)=>(large?1.75:1.24)*(Math.abs(xs[x]-xs[to.x])+Math.abs(ys[y]-ys[to.y]));
  const open=new Frontier(),axis=axisOf(from.side),at=tile(from.x,from.y),slot=cell(from.x,from.y)*2+axis;
  at.stamp[slot]=stamp;at.cost[slot]=0;at.parent[slot]=-1;open.push(start*2+axis,0);
  let expansions=0;
  while(open.states.length && expansions++<(relax?85000:42000)) {
    const state=open.pop(),p=Math.floor(state/2),x=p%width,y=Math.floor(p/width),arrival=state%2;
    const t=tile(x,y),ci=cell(x,y),si=ci*2+arrival,g=t.cost[si];
    if(g<0) continue;
    t.cost[si]=-g-1;
    if(p===goal) {
      const path=[];
      let n=state;
      while(n!==-1) {
        const pos=Math.floor(n/2),ix=pos%width,iy=Math.floor(pos/width);
        path.push([ix,iy]);n=tile(ix,iy).parent[cell(ix,iy)*2+n%2];
      }
      return path.reverse();
    }
    for(let dir=0;dir<4;dir++) {
      const nextAxis=axisOf(dir),nx=x+STEPS[dir][0],ny=y+STEPS[dir][1];
      if(nx<0 || nx>=width || ny<0 || ny>=height) continue;
      const nt=tile(nx,ny),nc=cell(nx,ny),np=ny*width+nx;
      const traffic=t.traffic[ci],ahead=nt.traffic[nc],link=(traffic&(1<<dir))!==0;
      if(t.taps[ci]&(1<<dir)) continue;
      if((link && relax<3) || (nt.blocked[nc] && np!==goal && relax<2)) continue;
      if(nt.owner[nc] && nt.owner[nc]!==owner && relax<1) continue;
      const goesAcross=nextAxis===0?12:3;
      if(!relax && ((traffic && (traffic!==goesAcross || arrival!==nextAxis)) ||
          (ahead && ahead!==goesAcross))) continue;
      const length=nextAxis===0?Math.abs(xs[x]-xs[nx]):Math.abs(ys[y]-ys[ny]);
      const zone=nt.zones[nc],foreign=zone && zone!==az && zone!==bz;
      const cost=g+length*(1+(foreign?(large?2:7):0)+(nt.blocked[nc] && np!==goal?180:0)+(link?90:0))+
        (arrival===nextAxis?0:25)+(ahead?(large?68:170):0)+(nt.owner[nc] && nt.owner[nc]!==owner?100:0);
      const ns=nc*2+nextAxis;
      if(nt.stamp[ns]===stamp && nt.cost[ns]<=cost) continue;
      nt.stamp[ns]=stamp;nt.cost[ns]=cost;nt.parent[ns]=state;
      open.push(np*2+nextAxis,cost+estimate(nx,ny));
    }
  }
  return null;
}

export function optimizedCenterlines(world,nodes) {
  const bodies=new Map(world.nodes.map(n=>[n.id,apparatusBounds(n)]));
  // Crowded retrofits use the casing width as their pitch. Normal diagrams
  // keep an additional four-unit gap between neighbouring pipe casings.
  // A large multi-train site needs wider corridors. Bias the search
  // towards the receiving flange to bound long cross-site detours.
  const pitch=world.edges.length>world.nodes.length*2 ? 8 : world.edges.length>250 ? 14 : 12;
  const sockets=makeSockets(world,nodes,bodies,pitch),grid=terrain(world,sockets,bodies,pitch),result=new Map();
  const order=[];
  for(const [i,e] of world.edges.entries()) {
    const pair=sockets.get(e.id);
    if(!pair) continue;
    const [a,b]=pair;
    order.push({i,e,a,b,external:a.node.groupId!==b.node.groupId?1:0,
      length:Math.abs(a.gate[0]-b.gate[0])+Math.abs(a.gate[1]-b.gate[1])});
  }
  // Short local runs leave more free tracks through the tightest corridors.
  order.sort((a,b)=>a.external-b.external || a.length-b.length || a.i-b.i);
  let stamp=0;
  for(const {i,e,a,b} of order) {
    let cells=null;
    for(let relax=0;relax<4 && !cells;relax++) cells=findPath(grid,a,b,i+1,++stamp,relax);
    if(!cells) continue;
    for(let j=1;j<cells.length;j++) {
      const [x,y]=cells[j-1],[nx,ny]=cells[j];
      const dir=nx>x?0:nx<x?1:ny>y?2:3;
      grid.tile(x,y).traffic[grid.cell(x,y)]|=1<<dir;
      grid.tile(nx,ny).traffic[grid.cell(nx,ny)]|=1<<(dir^1);
    }
    result.set(e.id,[...a.lead,...cells.map(([x,y])=>[grid.xs[x],grid.ys[y]]),...b.lead.slice().reverse()]);
  }
  return result;
}

// Recursive, directed layout in model coordinates. A vertex at the outer level
// is either a whole installation or one ungrouped apparatus. Its size includes
// everything laid out at the inner level, so the two levels cannot collide.
const idOrder = new Intl.Collator('en', {numeric:true});
function byId(a,b) {
  const x=String(a.id), y=String(b.id);
  return idOrder.compare(x,y) || (x<y?-1:x>y?1:0);
}
const sum = list => list.reduce((total,x) => total+x,0);
const first = set => set.values().next().value;

const apparatusSpacing = {along:34, across:24, aspect:1.75};
const blockSpacing = {along:125, across:92, aspect:1.9};

function vertex(id,width,height) {
  return {id,width,height,incoming:new Map(),outgoing:new Map()};
}
function join(a,b) {
  if(!a || !b || a===b) return;
  // Parallel streams share the same directional preference. Their combined
  // weight still gives a multi-line corridor priority over a single pipe.
  const weight=Math.min(4,(a.outgoing.get(b)||0)+1);
  a.outgoing.set(b,weight);
  b.incoming.set(a,weight);
}

// Remove sources from the left and sinks from the right. When only cycles
// remain, break one at the vertex with the largest excess of outgoing flow
// links. Buckets avoid rescanning an entire cyclic network at each removal.
function flowOrder(vertices) {
  const sources=new Set(), sinks=new Set(), buckets=new Map(), states=new Map();
  let largest=-Infinity;
  function enqueue(v,state) {
    const score=state.out-state.in;
    if(!buckets.has(score)) buckets.set(score,new Set());
    buckets.get(score).add(v);
    largest=Math.max(largest,score);
    if(!state.in) sources.add(v);
    if(!state.out) sinks.add(v);
  }
  function dequeue(v,state) {
    buckets.get(state.out-state.in).delete(v);
    sources.delete(v);
    sinks.delete(v);
  }
  function decrease(v,direction,weight) {
    const state=states.get(v);
    if(!state) return;
    dequeue(v,state);
    state[direction]-=weight;
    enqueue(v,state);
  }
  for(const v of vertices) {
    const state={in:sum([...v.incoming.values()]),out:sum([...v.outgoing.values()])};
    states.set(v,state);enqueue(v,state);
  }
  const left=[],right=[];
  while(states.size) {
    let v;
    if(sources.size) {
      v=first(sources);left.push(v);
    } else if(sinks.size) {
      v=first(sinks);right.push(v);
    } else {
      while(!buckets.get(largest)?.size) largest--;
      v=first(buckets.get(largest));left.push(v);
    }
    dequeue(v,states.get(v));states.delete(v);
    for(const [w,weight] of v.outgoing) decrease(w,'in',weight);
    for(const [w,weight] of v.incoming) decrease(w,'out',weight);
  }
  return left.concat(right.reverse());
}

// Distinguish the primary feed path from recycle and utility loops. A line
// returning coker naphtha to an upstream tank, for example, should not put the
// coker before the crude intake. This pass uses connectivity and actual port
// roles, not names of process units or IDs from the starter scenario.
function feedOrder(order) {
  const starts=order.filter(v=>v.supply && !v.incoming.size);
  if(!starts.length) return order;
  const distance=new Map(starts.map(v=>[v,0]));
  const queue=starts.slice();
  for(let i=0;i<queue.length;i++) {
    const v=queue[i];
    for(const next of v.outgoing.keys()) if(!distance.has(next)) {
      distance.set(next,distance.get(v)+1);queue.push(next);
    }
  }
  function getPriority(v) {
    if(v.supply) return 0;
    if(v.sale) return order.length+3;
    if(v.outgoing.size && [...v.outgoing.keys()].every(next=>next.sale)) return order.length+2;
    return distance.get(v) ?? order.length+1;
  }
  const priority=new Map(order.map(v=>[v,getPriority(v)]));
  return order.sort((a,b)=>priority.get(a)-priority.get(b));
}

function layers(vertices,options) {
  const order=flowOrder(vertices);
  if(options.feedFirst) feedOrder(order);
  const position=new Map(order.map((v,i)=>[v,i]));
  const rank=new Map(), rows=[];
  for(const v of order) {
    let r=0;
    for(const prev of v.incoming.keys()) {
      if(position.get(prev)<position.get(v)) r=Math.max(r,rank.get(prev)+1);
    }
    rank.set(v,r);
    (rows[r]??=[]).push(v);
  }
  const ordinal=new Map();
  function index(row) {row.forEach((v,i)=>ordinal.set(v,(i+.5)/row.length));}
  for(const row of rows) {
    row.sort(options.reversePeers?(a,b)=>byId(b,a):byId);
    index(row);
  }
  // Alternate sweep direction. A vertex with several predecessors lies near
  // their weighted middle; related parallel trains keep a consistent order.
  for(let pass=0;pass<4;pass++) {
    const forward=pass%2===0;
    for(let i=0;i<rows.length;i++) {
      const r=forward?i:rows.length-1-i, row=rows[r];
      const keys=new Map();
      for(const v of row) {
        let n=0,value=0;
        for(const [w,weight] of (forward?v.incoming:v.outgoing)) {
          if(forward?rank.get(w)>=r:rank.get(w)<=r) continue;
          n+=weight;value+=weight*ordinal.get(w);
        }
        keys.set(v,n?value/n:ordinal.get(v));
      }
      row.sort((a,b)=>keys.get(a)-keys.get(b));
      index(row);
    }
  }
  return rows;
}

// Balance long chains by folding columns into bands. The alternative unfolded
// arrangement remains available to the route scorer. A very large parallel
// layer is split into lanes so it cannot make a thousand-row tower.
function arrange(vertices,spacing,options) {
  if(!vertices.length) return {width:0,height:0,points:new Map()};
  const vertical=options.vertical;
  const length=v=>vertical?v.height:v.width;
  const depth=v=>vertical?v.width:v.height;
  const rows=layers(vertices,options);
  const expectedArea=sum(vertices.map(v=>(length(v)+spacing.along)*(depth(v)+spacing.across)));
  const aspect=vertical?1/spacing.aspect:spacing.aspect;
  const heightLimit=Math.sqrt(expectedArea/aspect)*options.laneLimit;
  const columns=[];
  for(const row of rows) {
    let column=null;
    for(const v of row) {
      const d=depth(v);
      if(!column || column.height+spacing.across+d>heightLimit) {
        column={members:[],height:0,width:0};columns.push(column);
      }
      if(column.members.length) column.height+=spacing.across;
      column.members.push(v);
      column.height+=d;
      column.width=Math.max(column.width,length(v));
    }
  }
  const naturalWidth=sum(columns.map(c=>c.width))+spacing.along*(columns.length-1);
  const widest=columns.reduce((m,c)=>Math.max(m,c.width),0);
  const targetSpan=Math.sqrt(expectedArea*aspect)*(options.fold?1.3:3.3);
  const bandLimit=Math.min(naturalWidth,Math.max(widest,targetSpan));
  const bands=[];
  let band;
  for(const col of columns) {
    if(!band || band.width+spacing.along+col.width>bandLimit+1e-6) {
      band={columns:[],width:0,height:0};bands.push(band);
    }
    if(band.columns.length) band.width+=spacing.along;
    band.columns.push(col);
    band.width+=col.width;
    band.height=Math.max(band.height,col.height);
  }
  const width=bands.reduce((m,b)=>Math.max(m,b.width),0);
  const points=new Map();
  let y=0;
  bands.forEach((b,bandIndex)=>{
    // On a turn the last column of one band meets the first of the next.
    const reverse=bandIndex%2===1;
    let x=reverse?width-b.width:0;
    for(const col of reverse?b.columns.slice().reverse():b.columns) {
      let top=y+(b.height-col.height)/2;
      for(const v of col.members) {
        const u=x+col.width/2, z=top+depth(v)/2;
        points.set(v,vertical?{x:z,y:u}:{x:u,y:z});
        top+=depth(v)+spacing.across;
      }
      x+=col.width+spacing.along;
    }
    y+=b.height+spacing.across;
  });
  const height=y-spacing.across;
  return {width:vertical?height:width,height:vertical?width:height,points};
}

function components(vertices) {
  const remaining=new Set(vertices), sets=[];
  for(const v of vertices) {
    if(!remaining.delete(v)) continue;
    const queue=[v];
    for(let i=0;i<queue.length;i++) {
      const next=w=>{if(remaining.delete(w))queue.push(w);};
      for(const w of queue[i].outgoing.keys()) next(w);
      for(const w of queue[i].incoming.keys()) next(w);
    }
    sets.push(queue.sort(byId));
  }
  return sets;
}

// Place disconnected networks on separate shelves, largest first. The area
// target uses their real bounds, retaining space for secondary service lots.
function pack(networks,spacing) {
  networks.sort((a,b)=>b.height-a.height || b.width-a.width);
  const widest=networks.reduce((m,b)=>Math.max(m,b.width),0);
  const maxWidth=Math.max(widest,Math.sqrt(sum(networks.map(b=>(b.width+spacing.along)*(b.height+spacing.across)))*spacing.aspect));
  let x=0,y=0,rowHeight=0,width=0;
  const points=new Map();
  for(const net of networks) {
    if(x && x+net.width>maxWidth) {x=0;y+=rowHeight+spacing.across;rowHeight=0;}
    for(const [v,p] of net.points) points.set(v,{x:x+p.x,y:y+p.y});
    width=Math.max(width,x+net.width);
    rowHeight=Math.max(rowHeight,net.height);
    x+=net.width+spacing.along;
  }
  return {width,height:y+rowHeight,points};
}

function graphOf(world) {
  const groups=new Map(), nodes=new Map(), outer=[];
  for(const g of (world.groups??[]).slice().sort(byId)) {
    const v=vertex(g.id,0,0);v.members=[];
    groups.set(g.id,v);outer.push(v);
  }
  for(const n of world.nodes.slice().sort(byId)) {
    const port=n.equipmentType==='inlet'||n.equipmentType==='outlet';
    // Labels are capped at 137 world units at normal detail. The tallest
    // apparatus reaches 95 units above its anchor, and its caption extends down.
    const v=vertex(n.id,144,port?100:160);
    v.anchor=port?-24:15;
    v.group=groups.get(n.groupId);
    nodes.set(n.id,v);
    if(n.process==='source') (v.group??v).supply=true;
    if(n.process==='sale') (v.group??v).sale=true;
    if(v.group) v.group.members.push(v);
    else outer.push(v);
  }
  for(const e of world.edges.slice().sort(byId)) {
    const from=nodes.get(e.from),to=nodes.get(e.to);
    if(!from||!to)continue;
    if(from.group && from.group===to.group) join(from,to);
    else join(from.group??from,to.group??to);
  }
  return {groups,nodes,outer};
}

function candidate(graph,options) {
  const local=new Map();
  for(const group of graph.groups.values()) {
    const plan=arrange(group.members,apparatusSpacing,options.inner);
    // Equipment stays below the dedicated title strip.
    group.width=Math.max(210,plan.width+64);
    group.height=Math.max(142,plan.height+77);
    for(const [v,p] of plan.points) {
      local.set(v,{x:p.x-plan.width/2,y:p.y-plan.height/2+12});
    }
  }
  const pieces=components(graph.outer).map(set=>arrange(set,blockSpacing,options.outer));
  const field=pack(pieces,blockSpacing);
  function center(v){
    const p=field.points.get(v);
    return {x:p.x-field.width/2,y:p.y-field.height/2};
  }
  const groups=[...graph.groups.values()].map(g=>({id:g.id,...center(g),width:g.width,height:g.height}));
  const nodes=[...graph.nodes.values()].map(v=>{
    const base=center(v.group??v),offset=local.get(v);
    return {id:v.id,x:base.x+(offset?.x??0),y:base.y+(offset?.y??0)+v.anchor};
  });
  return {groups,nodes};
}

// A second pass sees actual pipe endpoints on both sides of each group boundary.
// Rank sweeps alone cannot tell which park lane supplies which rail rack.
export function refineLayout(world, original, relocate) {
  const groups=original.groups.map(g=>({...g})), nodes=original.nodes.map(n=>({...n}));
  const points=new Map(nodes.map(n=>[n.id,n]));
  const sites=new Map(), slots=new Map(), adjacency=new Map(), neighbors=new Map();
  const frames=[], groupTypes=new Map((world.groups??[]).map(g=>[g.id,g.type]));
  for(const g of groups) {
    const site={box:g,members:[],type:groupTypes.get(g.id),lanes:[]};
    sites.set(g.id,site);frames.push(site);neighbors.set(site,new Set());
  }
  for(const n of world.nodes.slice().sort(byId)) {
    const point=points.get(n.id), port=['inlet','outlet'].includes(n.equipmentType);
    const slot={point,edges:[],internal:[],site:sites.get(n.groupId),anchor:port?-24:15};
    if(!slot.site) {
      const site={box:{...point,y:point.y-slot.anchor,width:144,height:port?100:160},members:[],lanes:[]};
      slot.site=site;frames.push(site);neighbors.set(site,new Set());
    }
    slot.site.members.push(slot);slots.set(n.id,slot);
  }
  const lines=[];
  for(const e of world.edges.slice().sort(byId)) {
    const a=slots.get(e.from),b=slots.get(e.to);
    if(!a || !b || a===b) continue;
    const line={a:a.point,b:b.point,index:lines.length};
    lines.push(line);a.edges.push(line);b.edges.push(line);
    if(a.site===b.site) {a.internal.push(b);b.internal.push(a);}
    else {neighbors.get(a.site).add(b.site);neighbors.get(b.site).add(a.site);}
  }
  if(!lines.length) return {groups,nodes};

  // Score only edges affected by a move. Segment intersections approximate the
  // ordering of the eventual tracks; the caller checks the actual routed pipes.
  function cost(line) {
    const x=line.b.x-line.a.x,y=line.b.y-line.a.y;
    return (Math.abs(x)+Math.abs(y))/540 + Math.max(-x,0)/950;
  }
  function intersects(e,f) {
    if(e.a===f.a || e.a===f.b || e.b===f.a || e.b===f.b) return 0;
    const ax=e.a.x,ay=e.a.y,bx=e.b.x,by=e.b.y,cx=f.a.x,cy=f.a.y,dx=f.b.x,dy=f.b.y;
    if(Math.max(ax,bx)<Math.min(cx,dx) || Math.max(cx,dx)<Math.min(ax,bx) ||
       Math.max(ay,by)<Math.min(cy,dy) || Math.max(cy,dy)<Math.min(ay,by)) return 0;
    const u=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax),v=(bx-ax)*(dy-ay)-(by-ay)*(dx-ax);
    const r=(dx-cx)*(ay-cy)-(dy-cy)*(ax-cx),s=(dx-cx)*(by-cy)-(dy-cy)*(bx-cx);
    if(u*v>0 || r*s>0) return 0;
    if(!u && !v && !r && !s) return .85;
    return 1;
  }
  const marked=new Uint32Array(lines.length);
  let stamp=0;
  function affected(members) {
    stamp++;
    const changed=[];
    for(const node of members) for(const e of node.edges) if(marked[e.index]!==stamp) {
      marked[e.index]=stamp;changed.push(e);
    }
    return changed;
  }
  function score(changed) {
    let value=0;
    for(const e of changed) {
      value+=cost(e);
      for(const f of lines) if(marked[f.index]!==stamp || f.index<e.index) value+=intersects(e,f);
    }
    return value;
  }
  function translate(members,dx,dy) {
    for(const {point} of members) {point.x+=dx;point.y+=dy;}
  }
  function exchange(a,b,dx,dy) {
    const edges=affected(a.concat(b)),old=score(edges);
    translate(a,dx,dy);translate(b,-dx,-dy);
    if(score(edges)<old-.01) return true;
    translate(a,-dx,-dy);translate(b,dx,dy);return false;
  }

  // Group internal weak components into lanes. In a product park these are
  // tank/pump pairs. Matched downstream lanes can trade places with them as a
  // single move without first making a temporary tangle of delivery lines.
  for(const site of frames) {
    const seen=new Set();
    for(const node of site.members) {
      if(seen.has(node)) continue;
      const lane={members:[node],links:new Map()};seen.add(node);
      for(let i=0;i<lane.members.length;i++) {
        const member=lane.members[i];adjacency.set(member.point,lane);
        for(const peer of member.internal) if(!seen.has(peer)) {seen.add(peer);lane.members.push(peer);}
      }
      lane.site=site;site.lanes.push(lane);
    }
  }
  for(const e of lines) {
    const a=adjacency.get(e.a),b=adjacency.get(e.b);
    if(a===b)continue;
    for(const [from,to] of [[a,b],[b,a]]) {
      const linked=from.links.get(to.site);
      if(!linked) from.links.set(to.site,new Set([to]));else linked.add(to);
    }
  }
  function lanesDelta(a,b) {
    // Translation must exchange exactly the same footprint and preserve label clearance.
    if(a.members.length!==b.members.length) return null;
    const sorted=lane=>lane.members.slice().sort((s,t)=>s.point.x-t.point.x || s.point.y-t.point.y || s.anchor-t.anchor);
    const p=sorted(a),q=sorted(b), dx=q[0].point.x-p[0].point.x,dy=q[0].point.y-p[0].point.y;
    for(let i=0;i<p.length;i++) if(p[i].anchor!==q[i].anchor ||
      q[i].point.x-p[i].point.x!==dx || q[i].point.y-p[i].point.y!==dy) return null;
    return {dx,dy};
  }
  function swapLanes(a,b) {
    const d=lanesDelta(a,b);
    if(!d)return;
    const left=[...a.members],right=[...b.members],visited=new Set([a.site]),queue=[[a,b]];
    for(let i=0;i<queue.length;i++) for(const [site,linked] of queue[i][0].links) {
      const other=queue[i][1].links.get(site);
      if(visited.has(site) || linked.size!==1 || other?.size!==1) continue;
      const next=first(linked),peer=first(other);
      if(next===peer || next.links.get(queue[i][0].site)?.size!==1 || peer.links.get(queue[i][0].site)?.size!==1)continue;
      const delta=lanesDelta(next,peer);
      if(!delta || delta.dx!==d.dx || delta.dy!==d.dy)continue;
      visited.add(site);queue.push([next,peer]);left.push(...next.members);right.push(...peer.members);
    }
    if(queue.length>1) exchange(left,right,d.dx,d.dy);
    const delta=lanesDelta(a,b);
    exchange(a.members,b.members,delta.dx,delta.dy);
  }
  function improveRows(site) {
    const lanes=site.lanes;
    for(let i=0;i<lanes.length;i++)for(let j=i+1;j<lanes.length;j++)swapLanes(lanes[i],lanes[j]);
    for(let i=0;i<site.members.length;i++) for(let j=i+1;j<site.members.length;j++) {
      const a=site.members[i],b=site.members[j];
      if(a.anchor!==b.anchor || (a.point.x!==b.point.x && a.point.y!==b.point.y))continue;
      exchange([a],[b],b.point.x-a.point.x,b.point.y-a.point.y);
    }
  }
  function clear(site,x,y) {
    return frames.every(other=>site===other || Math.abs(other.box.x-x)*2>=site.box.width+other.box.width+64 ||
      Math.abs(other.box.y-y)*2>=site.box.height+other.box.height+64);
  }
  function position(site) {
    const g=site.box, edges=affected(site.members);
    if(!edges.length)return;
    const peers=neighbors.get(site);
    // Keep parallel installations sharing the same feed/receivers on one level.
    const parallel=site.type && frames.some(b=>b!==site && b.type===site.type && b.box.x===g.x &&
      [...neighbors.get(b)].some(n=>peers.has(n)));
    const old=score(edges);
    let best=old,dx=0,dy=0;
    function trial(x,y) {
      if((x===g.x && y===g.y) || !clear(site,x,y)) return;
      const u=x-g.x,v=y-g.y;
      translate(site.members,u,v);
      const next=score(edges);
      translate(site.members,-u,-v);
      if(next<best-.01) {best=next;dx=u;dy=v;}
    }
    if(!parallel) {
      for(const direction of [-1,1]) {
        for(const step of [92,230]) trial(g.x,g.y+direction*step);
      }
      if(relocate) for(const neighbor of peers) {
        const b=neighbor.box,x=(b.width+g.width)/2+blockSpacing.along,y=(b.height+g.height)/2+blockSpacing.across;
        for(const s of [-1,1]) {trial(b.x+s*x,b.y);trial(b.x,b.y+s*y);}
      }
    }
    if(dx || dy) {translate(site.members,dx,dy);g.x+=dx;g.y+=dy;}
  }
  frames.sort((a,b)=>neighbors.get(b).size-neighbors.get(a).size || byId(a.box,b.box));
  for(let i=0;i<3;i++) {
    for(const site of frames) improveRows(site);
    for(const site of frames) position(site);
  }
  return {groups,nodes};
}

export function layoutCandidates(world) {
  const graph=graphOf(world);
  const variants=[
    // Left-to-right train with parallel rows. Good for linear process islands.
    {inner:{laneLimit:2.2},outer:{laneLimit:2.4}},
    // Place secondary units downstream of the primary intake, even if they
    // recycle some products to the main interstage storage.
    {inner:{laneLimit:2.4},outer:{laneLimit:2.7,feedFirst:true}},
    // Shorten wide chains while retaining a left-to-right reading direction.
    {inner:{laneLimit:1.55,fold:true},outer:{laneLimit:1.7,fold:true,feedFirst:true}},
    // Alternative entry direction for utility hubs and return-flow networks.
    {inner:{laneLimit:1.9,reversePeers:true},outer:{laneLimit:2,vertical:true,reversePeers:true,fold:true}},
  ];
  const plans=variants.map(variant=>candidate(graph,variant));
  // Bound the pairwise crossing search on large sites. The layered layouts
  // above still inspect every edge there. Skip identical copies before the
  // comparatively expensive full routing pass.
  if(world.nodes.length<=180 && world.edges.length<=250 && world.edges.length) {
    for(const relocate of [false,true]) {
      const improved=refineLayout(world,plans[1],relocate);
      const samePositions=(a,b)=>a.every((p,i)=>p.x===b[i].x && p.y===b[i].y &&
        p.width===b[i].width && p.height===b[i].height);
      if(!plans.some(p=>samePositions(p.groups,improved.groups) && samePositions(p.nodes,improved.nodes))) {
        plans.push(improved);
      }
    }
  }
  return plans;
}

// An optional third level for a site made up of process blocks and offsite
// parks. These rectangles are drawing constraints, not nodes in the flowsheet.
export function arrangeBlocks(blocks,links,options) {
  const vertices=blocks.slice().sort(byId).map(b=>({...vertex(b.id,b.width,b.height),supply:b.supply,sale:b.sale}));
  const index=new Map(vertices.map(v=>[v.id,v]));
  for(const [a,b] of links)join(index.get(a),index.get(b));
  const field=pack(components(vertices).map(set=>arrange(set,blockSpacing,options)),blockSpacing);
  return new Map(Array.from(field.points,([v,p])=>[v.id,{x:p.x-field.width/2,y:p.y-field.height/2}]));
}

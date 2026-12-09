// Distances are in the same world coordinates as the diagram and its ports.
const EPS = 1e-7;

export function apparatusBounds(node) {
  const port = node.equipmentType === 'inlet' || node.equipmentType === 'outlet';
  const halfWidth = port ? 16 : 46;
  return {left:node.x-halfWidth, right:node.x+halfWidth,
    top:node.y-(port ? 19 : 76), bottom:node.y+(port ? 15 : 19)};
}

function groupBounds(group) {
  return {left:group.x-group.width/2, right:group.x+group.width/2,
    top:group.y-group.height/2, bottom:group.y+group.height/2};
}

function pointKey(x, y) {
  return Math.round(x/EPS) + ',' + Math.round(y/EPS);
}

function centerline(route) {
  if (route.centerline) return route.centerline;
  const points = route.points || [];
  if (!route.bridges?.length) return points;
  // Older paths expose the five-point jump glyph but no undecorated axis.
  // Collapse only a marked bridge, preserving intentional pipe detours.
  const bridges = new Set(route.bridges.map(([x,y]) => pointKey(x,y)));
  const axis = [];
  for (let i=0; i<points.length; i++) {
    const a=points[i], b=points[i+4];
    axis.push(a);
    if (!b) continue;
    const dx=Math.abs(b[0]-a[0]), dy=Math.abs(b[1]-a[1]);
    if ((dx<EPS && Math.abs(dy-10)<EPS || dy<EPS && Math.abs(dx-10)<EPS) &&
        bridges.has(pointKey((a[0]+b[0])/2,(a[1]+b[1])/2))) {
      i+=4;
      axis.push(b);
    }
  }
  return axis;
}

function segments(points, route) {
  const result=[];
  let previous=null;
  for (const point of points) {
    if (previous) {
      const dx=point[0]-previous[0], dy=point[1]-previous[1], length=Math.hypot(dx,dy);
      if (length<EPS) continue;
      result.push({route, x:previous[0], y:previous[1], dx, dy, length,
        left:Math.min(previous[0],point[0]), right:Math.max(previous[0],point[0]),
        top:Math.min(previous[1],point[1]), bottom:Math.max(previous[1],point[1])});
    }
    previous=point;
  }
  return result;
}

function sharedBoxes(a, b, nodeBoxes) {
  const boxes=[];
  for (const id of [a.edge.from,a.edge.to])
    if ((id===b.edge.from || id===b.edge.to) && nodeBoxes.has(id)) boxes.push(nodeBoxes.get(id));
  return boxes;
}

function inBox(x,y,box) {
  return x>=box.left-EPS && x<=box.right+EPS && y>=box.top-EPS && y<=box.bottom+EPS;
}

// Segment parameter interval inside an open rectangle. Tangencies and a run
// along the wall are not an intrusion into the apparatus.
function clip(segment, box) {
  let lo=0, hi=1;
  for (const [origin,delta,min,max] of [
    [segment.x,segment.dx,box.left,box.right], [segment.y,segment.dy,box.top,box.bottom]
  ]) {
    if (Math.abs(delta)<EPS) {
      if (origin<=min+EPS || origin>=max-EPS) return null;
      continue;
    }
    const a=(min-origin)/delta, b=(max-origin)/delta;
    lo=Math.max(lo,Math.min(a,b)); hi=Math.min(hi,Math.max(a,b));
    if ((hi-lo)*segment.length<=EPS) return null;
  }
  return [lo,hi];
}

function commonPort(a,b,x,y) {
  for (const [id,point] of a.terminals) {
    if (Math.hypot(point[0]-x,point[1]-y)>EPS) continue;
    for (const [other,q] of b.terminals)
      if (other===id && Math.hypot(q[0]-x,q[1]-y)<=EPS) return true;
  }
  return false;
}

function overlapLength(a,b,boxes) {
  const projection=(x,y)=>((x-a.x)*a.dx+(y-a.y)*a.dy)/(a.length*a.length);
  const t0=projection(b.x,b.y), t1=projection(b.x+b.dx,b.y+b.dy);
  const from=Math.max(0,Math.min(t0,t1)), to=Math.min(1,Math.max(t0,t1));
  if ((to-from)*a.length<=EPS) return 0;
  let uncovered=from, length=0;
  const inside=boxes.map(box=>clip(a,box)).filter(Boolean).sort((p,q)=>p[0]-q[0]);
  for (const [start,end] of inside) {
    if (start>=to) break;
    if (end<=uncovered) continue;
    length+=Math.max(0,start-uncovered);
    uncovered=Math.max(uncovered,end);
  }
  return (length+Math.max(0,to-uncovered))*a.length;
}

function compareSegments(a,b,nodeBoxes,crossings) {
  const rx=b.x-a.x, ry=b.y-a.y, det=a.dx*b.dy-a.dy*b.dx;
  if (Math.abs(det)<=EPS*a.length*b.length) {
    if (Math.abs(rx*a.dy-ry*a.dx)>EPS*a.length) return 0;
    return overlapLength(a,b,sharedBoxes(a.route,b.route,nodeBoxes));
  }
  const t=(rx*b.dy-ry*b.dx)/det, u=(rx*a.dy-ry*a.dx)/det;
  if (t<-EPS/a.length || t>1+EPS/a.length || u<-EPS/b.length || u>1+EPS/b.length) return 0;
  const x=a.x+t*a.dx,y=a.y+t*a.dy;
  if (sharedBoxes(a.route,b.route,nodeBoxes).some(box=>inBox(x,y,box)) ||
      commonPort(a.route,b.route,x,y)) return 0;
  const i=a.route.index,j=b.route.index;
  crossings.add(Math.min(i,j)+'/'+Math.max(i,j)+'/'+pointKey(x,y));
  return 0;
}

function intersectionArea(a,b) {
  const width=Math.min(a.right,b.right)-Math.max(a.left,b.left);
  const height=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
  return width>EPS && height>EPS ? width*height : 0;
}

// A feedback loop must contain a return path. Use strongly connected
// components so that such a path is a modest preference rather than a defect.
function flowDirections(world) {
  const adj=new Map(), reverse=new Map(), incomingSides=new Map();
  const nodes=new Map((world.nodes || []).map(n=>[n.id,n]));
  for(const id of nodes.keys()) {adj.set(id,[]);reverse.set(id,[]);}
  for(const e of world.edges) {
    const a=nodes.get(e.from), b=nodes.get(e.to);
    if(!a || !b) continue;
    adj.get(a.id).push(b.id);reverse.get(b.id).push(a.id);
    const side=a.x<b.x-EPS ? 1 : a.x>b.x+EPS ? 2 : 0;
    incomingSides.set(b.id,(incomingSides.get(b.id)||0)|side);
  }
  // Iterative Kosaraju traversal also handles a long user-built chain without
  // depending on the browser's call-stack limit.
  const seen=new Set(), order=[];
  for(const id of nodes.keys()) {
    if(seen.has(id)) continue;
    const stack=[{id, next:0}]; seen.add(id);
    while(stack.length) {
      const current=stack[stack.length-1], neighbors=adj.get(current.id);
      if(current.next===neighbors.length) {order.push(current.id);stack.pop();continue;}
      const next=neighbors[current.next++];
      if(!seen.has(next)) {seen.add(next);stack.push({id:next,next:0});}
    }
  }
  const component=new Map();
  for(let i=order.length-1;i>=0;i--) {
    const id=order[i];
    if(component.has(id)) continue;
    const stack=[id];component.set(id,id);
    while(stack.length) {
      for(const previous of reverse.get(stack.pop())) if(!component.has(previous)) {
        component.set(previous,id);
        stack.push(previous);
      }
    }
  }
  let backwards=0, backwardWeight=0, backwardLength=0;
  for(const edge of world.edges) {
    const a=nodes.get(edge.from), b=nodes.get(edge.to);
    if(!a || !b || a.x-b.x<=EPS) continue;
    backwards++;
    const weight=component.get(a.id)===component.get(b.id) || incomingSides.get(b.id)===3 ? .25 : 1;
    backwardWeight+=weight;
    backwardLength+=weight*(a.x-b.x);
  }
  return {backwards,backwardWeight,backwardLength};
}

/**
 * Measure the actual centerlines returned by layoutPipes(world). Each
 * unrelated line pair counts once at each geometric crossing, even if a
 * corner splits a line into two segments there. Collinear overlap is measured
 * pairwise in world units. Shared nozzles and internal port fans are exempt.
 */
export function measureLayout(world, routes) {
  const owners=new Map((world.groups || []).map(g=>[g.id,groupBounds(g)]));
  const groups=[...owners.values()];
  const nodes=world.nodes || [];
  const nodeBoxes=new Map(nodes.map(n=>[n.id,apparatusBounds(n)]));
  const obstacles=[...nodeBoxes.entries()].sort((a,b)=>a[1].left-b[1].left);
  const all=[], crossingPoints=new Set(), penetrations=new Set();
  const metrics={crossings:0, overlaps:0, intrusions:0, intrusionLength:0, bends:0, length:0,
    area:0, groupOverlaps:0, groupOverlapArea:0, nodeOverlaps:0, nodeOverlapArea:0,
    outsideGroups:0, outsideGroupArea:0, unroutedEdges:0, ...flowDirections(world)};
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  function include(box) {
    left=Math.min(left,box.left); top=Math.min(top,box.top);
    right=Math.max(right,box.right); bottom=Math.max(bottom,box.bottom);
  }
  for(const box of nodeBoxes.values()) include(box);
  groups.forEach((g,i)=>{
    include(g);
    for(let j=0;j<i;j++) {
      const area=intersectionArea(g,groups[j]);
      if(area>0) { metrics.groupOverlaps++; metrics.groupOverlapArea+=area; }
    }
  });
  for(let i=0;i<obstacles.length;i++) {
    const a=obstacles[i][1];
    for(let j=i+1; j<obstacles.length && obstacles[j][1].left<a.right; j++) {
      const area=intersectionArea(a,obstacles[j][1]);
      if(area>0) { metrics.nodeOverlaps++; metrics.nodeOverlapArea+=area; }
    }
  }
  for(const n of nodes) {
    const owner=owners.get(n.groupId);
    if(!owner) continue;
    const box=nodeBoxes.get(n.id);
    const area=(box.right-box.left)*(box.bottom-box.top)-intersectionArea(box,owner);
    if(area>EPS) { metrics.outsideGroups++; metrics.outsideGroupArea+=area; }
  }
  for (const [index,edge] of world.edges.entries()) {
    const path=routes.get(edge.id), points=path ? centerline(path) : [];
    const route={edge,index,terminals:[[edge.from,points[0]],[edge.to,points[points.length-1]]]};
    const spans=segments(points,route);
    if (!spans.length) {metrics.unroutedEdges++;continue;}
    spans.forEach((s,i)=>{
      include(s); all.push(s); metrics.length+=s.length;
      const prev=spans[i-1];
      if(prev && (Math.abs(prev.dx*s.dy-prev.dy*s.dx)>EPS*prev.length*s.length ||
          prev.dx*s.dx+prev.dy*s.dy<0)) metrics.bends++;
      for (const [id,box] of obstacles) {
        if(box.left>=s.right) break;
        if(id===edge.from || id===edge.to || box.right<=s.left ||
            box.top>=s.bottom || box.bottom<=s.top) continue;
        const interval=clip(s,box);
        if (!interval) continue;
        penetrations.add(index+'/'+id);
        metrics.intrusionLength+=(interval[1]-interval[0])*s.length;
      }
    });
  }
  // Sweep in x and discard pairs whose y ranges are disjoint before doing
  // intersection math; a long pipe does not allocate a row of spatial bins.
  all.sort((a,b)=>a.left-b.left);
  for (let i=0;i<all.length;i++) {
    const a=all[i];
    for (let j=i+1;j<all.length;j++) {
      const b=all[j];
      if (b.left>a.right+EPS) break;
      if (a.route===b.route || b.top>a.bottom+EPS || b.bottom<a.top-EPS) continue;
      metrics.overlaps+=compareSegments(a,b,nodeBoxes,crossingPoints);
    }
  }
  metrics.crossings=crossingPoints.size;
  metrics.intrusions=penetrations.size;
  if (left<=right && top<=bottom) metrics.area=(right-left)*(bottom-top);
  return metrics;
}

// Equivalent penalties at drawing scale: a crossing costs 40 elbows or about
// 40 units of shared track. Invalid plots and routes through equipment dominate.
export function scoreLayout(m) {
  return 1e8*(m.unroutedEdges+m.groupOverlaps) + 1e7*m.nodeOverlaps +
    1e6*m.outsideGroups + 2*(m.groupOverlapArea+m.nodeOverlapArea+m.outsideGroupArea) +
    10000*m.intrusions + 20*m.intrusionLength + 20*m.overlaps +
    800*m.crossings + 60*m.backwardWeight + .03*m.backwardLength +
    20*m.bends + .10*m.length + .25*Math.sqrt(m.area);
}

// Project the scheme's centre lines onto shared pipe racks. These coordinates
// are for the tour only. A lane is always one original edge, even for opposite
// flows of the same material. All dimensions use scheme units.
const pitch=6.5, margin=7, slide=32, maxLanes=8, maxGap=48;
const minimumRun=48;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const point=(axis,u,v)=>axis?[v,u]:[u,v];
const order=(a,b)=>a.level-b.level||a.index-b.index;

function segment(a,b,id,index){
  const axis=a[1]===b[1]?0:a[0]===b[0]?1:-1;
  // The little diagonal leads into the equipment remain flexible.
  if(axis<0)return {axis};
  const lo=Math.min(a[axis],b[axis]),hi=Math.max(a[axis],b[axis]);
  return {axis,lo,hi,id,index,level:a[1-axis],length:hi-lo};
}

// Sweep the start/end events of parallel runs. Each slice has exactly the
// same set of pipes across its length. A perpendicular crossing is never
// interpreted as a connection or a shared lane.
function slices(spans,visit){
  const events=[];
  for(const s of spans)if(s.length>=minimumRun){
    events.push({u:s.lo,s},{u:s.hi,s});
  }
  events.sort((a,b)=>a.u-b.u);
  const active=new Set();
  let previous;
  for(const {u,s} of events){
    if(u>previous&&active.size)visit([...active].sort(order),previous,u);
    if(u===s.lo)active.add(s);
    else active.delete(s);
    previous=u;
  }
}

// Keep one level for the entire straight run. Average the compact lane
// positions of all shared intervals by length, so a short branch joining a
// long bundle does not pull the trunk over to the side of that branch.
function pack(spans,axis,nodes){
  spans.sort(order);
  for(const s of spans){
    s.sum=0;s.weight=0;s.low=s.level-s.room;s.high=s.level+s.room;
    s.before=[];
    // Do not pull a line across an intervening machine when narrowing
    // the corridor. Keep existing clearances if they are already tight.
    for(const n of nodes){
      const v=axis?n.x:n.y;
      if(v<s.low-32||v>s.high+32)continue;
      const u=axis?n.y:n.x;
      if(u<s.start-15||u>s.end+15||n.id===s.from||n.id===s.to)continue;
      if(v<s.level)s.low=Math.max(s.low,Math.min(v+32,s.level));
      if(v>s.level)s.high=Math.min(s.high,Math.max(v-32,s.level));
    }
  }
  slices(spans,(row,lo,hi)=>{
    for(let i=0;i<row.length;){
      let j=i+1;
      while(j<row.length&&j-i<maxLanes&&row[j].level-row[j-1].level<=maxGap&&
        row[j].level-row[i].level<=2*slide+(j-i)*pitch)j++;
      if(j-i>1){
        let origin=0;
        for(let k=i;k<j;k++)origin+=row[k].level-(k-i)*pitch;
        origin/=j-i;
        for(let k=i;k<j;k++){
          row[k].sum+=(hi-lo)*(origin+(k-i)*pitch);
          row[k].weight+=hi-lo;
        }
      }
      i=j;
    }
  });

  // Preserve lane order as corners shift. Include the possible increase in
  // length of each run so a bend cannot move into an adjacent pipe's lane.
  for(let j=spans.length-1;j>=0;j--){
    const b=spans[j];
    for(let i=j-1;i>=0&&b.level-spans[i].level<2*slide+pitch;i--){
      const a=spans[i];
      if(a.end<=b.start||b.end<=a.start)continue;
      const gap=clamp(b.high-a.low,0,pitch);
      a.high=Math.max(a.low,Math.min(a.high,b.high-gap));
      b.before.push({a,gap});
    }
  }
  for(const s of spans){
    for(const {a,gap} of s.before)s.low=Math.max(s.low,a.lane+gap);
    s.lane=clamp(s.weight>=24?s.sum/s.weight:s.level,s.low,s.high);
  }
}

// The reference drawings have 7–20 unit stubs, often with several turns
// inside the equipment symbol. Run a single lead from the shell instead.
function trim(path,from,to){
  const short=(a,b,n)=>n&&Math.hypot(a[0]-b[0],a[1]-b[1])<24&&Math.hypot(b[0]-n.x,b[1]-n.y)<55;
  let i=0,j=path.length-1;
  while(j-i>1&&short(path[i],path[i+1],from))i++;
  while(j-i>1&&short(path[j],path[j-1],to))j--;
  return path.slice(i,j+1);
}

function anchor(p,node){
  if(!node)return p.slice();
  const dx=p[0]-node.x,dy=p[1]-node.y;
  const f=Math.min(1,10/Math.hypot(dx,dy));
  return [node.x+dx*f,node.y+dy*f];
}

function trace(path,parts,start,end){
  const points=[];
  function push(p){
    const q=points[points.length-1];
    if(!q||q[0]!==p[0]||q[1]!==p[1])points.push(p);
  }
  function approach(p,s,source){
    if(Math.abs(s.lane-p[1-s.axis])>1e-8){
      const along=Math.min(s.length*.24,Math.max(16,Math.abs(p[1-s.axis]-s.lane)));
      push(point(s.axis,source===s.lo?s.lo+along:s.hi-along,s.lane));
    }
  }
  push(start);
  const first=parts[0],last=parts[parts.length-1];
  if(first.axis>=0)approach(start,first,path[0][first.axis]);
  for(let i=1;i<parts.length;i++){
    const corner=path[i].slice();
    for(const s of [parts[i-1],parts[i]])if(s.axis>=0)corner[1-s.axis]=s.lane;
    push(corner);
  }
  if(last.axis>=0)approach(end,last,path[path.length-1][last.axis]);
  push(end);
  return points;
}

// After packing, cut the actual supporting structure where pipes join or
// leave. Unrelated events in other corridors should not add extra bents.
function supports(spans,axis){
  const runs=[];
  const latest=new Map();
  slices(spans,(row,lo,hi)=>{
    for(let i=0;i<row.length;){
      let j=i+1;
      const left=row[i].level,ids=new Set([row[i].id]);
      while(j<row.length&&j-i<maxLanes&&!ids.has(row[j].id)&&
        row[j].level-row[j-1].level<=16&&row[j].level-left<=(maxLanes-1)*pitch){
        ids.add(row[j++].id);
      }
      const right=row[j-1].level,center=(left+right)/2,first=row[i];
      const last=latest.get(first);
      if(last&&last.hi===lo&&last.members.length===j-i&&last.members.every((s,k)=>s===row[i+k]))last.hi=hi;
      else{
        const run={lo,hi,center,width:right-left+2*margin,members:row.slice(i,j)};
        latest.set(first,run);
        runs.push(run);
      }
      i=j;
    }
  });
  return runs.filter(r=>r.hi-r.lo>=(r.members.length===1?minimumRun:24)).map(r=>({
    a:point(axis,r.lo,r.center),b:point(axis,r.hi,r.center),width:r.width,ids:r.members.map(s=>s.id)
  }));
}

export function buildRacks(world,routes){
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const lanes=[[],[]],actual=[[],[]],paths=[];
  for(const edge of world.edges){
    const raw=routes.get(edge.id)?.centerline;
    if(!raw||raw.length<2)continue;
    const path=trim(raw,nodes.get(edge.from),nodes.get(edge.to));
    const parts=[];
    for(let i=1;i<path.length;i++)parts.push(segment(path[i-1],path[i],edge.id,i));
    for(const [i,s] of parts.entries()){
      if(s.axis<0)continue;
      // Neither moving elbow can consume more than 40% of its neighbour.
      // Direct connections have flexible tails at both ends instead.
      const limit=k=>parts[k]?.axis>=0 ? .4*parts[k].length : slide;
      s.room=parts.length===1?Infinity:Math.min(slide,limit(i-1),limit(i+1));
      s.from=edge.from;s.to=edge.to;
      const bucket=lanes[s.axis];
      s.index=bucket.length;
      bucket.push(s);
    }
    for(const [i,s] of parts.entries())if(s.axis>=0){
      const forward=path[i][s.axis]<path[i+1][s.axis];
      s.start=s.lo-(parts[forward?i-1:i+1]?.room??0);
      s.end=s.hi+(parts[forward?i+1:i-1]?.room??0);
    }
    paths.push({edge,path,parts});
  }
  lanes.forEach((row,axis)=>pack(row,axis,world.nodes));
  const pipes=paths.map(({edge,path,parts})=>{
    const start=anchor(path[0],nodes.get(edge.from)),end=anchor(path[path.length-1],nodes.get(edge.to));
    const points=trace(path,parts,start,end);
    for(let i=1;i<points.length;i++){
      const s=segment(points[i-1],points[i],edge.id,i);
      if(s.axis>=0)actual[s.axis].push(s);
    }
    return {id:edge.id,points};
  });
  return {racks:actual.flatMap(supports),pipes};
}

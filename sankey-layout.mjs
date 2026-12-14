// A layered multigraph. Every grade on every physical line gets a distinct
// pair of ports. Long lines have invisible intermediate ports so they cannot
// cross the text or the bars of unrelated units.
import {stageNames} from './sankey.mjs';

const sum=(rows,f)=>rows.reduce((a,r)=>a+f(r),0);
const num=n=>Number(n.toFixed(2));
const throughGap=2,nodeGap=9,minBox=41,top=42,bottom=13;
export const gradeSpacing=32;
const boxHeight=n=>minBox+gradeSpacing*((n.displayRows?.length??1)-1);
const footprint=n=>n.pass?n.size:Math.max(boxHeight(n),n.size);
const gap=(a,b)=>a.pass&&b.pass?throughGap:nodeGap;
const span=rows=>sum(rows,footprint)+rows.slice(1).reduce((q,row,i)=>q+gap(row,rows[i]),0);
const flow=l=>Math.max(l.sent,l.delivered);
const portMass=(l,n)=>n.pass?flow(l):l.source===n.id?l.sent:l.delivered;
const avg=(ports,metric)=>{
  if(!ports.length)return null;
  let value=0,mass=0;
  for(const p of ports){const weight=Math.sqrt(flow(p.link));value+=metric(p.peer)*weight;mass+=weight;}
  return value/mass;
};

// Separate chained processes within a stage. For cycles, break the ordering
// at the node with the strongest net output. The opposing links remain.
function columns(nodes,links){
  const result=[];
  for(let level=0;level<stageNames.length;level++){
    const pending=new Map(nodes.filter(n=>n.level===level).map(n=>[n.id,n]));
    if(!pending.size)continue;
    const edges=links.filter(l=>pending.has(l.source)&&pending.has(l.target));
    const start=result.length;
    while(pending.size){
      const targets=new Set(edges.filter(l=>pending.has(l.source)).map(l=>l.target));
      let row=Array.from(pending.values()).filter(n=>!targets.has(n.id));
      if(!row.length){
        const net=new Map(Array.from(pending.keys(),id=>[id,0]));
        for(const l of edges)if(net.has(l.target)&&net.has(l.source)){
          net.set(l.source,net.get(l.source)+flow(l));
          net.set(l.target,net.get(l.target)-flow(l));
        }
        row=[pending.get(Array.from(net).sort((a,b)=>b[1]-a[1])[0][0])];
      }
      for(const n of row){n.col=result.length;pending.delete(n.id);}
      result.push({level,title:stageNames[level],rows:row});
    }
    if(result.length-start>1)for(let i=start;i<result.length;i++)result[i].title+=' · '+(i-start+1);
  }
  return result;
}

function wire(cols,nodes,links){
  const byId=new Map(nodes.map(n=>[n.id,n]));
  for(const link of links){
    let a=byId.get(link.source),b=byId.get(link.target);
    link.reverse=a.col>b.col;
    if(link.reverse)[a,b]=[b,a];
    link.segments=[];
    for(let i=a.col+1;i<=b.col;i++){
      const next=i===b.col?b:{col:i,pass:true,left:[],right:[]};
      if(next!==b)cols[i].rows.push(next);
      const l={owner:a,peer:next,link},r={owner:next,peer:a,link};
      a.right.push(l);next.left.push(r);link.segments.push([l,r]);
      a=next;
    }
  }
}

function reorder(cols){
  const rank=c=>c.rows.forEach((v,i)=>{v.rank=(i+.5)/c.rows.length;});
  cols.forEach(rank);
  // Count weighted inversions between neighboring stages, ignoring shared
  // endpoints. This is O(E log V) per sweep even for a dense manifold.
  function cost(){
    let score=0;
    for(let col=0;col<cols.length-1;col++){
      const n=cols[col+1].rows.length;
      const tree=new Float64Array(n+1);
      for(const v of cols[col].rows){
        for(const p of v.right){
          let x=n-Math.floor(p.peer.rank*n)-1;
          while(x>0){score+=Math.pow(flow(p.link),.35)*tree[x];x-=x&-x;}
        }
        for(const p of v.right){
          let x=n-Math.floor(p.peer.rank*n);
          while(x<=n){tree[x]+=Math.pow(flow(p.link),.35);x+=x&-x;}
        }
      }
    }
    return score;
  }
  let best=cost(),order=cols.map(c=>c.rows.slice());
  for(let turn=0;turn<10;turn++){
    const side=turn%2?'right':'left';
    for(const c of turn%2?cols.slice().reverse():cols){
      for(const v of c.rows)v.sort=avg(v[side],p=>p.rank)??v.rank;
      c.rows.sort((a,b)=>a.sort-b.sort);
      rank(c);
    }
    const score=cost();
    if(score<best){best=score;order=cols.map(c=>c.rows.slice());}
  }
  cols.forEach((c,i)=>{c.rows=order[i];rank(c);});
}

function arrange(cols,height){
  const rows=cols.flatMap(c=>c.rows);
  const scaleTo=(scale)=>{
    for(const v of rows){
      for(const p of [...v.left,...v.right])p.width=Math.max(1,portMass(p.link,v)*scale);
      v.leftSpan=sum(v.left,p=>p.width);v.rightSpan=sum(v.right,p=>p.width);
      v.size=Math.max(v.leftSpan,v.rightSpan);
    }
    return Math.max(...cols.map(c=>span(c.rows)));
  };
  const minimum=scaleTo(0);
  const space=Math.max(height-top-bottom,minimum+100);
  let lo=0,hi=space/Math.max(.001,...rows.map(v=>v.tonnes||0));
  for(let i=0;i<24;i++){
    const mid=(lo+hi)/2;
    if(scaleTo(mid)>space)hi=mid;else lo=mid;
  }
  scaleTo(lo);
  for(const c of cols){
    const spare=space-span(c.rows);
    const pad=Math.min(spare/(c.rows.length+1),26);
    let y=top+(spare-pad*(c.rows.length-1))*.5;
    c.rows.forEach((v,i)=>{
      if(i)y+=gap(v,c.rows[i-1])+pad;
      v.y=y+footprint(v)/2;y+=footprint(v);
    });
  }
  // Pull nodes toward their neighbors without perturbing order or bands.
  for(let turn=0;turn<8;turn++){
    for(const c of turn%2?cols.slice().reverse():cols){
      const a=c.rows;
      let floor=top;
      a.forEach((v,i)=>{
        const y=avg([...v.left,...v.right],peer=>peer.y)??v.y;
        if(i)floor+=gap(v,a[i-1]);
        v.y=Math.max(floor+footprint(v)/2,v.y+.53*(y-v.y));
        floor=v.y+footprint(v)/2;
      });
      let ceil=top+space;
      for(let i=a.length-1;i>=0;i--){
        const v=a[i];
        if(i<a.length-1)ceil-=gap(v,a[i+1]);
        v.y=Math.min(ceil-footprint(v)/2,v.y);
        ceil=v.y-footprint(v)/2;
      }
    }
  }
  // Recenter sparse stages after relaxation. Dense stages have no
  // spare room, while the receipt bar should not stick to one border.
  for(const {rows:items} of cols){
    const first=items[0],last=items.at(-1);
    const before=first.y-footprint(first)/2-top;
    const after=top+space-last.y-footprint(last)/2;
    const delta=(after-before)*.28;
    for(const v of items)v.y+=delta;
  }
  for(const v of rows){
    for(const [ports,total] of [[v.left,v.leftSpan],[v.right,v.rightSpan]]){
      let y=v.y-total/2;
      ports.sort((a,b)=>a.peer.y-b.peer.y);
      // Share the same rounded coordinates between adjacent bands and
      // their block edge. Rounding independent widths leaves tiny seams.
      for(const p of ports){
        p.top=num(y);y+=p.width;p.bottom=num(y);
        p.y=(p.top+p.bottom)/2;
      }
    }
  }
  return {scale:lo,height:space+top+bottom};
}

function ribbon(link){
  let upper='',lower='',center='';
  const arrows=[];
  for(const [l,r] of link.segments){
    const a=l.owner.rightX,b=r.owner.leftX;
    const x1=num(a+(b-a)*.46),x2=num(b-(b-a)*.46);
    const start=upper?'L':'M';
    const across=(y,z)=>start+a+','+y+'C'+x1+','+y+' '+x2+','+z+' '+b+','+z;
    upper+=across(l.top,r.top);
    center+=across(num(l.y),num(r.y));
    lower='C'+x2+','+r.bottom+' '+x1+','+l.bottom+' '+a+','+l.bottom+
      (lower?'L'+l.owner.leftX+','+l.bottom+lower:'');
    arrows.push({x:(a+b)/2,y:(l.y+r.y)/2,size:(l.width+r.width)/2,
      angle:Math.atan2(r.y-l.y,(b-a)*.54)*180/Math.PI+(link.reverse?180:0)});
  }
  const end=link.segments.at(-1)[1];
  link.path=upper+'L'+end.owner.leftX+','+end.bottom+lower+'Z';
  link.center=center;
  link.arrows=arrows;
  delete link.segments;
}

// A block has two independently metered faces. The transparent passage
// through an intermediate stage also traverses the reserved label width.
function block(v,x,half){
  v.x=x;
  v.leftX=num(x-half);v.rightX=num(x+half);
  if(v.pass)return;
  // A one-sided terminal mirrors the connected edge. Only the inside
  // of a block may expand for the labels on thin streams.
  const left=v.left.length?v.left:v.right;
  const right=v.right.length?v.right:v.left;
  v.leftTop=left[0]?.top??num(v.y-minBox/2);
  v.leftBottom=left.at(-1)?.bottom??num(v.y+minBox/2);
  v.rightTop=right[0]?.top??v.leftTop;
  v.rightBottom=right.at(-1)?.bottom??v.leftBottom;
  const {leftX:a,rightX:b,leftTop:lt,leftBottom:lb,rightTop:rt,rightBottom:rb}=v;
  // Trace top left to right, bottom right to left. Ease each edge
  // independently into the label area, including shared grades.
  function wall(x,y,end,z,sign){
    const k=sign*10,t=num(v.y-sign*(boxHeight(v)-3)/2),mid=num(v.x);
    const start=sign*(t-y)<0,finish=sign*(t-z)<0;
    const p=start?t:y,q=finish?t:z;
    return (start?'C'+num(x+k)+','+y+' '+x+','+t+' '+num(x+k)+','+t:'')+
      'C'+mid+','+p+' '+mid+','+q+' '+(finish?num(end-k):end)+','+q+
      (finish?'C'+end+','+t+' '+num(end-k)+','+z+' '+end+','+z:'');
  }
  v.path='M'+a+','+lt+wall(a,lt,b,rt,1)+'V'+rb+wall(b,rb,a,lb,-1)+'Z';
}

export function sankeyLayout(graph,{width=1340,height=610}={}){
  const nodes=graph.nodes.map(n=>({...n,left:[],right:[]}));
  const links=graph.links.map(l=>({...l}));
  if(!nodes.length)return {width,height,nodes,links,stages:[],scale:0};
  const cols=columns(nodes,links);
  wire(cols,nodes,links);
  reorder(cols);
  const size=arrange(cols,height);
  // Each column shares a pair of vertical planes. No band can start
  // bending while it is still beside a wider neighboring block.
  const labelHalfWidth=v=>v.displayRows?77:Math.min(77,Math.max(39,Math.round((v.short?.length??1)*3.6+11)));
  const half=cols.map(c=>Math.max(...c.rows.filter(v=>!v.pass).map(labelHalfWidth)));
  const steps=half.map((w,i)=>i?Math.max(166,half[i-1]+w+64):0);
  const minWidth=170+sum(steps,d=>d);
  width=Math.max(minWidth,width);
  const extra=(width-minWidth)/Math.max(1,cols.length-1);
  let x=cols.length===1?width/2:85;
  const stages=cols.map((c,i)=>{
    if(c.level===4&&c.rows.some(n=>n.type==='utility'))c.title=c.rows.some(n=>n.type==='blend')?'Смешение и газы':'Газовая сеть';
    if(i)x+=steps[i]+extra;
    for(const v of c.rows)block(v,x,half[i]);
    return {x,title:c.title,level:c.level};
  });
  for(const l of links)ribbon(l);
  for(const n of nodes){delete n.left;delete n.right;delete n.rank;delete n.sort;}
  return {width,...size,nodes,links,stages};
}

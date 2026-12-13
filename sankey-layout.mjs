// A layered multigraph. Every grade on every physical line gets a distinct
// pair of ports. Long lines have invisible intermediate ports so they cannot
// cross the text or the bars of unrelated units.
import {stageNames} from './sankey.mjs';

const sum=(rows,f)=>rows.reduce((a,r)=>a+f(r),0);
const throughGap=2,nodeGap=9,minBox=41,top=42,bottom=13;
const footprint=n=>n.pass?n.size:Math.max(minBox,n.size);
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
      for(const p of [...v.left,...v.right])p.width=Math.max(.95,portMass(p.link,v)*scale);
      v.inSpan=sum(v.left,p=>p.width);v.outSpan=sum(v.right,p=>p.width);
      v.size=Math.max(v.inSpan,v.outSpan,4);
      if(v.pass)v.size=v.inSpan;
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
    for(const [ports,total] of [[v.left,v.inSpan],[v.right,v.outSpan]]){
      let y=v.y-total/2;
      ports.sort((a,b)=>a.peer.y-b.peer.y);
      for(const p of ports){p.y=y+p.width/2;y+=p.width;}
    }
  }
  return {scale:lo,height:space+top+bottom};
}

const num=n=>Number(n.toFixed(2));
function ribbon(link){
  let upper='',lower='',center='';
  const arrows=[];
  for(const [l,r] of link.segments){
    const a=l.owner.x,b=r.owner.x;
    const x1=num(a+(b-a)*.46),x2=num(b-(b-a)*.46);
    const A=(p,k)=>num(p.y+p.width*k/2);
    const curve=(p,q,x,y,k)=>'C'+x+','+A(p,k)+' '+y+','+A(q,k)+' '+num(q.owner.x)+','+A(q,k);
    if(!upper){upper='M'+num(a)+','+A(l,-1);center='M'+num(a)+','+A(l,0);}
    upper+=curve(l,r,x1,x2,-1);center+=curve(l,r,x1,x2,0);
    lower=curve(r,l,x2,x1,1)+lower;
    arrows.push({x:(a+b)/2,y:(l.y+r.y)/2,size:(l.width+r.width)/2,
      angle:Math.atan2(r.y-l.y,(b-a)*.54)*180/Math.PI+(link.reverse?180:0)});
  }
  const end=link.segments.at(-1)[1];
  link.path=upper+'L'+num(end.owner.x)+','+num(end.y+end.width/2)+lower+'Z';
  link.center=center;
  link.arrows=arrows;
  delete link.segments;
}

export function sankeyLayout(graph,{width=1340,height=610}={}){
  const nodes=graph.nodes.map(n=>({...n,left:[],right:[]}));
  const links=graph.links.map(l=>({...l}));
  if(!nodes.length)return {width,height,nodes,links,stages:[],scale:0};
  const cols=columns(nodes,links);
  wire(cols,nodes,links);
  reorder(cols);
  const size=arrange(cols,height);
  width=Math.max(174*(cols.length-1)+170,width);
  const stages=cols.map((c,i)=>{
    if(c.level===4&&c.rows.some(n=>n.type==='utility'))c.title=c.rows.some(n=>n.type==='blend')?'Смешение и газы':'Газовая сеть';
    const x=cols.length===1?width/2:85+(width-170)*i/(cols.length-1);
    for(const v of c.rows)v.x=x;
    return {x,title:c.title,level:c.level};
  });
  for(const l of links)ribbon(l);
  for(const n of nodes){delete n.left;delete n.right;delete n.rank;delete n.sort;}
  return {width,...size,nodes,links,stages};
}

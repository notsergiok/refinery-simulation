import {project} from './tour-kit.mjs';
import {streamName} from './map-labels.mjs';

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const compact={source:'Приём нефти',intermediate:'Промпарк',coker:'УЗК',gasoline:'Бензиновая',
  diesel:'ГО и ДП ДТ',blend:'Смешение',utility:'Вода и H₂',offsites:'ОЗХ',tank:'Товарный парк',market:'Ж/д налив'};
const font=(weight,size)=>weight+' '+size+'px Inter, system-ui, sans-serif';

// All collision tests use CSS pixels in the projected (raised pipe) plane.
// Keeping the direction vector makes a long, inclined caption occupy just
// its strip instead of excluding the entire rectangle from bend to bend.
function box(x,y,w,h,c=1,s=0){
  const a=w/2,b=h/2;
  return {x,y,a,b,c,s,dx:a*Math.abs(c)+b*Math.abs(s),dy:a*Math.abs(s)+b*Math.abs(c)};
}
export function overlap(a,b,pad=0){
  const x=b.x-a.x,y=b.y-a.y;
  if(Math.abs(x)>=a.dx+b.dx+pad||Math.abs(y)>=a.dy+b.dy+pad)return false;
  if(!a.s&&!b.s)return true;
  const c=Math.abs(a.c*b.c+a.s*b.s),s=Math.abs(a.s*b.c-a.c*b.s);
  return Math.abs(x*a.c+y*a.s)<a.a+b.a*c+b.b*s+pad&&Math.abs(y*a.c-x*a.s)<a.b+b.b*c+b.a*s+pad&&
    Math.abs(x*b.c+y*b.s)<b.a+a.a*c+a.b*s+pad&&Math.abs(y*b.c-x*b.s)<b.b+a.b*c+a.a*s+pad;
}

function section(x,y,u,v,w){
  const length=Math.hypot(u-x,v-y);
  if(length<.01)return box(x,y,w,w);
  return box((x+u)/2,(y+v)/2,length+w,w,(u-x)/length,(v-y)/length);
}

// Clip long spans before choosing an anchor so zooming in on the middle
// of an inter-plant pipe still gives it a label even if both ends are offscreen.
function clip(x,y,u,v,width,height){
  let lo=0,hi=1;
  for(const [a,d,end] of [[x,u-x,width],[y,v-y,height]]){
    if(!d){if(a<0||a>end)return null;continue;}
    const i=-a/d,j=(end-a)/d;
    lo=Math.max(lo,Math.min(i,j));hi=Math.min(hi,Math.max(i,j));
  }
  return hi>lo?[x+(u-x)*lo,y+(v-y)*lo,x+(u-x)*hi,y+(v-y)*hi]:null;
}
function wrap(ctx,text,limit){
  const lines=[''];
  for(const word of text.split(/\s+/)){
    const i=lines.length-1,next=lines[i]?lines[i]+' '+word:word;
    if(lines[i]&&ctx.measureText(next).width>limit)lines.push(word);
    else lines[i]=next;
  }
  return lines;
}
function panel(ctx,name,max,size,bold,compact=false){
  const f=font(bold?700:550,size);
  ctx.font=f;
  const rows=wrap(ctx,name,max);
  if(rows.length>2)return null;
  const w=Math.ceil(Math.max(...rows.map(row=>ctx.measureText(row).width)));
  if(w>max+3)return null;
  return {font:f,rows,size,w:w+(compact?12:18),h:(size+2)*rows.length+(compact?5:8)};
}
function screenBody(u,x,y,k){
  const bands=u.outline?.length?u.outline:[[-52,-u.height*.71,52,41]];
  const rows=bands.map(([l,t,r,b])=>box(x+(l+r)*k/2,y+(t+b)*k/2,(r-l)*k,(b-t)*k));
  const body=[];
  for(let i=0;i<rows.length;i+=4){
    const strip=rows.slice(i,i+4);
    const l=Math.min(...strip.map(b=>b.x-b.dx)),r=Math.max(...strip.map(b=>b.x+b.dx));
    const t=strip[0].y-strip[0].dy,b=strip[strip.length-1].y+strip[strip.length-1].dy;
    body.push(box((l+r)/2,(t+b)/2,r-l,b-t));
  }
  const first=body[0],last=body[body.length-1];
  return {u,x,y,body,rows,top:first.y-first.dy,bottom:last.y+last.dy};
}

// At the smallest scales move names beyond the row of plots, keeping
// a leader back to each plot. Try the nearest free row on each side.
function smallPlan(plots,X,Y,k){
  const lots=plots.map(g=>{
    const [a,b]=project(g.x,g.y);
    return box(X(a),Y(b),(g.right-g.left)*k,(g.bottom-g.top)*k);
  });
  const center=plots.reduce((v,o)=>v+o.y,0)/(plots.length||1);
  return (g,label,free,taken)=>{
    const q=lots[plots.indexOf(g)];
    const prefer=g.y<center?-1:1;
    for(const side of [prefer,-prefer])for(let d=q.b+14;d<150;d+=10){
      for(const offset of [0,15,-15,30,-30,45,-45,60,-60]){
        const tag=box(q.x+offset,q.y+side*d,label.w,label.h);
        if(!free(tag)||lots.some(lot=>overlap(tag,lot,4)))continue;
        const points=[q.x,q.y,tag.x,tag.y-side*tag.dy];
        const leader=section(...points,1);
        if(taken.some(b=>overlap(b,leader)))continue;
        taken.push(leader);
        return {q:tag,label,points};
      }
    }
  };
}

function unitTag(o,label,free,clear,steel,taken){
  const {x,body,rows}=o;
  // Try several exposed points on the lower and upper rims, then the
  // flanks. A tall column can extend beyond both edges on a phone.
  const anchors=[];
  for(const sign of [1,-1]){
    const rim=sign>0?rows[rows.length-1]:rows[0];
    anchors.push([clamp(x,rim.x-rim.dx,rim.x+rim.dx),rim.y+rim.dy*sign,0,sign]);
  }
  for(const f of [.64,.28,.85,.47])for(const side of [1,-1]){
    const row=rows[Math.floor((rows.length-1)*f)];
    anchors.push([row.x+side*row.dx,row.y,side,0]);
  }
  for(const gap of [12,26,44,65])for(const [ax,ay,dx,dy] of anchors){
    for(const shift of [0,-.38,.38,-.67,.67]){
      const q=box(ax+dx*(gap+label.w/2)+(dy?shift*label.w:0),
        ay+dy*(gap+label.h/2)+(dx?shift*66:0),label.w,label.h);
      if(!free(q)||!clear(q))continue;
      const u=dx?q.x-dx*q.dx:clamp(ax,q.x-q.dx+5,q.x+q.dx-5);
      const v=dy?q.y-dy*q.dy:clamp(ay,q.y-q.dy+4,q.y+q.dy-4);
      const leader=section(ax,ay,u,v,1);
      if(taken.some(b=>overlap(leader,b,1))||steel.some(b=>!body.includes(b)&&overlap(leader,b)))continue;
      taken.push(leader);
      return {q,points:[ax,ay,u,v]};
    }
  }
}

export function tourAnnotations(ctx,cam,{plots,items,pipes,group,focus,controls=[]}){
  const {width,height,cx,cy,scale:k}=cam;
  const X=x=>width/2+(x-cx)*k,Y=y=>height/2+(y-cy)*k;
  const tags=[],taken=controls.map(([x,y,w,h])=>box(x+w/2,y+h/2,w,h));
  const overview=k<.35,close=k>=.72;
  const inFrame=q=>q.x>=q.dx+4&&q.y>=q.dy+4&&q.x+q.dx<=width-4&&q.y+q.dy<=height-4;
  const free=q=>inFrame(q)&&!taken.some(b=>overlap(q,b,4));
  function place(q,fields){
    taken.push(q);
    tags.push({...q,...fields});
  }
  const bodies=overview&&!focus?.pipe?[]:items.map(u=>screenBody(u,X(u.x),Y(u.y),k));
  const steel=bodies.flatMap(o=>o.body);
  const tubes=[],runs=[];
  if(!overview||focus?.pipe)for(const pipe of pipes){
    const spans=[];
    for(let i=1;i<pipe.screen.length;i++){
      const [x,y]=pipe.screen[i-1],[u,v]=pipe.screen[i];
      const span=clip(X(x),Y(y),X(u),Y(v),width,height);
      if(!span)continue;
      tubes.push(section(...span,Math.max(2,k*5.5)));
      const s=section(...span,0);
      if(s.a>16)spans.push(s);
    }
    const active=focus?.id===pipe.id;
    if(spans.length&&(active||k>=.55)){
      spans.sort((a,b)=>b.a-a.a);
      runs.push({pipe,active,spans});
    }
  }
  const clear=q=>!steel.some(b=>overlap(q,b,2))&&!tubes.some(b=>overlap(q,b,1.5));
  // Prioritise the selected plot, then process units over peripheral dispatch
  // pads at very small site scales. Never place two captions over one another.
  const priority=g=>g===group?2:/^(dispatch|import):/.test(g.type)?0:1;
  const ordered=plots.slice().sort((a,b)=>priority(b)-priority(a)||Math.abs(b.y)-Math.abs(a.y));
  const outside=overview&&k<.13&&plots.length<=16?smallPlan(plots,X,Y,k):null;
  for(const g of ordered){
    const active=g===group,span=(g.right-g.left)*k;
    if(!active&&(close||span<18||(!priority(g)&&span<52)))continue;
    const point=(f,d)=>{const [x,y]=project(g.x+f*g.width,g.y+d*g.height);return [X(x),Y(y)];};
    const tiny=span<115;
    const name=g.shortLabel||compact[g.type]||(outside?g.label.replace(/^ЭЛОУ-АВТ № /,'АВТ '):g.label);
    const variants=overview?[name]:[g.label,name];
    const positions=[[0,.46],[-.21,.46],[.21,.46],[0,-.46],[-.21,-.46],[.21,-.46]];
    if(overview)positions.push([0,.14],[0,-.14],[0,.65],[0,-.65]);
    else for(const d of [.35,-.35,.57,-.57])for(const f of [0,-.32,.32])positions.push([f,d]);
    let result,border;
    for(const value of new Set(variants)){
      const label=panel(ctx,(g.off?'Стоп · ':'')+value,Math.min(width-30,clamp(span*.82,78,265)),tiny?10:overview?12:13,true,tiny);
      if(!label)continue;
      if(outside)result=outside(g,label,free,taken);
      if(result)break;
      for(const [f,d] of positions){
        const [x,y]=point(f,d);
        const q=box(x,y,label.w,label.h);
        if(!free(q))continue;
        if(!clear(q)){
          // At intermediate zoom a perimeter may be ringed by pipes.
          // Allow a compact name along that curb, never on a vessel.
          if(!close&&value===name&&Math.abs(d)>.4&&!steel.some(b=>overlap(q,b,1)))border??={q,label};
          continue;
        }
        result={q,label};break;
      }
      if(result)break;
    }
    result??=border;
    if(result)place(result.q,{...result.label,kind:'plot',id:g.id,active,off:g.off,
      points:result.points,dispatch:g.type?.startsWith('dispatch:')});
  }
  // Label the actual silhouette. A short leader ends on the upper or lower
  // rim of the sprite, never at an arbitrary point on the ground plane.
  if(close){
    const priority=o=>o.u===focus?.item?4:(o.u.group===group?2:0)+(o.u.large?1:0);
    bodies.sort((a,b)=>priority(b)-priority(a));
    for(const o of bodies){
      const {u,top,bottom,x}=o;
      if(u.port||bottom<0||top>height||x<-34||x>width+34)continue;
      const active=u===focus?.item;
      const text=(u.off?'Стоп · ':'')+(u.type==='keroseneStripper'&&u.node.key==='kero'
        ?'Отпарка керосина':u.label||u.node.label||u.node.id);
      for(const max of [clamp(k*133,108,206),108,80]){
        const label=panel(ctx,text,max,k>1.5?12:11,false,true);
        if(!label)continue;
        const found=unitTag(o,label,free,clear,steel,taken);
        if(found){
          place(found.q,{...label,kind:'unit',id:u.node.id,active,points:found.points});
          break;
        }
      }
    }
  }
  // Letters read left-to-right on both sloping axes. Only the chevron
  // follows the flow direction. Offset the baseline clear of the insulation.
  runs.sort((a,b)=>Number(b.active)-Number(a.active)||b.spans[0].a-a.spans[0].a);
  const f=font(600,k>=1.35?13:12);
  ctx.font=f;
  for(const {pipe,active,spans} of runs){
    const {short,narrow,color}=pipe.name;
    let placed=false;
    for(const text of new Set([short,narrow].filter(Boolean))){
      const w=ctx.measureText(text).width+19,h=17;
      for(const span of spans){
        if(span.a<w/2+4)break;
        const dir=span.c<0?-1:1,c=span.c*dir,s=span.s*dir;
        for(const t of [0,-.5,.5,-.94,.94]){
          const d=t*(span.a-w/2-3),x=span.x+d*c,y=span.y+d*s;
          for(const side of [-1,1]){
            const gap=side*(12+k*3);
            const q=box(x-gap*s,y+gap*c,w,h,c,s);
            if(!free(q)||!clear(q))continue;
            if(!active&&tags.some(tag=>tag.text===text&&Math.hypot(q.x-tag.x,q.y-tag.y)<240))continue;
            // A label on the far side of another pipe implies the wrong source.
            const corridor=box(x-gap*s/2,y+gap*c/2,w,Math.abs(gap),c,s);
            if(steel.some(b=>overlap(corridor,b))||tubes.some(b=>overlap(corridor,b)&&
                Math.abs((b.x-x)*s-(b.y-y)*c)>.1))continue;
            place(q,{kind:'pipe',font:f,text,dir,color,active,id:pipe.id,
              anchor:{x:cx+(x-width/2)/k,y:cy+(y-height/2)/k}});
            placed=true;break;
          }
          if(placed)break;
        }
        if(placed)break;
      }
      if(placed)break;
    }
  }
  return tags;
}

export function namePipes(yard,edges){
  for(const pipe of yard.pipes){
    const name=streamName(edges.get(pipe.id));
    // The overview identifies the service. The detail panel reports whether
    // the line is empty, once, alongside its number and exact contents.
    if(name.empty)for(const key of ['short','narrow'])name[key]=name[key]?.replace(/ · пусто$/, '');
    pipe.name=name;
  }
}

function flowText(ctx,t){
  ctx.rotate(Math.atan2(t.s,t.c));
  ctx.lineJoin='round';
  ctx.lineWidth=3.7;ctx.strokeStyle='#051423';
  ctx.strokeText(t.text,-6*t.dir,0);
  ctx.fillStyle=t.active?'#ffffff':t.color;
  ctx.fillText(t.text,-6*t.dir,0);
  const end=t.dir*(t.a-3);
  ctx.beginPath();ctx.moveTo(end-5*t.dir,-4);ctx.lineTo(end,0);ctx.lineTo(end-5*t.dir,4);
  ctx.lineWidth=4.5;ctx.stroke();
  ctx.lineWidth=1.8;ctx.strokeStyle=ctx.fillStyle;ctx.stroke();
}

export function paintTourLabels(ctx,tags){
  ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
  for(const t of tags){
    ctx.save();
    if(t.points){
      const [x,y,u,v]=t.points;
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);
      ctx.lineWidth=3;ctx.strokeStyle='#071625c9';ctx.stroke();
      ctx.lineWidth=1;ctx.strokeStyle='#acceeb';ctx.stroke();
      ctx.beginPath();ctx.arc(x,y,2,0,2*Math.PI);ctx.fillStyle='#c9eaff';ctx.fill();
    }
    ctx.translate(t.x,t.y);ctx.font=t.font;
    if(t.kind==='pipe')flowText(ctx,t);
    else{
      const plot=t.kind==='plot',a=t.a,b=t.b;
      const tint=t.off?'#ffb593':t.active?'#6effee':t.dispatch?'#ffd393':'#82e2ed';
      const bevel=plot?5:2;
      ctx.beginPath();ctx.moveTo(-a+bevel,-b);ctx.lineTo(a,-b);ctx.lineTo(a,b-bevel);
      ctx.lineTo(a-bevel,b);ctx.lineTo(-a,b);ctx.lineTo(-a,-b+bevel);ctx.closePath();
      ctx.fillStyle=plot?'#08202df5':'#081726de';ctx.fill();
      ctx.lineWidth=t.active?1.4:1;ctx.strokeStyle=t.active?tint:plot?tint+'a6':'#799cb966';ctx.stroke();
      ctx.fillStyle=plot||t.active?tint:'#e1ecfa';
      t.rows.forEach((row,i)=>ctx.fillText(row,0,.5+(i-(t.rows.length-1)/2)*(t.size+2)));
    }
    ctx.restore();
  }
  ctx.restore();
}

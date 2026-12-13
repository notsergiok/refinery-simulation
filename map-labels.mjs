import {COLORS,M,MATERIALS} from './scenario-data.mjs';
import {streamColor} from './qualitative-animation.mjs';

const compactNames={
  [M.naphtha]:'Нафта', [M.distillate]:'Дистилляты', [M.atmosphericResidue]:'Атм. остаток',
  [M.visResidue]:'Остаток висбрекинга', [M.vgo]:'ВГО', [M.sweetNaphtha]:'Очищенная нафта',
  [M.sweetDiesel]:'Дизельный компонент', [M.diesel]:'Депараф. ДТ', [M.cokerHeavy]:'Газойль коксования',
  [M.lubeOil]:'Смазочное масло', [M.calcinedCoke]:'Прокалённый кокс', [M.electrode]:'Электроды',
  [M.richGas]:'Водородсод. газ', [M.acidGas]:'Сероводород', [M.loss]:'Потери',
};
const kinds={liquid:'Жидкий поток',gas:'Газовый поток',heavy:'Тяжёлый поток',solid:'Твёрдый продукт',all:'Смесь'};
const plotNames={source:'Приём нефти',intermediate:'Промпарк',gasoline:'Бензиновая',diesel:'Дизельная',
  blend:'Смешение',coker:'Коксование',utility:'Водород и вода',offsites:'ОЗХ',tank:'Товарный парк',market:'Ж/д отгрузка'};
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const rect=(x,y,w,h)=>[x,y,x+w,y+h];
const overlaps=(a,b,pad=0)=>a[0]<b[2]+pad && a[2]>b[0]-pad && a[1]<b[3]+pad && a[3]>b[1]-pad;
const streamFont='550 11px Inter, system-ui, sans-serif';

// A pipe's annotation changes only when its visible material identity changes.
// A moving front can leave different compositions in its four transport cells.
export function streamIdentity(edge) {
  if(edge.schematic) return 'ref|'+edge.label+'|'+edge.streamType;
  const cells=edge.cells || [],amounts=[];
  for(const cell of cells) for(let i=0;i<cell.length;i++) if(cell[i]>1e-10) amounts[i]=(amounts[i] || 0)+cell[i];
  const ids=[];for(let i=0;i<amounts.length;i++) if(amounts[i]>0) ids.push(i);
  ids.sort((a,b)=>amounts[b]-amounts[a] || a-b);
  const shown=ids.length?ids:edge.materials || [];
  // Only the two leading names and the count of other constituents are inked.
  return [ids.length?'live':'empty',shown.slice(0,2).join(','),Math.max(0,shown.length-2),edge.label || '',
    shown.length?'':edge.kind].join('|');
}

export function streamName(edge,key=streamIdentity(edge)) {
  if(edge.schematic) return {text:edge.label || 'Связь по схеме',short:edge.label || 'Связь по схеме',color:streamColor(edge.streamType)};
  const [state,parts,remaining]=key.split('|'),ids=parts ? parts.split(',').map(Number) : [];
  const extra=Number(remaining) || 0;
  const compact=i=>compactNames[i] || MATERIALS[i];
  const join=names=>names.join(' + ')+(extra?' +'+extra:'');
  const content=join(ids.map(i=>MATERIALS[i])),compactContent=join(ids.map(compact));
  const listed=edge.label?.trim();
  const name=listed && listed!==content && content ? listed+' · '+content : listed || content || kinds[edge.kind] || 'Поток';
  const short=listed || compactContent || kinds[edge.kind] || 'Поток';
  const suffix=state==='empty'?' · пусто':'';
  const narrow=ids.length>1 ? (listed || compact(ids[0])+' +'+(ids.length+extra-1))+suffix : short+suffix;
  return {text:name+suffix,short:short+suffix,narrow,color:ids.length?COLORS[ids[0]]:'#8da4ba',empty:state==='empty'};
}

// The pinned caption is visible even if panning has moved its entire pipe
// offscreen or only a tiny, unlabelled fraction of its route remains visible.
export function watchStreamNames(visible,pinned) {
  const entries=visible.map(({edge,key})=>({edge,key}));
  if(pinned && !entries.some(p=>p.edge===pinned)) entries.push({edge:pinned,key:streamIdentity(pinned)});
  return ()=>entries.some(p=>streamIdentity(p.edge)!==p.key);
}

// Clip a straight span without moving its apparent direction or its anchor.
function clipped(ax,ay,bx,by,b) {
  const dx=bx-ax,dy=by-ay;
  let t0=0,t1=1;
  for(const [p,d,lo,hi] of [[ax,dx,b[0],b[2]],[ay,dy,b[1],b[3]]]) {
    if(!d) {if(p<lo || p>hi) return null;continue;}
    const l=(lo-p)/d,h=(hi-p)/d;t0=Math.max(t0,Math.min(l,h));t1=Math.min(t1,Math.max(l,h));
    if(t0>t1) return null;
  }
  return [ax+dx*t0,ay+dy*t0,ax+dx*t1,ay+dy*t1];
}

// Screen-space bins bound the cost of checking a candidate against long
// bundles of pipes. Stamps deduplicate shapes that occupy several bins.
class Index {
  bins=new Map();stamp=0;
  scan(box,fn) {
    for(let y=Math.floor(box[1]/64);y<=Math.floor(box[3]/64);y++)
      for(let x=Math.floor(box[0]/64);x<=Math.floor(box[2]/64);x++) if(fn(y*65536+x)) return true;
    return false;
  }
  add(box,line=null,id=null) {
    const item={box,line,id,stamp:0};
    this.scan(box,key=>{let bin=this.bins.get(key);if(!bin){bin=[];this.bins.set(key,bin);}bin.push(item);});
  }
  hit(box,except) {
    const stamp=++this.stamp;
    return this.scan(box,key=>{
      for(const q of this.bins.get(key) || []) {
        if(q.stamp===stamp || (except!==undefined && q.id===except)) continue;
        q.stamp=stamp;
        if(overlaps(box,q.box) && (!q.line || clipped(...q.line,box))) return true;
      }
      return false;
    });
  }
}
const expanded=(b,r)=>[b[0]-r,b[1]-r,b[2]+r,b[3]+r];
const measure=(c,str)=>Math.ceil(c.measureText(str).width);
function fitText(c,value,limit) {
  if(measure(c,value)<=limit) return value;
  let lo=0,hi=value.length;
  while(lo<hi) {const mid=Math.ceil((lo+hi)/2);if(measure(c,value.slice(0,mid)+'…')<=limit)lo=mid;else hi=mid-1;}
  return lo>=2?value.slice(0,lo).trimEnd()+'…':'';
}
function wrap(c,value,max) {
  const rows=[''];
  for(const word of value.split(/\s+/)) {
    const i=rows.length-1,whole=rows[i]?rows[i]+' '+word:word;
    if(i===0 && rows[i] && measure(c,whole)>max) rows.push(word);else rows[i]=whole;
  }
  return rows.map(t=>fitText(c,t,max)).filter(Boolean);
}

function placeZone(c,{group:g,color},view,groupTexts) {
  const {width,height,screenX,screenY,scale}=view;
  const left=Math.max(3,screenX(g.x-g.width/2)),right=Math.min(width-3,screenX(g.x+g.width/2));
  const top=screenY(g.y-g.height/2),size=scale<.24?10:11,bh=size+6;
  if(top+g.head*scale<0||top+bh>height)return null;
  const font='650 '+size+'px Inter, system-ui, sans-serif';
  c.font=font;
  const max=right-left-12;
  const label=g.label+(g.ids.size>1?' · '+g.ids.size:'');
  const rows=[fitText(c,measure(c,label)<=max?label:g.shortLabel,max)];
  if(!rows[0])return null;
  const bw=measure(c,rows[0])+12;
  const y=Math.max(2,top+(g.head*scale-bh)/2);
  for(const x of [left+(right-left-bw)/2,left,right-bw]){
    const box=rect(x,y,bw,bh);
    if(!groupTexts.hit(box))return {box,rows,font,fontSize:size,color,zone:true};
  }
  return null;
}

function placePlot(c,item,view,hard,groupTexts) {
  const {group:g,offline,active}=item,{width,height,scale,screenX,screenY}=view;
  const pad=scale<.2&&g.shortLabel&&!item.zone?1:3;
  const x0=Math.max(4,screenX(g.x-g.width/2)+pad),y0=Math.max(4,screenY(g.y-g.height/2)+pad);
  const x1=Math.min(width-4,screenX(g.x+g.width/2)-pad),y1=Math.min(height-4,screenY(g.y+g.height/2)-pad);
  const w=x1-x0,h=y1-y0;if(w<24||h<13)return null;
  if(item.zone)return placeZone(c,item,view,groupTexts);
  const full=(offline?'Стоп · ':'')+(g.label || g.type);
  const short=(offline?'Стоп · ':'')+(g.shortLabel || plotNames[g.type] || g.label || g.type);
  const overview=scale<.38,tiny=overview&&g.shortLabel&&(h<20||w<54);
  const fontSize=tiny?Math.min(9,Math.max(8,Math.floor(h)-7)):overview?11:12;
  const font=(active?'700 ':'600 ')+fontSize+'px Inter, system-ui, sans-serif';c.font=font;
  const max=Math.min(w-12,overview?w:400);
  // A clipped suffix can turn two different product grades into the same
  // label. Fit compact designations in full when modest compression suffices.
  const compact=overview&&g.shortLabel&&measure(c,short)<=max*1.4;
  const title=g.shortLabel||measure(c,full)>max?short:full;
  const rows=compact?[short]:overview?[fitText(c,title,max)].filter(Boolean):wrap(c,full,max);
  if(!rows.length) return null;
  const bw=Math.min(w,Math.max(...rows.map(t=>measure(c,t)))+12),bh=5+rows.length*(fontSize+2);
  if(bh>h) return null;
  const left=x0+Math.min(4,Math.max(0,w-bw)),right=x1-bw,top=y0+Math.min(3,Math.max(0,h-bh));
  const xs=[left,right,(left+right)/2],ys=[top,Math.min(top+bh+3,y1-bh),y1-bh];
  let fallback=null;
  for(const y of ys) for(const x of xs) {
    const box=rect(clamp(x,x0,x1-bw),clamp(y,y0,y1-bh),bw,bh);
    if(groupTexts.hit(box)) continue;
    const color=g.type?.startsWith('dispatch:')?'#ffc378':g.type?.startsWith('import:')?'#58e1d4':item.color;
    const tag={box,rows,font,fontSize,color,active,offline};
    if(!hard.hit(box)) return tag;
    fallback??=tag;
  }
  // In an overview a plot's name takes precedence over its miniature symbols.
  return overview?fallback:null;
}

function clippedSpans(item,view,tracks) {
  const points=item.r.centerline || item.r.points, spans=[];
  const {screenX,screenY,width,height}=view, bounds=[3,3,width-3,height-3];
  for(let i=1;i<points.length;i++) {
    const a=points[i-1],b=points[i];
    const line=clipped(screenX(a[0]),screenY(a[1]),screenX(b[0]),screenY(b[1]),bounds);
    if(!line)continue;
    const [x,y,x1,y1]=line,dx=x1-x,dy=y1-y,length=Math.hypot(dx,dy);
    if(length<.1)continue;
    const box=expanded([Math.min(x,x1),Math.min(y,y1),Math.max(x,x1),Math.max(y,y1)],1.8);
    tracks.add(box,line,item.edge.id);
    if(length>=7) spans.push({x,y,dx,dy,length});
  }
  return spans.sort((a,b)=>b.length-a.length);
}

function bestTag(item,view,c,hard,tracks) {
  const {scale,width,height}=view,{edge,info,highlight}=item;
  const label=scale>=1.15 || highlight ? info.text : info.short;
  const variants=[...new Set([label,info.short,info.narrow].filter(Boolean))];
  let best=null,bestCost=Infinity;
  const gap=5+Math.min(9,scale*2.7),distant=scale<.68;
  for(const [variant,text] of variants.entries()) {
    const name=fitText(c,text,Math.min(260,width*.65));if(!name)continue;
    const w=measure(c,name)+21,h=17;
    for(const span of item.spans.slice(0,12)) {
      const horizontal=Math.abs(span.dx)>=Math.abs(span.dy);
      if(!highlight && distant && span.length<(edge.groupId?75:52))continue;
      for(const f of [.5,.26,.74,.1,.9]) {
        const x=span.x+span.dx*f,y=span.y+span.dy*f;
        if(hard.hit(rect(x-1,y-1,2,2)) || tracks.hit(rect(x-1,y-1,2,2),edge.id)) continue;
        for(const rotate of horizontal?[false]:[false,true]) {
          const bw=rotate?h:w,bh=rotate?w:h;
          if(rotate && span.length<bh*.7) continue;
          const offsets=highlight || !distant ? [0,19,39,65] : [0,19];
          for(const extra of offsets) for(const dir of [-1,1]) for(const slide of [0,-.44,.44]) {
            const tx=horizontal?x-bw*(.5+slide):dir>0?x+gap+extra:x-gap-extra-bw;
            const ty=horizontal?(dir>0?y+gap+extra:y-gap-extra-bh):y-bh*(.5+slide);
            if(tx<3||ty<3||tx+bw>width-3||ty+bh>height-3)continue;
            const penalty=variant*18+extra*.85+Math.abs(slide)*9+Math.abs(.5-f)*9+(rotate?14:0)+
              (horizontal && dir>0?2:0)+Math.min(12,180/span.length);
            if(penalty>=bestCost)continue;
            const box=rect(tx,ty,bw,bh),padded=expanded(box,2);
            if(hard.hit(padded)||tracks.hit(padded))continue;
            const fx=clamp(x,tx+2,tx+bw-2),fy=clamp(y,ty+2,ty+bh-2);
            const leader=[Math.min(x,fx),Math.min(y,fy),Math.max(x,fx),Math.max(y,fy)];
            if(extra>0 && hard.hit(expanded(leader,.5)))continue;
            bestCost=penalty;best={box,x,y,fx,fy,rotate,name,w,h,color:info.color,empty:info.empty,
              dx:span.dx/span.length,dy:span.dy/span.length,selected:highlight,edge:edge.id};
          }
        }
      }
    }
  }
  return best;
}

export function layoutAnnotations(c,view) {
  const {pipes,groups,obstacles,controls,scale}=view;
  const hard=new Index(),tracks=new Index(),groupTexts=new Index();
  for(const b of controls) {hard.add(b);groupTexts.add(b);}
  for(const b of obstacles) hard.add(b);
  const plots=[];
  for(const item of groups) {
    const tag=placePlot(c,item,view,hard,groupTexts);
    if(tag) {plots.push(tag);hard.add(tag.box);groupTexts.add(tag.box);}
  }
  const streams=[],watched=[];
  if(scale<.43 && !pipes.some(p=>p.highlight))return {plots,streams,watched};
  for(const item of pipes) {
    const spans=clippedSpans(item,view,tracks);
    if(!spans.length || (scale<.43 && !item.highlight))continue;
    if(!item.highlight && scale<.68 && spans[0].length<(item.edge.groupId?75:52))continue;
    const key=streamIdentity(item.edge),info=streamName(item.edge,key);
    watched.push({...item,key,info,spans});
  }
  // Short connections have fewer possible anchors. Reserve their space before
  // placing flexible long trunk labels; the inspected connection always leads.
  watched.sort((a,b)=>Number(b.highlight)-Number(a.highlight) || a.spans[0].length-b.spans[0].length);
  c.font=streamFont;
  for(const item of watched) {
    const tag=bestTag(item,view,c,hard,tracks);
    if(tag) {streams.push(tag);hard.add(expanded(tag.box,2));}
  }
  return {plots,streams,watched};
}

export function paintAnnotations(c,layout) {
  c.textAlign='left';c.textBaseline='middle';
  for(const t of layout.plots) {
    const [x,y,r,b]=t.box;
    c.fillStyle='#0a1422';c.fillRect(x,y,r-x,b-y);
    c.strokeStyle=t.zone?t.color:'#26384b';c.lineWidth=.7;c.strokeRect(x+.35,y+.35,r-x-.7,b-y-.7);
    c.fillStyle=t.offline?'#ec9aac':t.color;c.fillRect(x+.4,y+3,2.1,b-y-6);
    c.fillStyle=t.zone?t.color:t.offline?'#ffbcc1':t.active?'#aff7ff':'#d0deef';c.font=t.font;
    t.rows.forEach((s,i)=>c.fillText(s,x+7,y+3+(i+.5)*(t.fontSize+2),r-x-11));
  }
  c.font=streamFont;
  for(const t of layout.streams) {
    const [x,y,r,b]=t.box;
    c.strokeStyle=t.selected?'#8aeeff':t.color;c.lineWidth=t.selected?1.4:1;
    c.beginPath();c.moveTo(t.x,t.y);c.lineTo(t.fx,t.fy);c.stroke();
    c.save();c.translate((x+r)/2,(y+b)/2);if(t.rotate)c.rotate(-Math.PI/2);
    c.fillStyle=t.selected?'#10293b':'#0a1523';c.fillRect(-t.w/2,-t.h/2,t.w,t.h);
    c.strokeStyle=t.selected?'#69e7ff':'#344a5c';c.lineWidth=.8;c.strokeRect(-t.w/2+.4,-t.h/2+.4,t.w-.8,t.h-.8);
    c.save();c.translate(-t.w/2+8,0);c.rotate(Math.atan2(t.dy,t.dx)+(t.rotate?Math.PI/2:0));
    c.strokeStyle=t.empty?'#8295ac':t.color;c.lineWidth=1.55;c.beginPath();c.moveTo(-3.4,0);c.lineTo(3.2,0);
    c.moveTo(.4,-2.7);c.lineTo(3.2,0);c.lineTo(.4,2.7);c.stroke();c.restore();
    c.fillStyle=t.selected?'#d8faff':t.empty?'#a1aec2':'#d1deef';c.fillText(t.name,-t.w/2+15,.4);c.restore();
  }
}

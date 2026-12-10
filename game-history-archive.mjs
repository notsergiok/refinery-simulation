import {deltaDictionary,difference,applyDifference} from './game-history-delta.mjs';
// Closed records use lossless JSON/UTF-8 LZ blocks. Active records stay plain
// and writable. This synchronous codec works in a file:// Safari session too.
const encoder=new TextEncoder(),decoder=new TextDecoder();
const unpacked=new WeakMap();
const HASH_SIZE=65536;
function hash(bytes,i){return (Math.imul((bytes[i]<<16)^(bytes[i+1]<<8)^bytes[i+2],2654435761)>>>16);}
function base64(bytes){
  const chunks=[];
  for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
  return btoa(chunks.join(''));
}
export function packHistory(value){const json=JSON.stringify(value);return compress(json,encoder.encode(json));}
function compress(json,src){
  if(src.length<256)return {json};
  const last=new Int32Array(HASH_SIZE),out=new Uint8Array(src.length+Math.ceil(src.length/128)+8);
  let pos=0,literal=0,w=0;
  function flush(until){
    while(literal<until){const size=Math.min(128,until-literal);out[w++]=size-1;out.set(src.subarray(literal,literal+size),w);w+=size;literal+=size;}
  }
  while(pos+4<=src.length){
    const h=hash(src,pos),prior=last[h]-1;last[h]=pos+1;
    if(prior>=0&&pos-prior<=65535&&src[pos]===src[prior]&&src[pos+1]===src[prior+1]&&src[pos+2]===src[prior+2]&&src[pos+3]===src[prior+3]){
      let len=4;const limit=Math.min(131,src.length-pos);
      while(len<limit&&src[pos+len]===src[prior+len])len++;
      flush(pos);out[w++]=128+len-4;const offset=pos-prior;out[w++]=offset&255;out[w++]=offset>>8;
      pos+=len;literal=pos;
    }else pos++;
  }
  flush(src.length);
  if(w*4/3>=json.length)return {json};
  return {bytes:src.length,lz:base64(out.subarray(0,w))};
}
const dictionaries=new WeakMap();
function packDay(cal,series,value,base,key){
  if(!base)return packHistory(value);
  let cache=dictionaries.get(cal);if(!cache){cache={};dictionaries.set(cal,cache);}
  if(cache[series]?.key!==key){const data=encoder.encode(JSON.stringify(unpackHistory(base)));cache[series]={key,dict:deltaDictionary(data)};}
  const dict=cache[series].dict;if(!dict)return packHistory(value);
  const json=JSON.stringify(value),bytes=encoder.encode(json),patch=difference(bytes,dict);
  const candidate={bytes:bytes.length,base:key,patch:base64(patch)};
  if(candidate.patch.length+40<json.length*.13)return candidate;
  const ordinary=compress(json,bytes);
  return candidate.patch.length+40<(ordinary.json??ordinary.lz).length*.68?candidate:ordinary;
}
export function unpackHistory(box,base){
  if(!box)return null;
  const cached=unpacked.get(box)?.deref?.();if(cached)return cached;
  let value;
  if(box.patch!=null){
    if(!base||base.patch!=null)throw new Error('Отсутствует недельная опорная запись');
    const dictionary=encoder.encode(JSON.stringify(unpackHistory(base)));
    value=JSON.parse(decoder.decode(applyDifference(atob(box.patch),box.bytes,dictionary)));
  }else if(box.json!=null)value=JSON.parse(box.json);
  else {
    const encoded=atob(box.lz),out=new Uint8Array(box.bytes);let r=0,w=0;
    while(r<encoded.length){const tag=encoded.charCodeAt(r++);
      if(tag<128){for(let i=0;i<=tag;i++)out[w++]=encoded.charCodeAt(r++);}
      else{const len=tag-128+4,offset=encoded.charCodeAt(r++)+(encoded.charCodeAt(r++)<<8);
        if(offset>w||!offset||w+len>out.length)throw new Error('Повреждён архив балансов');
        for(let i=0;i<len;i++){out[w]=out[w-offset];w++;}}
    }
    if(w!==out.length)throw new Error('Неполная запись баланса');
    value=JSON.parse(decoder.decode(out));
  }
  if(typeof WeakRef==='function')unpacked.set(box,new WeakRef(value));
  return value;
}
export const DAY_SECONDS=86400;
export const PERIOD_SECONDS={day:DAY_SECONDS,week:7*DAY_SECONDS,month:30*DAY_SECONDS,year:360*DAY_SECONDS};
// A closed interval and each physical snapshot are immutable. IndexedDB can
// persist these boxes once and share the same midnight snapshot among reports.
const kinds=Object.keys(PERIOD_SECONDS),coarse=kinds.slice(1);
const clockIndex=(time,kind)=>Math.floor(time/PERIOD_SECONDS[kind]);
function opened(kind,time,data){return {index:clockIndex(time,kind),start:time,end:null,data};}
export function createCalendar(time,snapshot,newData){
  return {version:1,startedAt:time,open:Object.fromEntries(kinds.map(k=>[k,opened(k,time,newData())])),
    closed:Object.fromEntries(kinds.map(k=>[k,[]])),snapshots:{[time]:packHistory(snapshot)}};
}
function archive(calendar,kind,end){
  const row=calendar.open[kind],list=calendar.closed[kind];
  let base=null,baseIndex=null;
  if(kind==='day'){
    const weekStart=row.index-row.index%7;
    for(let i=list.length-1;i>=0&&list[i].index>=weekStart;i--){
      if(!list[i].packed.patch){base=list[i].packed;baseIndex=list[i].index;break;}
    }
  }
  list.push({index:row.index,start:row.start,end,packed:packDay(calendar,kind,row.data,base,baseIndex)});
}
export function rotateCalendar(cal,time,snapshot,newData,merge){
  const day=cal.open.day;
  if(day.index===clockIndex(time,'day'))return;
  const weekStart=Math.floor(time/PERIOD_SECONDS.week)*PERIOD_SECONDS.week;
  let base=null,baseTime=null;
  for(let t=time-DAY_SECONDS;t>=weekStart;t-=DAY_SECONDS){
    const candidate=cal.snapshots[t];
    if(candidate&&!candidate.patch){base=candidate;baseTime=t;break;}
  }
  cal.snapshots[time]=packDay(cal,'snapshots',snapshot,base,baseTime);
  archive(cal,'day',time);
  for(const kind of coarse){
    merge(cal.open[kind].data,day.data);
    if(cal.open[kind].index!==clockIndex(time,kind)){
      archive(cal,kind,time);cal.open[kind]=opened(kind,time,newData());
    }
  }
  cal.open.day=opened('day',time,newData());
}
export function calendarPeriods(cal,kind){return [...cal.closed[kind].map(row=>row.index),cal.open[kind].index];}
function historicRow(rows,index){
  let low=0,high=rows.length-1;
  while(low<=high){const mid=Math.floor((low+high)/2),row=rows[mid];if(row.index===index)return row;if(row.index<index)low=mid+1;else high=mid-1;}
  return null;
}
function readSnapshot(cal,time){const box=cal.snapshots[time];return unpackHistory(box,cal.snapshots[box?.base]);}
export function calendarSlice(cal,kind,index,clock,liveSnapshot){
  const open=cal.open[kind],isOpen=open.index===index;
  const rec=isOpen?open:historicRow(cal.closed[kind],index);if(!rec)return null;
  const data=isOpen?(kind==='day'?[open.data]:[open.data,cal.open.day.data]):[unpackHistory(rec.packed,rec.packed.base==null?null:historicRow(cal.closed[kind],rec.packed.base)?.packed)];
  return {start:rec.start,end:rec.end??clock,closed:!isOpen,data,
    opening:readSnapshot(cal,rec.start),closing:isOpen?liveSnapshot():readSnapshot(cal,rec.end)};
}

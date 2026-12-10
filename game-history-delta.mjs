// A daily box may refer directly to the self-contained start of its week.
// Matches address that immutable byte string, never another delta. An isolated
// historic day therefore needs at most one extra record to decode.
function hash(bytes,i){
  const key=(bytes[i]<<24)^(bytes[i+1]<<16)^(bytes[i+2]<<8)^bytes[i+3];
  return Math.imul(key^(key>>>16),2654435761)>>>16;
}
export function deltaDictionary(bytes){
  if(bytes.length>0xffffff)return null;
  const positions=new Int32Array(65536);
  for(let i=0;i+4<=bytes.length;i++)positions[hash(bytes,i)]=i+1;
  return {bytes,positions};
}
export function difference(src,dictionary){
  const {bytes,positions}=dictionary,out=new Uint8Array(src.length+Math.ceil(src.length/128)+6);
  let pos=0,literal=0,w=0,shift=0;
  function flush(until){while(literal<until){const len=Math.min(128,until-literal);out[w++]=len-1;out.set(src.subarray(literal,literal+len),w);literal+=len;w+=len;}}
  function match(a,b){return b>=0&&b+4<=bytes.length&&src[a]===bytes[b]&&src[a+1]===bytes[b+1]&&src[a+2]===bytes[b+2]&&src[a+3]===bytes[b+3];}
  while(pos+6<=src.length){
    let ref=pos+shift;
    if(!match(pos,ref)){ref=positions[hash(src,pos)]-1;if(!match(pos,ref)){pos++;continue;}}
    const limit=Math.min(src.length-pos,bytes.length-ref,65535);let length=4;
    while(length<limit&&src[pos+length]===bytes[ref+length])length++;
    if(length<6){pos++;continue;}
    flush(pos);out[w++]=length<133?128+length-6:255;
    if(length>=133){out[w++]=length&255;out[w++]=length>>8;}
    out[w++]=ref&255;out[w++]=(ref>>8)&255;out[w++]=ref>>>16;
    shift=ref-pos;pos+=length;literal=pos;
  }
  flush(src.length);return out.subarray(0,w);
}
export function applyDifference(raw,size,dictionary){
  const out=new Uint8Array(size);let r=0,w=0;
  while(r<raw.length){const tag=raw.charCodeAt(r++);
    if(tag<128){const len=tag+1;if(w+len>size||r+len>raw.length)throw new Error('Повреждён фрагмент истории');for(let i=0;i<len;i++)out[w++]=raw.charCodeAt(r++);}
    else{const len=tag===255?raw.charCodeAt(r++)+(raw.charCodeAt(r++)<<8):tag-128+6;
      const pos=raw.charCodeAt(r++)+(raw.charCodeAt(r++)<<8)+(raw.charCodeAt(r++)<<16);
      if(w+len>size||pos+len>dictionary.length||r>raw.length)throw new Error('Повреждён фрагмент истории');
      out.set(dictionary.subarray(pos,pos+len),w);w+=len;}
  }
  if(w!==size)throw new Error('Неполный фрагмент истории');return out;
}

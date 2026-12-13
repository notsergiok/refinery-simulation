// The drawing is indexed by exact topology and positions. A changed pipeline,
// moved apparatus or edited plot invalidates it without touching physical data.
import drawings from './reference-layout-data.mjs';

export function topology(w){
  return [
    w.groups.map(g=>[g.id,g.type,g.width,g.height,g.offsiteZone]),
    w.nodes.map(n=>[n.id,n.groupId,n.equipmentType]),
    w.edges.map(e=>[e.id,e.from,e.to])
  ];
}
export function positions(w){
  return [...w.groups,...w.nodes].map(p=>[p.x,p.y]);
}

function match(w,key,version){
  const data=Object.hasOwn(drawings,key)&&drawings[key];
  const coordinates=data?.[version]?.positions;
  if(!coordinates||w.nodes.length+w.groups.length!==coordinates.length)return null;
  if(![...w.groups,...w.nodes].every((p,i)=>p.x===coordinates[i][0]&&p.y===coordinates[i][1]))return null;
  return JSON.stringify(topology(w))===JSON.stringify(data.topology)?data:null;
}

function drawing(w,key,data,version){
  const {positions,zones}=data[version];
  const point=(item,i)=>({id:item.id,x:positions[i][0],y:positions[i][1]});
  return {
    routing:'reference:'+key+':'+version,zones:zones?.map(z=>({kind:z.kind,members:[...z.members]})),
    groups:w.groups.map((g,i)=>({...point(g,i),width:g.width,height:g.height})),
    nodes:w.nodes.map((n,i)=>point(n,i+w.groups.length))
  };
}

export function initialReferenceLayout(w){
  const key=w.reference?.mode,data=match(w,key,'initial');
  return data?drawing(w,key,data,'process'):null;
}

function saved(w){
  if(typeof w.layoutRouting!=='string'||!w.layoutRouting.startsWith('reference:'))return null;
  const [,key,version]=w.layoutRouting.split(':');
  if(version!=='process'&&version!=='offsites')return null;
  const data=match(w,key,version);
  return data?{key,version,data}:null;
}

export function referencePlan(w,grouped){
  const cache=saved(w);
  if(!cache)return null;
  return drawing(w,cache.key,cache.data,grouped?'offsites':'process');
}

export function referenceCenterlines(w){
  const cache=saved(w);
  if(!cache)return null;
  const lines=cache.data[cache.version].lines;
  return new Map(w.edges.map((e,i)=>[e.id,lines[i].map(([x,y])=>[x,y])]));
}

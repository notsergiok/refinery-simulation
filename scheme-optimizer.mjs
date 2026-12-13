import {canGroupOffsites} from './offsite-layout.mjs';
import {canOptimizeScheme, captureSchemeLayout, searchLayouts} from './scheme-layout-search.mjs';
export {canOptimizeScheme, captureSchemeLayout} from './scheme-layout-search.mjs';

export function layoutSignature(world) {
  return JSON.stringify([
    (world.groups || []).map(g=>[g.id,g.type,g.offsiteId,g.offsiteZone]),
    (world.serviceDependencies??[]).map(d=>[d.serviceId,d.dependentId]),
    world.nodes.map(n=>[n.id,n.groupId]),
    world.edges.map(e=>[e.id,e.from,e.to]),
  ]);
}

// Stocks, state of the equipment, and pipe transport cells can keep changing
// while the routing worker is running. It needs only the drawing and its graph.
function drawing(world) {
  return {
    layoutRouting:world.layoutRouting,offsiteZones:world.offsiteZones,
    serviceDependencies:world.serviceDependencies,
    groups:(world.groups || []).map(({id,type,label,x,y,width,height,offsiteId,offsiteZone})=>({id,type,label,x,y,width,height,offsiteId,offsiteZone})),
    nodes:world.nodes.map(({id,type,process,equipmentType,groupId,key,label,apparatusId,inputs,outputs,x,y})=>
      ({id,type,process,equipmentType,groupId,key,label,apparatusId,inputs,outputs,x,y})),
    edges:world.edges.map(({id,from,to,kind,materials,groupId,schematic,streamType})=>
      ({id,from,to,kind,materials,groupId,schematic,streamType})),
  };
}

function geometryIndex(items, live, isGroup) {
  if(items.length!==live.length) throw new Error('Состав схемы изменился.');
  const index=new Map(items.map(item=>[item.id,item]));
  for(const {id} of live) {
    const p=index.get(id);
    if(!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
        (isGroup && !(Number.isFinite(p.width) && p.width>0 && Number.isFinite(p.height) && p.height>0)))
      throw new Error('Не удалось применить расположение объектов.');
  }
  return index;
}

export function applySchemeLayout(world,layout) {
  const groups=world.groups || [];
  const gIndex=geometryIndex(layout.groups,groups,true);
  const nIndex=geometryIndex(layout.nodes,world.nodes,false);
  for(const g of groups) {
    const {x,y,width,height}=gIndex.get(g.id);
    Object.assign(g,{x,y,width,height});
  }
  for(const n of world.nodes) {
    const {x,y}=nIndex.get(n.id);
    // Construction and transit use the original site coordinates. Dropping
    // redundant coordinates also makes undo restore a legacy save exactly.
    const siteX=n.siteX ?? n.x, siteY=n.siteY ?? n.y;
    if(siteX===x && siteY===y) {
      delete n.siteX; delete n.siteY;
    } else {
      n.siteX=siteX; n.siteY=siteY;
    }
    n.x=x; n.y=y;
  }
  if(layout.zones===undefined) delete world.offsiteZones;
  else world.offsiteZones=layout.zones;
  if(layout.routing===undefined) delete world.layoutRouting;
  else world.layoutRouting=layout.routing;
}

// Bundled Pages and file:// builds include their own classic worker. The module
// entry point is used when the source tree is served directly during development.
const unavailable=Symbol('worker unavailable');
function workerSearch(input, {signal,onProgress}, cancelled) {
  if(typeof Worker==='undefined' || typeof document==='undefined') return Promise.resolve(unavailable);
  return new Promise((resolve,reject)=>{
    let worker,url;
    function cleanup() {
      signal?.removeEventListener('abort',abort);
      worker?.terminate();
      if(url) URL.revokeObjectURL(url);
    }
    function finish(value) {cleanup();resolve(value);}
    function abort() {finish(null);}
    try {
      if(typeof __REFINERY_LAYOUT_WORKER__==='string') {
        url=URL.createObjectURL(new Blob([__REFINERY_LAYOUT_WORKER__],{type:'text/javascript'}));
        worker=new Worker(url);
      } else {
        worker=new Worker(new URL('scheme-layout-worker.mjs',document.baseURI),{type:'module'});
      }
      signal?.addEventListener('abort',abort,{once:true});
      worker.onmessage=({data})=>{
        if(cancelled()) return abort();
        if('error' in data) {cleanup();reject(new Error(data.error));}
        else if('result' in data) finish(data.result);
        else onProgress?.(data.done,data.total);
      };
      worker.onerror=event=>{event.preventDefault();finish(unavailable);};
      worker.postMessage(input);
    } catch {finish(unavailable);}
  });
}

export async function optimizeScheme(world, options={}) {
  const cancelled=()=>options.signal?.aborted || options.isCancelled?.();
  if(cancelled() || !(options.offsites?canGroupOffsites(world):canOptimizeScheme(world))) return null;
  const input=drawing(world),signature=layoutSignature(input);
  input.groupOffsites=!!options.offsites;
  const original=JSON.stringify(captureSchemeLayout(input));
  let result=await workerSearch(input,options,cancelled);
  if(result===unavailable)
    result=await searchLayouts(input,{onProgress:options.onProgress,isCancelled:cancelled,
      yieldControl:()=>new Promise(resolve=>setTimeout(resolve,0))});
  if(!result || cancelled() || layoutSignature(world)!==signature ||
      JSON.stringify(captureSchemeLayout(world))!==original) return null;
  return result;
}

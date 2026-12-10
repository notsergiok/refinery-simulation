// Treat segregated sales routes as connected service networks. A shared
// header may carry road, industrial or unclassified supply, never a mixture
// of these duties. The product park itself is a permitted classification boundary.
import {M} from './scenario-data.mjs';
export const dieselService=i=>i===M.diesel || i===M.finishedDiesel;
const gradePark=n=>n.type==='tank'||n.type==='finishedDieselPark';

export function dieselDispatchLanes(world){
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const racks=new Set(world.nodes.filter(n=>n.key==='dieselIndustrialIn').map(n=>n.groupId));
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  const classes=new Map(),parents=new Map();
  function find(id){
    let root=id;
    while(parents.has(root))root=parents.get(root);
    while(parents.has(id)){const next=parents.get(id);parents.set(id,root);id=next;}
    return root;
  }
  function endpoint(n,source){
    if(n.type?.startsWith('header:'))return {pool:n.groupId};
    if(source){
      const lane=gradePark(n) && (n.key==='dieselOut'?'road':n.key==='dieselIndustrialOut'?'industrial':null);
      return {lane:lane||'ungraded'};
    }
    if(racks.has(n.groupId) && ['dieselIn','dieselIndustrialIn'].includes(n.key))return {lane:n.key==='dieselIn'?'road':'industrial'};
    if(n.type?.startsWith('dispatch:'))return {pool:n.groupId};
    return null;
  }
  // A disconnected but wet receiver keeps the service of its remaining
  // inventory. An emptied, unwired receiver can safely change service.
  const occupied=new Set();
  for(const n of world.nodes)if(n.stock[M.diesel]>1e-12||n.stock[M.finishedDiesel]>1e-12)occupied.add(n.groupId);
  for(const e of world.edges)if(e.materials?.some(dieselService) && e.cells.some(c=>c[M.diesel]>1e-12||c[M.finishedDiesel]>1e-12)){
    occupied.add(nodes.get(e.from)?.groupId);occupied.add(nodes.get(e.to)?.groupId);
  }
  for(const g of world.groups)if(g.headerLane && occupied.has(g.id))classes.set(g.id,g.headerLane);
  function properties(a,b,m){
    if(!dieselService(m))return null;
    const dest=endpoint(b,false);
    if(!dest)return null;
    const src=endpoint(a,true),left=src.pool?find(src.pool):null,right=dest.pool?find(dest.pool):null;
    return {left,right,l:src.lane??classes.get(left),r:dest.lane??classes.get(right)};
  }
  function claim(a,b,m){
    const p=properties(a,b,m);
    if(!p)return;
    const {left,right,l,r}=p;
    const root=left??right;
    if(!root)return;
    if(left && right && left!==right)parents.set(right,left);
    if(l||r)classes.set(root,l && r && l!==r?'conflict':l??r);
  }
  for(const edge of world.edges)if(!edge.groupId && edge.materials?.some(dieselService)){
    const a=nodes.get(edge.from),b=nodes.get(edge.to);
    if(a&&b)claim(a,b,edge.materials.find(dieselService));
  }
  return {claim,compatible(a,b,m){
    const p=properties(a,b,m);
    return !p || p.l!=='conflict' && p.r!=='conflict' && (!p.l || !p.r || p.l===p.r);
  },reserve(){
    for(const g of groups.values())if(g.type.startsWith('header:') || g.type.startsWith('dispatch:')){
      const lane=classes.get(find(g.id));
      if(lane)g.headerLane=lane;
      else if(g.headerLane)delete g.headerLane;
    }
  }};
}

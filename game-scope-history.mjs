// A physical stream is journaled at each end of its finite-volume line. A node
// owns its vessel only. A group also owns lines whose two ends belong to it;
// the site owns all in-transit mass. Reports apply those boundaries to a single
// set of measurements instead of duplicating the ledger at each hierarchy level.
import {inventoryQuality} from './game-transport.mjs';
import {gameProcessSpec} from './game-process.mjs';
import {assayBasis,addAssay,readAssay} from './game-history-assay.mjs';

const PLANT='plant';
const NODE_STOCK='nodeStock', LINE_STOCK='lineStock';
const categories=['opening','reclassifiedIn','reclassifiedOut','received','incoming','produced','consumed','sold','offsite','removed','outgoing','closing','residual'];
const stateByBook=new WeakMap();
const zero=()=>Object.fromEntries(categories.map(k=>[k,0]));
const processId=id=>'process:'+id;
const groupScope=id=>'group:'+id;

export function createScopeBook() {
  return {scopes:{plant:{id:PLANT,kind:'plant',label:'Весь завод'}},edges:{},keys:[]};
}
export function createScopeBucket() { return {}; }
function bookState(book) {
  let state=stateByBook.get(book);
  if (!state) {
    const keys=new Map();
    for (let i=0;i<book.keys.length;i++) keys.set(book.keys[i].join('|'),i);
    state={keys,owners:new WeakMap(),pipes:new WeakMap()};
    stateByBook.set(book,state);
  }
  return state;
}
function registerNode(book,node,world) {
  const id=processId(node.id);
  if (node.groupId) {
    const groupId=groupScope(node.groupId),group=book.scopes[groupId];
    if (!group || group.label===node.groupId) {
      const name=world?.groups?.find(g=>g.id===node.groupId)?.label??node.groupId;
      if (!group) book.scopes[groupId]={id:groupId,groupId:node.groupId,kind:'group',label:name};
      else group.label=name;
    }
  }
  if (book.scopes[id]) return;
  const spec=node.recipe && gameProcessSpec(node.type,node.key);
  const label=node.label || node.id;
  book.scopes[id]={id,kind:'process',label,groupId:node.groupId??null,nodeId:node.id,
    stage:node.stageName || (node.recipe?.coupled ? label : spec?.label) || label,
    equipmentType:node.equipmentType??null,coupled:!!node.recipe?.coupled};
}
function registerEdge(book,edge) {
  if(!book.edges[edge.id]){
    const route=[edge.from,edge.to,edge.label??null];
    if(edge.receivedAs)route.push({...edge.receivedAs}); // immutable history after reroute or demolition
    book.edges[edge.id]=route;
  }
}
function eventKey(book,owner,kind,material) {
  const state=bookState(book);
  let byKind=state.owners.get(owner);
  if (!byKind) { byKind={}; state.owners.set(owner,byKind); }
  const byMaterial=byKind[kind]??=[];
  if (byMaterial[material]!=null) return byMaterial[material];
  const values=[kind,owner.id,material],key=values.join('|');
  let index=state.keys.get(key);
  if (index==null) {index=book.keys.length;book.keys.push(values);state.keys.set(key,index);}
  byMaterial[material]=index;
  return index;
}
// A homogeneous run needs only its total and its immutable per-tonne assay.
// This saves repeated weighted additions in steady flow and makes long-term
// archives smaller. The first different assay switches it to extensive sums.
function sameBasis(a,b) {
  // Called on identity changes only, e.g. the first packet after restoring a
  // save. Compare exact measurements, including all six recorded TBP cuts.
  if (a.length!==b.length) return false;
  for (let i=0;i<a.length;i++) {
    const x=a[i]??null,y=b[i]??null;
    if (x===y) continue;
    if (!Array.isArray(x) || !Array.isArray(y) || x.length!==y.length) return false;
    for (let j=0;j<x.length;j++) if (x[j]!==y[j]) return false;
  }
  return true;
}
function appendBasis(current,basis,tonnes) {
  if (!current) return [tonnes,basis];
  if (current.length===2) {
    if (current[1]===basis || sameBasis(current[1],basis)) {
      current[0]+=tonnes;current[1]=basis;
      return current;
    }
    current=addAssay(null,current[1],current[0]);
  }
  return addAssay(current,basis,tonnes);
}
function append(bucket,id,tonnes,quality) {
  if (tonnes>0) bucket[id]=appendBasis(bucket[id],assayBasis(quality),tonnes);
}
function expanded(sample) {return sample?.length===2?addAssay(null,sample[1],sample[0]):sample;}
function mergeSample(dst,src) {
  return src.length===2 ? appendBasis(dst,src[1],src[0]) : addAssay(expanded(dst),src);
}
export function bindScopePipe(book,edge,fromNode,toNode,world) {
  const cache=bookState(book).pipes;
  let write=cache.get(edge);
  if (write) return write;
  registerNode(book,fromNode,world);registerNode(book,toNode,world);registerEdge(book,edge);
  const injection=[],delivery=[];
  write=(bucket,material,tonnes,quality,side)=>{
    const keys=side==='in'?injection:delivery;
    const id=keys[material]??=eventKey(book,edge,side==='in'?'outgoing':'incoming',material);
    append(bucket,id,tonnes,quality);
  };
  cache.set(edge,write);
  return write;
}
export function recordScopePipe(world,book,bucket,edge,fromNode,toNode,material,tonnes,quality,side) {
  bindScopePipe(book,edge,fromNode,toNode,world)(bucket,material,tonnes,quality,side);
}
const unidentified={id:''};
export function recordScopeTransaction(world,book,bucket,category,material,tonnes,owner,quality) {
  if (!(tonnes>0)) return;
  let kind=category;
  if (owner?.cells) {registerEdge(book,owner);kind='lineRemoved';}
  else if (owner) registerNode(book,owner,world);
  append(bucket,eventKey(book,owner??unidentified,kind,material),tonnes,quality);
}
export function recordScopeProcessing(world,book,bucket,operation,extent,energyPerT,assays) {
  if (!(extent>0)) return;
  const node=operation.node??operation;
  registerNode(book,node,world);
  const recipe=operation.recipe;
  for (const [m,k] of recipe.inputs) append(bucket,eventKey(book,node,'consumed',m),k*extent,assays?.inputs?.[m]);
  for (const [m,k] of recipe.outputs) append(bucket,eventKey(book,node,'produced',m),k*extent,assays?.outputs?.[m]);
}
export function captureScopes(world,book) {
  const stock={},present=[PLANT];
  for (const g of world.groups??[]) {
    if (g.qualitative || g.type==='design') continue;
    const id=groupScope(g.id);
    const meta=book.scopes[id]??={id,kind:'group',label:g.label??g.id,groupId:g.id};
    if (meta.label===g.id && g.label) meta.label=g.label;
    present.push(id);
  }
  function capture(owner,kind,values,cell) {
    if (!values) return;
    for (let i=0;i<values.length;i++) if (values[i]>0) {
      append(stock,eventKey(book,owner,kind,i),values[i],inventoryQuality(owner,i,cell));
    }
  }
  for (const n of world.nodes) {
    if (n.process==='design' || n.type==='design') continue;
    registerNode(book,n,world);present.push(processId(n.id));capture(n,NODE_STOCK,n.stock);
  }
  for (const e of world.edges) {
    if (e.schematic) continue;
    registerEdge(book,e);
    for (let k=0;k<e.cells.length;k++) capture(e,LINE_STOCK,e.cells[k],k);
  }
  return {stock,present};
}
export function mergeScopeBucket(dst,src) {
  for (const id of Object.keys(src)) dst[id]=mergeSample(dst[id],src[id]);
  return dst;
}
function owns(book,scope,nodeId) {
  if (!nodeId) return false;
  return scope.kind==='process'?scope.nodeId===nodeId :
    scope.kind==='group' && book.scopes[processId(nodeId)]?.groupId===scope.groupId;
}
function inScope(book,scope,kind,owner) {
  if (kind==='incoming' || kind==='outgoing' || kind===LINE_STOCK || kind==='lineRemoved') {
    const edge=book.edges[owner];
    if (!edge) return false;
    if (scope.kind==='plant') return kind===LINE_STOCK || kind==='lineRemoved';
    const from=owns(book,scope,edge[0]),to=owns(book,scope,edge[1]);
    if (kind==='incoming') return to && !from;
    if (kind==='outgoing') return from && !to;
    return from && to;
  }
  return scope.kind==='plant' || owns(book,scope,owner);
}
export function listScopes(book,opening,closing,buckets=[]) {
  if (!opening && !closing) return Object.values(book.scopes);
  const present=new Set([PLANT,...opening?.present??[],...closing?.present??[]]);
  function includeNode(id) {
    const s=book.scopes[processId(id)];
    if (s) {present.add(s.id); if (s.groupId) present.add(groupScope(s.groupId));}
  }
  // Assets built and removed within one period can still have physical flows.
  for (const b of buckets) for (const key of Object.keys(b)) {
    const [,id]=book.keys[key],edge=book.edges[id];
    if (edge) {includeNode(edge[0]);includeNode(edge[1]);} else includeNode(id);
  }
  return Object.values(book.scopes).filter(s=>present.has(s.id));
}
function identify(book,kind,id) {
  const edge=book.edges[id];
  if (edge && (kind==='incoming'||kind==='outgoing'||kind==='lineRemoved')) {
    const [from,to,label]=edge,source=book.scopes[processId(from)],dest=book.scopes[processId(to)];
    return {edgeId:id,edgeLabel:label||id,from,to,fromLabel:source?.label??from,toLabel:dest?.label??to,
      fromGroupId:source?.groupId,toGroupId:dest?.groupId,
      fromGroupLabel:book.scopes[groupScope(source?.groupId)]?.label,
      toGroupLabel:book.scopes[groupScope(dest?.groupId)]?.label};
  }
  const node=book.scopes[processId(id)];
  return {nodeId:id,nodeLabel:node?.label??id,groupId:node?.groupId,groupLabel:book.scopes[groupScope(node?.groupId)]?.label};
}
export function reportScope(book,id,opening,closing,buckets) {
  const scope=book.scopes[id];
  if (!scope) return null;
  const rows=new Map(),lots={},streams=[];
  function rowFor(material) {
    if (!rows.has(material)) rows.set(material,{material,...zero(),assays:{}});
    return rows.get(material);
  }
  function stocks(snapshot,side) {
    for (const [key,sample] of Object.entries(snapshot?.stock??{})) {
      const [kind,owner,material]=book.keys[key];
      if (!inScope(book,scope,kind,owner)) continue;
      const row=rowFor(material);
      row[side]+=sample[0];row.assays[side]=mergeSample(row.assays[side],sample);
    }
  }
  stocks(opening,'opening');stocks(closing,'closing');
  for (const bucket of buckets) for (const key of Object.keys(bucket)) {
    const [kind,owner,carried]=book.keys[key];
    const route=kind==='incoming'&&scope.kind==='group'&&book.edges[owner];
    // A change of grade on a wholly internal return crosses no group
    // boundary. The group still needs both entries in its grade balance.
    if(route?.[3]?.[carried]!=null && owns(book,scope,route[0]) && owns(book,scope,route[1])){
      rowFor(carried).reclassifiedOut+=bucket[key][0];
      rowFor(route[3][carried]).reclassifiedIn+=bucket[key][0];
    }
    if (scope.kind==='plant' || inScope(book,scope,kind,owner)) lots[key]=mergeSample(lots[key],bucket[key]);
  }
  for (const [key,sample] of Object.entries(lots)) {
    const [kind,owner,carried]=book.keys[key],direction=kind==='lineRemoved'?'removed':kind;
    const line=kind==='incoming' || kind==='outgoing';
    const internal=scope.kind==='plant' && line;
    const accepted=line?book.edges[owner]?.[3]?.[carried]??carried:carried;
    const material=kind==='incoming' && scope.kind!=='plant'?accepted:carried;
    const rowInfo=identify(book,kind,owner);
    if(accepted!==carried){
      rowInfo.carriedMaterial=carried;
      rowInfo.acceptedMaterial=accepted;
      // Line stock is still the sender's grade. Change the site's material
      // account once, only on actual delivery across the receiving flange.
      if(internal && kind==='incoming'){
        rowFor(carried).reclassifiedOut+=sample[0];
        rowFor(accepted).reclassifiedIn+=sample[0];
      }
    }
    streams.push({direction,material,tonnes:sample[0],quality:readAssay(expanded(sample)),internal,...rowInfo});
    if (internal) continue;
    const row=rowFor(material); row[direction]+=sample[0];
    const side=direction==='received'||direction==='incoming'?'input':
      ['outgoing','sold','offsite'].includes(direction)?'output':null;
    if (side) row.assays[side]=mergeSample(row.assays[side],sample);
  }
  const balance=zero(),materials=Array.from(rows.values()).sort((a,b)=>a.material-b.material);
  for (const row of materials) {
    row.residual=row.opening+row.received+row.incoming+row.reclassifiedIn-row.reclassifiedOut+row.produced-row.consumed-row.sold-row.offsite-row.removed-row.outgoing-row.closing;
    for (const side of ['opening','closing','input','output']) row[side+'Quality']=readAssay(expanded(row.assays[side]));
    row.quality=row.closingQuality;
    delete row.assays;
    for (const k of categories) balance[k]+=row[k];
  }
  return {scope,materials,balance,streams};
}

// Commission parallel trains after ordinary routing and before purchasing
// missing feed. A normal line shares the physical outlet in proportion to
// its bore. A lower-priority branch only shares the remaining flow.
import {connect,connectionOptions,lineCost,portMaterials} from './engine.mjs';
import {M,MATERIALS,MATERIAL_PHASES} from './scenario-data.mjs';
import {intakeMaterial,receivedMaterial} from './feed-services.mjs';
import {availableFunds} from './game-money.mjs';
import {currentPortDuties} from './process-routing.mjs';

const EPS=1e-9;
const steady={includeInventory:false};
const key=(id,m)=>id+'|'+m;
const fed=p=>p.capacity-p.free>EPS;

function closesLoop(graph,start,end){
  const seen=new Set([start]);
  for(const id of seen){
    if(id===end)return true;
    for(const next of graph.get(id)??[])seen.add(next);
  }
  return false;
}

export function shareFeeds(world){
  const result={addedEdges:[],cost:0,warnings:[]};
  if(world.reference)return result;
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const stopped=new Set(world.nodes.filter(n=>n.process!=='design'&&
    (n.online===false||n.setting===0)&&!(n.type==='utility'&&n.process==='source')).map(n=>n.groupId));
  const graph=new Map(world.groups.map(g=>[g.id,new Set()]));
  const incoming=new Set(),outgoing=new Map();
  for(const e of world.edges){
    if(e.groupId||e.schematic)continue;
    graph.get(nodes.get(e.from).groupId)?.add(nodes.get(e.to).groupId);
    for(const m of e.materials){
      incoming.add(key(e.to,receivedMaterial(e,m)));
      const k=key(e.from,m);
      if(!outgoing.has(k))outgoing.set(k,[]);
      outgoing.get(k).push(e);
    }
  }
  let state=currentPortDuties(world,null,steady);
  const usable=p=>p.role==='process'&&!stopped.has(p.node.groupId);
  const dry=state.inlets.filter(p=>usable(p)&&p.capacity>EPS&&!fed(p)&&!incoming.has(key(p.node.id,p.material))&&
    !(p.node.type==='utility'&&p.node.key==='psa'&&p.material===M.richGas));
  for(const inlet of dry){
    const {node:to,material:inputMaterial}=inlet;
    const inputs=portMaterials(to,'inputs');
    const fedPorts=new Map(state.inlets.filter(p=>usable(p)&&fed(p)).map(p=>[key(p.node.id,p.material),p]));
    const options=[];
    for(const outlet of state.outlets){
      const {node:from,material}=outlet;
      if(outlet.rate<=EPS||outlet.reclaimable>EPS||outlet.internalReturn||stopped.has(from.groupId)||
        intakeMaterial(to,material,inputs)!==inputMaterial||closesLoop(graph,to.groupId,from.groupId))continue;
      const lines=outgoing.get(key(from.id,material));
      // Protect nominated rates, standbys, spills, mixed pipes and sales.
      if(!lines?.length||lines.some(e=>e.materials.length!==1||e.productionTargets||e.spillAbove!=null||
        e.headerInletPriority||e.priority&&e.priority!=='branch'||receivedMaterial(e,material)!==inputMaterial||
        !fedPorts.has(key(e.to,inputMaterial))))continue;
      if(!connectionOptions(world,from.id,to.id).includes(material))continue;
      const peer=lines.find(e=>e.priority==='branch')??lines[0];
      const p=fedPorts.get(key(peer.to,inputMaterial));
      const rate=peer.throughput*inlet.capacity/p.capacity;
      const cost=lineCost(from,to,world);
      if(rate<=EPS||cost>availableFunds(world))continue;
      options.push({from,to,material,inputMaterial,rate,cost,priority:peer.priority,
        sameType:p.node.type===to.type,share:outlet.rate/(lines.length+1)});
    }
    options.sort((a,b)=>Number(a.material!==inputMaterial)-Number(b.material!==inputMaterial)||
      b.sameType-a.sameType||b.share-a.share||a.cost-b.cost);
    for(const route of options){
      const forecast=currentPortDuties(world,{routes:[route]},steady);
      const after=new Set(forecast.inlets.filter(fed).map(p=>key(p.node.id,p.material)));
      if(!after.has(key(to.id,inputMaterial))||[...fedPorts.keys()].some(k=>!after.has(k)))continue;
      const {from,material,rate,priority,cost}=route;
      const edge=connect(world,from.id,to.id,MATERIAL_PHASES[material],[material],{throughput:rate,priority});
      edge.label=MATERIALS[material];
      graph.get(from.groupId).add(to.groupId);
      outgoing.get(key(from.id,material)).push(edge);
      result.addedEdges.push(edge.id);
      result.cost+=cost;
      result.warnings.push({groupId:to.groupId,nodeId:to.id,material:inputMaterial,code:'split-feed',
        detail:'Поток «'+MATERIALS[material]+'» от '+from.groupId+' разделён между несколькими потребителями. Проверьте загрузку установок.'});
      state=forecast;
      break;
    }
  }
  return result;
}

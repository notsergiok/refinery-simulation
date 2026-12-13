// Structural audit of reconstructed cold sites. This is independent of the
// stationary setpoints. A connected unit may have zero economic utilisation.
import {connect,connectionOptions,portMaterials} from '../engine.mjs';
import {M,MATERIALS,MATERIAL_PHASES} from '../scenario-data.mjs';
import {intakeMaterial,receivedMaterial} from '../feed-services.mjs';

const key=(id,m)=>id+'|'+m;
const describe=({node,material})=>({nodeId:node.id,material,label:MATERIALS[material]});
const inline=(rows)=>rows.map(p=>p.label).join(', ');
const dist=(a,b)=>Math.hypot((a.siteX??a.x)-(b.siteX??b.x),(a.siteY??a.y)-(b.siteY??b.y));

// Nodes with a shared recipe require all their independent feed duties.
// Allow a cold recycle only once every inlet has an outside source. For
// example an empty isomerizer cannot feed an alkylator from its own return.
function closure(initial,groups,ports,links){
  const reached=new Set(initial);
  for(let n=-1;n!==reached.size;){
    n=reached.size;
    for(const g of groups){
      if(!reached.has(g.id)&&g[ports].length&&g[ports].every(p=>p[links].some(id=>reached.has(id))))
        reached.add(g.id);
    }
  }
  return reached;
}

function network(world){
  const byNode=new Map(world.nodes.map(n=>[n.id,n]));
  const groups=new Map(world.groups.map(g=>[g.id,{id:g.id,type:g.type,label:g.label,
    inputs:[],outputs:[],process:false,source:false,sink:false}]));
  const inputs=new Map(),outputs=new Map();
  for(const node of world.nodes){
    const group=groups.get(node.groupId);
    if(!group||node.process==='design')continue;
    if(node.process==='source')group.source=true;
    if(['sale','sink'].includes(node.process))group.sink=true;
    if(node.recipe)group.process=true;
    for(const [side,ports] of [['inputs',inputs],['outputs',outputs]]){
      for(const material of portMaterials(node,side)){
        const port={node,material,from:[],to:[]};
        group[side].push(port);
        ports.set(key(node.id,material),port);
      }
    }
  }
  const returns=[];
  for(const edge of world.edges){
    if(edge.schematic)continue;
    const a=byNode.get(edge.from),b=byNode.get(edge.to);
    if(!a||!b)continue;
    for(const m of edge.materials??[]){
      const p=outputs.get(key(a.id,m)),target=receivedMaterial(edge,m);
      if(a.groupId===b.groupId){
        // The unclaimed kerosene cut can leave as middle distillate via
        // the installed internal return, with its original measured assay.
        if(p&&edge.priority==='surplus'&&m!==target){
          const out=outputs.get(key(b.id,target));
          if(out)returns.push([p,out]);
        }
        continue;
      }
      p?.to.push(b.groupId);
      inputs.get(key(b.id,target))?.from.push(a.groupId);
    }
  }
  for(const [p,out] of returns)p.to.push(...out.to);
  const all=[...groups.values()];
  const feeds=closure(all.filter(g=>g.source).map(g=>g.id),all,'inputs','from');
  const sinks=closure(all.filter(g=>g.sink).map(g=>g.id),all,'outputs','to');
  const diagnostics=all.filter(g=>g.process).map(({id,type,label,inputs,outputs})=>{
    const missing=inputs.filter(p=>!p.from.length).map(describe);
    const blocked=inputs.filter(p=>p.from.length&&!p.from.some(g=>feeds.has(g))).map(describe);
    const stranded=outputs.filter(p=>!p.to.some(g=>sinks.has(g))).map(describe);
    const reason=[missing.length&&'Нет линии подачи — '+inline(missing),
      blocked.length&&'Нет пути от источника — '+inline(blocked),
      stranded.length&&'Нет пути отвода — '+inline(stranded)].filter(Boolean).join('. ');
    return {id,type,label,missing,blocked,stranded,reachable:feeds.has(id)&&sinks.has(id),reason};
  });
  return {byNode,outputs,feeds,diagnostics};
}

export function auditConnections(world){
  return network(world).diagnostics;
}

// Choose one local supply for each empty inlet. Exact grades precede known
// substitutes. Never add a new purchase or assume material in a dry tank.
function supplier(world,net,{nodeId,material}){
  const to=net.byNode.get(nodeId),ports=portMaterials(to,'inputs');
  const candidates=[];
  for(const {node:from,material:m} of net.outputs.values()){
    if(from.groupId===to.groupId||!net.feeds.has(from.groupId))continue;
    if(intakeMaterial(to,m,ports)!==material||!connectionOptions(world,from.id,nodeId).includes(m))continue;
    const rank=Number(from.type.startsWith('import:'))*2+Number(m!==material);
    candidates.push({from,to,m,material,rank,distance:dist(from,to)});
  }
  return candidates.sort((a,b)=>a.rank-b.rank||a.distance-b.distance)[0];
}

export function repairConnections(world,parallel=[]){
  if(world.time||world.nodes.some(n=>n.stock.some(Boolean)||n.finished?.some(Boolean))||world.edges.some(e=>e.cells.some(c=>c.some(Boolean))))
    throw Error('Для восстановления обвязки требуется схема без начальных запасов.');
  let net=network(world);
  const before=net.diagnostics,added=[];
  const design=new Map(world.groups.map(g=>[g.id,g.sizing?.capacityTph/3600]));
  for(;;){
    let changed=false;
    for(const g of net.diagnostics){
      const gaps=[...g.missing,...g.blocked];
      if(!gaps.length)continue;
      const links=gaps.map(p=>supplier(world,net,p));
      // A partially served idle reactor would steal a finite start-up lot
      // from other trains with no way to turn it into product.
      if(links.some(l=>!l))continue;
      for(const {from,to,m,material} of links){
        const options={priority:'branch'};
        if(m===M.crude){
          const limit=Math.min(design.get(from.groupId)||from.nominalRate,design.get(to.groupId)||to.nominalRate);
          if(limit>0)options.throughput=limit;
        }
        const e=connect(world,from.id,to.id,MATERIAL_PHASES[m],[m],options);
        // No forced withdrawal from an operating train before re-optimizing.
        // The normal dispatcher can still pass excess feed down this branch.
        e.productionTargets={[m]:0};
        added.push({id:e.id,from:e.from,to:e.to,fromGroupId:from.groupId,toGroupId:to.groupId,
          material:m,acceptedMaterial:material});
        changed=true;
      }
    }
    if(!changed)break;
    net=network(world);
  }
  // A second documented connection can be necessary even when another
  // parallel train supplies the same header and passes the graph audit.
  for(const {fromGroup,outlet,toGroup,inlet,material,ref} of parallel){
    const node=(id,key)=>world.nodes.find(n=>n.groupId===id&&n.key===key);
    const from=node(fromGroup,outlet),to=node(toGroup,inlet),m=M[material];
    if(!ref||!net.diagnostics.some(g=>g.id===fromGroup)||!from||!to||fromGroup===toGroup
      ||!Number.isInteger(m)||!net.feeds.has(fromGroup))throw Error('Проверьте источник параллельной ветви');
    if(world.edges.some(e=>!e.schematic&&e.from===from.id&&e.to===to.id&&e.materials.includes(m)))continue;
    if(!connectionOptions(world,from.id,to.id).includes(m))throw Error('Несовместимые потоки для '+ref);
    const e=connect(world,from.id,to.id,MATERIAL_PHASES[m],[m],{priority:'branch'});
    e.productionTargets={[m]:0};
    added.push({id:e.id,from:e.from,to:e.to,fromGroupId:fromGroup,toGroupId:toGroup,material:m,acceptedMaterial:receivedMaterial(e,m),ref});
    net=network(world);
  }
  return {before,after:net.diagnostics,added};
}

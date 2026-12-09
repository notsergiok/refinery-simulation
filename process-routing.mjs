// Plan at the external ports of the installed equipment. All duties are t/s.
// The solver applies priorities per source and material; sale capacity is
// replaceable, while an existing process feed keeps first call on the source.
import {GROUP_TYPES,MATERIALS,MATERIAL_PHASES,portMaterials,effectiveGroupOnline,connectionOptions,connect,lineCost} from './engine.mjs';

export const DISPATCH_RESERVE_SHARE=.2;
const EPS=1e-9;
// A disconnected tank can supply a finite campaign. Size its branch against
// one hour of available inventory; the physical solver stops when it empties.
const STOCK_HORIZON_SECONDS=3600;
const legacyPorts={
  column:{inputs:['feed'],outputs:['drum','cool','bottom']},
  cracker:{inputs:['feed'],outputs:['over','side','bottom']},
};
const key=(id,m)=>id+'|'+m;
const pairKey=(a,b,m)=>a+'>'+b+'|'+m;
function append(map,k,value){if(!map.has(k))map.set(k,[]);map.get(k).push(value);}
function add(map,k,value){map.set(k,(map.get(k)||0)+value);}
function lookup(world,selected){return typeof selected==='string'?world.groups.find(g=>g.id===selected):selected;}

function makeNetwork(world) {
  const groups=new Map(world.groups.filter(g=>!g.qualitative&&effectiveGroupOnline(world,g)).map(g=>[g.id,g]));
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const enabled=n=>n && groups.has(n.groupId) && n.online!==false && n.setting>0 && n.process!=='design';
  const upstream=new Map(),downstream=new Map(),used=new Set(),existing=[];
  for(const e of world.edges){
    if(e.schematic)continue;
    const a=nodes.get(e.from),b=nodes.get(e.to);
    for(const m of e.materials || []){
      used.add(pairKey(e.from,e.to,m));
      if(e.groupId){
        append(upstream,key(e.to,m),e);append(downstream,key(e.from,m),e);
      }else if(enabled(a)&&enabled(b))existing.push({edge:e,from:a,to:b,material:m});
    }
  }
  // An input on a transfer pump takes the downstream reactor's requirement.
  // An outlet takes the upstream yield. The nameplate of a multiproduct pump
  // alone cannot describe the supply of a trace reagent or heavy cut.
  const memo=new Map();
  function capacity(n,m,dir,ancestors=new Set()){
    if(!enabled(n))return 0;
    const cacheKey=dir+key(n.id,m);
    if(ancestors.has(cacheKey))return 0;
    if(memo.has(cacheKey))return memo.get(cacheKey);
    let duty=n.nominalRate*n.setting;
    const edges=(dir==='inputs'?downstream:upstream).get(key(n.id,m));
    const coefficient=n.recipe?.[dir]?.find(([i])=>i===m)?.[1];
    if(coefficient!=null){
      duty*=coefficient;
      if(dir==='outputs'){
        // A series of conversions may have progressively smaller feed rates
        // (e.g. atmospheric residue only feeds the vacuum section).
        ancestors.add(cacheKey);
        for(const [feed,ratio] of n.recipe.inputs){
          const supply=upstream.get(key(n.id,feed));
          if(supply?.length){
            const available=supply.reduce((s,e)=>s+Math.min(e.throughput,capacity(nodes.get(e.from),feed,'outputs',ancestors)),0);
            duty=Math.min(duty,available/ratio*coefficient);
          }
        }
        ancestors.delete(cacheKey);
      }
    }else if(edges?.length){
      ancestors.add(cacheKey);
      const total=edges.reduce((s,e)=>s+Math.min(e.throughput,capacity(nodes.get(dir==='inputs'?e.to:e.from),m,dir,ancestors)),0);
      ancestors.delete(cacheKey);duty=Math.min(duty,total);
    }
    memo.set(cacheKey,duty);return duty;
  }
  const role=new Map(),members=new Map();
  for(const n of world.nodes)if(groups.has(n.groupId))append(members,n.groupId,n);
  for(const [id,arr] of members){
    const type=arr.some(n=>n.recipe)?'process':arr.some(n=>n.process==='source')?'import':
      arr.some(n=>n.process==='sale'||n.process==='sink')?'dispatch':'buffer';
    role.set(id,type);
  }
  // Some plants combine imported utilities and a conversion (e.g. the PSA
  // next to a purchased-water meter). Classify each outlet's actual origin.
  const sourceRoles=new Map();
  function sourceRole(n,m,visiting=new Set()){
    const k=key(n.id,m);
    if(sourceRoles.has(k))return sourceRoles.get(k);
    if(visiting.has(k))return 'buffer';
    visiting.add(k);
    let kind='buffer';
    if(n.recipe?.outputs.some(([i])=>i===m))kind='process';
    else if(n.process==='source')kind='import';
    else{
      const origins=(upstream.get(k)||[]).map(e=>sourceRole(nodes.get(e.from),m,visiting));
      if(origins.includes('process'))kind='process';
      else if(origins.includes('import'))kind='import';
    }
    visiting.delete(k);sourceRoles.set(k,kind);
    return kind;
  }
  const ports={inputs:new Map(),outputs:new Map()};
  for(const node of world.nodes){
    if(!enabled(node))continue;
    for(const dir of ['inputs','outputs']){
      if(legacyPorts[node.type]&&!legacyPorts[node.type][dir].includes(node.key))continue;
      for(const m of portMaterials(node,dir)||[]){
        let cap=capacity(node,m,dir);
        const spec=GROUP_TYPES[node.type];
        const coefficient=spec?.recipe?.[dir]?.find(([i])=>i===m)?.[1];
        if(coefficient!=null)cap=Math.min(cap,spec.nominalRate*coefficient);
        if(cap>EPS)ports[dir].set(key(node.id,m),{node,m,cap});
      }
    }
  }
  function availableOutputs(receipts){
    const cache=new Map(),visiting=new Set();
    function feed(n,m){
      let delivered=receipts.get(key(n.id,m))||0;
      for(const pipe of upstream.get(key(n.id,m))||[])
        delivered+=Math.min(pipe.throughput,output(nodes.get(pipe.from),m));
      if(role.get(n.groupId)==='buffer')
        delivered=Math.max(delivered,(n.stock[m]||0)/STOCK_HORIZON_SECONDS);
      return delivered;
    }
    function output(n,m){
      if(!enabled(n))return 0;
      const k=key(n.id,m);
      if(cache.has(k))return cache.get(k);
      if(visiting.has(k))return 0;
      visiting.add(k);
      let rate=n.nominalRate*n.setting;
      const yieldRatio=n.recipe?.outputs.find(([i])=>i===m)?.[1];
      if(yieldRatio!=null){
        for(const [i,coefficient] of n.recipe.inputs)
          rate=Math.min(rate,feed(n,i)/coefficient);
        rate*=yieldRatio;
      }else if(n.process!=='source')rate=Math.min(rate*(n.outputRateFactor||1),feed(n,m));
      visiting.delete(k);cache.set(k,rate);return rate;
    }
    const coupledCaps=new Map();
    for(const [id,g] of groups){
      const spec=GROUP_TYPES[g.type];
      if(!spec?.recipe)continue;
      let extent=spec.nominalRate;
      if(members.get(id)?.some(n=>n.recipe&&!enabled(n)))extent=0;
      const supplied=new Map();
      for(const n of members.get(id)||[])for(const m of portMaterials(n,'inputs')||[])
        add(supplied,m,receipts.get(key(n.id,m))||0);
      for(const [m,coefficient] of spec.recipe.inputs)
        extent=Math.min(extent,(supplied.get(m)||0)/coefficient);
      for(const [m,coefficient] of spec.recipe.outputs)coupledCaps.set(key(id,m),extent*coefficient);
    }
    return new Map([...ports.outputs].map(([k,p])=>[k,Math.min(p.cap,output(p.node,p.m),coupledCaps.get(key(p.node.groupId,p.m))??Infinity)]));

  }
  const stored=new Set();
  for(const n of world.nodes)if(enabled(n)&&role.get(n.groupId)==='buffer')
    for(const m of n.outputs)if(n.stock[m]>EPS)stored.add(key(n.groupId,m));
  return {groups,role,ports,existing,used,availableOutputs,stored,sourceRole};
}

// Each installed link reserves no more than either endpoint's design duty.
// A second producer may cover the remainder of an undersized existing feed.
// Alternate proportional allocations within one priority match the solver's
// shared outlet treatment without relying on a transient, empty first cell.
function allocate(installed,supply,demand) {
  const delivered=new Map(),received=new Map(),flow=new Map();
  for(const tier of [0,1,2]){
    const lines=installed.filter(l=>l.tier===tier);
    for(let pass=0;pass<12;pass++){
      const offers=new Map(),orders=new Map(),items=[];
      for(const line of lines){
        const {src,dst,limit}=line;
        const want=Math.min(limit-(flow.get(line)||0),
          (supply.get(src)||0)-(delivered.get(src)||0),(demand.get(dst)||0)-(received.get(dst)||0));
        if(want<=EPS)continue;
        add(offers,src,want);add(orders,dst,want);items.push([line,want]);
      }
      if(!items.length)break;
      const portions=items.map(([l,w])=>w*Math.min(1,((supply.get(l.src)||0)-(delivered.get(l.src)||0))/offers.get(l.src),
        ((demand.get(l.dst)||0)-(received.get(l.dst)||0))/orders.get(l.dst)));
      for(const [i,[l]] of items.entries()){const q=portions[i];add(flow,l,q);add(delivered,l.src,q);add(received,l.dst,q);}
    }
  }
  return {delivered,received,flow};
}

function reachesMaterial(network,from,to,m) {
  const stack=[from],seen=new Set(stack);
  while(stack.length){
    const id=stack.pop();
    if(id===to)return true;
    for(const next of network.get(key(id,m))||[])if(!seen.has(next)){seen.add(next);stack.push(next);}
  }
  return false;
}

function routeState(net,planned,diverted){
  let supply=net.availableOutputs(new Map());
  const demand=new Map([...net.ports.inputs].map(([k,p])=>[k,p.cap]));
  const installed=[...net.existing,...planned].map(r=>{
    const {edge,from,to,material:m}=r;
    // Priority is an edge property. Leave a manually combined commercial
    // stream at its existing priority instead of demoting unrelated grades.
    const soft=net.role.get(to.groupId)==='dispatch'&&(!edge||edge.materials.length===1||edge.priority==='surplus');
    const priority=edge?.priority || r.priority;
    const count=edge?.materials.length || 1;
    return {src:key(from.id,m),dst:key(to.id,m),from,to,m,edge,soft,
      tier:soft||priority==='surplus'||diverted.has(edge?.id)?2:priority==='branch'?1:0,
      limit:(edge?.throughput ?? r.rate)/count};
  });
  let state;
  // Propagate installed feeds through each reactor and its actual co-feeds.
  // This also resolves cascade plants and material recycles from a cold start.
  for(let i=0;i<Math.max(3,net.groups.size*3);i++){
    state=allocate(installed,supply,demand);
    const next=net.availableOutputs(state.received);
    if(![...next].some(([k,q])=>Math.abs(q-(supply.get(k)||0))>EPS))break;
    supply=next;
  }
  const normal=new Map(),processFlow=new Map(),sales=new Map(),salesLines=new Map(),outlets=new Set(),graph=new Map();
  const commercialOrigins=new Set(net.stored),boughtBuffers=new Set(),producedBuffers=new Set();
  const receipts=new Map();
  for(const l of installed){
    const q=state.flow.get(l)||0;
    outlets.add(l.src);append(graph,key(l.from.groupId,l.m),l.to.groupId);
    add(receipts,key(l.to.groupId,l.m),q);
    if(l.soft){
      add(sales,l.src,l.limit);
      if(l.edge)append(salesLines,l.src,l.edge);
    }else{
      add(processFlow,l.src,q);
      if(l.tier===0)add(normal,l.src,q);
    }
    if(net.role.get(l.to.groupId)==='buffer' && q>EPS){
      const pool=key(l.to.groupId,l.m);
      if(net.sourceRole(l.from,l.m)==='process')producedBuffers.add(pool);
      if(net.sourceRole(l.from,l.m)==='import')boughtBuffers.add(pool);
    }
  }
  for(const k of boughtBuffers)commercialOrigins.delete(k);
  for(const k of producedBuffers)commercialOrigins.add(k);
  const free=new Map(),reclaimable=new Map(),needed=new Map();
  for(const [k,cap] of supply){
    const left=cap-(state.delivered.get(k)||0),committed=(normal.get(k)||0);
    const reserve=DISPATCH_RESERVE_SHARE*Math.min(sales.get(k)||0,Math.max(0,cap-committed));
    free.set(k,Math.max(0,left));
    reclaimable.set(k,Math.max(0,cap-(processFlow.get(k)||0)-reserve));
  }
  for(const [k,cap] of demand)needed.set(k,Math.max(0,cap-(state.received.get(k)||0)));
  return {free,reclaimable,needed,salesLines,outlets,graph,commercialOrigins,receipts};
}

// Reserve a physical dispatch header for one quality lane. The material ID
// alone is identical for ordinary and off-spec batches leaving a diesel park.
function dieselDispatchLanes(world){
  const splitParks=new Set(world.nodes.filter(n=>n.key==='dieselIndustrialOut').map(n=>n.groupId));
  const splitRacks=new Set(world.nodes.filter(n=>n.key==='dieselIndustrialIn').map(n=>n.groupId));
  const lane=n=>!splitParks.has(n.groupId)?null:n.key==='dieselOut'?'road':n.key==='dieselIndustrialOut'?'industrial':null;
  const fixed=n=>!splitRacks.has(n.groupId)?null:n.key==='dieselIn'?'road':n.key==='dieselIndustrialIn'?'industrial':null;
  const assigned=new Map(),nodes=new Map(world.nodes.map(n=>[n.id,n]));
  function claim(a,b){
    const l=lane(a);
    if(l && GROUP_TYPES[b.type]?.boundaryMode==='dispatch'){
      const old=assigned.get(b.id);
      assigned.set(b.id,!old||old===l?l:'mixed');
    }
  }
  for(const e of world.edges)if(!e.groupId && nodes.has(e.from)&&nodes.has(e.to))claim(nodes.get(e.from),nodes.get(e.to));
  return {claim,compatible(a,b){
    const despatch=fixed(b)??assigned.get(b.id);
    return !despatch || lane(a)===despatch;
  }};
}
export function planProcessRoutes(world,groupOrId=null){
  const selected=lookup(world,groupOrId);
  const routes=[],diverted=new Set(),missingInputs=[];
  const result=status=>({routes,missingInputs,diversions:[...diverted],cost:routes.reduce((s,r)=>s+r.cost,0),status});
  if(groupOrId!=null && (!selected||selected.qualitative||!effectiveGroupOnline(world,selected)))return result('offline');
  const net=makeNetwork(world),lanes=dieselDispatchLanes(world),inputs=new Map(),candidates=[];
  for(const p of net.ports.inputs.values())append(inputs,p.m,p);
  for(const a of net.ports.outputs.values())for(const b of inputs.get(a.m)||[]){
    const from=a.node,to=b.node,m=a.m,s=from.groupId,d=to.groupId;
    if(s===d || selected && selected.id!==s && selected.id!==d || !lanes.compatible(from,to))continue;
    const fromRole=net.sourceRole(from,m),toRole=net.role.get(d);
    if(fromRole==='buffer'&&toRole==='buffer'||fromRole==='import'&&toRole!=='process')continue;
    if(net.used.has(pairKey(from.id,to.id,m)))continue;
    const cost=lineCost(from,to);
    candidates.push({from,to,material:m,kind:MATERIAL_PHASES[m],fromRole,toRole,cost,src:key(from.id,m),dst:key(to.id,m)});
  }
  // A fed storage park is the logical offtake for an established processing
  // chain. Fresh process production outranks purchased makeup of the same grade.
  const destOrder={process:0,buffer:1,dispatch:2},srcOrder={buffer:0,process:1,import:2};
  candidates.sort((a,b)=>destOrder[a.toRole]-destOrder[b.toRole] || srcOrder[a.fromRole]-srcOrder[b.fromRole] ||
    a.cost-b.cost || a.from.id.localeCompare(b.from.id) || a.to.id.localeCompare(b.to.id) || a.material-b.material);
  // New tank deliveries unlock their discharge pumps in the following round.
  const possibleLocal=new Set(candidates.filter(r=>r.fromRole==='process'||r.fromRole==='buffer').map(r=>r.dst));
  const plannedPairs=new Map();
  let allowAlternativePurchases=false,lastState;
  for(let pass=0;pass<Math.max(6,net.groups.size*3);pass++){
    const state=routeState(net,routes,diverted);lastState=state;
    let changed=false;
    for(const r of candidates){
      const {from,to,material:m,src,dst,fromRole,toRole}=r;
      const pk=pairKey(from.id,to.id,m);
      const prior=plannedPairs.get(pk);
      if(net.used.has(pk)&&!prior || !lanes.compatible(from,to))continue;
      if(fromRole==='import'&&possibleLocal.has(dst)&&!allowAlternativePurchases)continue;
      if(fromRole==='buffer'&&toRole==='dispatch'&&!state.commercialOrigins.has(key(from.groupId,m)))continue;
      // Reject a circuit only for this medium. Recovered hydrogen flowing
      // back from a downstream unit is compatible with supplying its oil feed.
      if(reachesMaterial(state.graph,to.groupId,from.groupId,m))continue;
      const free=state.free.get(src)||0;
      const room=toRole==='process'?state.reclaimable.get(src)||0:free;
      let needed=state.needed.get(dst)||0;
      const recipe=GROUP_TYPES[to.type]?.recipe;
      if(recipe && m!==recipe.inputs[0][0]){
        const [base,ratio]=recipe.inputs[0];
        const basis=(state.receipts.get(key(to.groupId,base))||0)/ratio;
        const coefficient=recipe.inputs.find(([i])=>i===m)?.[1];
        // If the primary supply is still missing, allow an already
        // available co-feed to be wired after the productive passes finish.
        if(basis<=EPS&&!allowAlternativePurchases)continue;
        if(coefficient!=null&&basis>EPS)needed=Math.min(needed,basis*coefficient-(state.receipts.get(key(to.groupId,m))||0));
      }
      const rate=Math.min(room,needed);
      if(rate<=EPS)continue;
      const sales=state.salesLines.get(src)||[];
      if(toRole==='process')for(const edge of sales)
        if(edge.priority!=='surplus'||rate>free+EPS)diverted.add(edge.id);
      const priority=toRole==='dispatch'?'surplus':state.outlets.has(src)?'branch':undefined;
      if(prior)prior.rate+=rate;
      else{
        const line={...r,rate,priority};
        routes.push(line);plannedPairs.set(pk,line);lanes.claim(from,to);
      }
      net.used.add(pk);state.outlets.add(src);
      append(state.graph,key(from.groupId,m),to.groupId);
      state.free.set(src,Math.max(0,free-rate));
      state.reclaimable.set(src,Math.max(0,(state.reclaimable.get(src)||0)-rate));
      state.needed.set(dst,state.needed.get(dst)-rate);add(state.receipts,key(to.groupId,m),rate);changed=true;
    }
    if(!changed){
      if(allowAlternativePurchases)break;
      allowAlternativePurchases=true;
    }
  }
  // The forecast is the allocation at today's feed rate. A sole product
  // pipe must accommodate the installed plant's design duty when another
  // source is added later. Keep explicit flow caps on competing branches
  // that protect previously committed customers or a retained sale.
  const outletCounts=new Map();
  for(const l of [...net.existing,...routes])add(outletCounts,key(l.from.id,l.material),1);
  for(const r of routes){
    const unshared=outletCounts.get(r.src)===1;
    r.throughput=unshared?Math.max(r.rate,Math.min(net.ports.outputs.get(r.src).cap,net.ports.inputs.get(r.dst).cap)):r.rate;
  }
  if(selected && net.role.get(selected.id)==='process'){
    for(const p of net.ports.inputs.values())
      if(p.node.groupId===selected.id && (lastState?.needed.get(key(p.node.id,p.m))||0)>=p.cap-EPS && !missingInputs.includes(p.m))
        missingInputs.push(p.m);
  }
  const plan=result(routes.length?'ready':'none');
  if(plan.cost>world.cash)plan.status='budget';
  return plan;
}

export function applyProcessRoutes(world,groupOrId=null){
  const plan=planProcessRoutes(world,groupOrId),added=[];
  if(plan.status!=='ready')return {...plan,added};
  const mark={edges:world.edges.length,nextId:world.nextId,cash:world.cash,construction:world.construction};
  for(const r of plan.routes)
    if(!connectionOptions(world,r.from.id,r.to.id,r.kind).includes(r.material))
      throw new Error('Схема изменилась. Обновите варианты соединения.');
  try{
    for(const r of plan.routes){
      const edge=connect(world,r.from.id,r.to.id,r.kind,[r.material],{throughput:r.throughput,priority:r.priority});
      edge.label=MATERIALS[r.material];added.push(edge);
    }
  }catch(error){
    world.edges.length=mark.edges;world.nextId=mark.nextId;world.cash=mark.cash;world.construction=mark.construction;
    throw error;
  }
  for(const edge of world.edges)if(plan.diversions.includes(edge.id))edge.priority='surplus';
  return {...plan,added};
}

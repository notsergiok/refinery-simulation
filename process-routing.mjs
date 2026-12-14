// Plan at the external ports of the installed equipment. All duties are t/s.
// The solver applies priorities per source and material; sale capacity is
// replaceable, while an existing process feed keeps first call on the source.
import {permitsSale} from './routing-policy.mjs';
import {GROUP_TYPES,MATERIALS,MATERIAL_PHASES,portMaterials,effectiveGroupOnline,connectionOptions,connect,lineCost} from './engine.mjs';

import {designStartup} from './startup-feed.mjs';
import {availableFunds} from './game-money.mjs';
import {M} from './scenario-data.mjs';
import {operatingCase} from './game-transport-process.mjs';
import {receivedMaterial,substituteFeeds,acceptsFeed,intakeMaterial} from './feed-services.mjs';
import {dieselDispatchLanes} from './diesel-routing.mjs';

export const DISPATCH_RESERVE_SHARE=.2;
const EPS=1e-9;
// A disconnected tank can supply a finite campaign. Size its branch against
// one hour of available inventory; the physical solver stops when it empties.
const STOCK_HORIZON_SECONDS=3600;
const legacyPorts={
  column:{inputs:['feed'],outputs:['drum','cool','bottom','kero']},
  cracker:{inputs:['feed'],outputs:['over','side','bottom']},
};
const key=(id,m)=>id+'|'+m;
const pairKey=(a,b,m)=>a+'>'+b+'|'+m;
function append(map,k,value){if(!map.has(k))map.set(k,[]);map.get(k).push(value);}
function add(map,k,value){map.set(k,(map.get(k)||0)+value);}
function lookup(world,selected){return typeof selected==='string'?world.groups.find(g=>g.id===selected):selected;}

export function availableRouteGroups(world) {
  const groups=new Map(world.groups.filter(g=>!g.qualitative&&effectiveGroupOnline(world,g)).map(g=>[g.id,g]));
  // On a catalogue card the individual reactions share a single extent.
  // The engine stops that entire train if one of its apparatus is disabled.
  for(const node of world.nodes)if(groups.get(node.groupId)?.cardId &&
      (node.online===false || (node.recipe?.coupled && !node.setting)))groups.delete(node.groupId);
  return groups;
}
function makeNetwork(world,includeInventory=true) {
  const groups=availableRouteGroups(world);
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const enabled=n=>n && groups.has(n.groupId) && n.online!==false && n.setting>0 && n.process!=='design';
  // Two parallel storage tanks downstream of one meter cannot each
  // supply the meter's full duty to the common discharge pump.
  const meter=new Map();
  for(const n of world.nodes)if(n.type==='source'&&n.process==='source')
    meter.set(n.groupId,enabled(n)?n.nominalRate*n.setting:0);
  const dutyOf=n=>{
    const contactLimit=n.recipe&&operatingCase(n)?.hydrotreating?.maxLoadFraction;
    // Keep spare equipment capacity separate from the operating duty.
    // A complete campaign must not pull the other crude grade across trains
    // or start a new recycle solely to fill the design margin.
    const size=groups.get(n.groupId)?.sizing;
    const operating=size?.designTph>0?size.designTph/size.capacityTph:Infinity;
    const duty=n.baseDuty!=null?Math.min(n.baseDuty,n.nominalRate*n.setting):
      n.nominalRate*Math.min(n.setting,contactLimit??n.setting,operating);
    return Math.min(duty,meter.get(n.groupId)??Infinity);
  };
  const upstream=new Map(),downstream=new Map(),used=new Set(),existing=[],returns=new Set();
  // Internal side draws may return unused material to a different pool.
  // Keep the physical grade up to the receiving flange of the return.
  const donor=(e,m)=>e.receivedAs?e.materials.find(i=>receivedMaterial(e,i)===m):m;
  for(const e of world.edges){
    if(e.schematic)continue;
    const a=nodes.get(e.from),b=nodes.get(e.to);
    for(const m of e.materials || []){
      used.add(pairKey(e.from,e.to,m));
      if(e.groupId){
        append(upstream,key(e.to,receivedMaterial(e,m)),e);append(downstream,key(e.from,m),e);
        if(e.receivedAs&&enabled(b))returns.add(key(e.from,m));
      }else if(enabled(a)&&enabled(b))existing.push({edge:e,from:a,to:b,material:m,inputMaterial:receivedMaterial(e,m)});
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
    let duty=dutyOf(n);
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
          if(supply?.length&&ratio>EPS){
            const available=supply.reduce((s,e)=>s+Math.min(e.throughput,capacity(nodes.get(e.from),donor(e,feed),'outputs',ancestors)),0);
            duty=Math.min(duty,available/ratio*coefficient);
          }
        }
        ancestors.delete(cacheKey);
      }
    }else if(edges?.length){
      ancestors.add(cacheKey);
      const total=edges.reduce((s,e)=>s+Math.min(e.throughput,capacity(nodes.get(dir==='inputs'?e.to:e.from),dir==='inputs'?receivedMaterial(e,m):donor(e,m),dir,ancestors)),0);
      // A reactor can pass through more mass than its feed basis (air
      // enters the furnace before flue gas crosses a heat exchanger).
      // Match output() below or the planner leaves part of the gas trapped.
      if(dir==='outputs'&&n.process!=='source')duty*=n.outputRateFactor||1;
      ancestors.delete(cacheKey);duty=Math.min(duty,total);
    }
    memo.set(cacheKey,duty);return duty;
  }
  const role=new Map(),members=new Map();
  for(const n of world.nodes)if(groups.has(n.groupId))append(members,n.groupId,n);
  const recipes=new Map();
  for(const [id,arr] of members){
    const type=GROUP_TYPES[groups.get(id).type]?.header?'header':arr.some(n=>n.recipe)?'process':arr.some(n=>n.process==='source')?'import':
      arr.some(n=>n.process==='sale'||n.process==='sink')?'dispatch':'buffer';
    role.set(id,type);
    // Preserve the passport's primary feed ordering, but use the model's
    // current coefficients across stages (e.g. sulfur-dependent H₂ uptake).
    const processType=groups.get(id).type;
    // Alternating drums share one feed and one product train. Summing
    // both paths through the heater would count every parcel twice.
    if(processType==='coker'){
      const drums=arr.filter(n=>n.drumSlot!=null&&n.recipe);
      if(drums.length){
        const {inputs,outputs}=drums[0].recipe;
        recipes.set(id,{inputs,outputs,drumDuty:drums.reduce((sum,n)=>sum+dutyOf(n),0)/drums.length});
      }
      continue;
    }
    const base=GROUP_TYPES[processType]?.recipe;
    if(base){
      const coefficients=side=>{
        const total=new Map();
        for(const n of arr)for(const [i,c] of n.recipe?.[side]??[])add(total,i,c);
        return base[side].map(([i,c])=>[i,total.get(i)??c]);
      };
      recipes.set(id,{inputs:coefficients('inputs'),outputs:coefficients('outputs')});
    }
  }
  // Some plants combine imported utilities and a conversion (e.g. the PSA
  // next to a purchased-water meter). Classify each outlet's actual origin.
  const sourceRoles=new Map();
  function sourceRole(n,m,visiting=new Set()){
    const k=key(n.id,m);
    if(sourceRoles.has(k))return sourceRoles.get(k);
    if(visiting.has(k))return 'buffer';
    visiting.add(k);
    let kind=role.get(n.groupId)==='header'?'header':'buffer';
    if(n.recipe?.outputs.some(([i])=>i===m))kind='process';
    else if(n.process==='source')kind='import';
    else{
      const origins=(upstream.get(k)||[]).map(e=>sourceRole(nodes.get(e.from),donor(e,m),visiting));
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
        const coefficient=recipes.get(node.groupId)?.[dir].find(([i])=>i===m)?.[1];
        const installed=groups.get(node.groupId).sizing;
        if(coefficient!=null){
          const rated=installed?installed.capacityTph/3600:spec.nominalRate;
          cap=Math.min(cap,Math.min(rated,recipes.get(node.groupId).drumDuty??Infinity)*coefficient);
        }
        if(cap>EPS)ports[dir].set(key(node.id,m),{node,m,cap});
      }
    }
  }
  function availableOutputs(receipts,withdrawals=new Map()){
    const cache=new Map(),visiting=new Set();
    function feed(n,m){
      let delivered=receipts.get(key(n.id,m))||0;
      for(const pipe of upstream.get(key(n.id,m))||[]){
        const i=donor(pipe,m),draw=pipe.receivedAs?withdrawals.get(key(pipe.from,i))??0:0;
        delivered+=Math.min(pipe.throughput,Math.max(0,output(nodes.get(pipe.from),i)-draw));
      }
      if(includeInventory && role.get(n.groupId)==='buffer')
        delivered=Math.max(delivered,(n.stock[m]||0)/STOCK_HORIZON_SECONDS);
      return delivered;
    }
    function output(n,m){
      if(!enabled(n))return 0;
      const k=key(n.id,m);
      if(cache.has(k))return cache.get(k);
      if(visiting.has(k))return 0;
      visiting.add(k);
      let rate=dutyOf(n);
      const yieldRatio=n.recipe?.outputs.find(([i])=>i===m)?.[1];
      if(yieldRatio!=null){
        for(const [i,coefficient] of n.recipe.inputs)
          if(coefficient>EPS)rate=Math.min(rate,feed(n,i)/coefficient);
        rate*=yieldRatio;
      }else if(n.process!=='source')rate=Math.min(rate*(n.outputRateFactor||1),feed(n,m));
      visiting.delete(k);cache.set(k,rate);return rate;
    }
    const coupledCaps=new Map();
    for(const [id,g] of groups){
      const spec=GROUP_TYPES[g.type];
      const recipe=recipes.get(id);
      if(!recipe)continue;
      let extent=g.sizing?g.sizing.capacityTph/3600:spec.nominalRate;
      if(recipe.drumDuty!=null)extent=Math.min(extent,recipe.drumDuty);
      else if(members.get(id)?.some(n=>n.recipe&&!enabled(n)))extent=0;
      const supplied=new Map();
      for(const n of members.get(id)||[])for(const m of portMaterials(n,'inputs')||[])
        add(supplied,m,receipts.get(key(n.id,m))||0);
      for(const [m,coefficient] of recipe.inputs)
        if(coefficient>EPS)extent=Math.min(extent,(supplied.get(m)||0)/coefficient);
      for(const [m,coefficient] of recipe.outputs)coupledCaps.set(key(id,m),extent*coefficient);
    }
    return new Map([...ports.outputs].map(([k,p])=>[k,Math.min(p.cap,output(p.node,p.m),coupledCaps.get(key(p.node.groupId,p.m))??Infinity)]));

  }
  const stored=new Set();
  for(const n of world.nodes)if(includeInventory&&enabled(n)&&role.get(n.groupId)==='buffer')
    for(const m of n.outputs)if(n.stock[m]>EPS)stored.add(key(n.groupId,m));
  const primed=new Map(),design=new Map();
  if(existing.length){
    const {lots,reached}=designStartup(world);
    const seed=new Set(lots.map(p=>key(p.groupId,p.material)));
    for(const [k,p] of ports.inputs){
      if(seed.has(key(p.node.groupId,p.m)))primed.set(k,p.cap);
      // A known, reachable design duty is a useful first guess for deep
      // recycle networks. Every iteration still enforces physical limits.
      if(groups.get(p.node.groupId)?.sizing?.designTph&&reached(p.node,p.m))design.set(k,p.cap);
    }
  }
  return {groups,role,ports,existing,used,availableOutputs,stored,sourceRole,recipes,returns,primed,design};
}

// Each installed link reserves no more than either endpoint's design duty.
// A second producer may cover the remainder of an undersized existing feed.
// Alternate proportional allocations within one priority match the solver's
// shared outlet treatment without relying on a transient, empty first cell.
function allocate(installed,supply,demand) {
  const delivered=new Map(),received=new Map(),flow=new Map();
  for(const tier of [-1,0,1,2,3,4,5]){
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

function reachesMaterial(network,from,to,m,input=m) {
  const stack=[key(from,input)],seen=new Set(stack);
  while(stack.length){
    const id=stack.pop();
    if(id===key(to,m))return true;
    for(const next of network.get(id)||[])if(!seen.has(next)){seen.add(next);stack.push(next);}
  }
  return false;
}

function routeState(net,planned,diverted){
  let supply=net.availableOutputs(net.design);
  const demand=new Map([...net.ports.inputs].map(([k,p])=>[k,p.cap]));
  const installed=[...net.existing,...planned].map(r=>{
    const {edge,from,to,material:m}=r;
    // Priority is an edge property. Leave a manually combined commercial
    // stream at its existing priority instead of demoting unrelated grades.
    const soft=net.role.get(to.groupId)==='dispatch'&&(!edge||edge.materials.length===1||edge.priority==='surplus');
    const priority=edge?.priority || r.priority;
    const count=edge?.materials.length || 1;
    const standby=edge?.headerInletPriority==='surplus';
    const tier=priority==='metered'?-1:soft||priority==='surplus'||diverted.has(edge?.id)?4+Number(standby):
      (standby?2:0)+(priority==='branch'?1:0);
    const input=r.inputMaterial??m;
    return {src:key(from.id,m),dst:key(to.id,input),from,to,m,input,edge,soft,tier,standby,
      limit:Math.min(edge?.baseDuty??Infinity,edge?.throughput??r.rate)/count};
  });
  // A through-header cannot consume its nominal capacity as fresh feed.
  // Reserve only duties of plausible downstream users. An explicit line to
  // storage or a buyer is also a destination; a new purchase for resale is not.
  for(const [k,p] of net.ports.inputs){
    if(net.role.get(p.node.groupId)!=='header')continue;
    const external=installed.filter(l=>l.m===p.m && l.from.groupId===p.node.groupId);
    const produced=installed.some(l=>l.m===p.m && l.to.groupId===p.node.groupId && net.sourceRole(l.from,p.m)==='process');
    let downstream=0;
    for(const target of net.ports.inputs.values()){
      if(!acceptsFeed(target.node,p.m,target.m) || target.node.groupId===p.node.groupId)continue;
      const role=net.role.get(target.node.groupId);
      if(role==='process'||produced && role==='dispatch'||external.some(l=>l.to===target.node))downstream+=target.cap;
    }
    // Before the first link is placed, a producing unit may provision a
    // freshly built product header for an already installed dispatch terminal.
    if(!downstream && !installed.some(l=>l.m===p.m && l.to.groupId===p.node.groupId))
      for(const t of net.ports.inputs.values())if(t.m===p.m && net.role.get(t.node.groupId)==='dispatch')downstream+=t.cap;
    demand.set(k,Math.min(p.cap,downstream));
  }
  // 2.05 takes two different cuts in a fixed mass ratio. A large line
  // cannot reserve more of either stream than can actually be processed.
  const paired=[];
  for(const [id,recipe] of net.recipes){
    if(net.groups.get(id).type!=='card:2.05')continue;
    const legs=recipe.inputs.map(([m,ratio])=>{
      const line=installed.find(l=>l.to.groupId===id&&l.input===m);
      return line&&{dst:line.dst,ratio,m};
    }).filter(Boolean);
    if(legs.some(l=>l.m===M.distillate)&&legs.some(l=>l.m===M.kerosene))paired.push(legs);
  }
  let state;
  // First converge the reachable return paths from the same temporary
  // start as the simulator. Then remove every seed and converge once more:
  // only sustained flows on installed lines may feed a recommendation.
  function propagate(prime){
    for(let i=0;i<Math.max(paired.length?22:3,net.groups.size*3);i++){
      state=allocate(installed,supply,demand);
      if(paired.length){
        const working=new Map(demand);
        for(const legs of paired){
          const run=Math.min(...legs.filter(l=>l.m!==M.hydrogen).map(l=>(state.received.get(l.dst)??0)/l.ratio));
          if(run>EPS)for(const {dst,ratio} of legs)working.set(dst,ratio*run);
        }
        state=allocate(installed,supply,working);
      }
      const receipts=prime?new Map([...state.received,...net.primed]):state.received;
      const next=net.availableOutputs(receipts,state.delivered);
      if(![...next].some(([k,q])=>Math.abs(q-(supply.get(k)||0))>EPS))break;
      supply=next;
    }
  }
  if(net.primed.size)propagate(true);
  propagate(false);
  const normal=new Map(),processFlow=new Map(),sales=new Map(),salesLines=new Map(),outlets=new Set(),graph=new Map();
  const commercialOrigins=new Set(net.stored),boughtBuffers=new Set(),producedBuffers=new Set();
  const receipts=new Map(),reserves=new Map(),cofeedRates=new Map();
  for(const l of installed){
    const q=state.flow.get(l)||0;
    if(l.edge&&l.to.type==='card:2.05')cofeedRates.set(key(l.edge.id,l.m),q);
    if(l.standby)add(reserves,l.src,Math.max(0,Math.min(l.limit,demand.get(l.dst)??0)-q));
    outlets.add(l.src);append(graph,key(l.from.groupId,l.m),key(l.to.groupId,l.input));
    add(receipts,key(l.to.groupId,l.input),q);
    if(l.soft){
      // A hydrogen spill to the refinery fuel system accepts only surplus.
      // It has no customer nomination to reserve against a process demand.
      if(l.m!==M.hydrogen||l.to.type!=='offsites')add(sales,l.src,l.limit);
      if(l.edge)append(salesLines,l.src,l.edge);
    }else{
      add(processFlow,l.src,q);
      if(l.tier===0)add(normal,l.src,q);
    }
    if(['buffer','header'].includes(net.role.get(l.to.groupId)) && q>EPS){
      const pool=key(l.to.groupId,l.input);
      if(net.sourceRole(l.from,l.m)==='process')producedBuffers.add(pool);
      if(net.sourceRole(l.from,l.m)==='import')boughtBuffers.add(pool);
    }
  }
  for(let pass=0;pass<net.groups.size;pass++){
    let changed=false;
    for(const l of installed){
      if((state.flow.get(l)||0)<=EPS || !['header','buffer'].includes(net.role.get(l.to.groupId)))continue;
      const src=key(l.from.groupId,l.m),dst=key(l.to.groupId,l.input);
      for(const set of [boughtBuffers,producedBuffers])if(set.has(src)&&!set.has(dst)){set.add(dst);changed=true;}
      if(net.stored.has(src) && !producedBuffers.has(dst)){producedBuffers.add(dst);changed=true;}
    }
    if(!changed)break;
  }
  for(const k of producedBuffers)commercialOrigins.add(k);
  for(const k of boughtBuffers)commercialOrigins.delete(k);
  const free=new Map(),reclaimable=new Map(),needed=new Map();
  for(const [k,cap] of supply){
    const left=cap-(state.delivered.get(k)||0),committed=(normal.get(k)||0);
    const reserve=DISPATCH_RESERVE_SHARE*Math.min(sales.get(k)||0,Math.max(0,cap-committed));
    const held=reserves.get(k)??0;
    free.set(k,Math.max(0,left-held));
    reclaimable.set(k,Math.max(0,cap-(processFlow.get(k)||0)-reserve-held));
  }
  for(const [k,cap] of demand)needed.set(k,Math.max(0,cap-(state.received.get(k)||0)));
  return {supply,free,reclaimable,needed,salesLines,outlets,graph,commercialOrigins,receipts,cofeedRates};
}

export function currentPortDuties(world,plan=null,{includeInventory=true}={}){
  const net=makeNetwork(world,includeInventory),state=routeState(net,plan?.routes??[],new Set(plan?.diversions));
  const outlets=[...net.ports.outputs.entries()].map(([key,p])=>{
    const rate=state.supply.get(key)??0,free=state.free.get(key)??0;
    return {node:p.node,material:p.m,rate,free,internalReturn:net.returns.has(key),reclaimable:state.reclaimable.get(key)??0,committed:Math.max(0,rate-free),capacity:p.cap,
      role:net.sourceRole(p.node,p.m),commercial:state.commercialOrigins.has(p.node.groupId+'|'+p.m)};
  });
  const inlets=[...net.ports.inputs.entries()].map(([k,p])=>({node:p.node,material:p.m,capacity:p.cap,free:state.needed.get(k)??0,role:net.role.get(p.node.groupId)}));
  return {outlets,inlets,cofeedRates:state.cofeedRates};
}
export const currentOutletDuties=world=>currentPortDuties(world).outlets;

// A commissioning study uses sustained production only and delays external
// sales until every newly supplied downstream process has had first refusal.
export function planProcessRoutes(world,groupOrId=null,{includeInventory=true,dispatch=true}={}){
  const selected=lookup(world,groupOrId);
  const routes=[],diverted=new Set(),missingInputs=[];
  const result=status=>({routes,missingInputs,diversions:[...diverted],cost:routes.reduce((s,r)=>s+r.cost,0),status});
  if(groupOrId!=null && (!selected||selected.qualitative||!effectiveGroupOnline(world,selected)))return result('offline');
  const net=makeNetwork(world,includeInventory),lanes=dieselDispatchLanes(world),inputs=new Map(),candidates=[];
  if(selected&&!net.groups.has(selected.id))return result('offline');
  for(const p of net.ports.inputs.values()){
    append(inputs,p.m,p);
    for(const offered of substituteFeeds(p.node,p.m)){
      if(intakeMaterial(p.node,offered,portMaterials(p.node,'inputs'))===p.m)append(inputs,offered,p);
    }
  }
  for(const a of net.ports.outputs.values())for(const b of inputs.get(a.m)||[]){
    const from=a.node,to=b.node,m=a.m,s=from.groupId,d=to.groupId;
    if(s===d || selected && selected.id!==s && selected.id!==d || !lanes.compatible(from,to,m))continue;
    const fromRole=net.sourceRole(from,m),toRole=net.role.get(d);
    if(toRole==='dispatch'&&(!dispatch||!permitsSale(world,m)))continue;
    if(fromRole==='buffer'&&toRole==='buffer'||fromRole==='header'&&toRole==='header')continue;
    if(fromRole==='import' && toRole!=='process'){
      if(toRole!=='header' || !(inputs.get(m)||[]).some(p=>net.role.get(p.node.groupId)==='process'))continue;
    }
    if(net.used.has(pairKey(from.id,to.id,m)))continue;
    const cost=lineCost(from,to,world);
    candidates.push({from,to,material:m,inputMaterial:b.m,kind:MATERIAL_PHASES[m],fromRole,toRole,cost,src:key(from.id,m),dst:key(to.id,b.m)});
  }
  // A fed storage park is the logical offtake for an established processing
  // chain. Fresh process production outranks purchased makeup of the same grade.
  const destOrder={header:0,process:1,buffer:2,dispatch:3},srcOrder={header:0,buffer:1,process:2,import:3};
  candidates.sort((a,b)=>destOrder[a.toRole]-destOrder[b.toRole] || Number(a.inputMaterial!==a.material)-Number(b.inputMaterial!==b.material) || srcOrder[a.fromRole]-srcOrder[b.fromRole] ||
    a.cost-b.cost || a.from.id.localeCompare(b.from.id) || a.to.id.localeCompare(b.to.id) || a.material-b.material);
  // New tank deliveries unlock their discharge pumps in the following round.
  const possibleLocal=new Set(candidates.filter(r=>r.fromRole!=='import').map(r=>r.dst));
  const plannedPairs=new Map();
  let allowAlternativePurchases=false,lastState;
  for(let pass=0;pass<Math.max(6,net.groups.size*3);pass++){
    const state=routeState(net,routes,diverted);lastState=state;
    let changed=false;
    for(const r of candidates){
      const {from,to,material:m,inputMaterial:input,src,dst,fromRole,toRole}=r;
      // Restore disconnected primary feeds before planning top-ups. A lost
      // crude inlet can temporarily starve secondary water and gas circuits.
      if(pass===0&&net.design.size&&(state.needed.get(dst)??0)<net.ports.inputs.get(dst).cap-EPS)continue;
      const pk=pairKey(from.id,to.id,m);
      const prior=plannedPairs.get(pk);
      if(net.used.has(pk)&&!prior || !lanes.compatible(from,to,m))continue;
      if(fromRole==='import'&&possibleLocal.has(dst)&&!allowAlternativePurchases)continue;
      if((fromRole==='buffer'||fromRole==='header')&&toRole==='dispatch'&&!state.commercialOrigins.has(key(from.groupId,m)))continue;
      // Reject a circuit only for this medium. Recovered hydrogen flowing
      // back from a downstream unit is compatible with supplying its oil feed.
      if(reachesMaterial(state.graph,to.groupId,from.groupId,m,input))continue;
      const free=state.free.get(src)||0;
      const room=toRole==='process'?state.reclaimable.get(src)||0:free;
      let needed=state.needed.get(dst)||0;
      if(toRole==='header' && fromRole==='import'){
        const use=(inputs.get(m)||[]).filter(p=>net.role.get(p.node.groupId)==='process')
          .reduce((sum,p)=>sum+(state.needed.get(key(p.node.id,m))||0),0);
        needed=Math.min(needed,use);
      }
      const recipe=net.recipes.get(to.groupId);
      if(recipe && input!==recipe.inputs[0][0]){
        const [base,ratio]=recipe.inputs[0];
        const basis=(state.receipts.get(key(to.groupId,base))||0)/ratio;
        const coefficient=recipe.inputs.find(([i])=>i===input)?.[1];
        // If the primary supply is still missing, allow an already
        // available co-feed to be wired after the productive passes finish.
        if(basis<=EPS&&!allowAlternativePurchases)continue;
        if(coefficient!=null&&basis>EPS)needed=Math.min(needed,basis*coefficient-(state.receipts.get(key(to.groupId,input))||0));
      }
      const rate=Math.min(room,needed);
      if(rate<=EPS)continue;
      const sales=state.salesLines.get(src)||[];
      if(toRole==='process')for(const edge of sales)
        if(edge.priority!=='surplus'||rate>free+EPS)diverted.add(edge.id);
      const priority=toRole==='dispatch'?'surplus':fromRole!=='header' && state.outlets.has(src)?'branch':undefined;
      if(prior)prior.rate+=rate;
      else{
        const line={...r,rate,priority};
        routes.push(line);plannedPairs.set(pk,line);lanes.claim(from,to,m);
      }
      net.used.add(pk);state.outlets.add(src);
      append(state.graph,key(from.groupId,m),key(to.groupId,input));
      state.free.set(src,Math.max(0,free-rate));
      state.reclaimable.set(src,Math.max(0,(state.reclaimable.get(src)||0)-rate));
      state.needed.set(dst,state.needed.get(dst)-rate);add(state.receipts,key(to.groupId,input),rate);changed=true;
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
    const supply=net.ports.outputs.get(r.src).cap;
    let intake=net.ports.inputs.get(r.dst).cap;
    // The reactor consumes the actual H₂ requirement, while a dedicated
    // pipe must also be able to feed a more sulfurous lot or higher severity.
    // Keep the design margin on the pipe only, not on the allocation.
    if(r.inputMaterial===M.hydrogen&&['card:2.04','card:2.05','diesel'].includes(r.to.type)){
      const design=GROUP_TYPES[r.to.type].units.find(u=>u.key===r.to.key);
      const coefficient=design?.recipe?.inputs.find(([i])=>i===M.hydrogen)?.[1];
      const rating=coefficient?r.to.nominalRate*coefficient*1.5:r.to.nominalRate;
      intake=Math.max(intake,rating);
    }
    // Size the off-gas branch against both design feeds even if the
    // reactor has not yet received the first sulfurous batch.
    const keroseneGas=(r.from.type==='card:2.03'||r.from.type==='card:2.05')&&[M.acidGas,M.sourGas].includes(r.material);
    const designSupply=keroseneGas?r.from.nominalRate:supply;
    const sharedMakeup=r.priority==='branch'&&r.inputMaterial===M.hydrogen&&r.to.type==='card:2.05';
    // Several trains can share an import meter. Their initial split is a
    // forecast only: allow each branch to serve its full inlet when another
    // train throttles back. The meter still limits their combined supply.
    const feedBranch=r.fromRole==='import'&&r.toRole==='process';
    r.throughput=unshared||sharedMakeup||feedBranch||r.fromRole==='header'||r.toRole==='header'?
      Math.max(r.rate,Math.min(designSupply,intake)):r.rate;
  }
  if(selected && net.role.get(selected.id)==='process'){
    for(const p of net.ports.inputs.values())
      if(p.node.groupId===selected.id && (lastState?.needed.get(key(p.node.id,p.m))||0)>=p.cap-EPS && !missingInputs.includes(p.m))
        missingInputs.push(p.m);
  }
  const plan=result(routes.length?'ready':'none');
  if(plan.cost>availableFunds(world))plan.status='budget';
  return plan;
}

// A reserve line costs capital even when current demand is already met.
// Offer it separately, for an occupied inlet with one independent duty source.
export function planBackupFeeds(world,groupOrId){
  const group=lookup(world,groupOrId);
  if(!group || !effectiveGroupOnline(world,group))return [];
  const net=makeNetwork(world),state=routeState(net,[],new Set()),lanes=dieselDispatchLanes(world),routes=[];
  for(const [dst,{node:to,m,cap}] of net.ports.inputs){
    if(to.groupId!==group.id || !['process','header'].includes(net.role.get(group.id)))continue;
    const existing=net.existing.filter(l=>l.to===to && l.inputMaterial===m);
    if(existing.length!==1 || existing[0].edge.materials.length!==1 || existing[0].edge.headerInletPriority==='surplus')continue;
    for(const [src,{node:from,m:offered}] of net.ports.outputs){
      if(intakeMaterial(to,offered,portMaterials(to,'inputs'))!==m || from.groupId===group.id || from.groupId===existing[0].from.groupId)continue;
      if(net.used.has(pairKey(from.id,to.id,offered)) || !lanes.compatible(from,to,offered) || reachesMaterial(state.graph,to.groupId,from.groupId,offered,m))continue;
      const rate=Math.min(cap,state.free.get(src)??0);
      if(rate<=EPS)continue;
      routes.push({from,to,material:offered,inputMaterial:m,rate,kind:MATERIAL_PHASES[offered],cost:lineCost(from,to,world),origin:net.sourceRole(from,offered),dst});
    }
  }
  return routes.sort((a,b)=>a.dst.localeCompare(b.dst) || Number(a.inputMaterial!==a.material)-Number(b.inputMaterial!==b.material) || (a.origin==='import')-(b.origin==='import') || b.rate-a.rate || a.cost-b.cost);
}

export function connectBackupFeed(world,groupId,fromId,toId,material){
  const route=planBackupFeeds(world,groupId).find(r=>r.from.id===fromId && r.to.id===toId && r.material===material);
  if(!route)throw new Error('Подача резерва изменилась. Проверьте подключения.');
  return connect(world,fromId,toId,route.kind,[material],{throughput:route.rate,receiptPriority:'surplus'});
}

// A single line selected in the advisor must retain the size and allocation
// from the same plan as bulk wiring. Recalculate before spending, because the
// user may have changed a feed or other connection since opening the card.
export function applyAdvisedRoute(world,groupId,{from,to,i},scope){
  if(scope==='backup')return connectBackupFeed(world,groupId,from.id,to.id,i);
  const plan=planProcessRoutes(world,scope==='site'?null:groupId);
  const route=plan.routes.find(r=>r.from.id===from.id && r.to.id===to.id && r.material===i);
  if(!route)throw new Error('Маршрут изменился. Обновите рекомендации.');
  const edge=connect(world,from.id,to.id,route.kind,[i],{throughput:route.throughput,priority:route.priority});
  for(const sale of world.edges)if(sale.from===from.id && sale.materials?.includes(i) &&
    plan.diversions.includes(sale.id))sale.priority='surplus';
  return edge;
}

export function applyProcessRoutes(world,groupOrId=null,options){
  const plan=planProcessRoutes(world,groupOrId,options),added=[];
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

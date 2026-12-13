// A commissioning lot breaks a dependency loop once. It is not an import
// terminal: all subsequent make-up must come through the actual flowsheet.
import {isNodeOnline} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {receivedMaterial} from './feed-services.mjs';
import {boundaryOptions} from './process-boundaries.mjs';
import {purchasePrice} from './project-prices.mjs';
import {passport,receiveQuality} from './game-transport.mjs';
import {postMoney,availableFunds} from './game-money.mjs';
import {beginLedger,recordTransaction} from './game-ledger.mjs';

const delivered=new Map(boundaryOptions.import.map(o=>[o.material,o.unitPrice]));
const inlet=(n,m)=>n.id+'|'+m;
const outlet=(n,m)=>n.id+'>'+m;
const positive=q=>q>1e-12;

// Trace the naphtha chain backwards from a live PSA. Curtailing hydrogen to
// this chain also cuts the refinery's own hydrogen production. Protect its
// nominated flow, and the rich gas feeding recovery, before other offtakes.
// Bind to the active graph only; no edits to the plan or persistent pipes.
export function bindHydrogenReturns(nodes,pipes){
  const recovery=new Set(),hydrotreaters=new Set();
  for(const {node:n} of nodes.values()){
    if(!n.recipe)continue;
    const takes=m=>n.recipe.inputs.some(([i,q])=>i===m&&positive(q));
    const makes=m=>n.recipe.outputs.some(([i,q])=>i===m&&positive(q));
    if(takes(M.richGas)&&makes(M.hydrogen))recovery.add(n.groupId);
    if(takes(M.hydrogen)&&makes(M.sweetNaphtha))hydrotreaters.add(n.groupId);
  }
  if(!recovery.size||!hydrotreaters.size)return;
  const upstream=new Map();
  for(const {source,dest,materials} of pipes){
    if(source.groupId===dest.groupId||!materials.some(m=>m===M.richGas||m===M.heavyNaphtha||m===M.sweetNaphtha))continue;
    if(!upstream.has(dest.groupId))upstream.set(dest.groupId,[]);
    upstream.get(dest.groupId).push(source.groupId);
  }
  const chain=new Set(recovery);
  for(const id of chain)for(const source of upstream.get(id)??[])chain.add(source);
  for(const {edge,source,dest,materials} of pipes){
    const id=dest.groupId;
    if(!chain.has(id)||source.groupId===id)continue;
    const m=recovery.has(id)?M.richGas:hydrotreaters.has(id)?M.hydrogen:null;
    if(m==null||!materials.includes(m))continue;
    const routes=nodes.get(source.id).outlets[m];
    if(routes.length<2)continue;
    (routes.essential??=new Set()).add(edge);
  }
}

// Material ports, not just groups. A multi-product header cannot convert
// its contents, and coupled apparatus only run with every cofeed present.
function network(w,design){
  const live=new Map(),coupled=new Map(),jobs=[],initial=new Map(),links=new Map();
  function arc(a,b,delay){
    if(!links.has(a))links.set(a,[]);
    links.get(a).push({key:b,delay});
  }
  const ready={delay:0};
  for(const n of w.nodes){
    if(n.process==='design'||!isNodeOnline(w,n)||!positive(n.setting))continue;
    live.set(n.id,n);
    if(n.recipe?.coupled){
      if(!coupled.has(n.groupId))coupled.set(n.groupId,[]);
      coupled.get(n.groupId).push(n);
    }else if(n.recipe)jobs.push([n]);
    for(const m of n.inputs){
      if(!design&&positive(n.stock[m]-(n.finished?.[m]??0)))initial.set(inlet(n,m),ready);
      if(n.outputs.includes(m)&&!n.overlap.includes(m))arc(inlet(n,m),outlet(n,m),n.residence);
    }
    for(const m of n.outputs)if(n.process==='source'||!design&&positive(n.overlap.includes(m)?n.finished[m]:n.stock[m]))
      initial.set(outlet(n,m),ready);
  }
  for(const [id,nodes] of coupled)if(!w.nodes.some(n=>n.groupId===id&&n.process!=='design'&&!live.has(n.id)))jobs.push(nodes);
  const allocated=new Set();
  for(const e of w.edges){
    if(e.schematic||!e.productionTargets||!live.has(e.to)||!live.has(e.from))continue;
    for(const m of e.materials)if(e.productionTargets?.[m]>1e-8)allocated.add(outlet(live.get(e.from),m));
  }
  for(const e of w.edges){
    if(e.schematic||!positive(e.throughput))continue;
    const a=live.get(e.from),b=live.get(e.to);
    if(!a||!b)continue;
    for(const m of e.materials){
      const dest=inlet(b,receivedMaterial(e,m));
      // A zero import allocation does not feed the start. On a return
      // with no competing nomination the normal dispatcher still sends
      // flow through the line, including through an idle reserve branch.
      const key=outlet(a,m);
      const reserve=a.type.startsWith('import:')||a.type==='hydrogenSupply'||a.process==='source';
      if((e.productionTargets?.[m]??1)>1e-8||(!reserve&&!allocated.has(key)))arc(key,dest,e.transit);
      if(!design&&e.cells.some(c=>positive(c[m])))initial.set(dest,ready);
    }
  }
  const operations=jobs.map(nodes=>({
    inputs:nodes.flatMap(node=>node.recipe.inputs.filter(([,q])=>positive(q)).map(([material,q])=>({
      key:inlet(node,material),material,node,rate:node.nominalRate*node.setting*q
    }))),
    outputs:nodes.flatMap(n=>n.recipe.outputs.filter(([,q])=>positive(q)).map(([m])=>outlet(n,m))),
    delay:Math.max(...nodes.map(n=>n.residence)),groupId:nodes[0].groupId
  }));
  function reachable(seeded){
    const state=new Map(initial);
    const queue=[...state.keys()];
    const add=(key,value)=>{if(!state.has(key)){state.set(key,value);queue.push(key);}};
    const pending=new Set(operations);
    let cursor=0;
    for(;;){
      while(cursor<queue.length){
        const key=queue[cursor++],s=state.get(key);
        for(const edge of links.get(key)??[])add(edge.key,{...s,delay:s.delay+edge.delay});
      }
      for(const op of pending){
        if(!op.inputs.every(p=>state.has(p.key)||seeded.has(p.key)))continue;
        const delay=op.delay+Math.max(0,...op.inputs.map(p=>state.get(p.key)?.delay??0));
        for(const k of op.outputs)add(k,{delay,producer:op.groupId});
        pending.delete(op);
      }
      if(cursor===queue.length)return state;
    }
  }
  return {operations,reachable};
}

function lot(p,back,prices){
  const {node:n,material:m,rate}=p;
  const free=n.capacity-n.stock.reduce((sum,t)=>sum+t,0);
  const limit=n.feedLimits?.find(([i])=>i===m)?.[1]??n.capacity;
  // One estimated circulation time, capped by the receiving vessel and
  // its feed compartment. The 32 s floor is one short sampling cycle.
  const tonnes=Math.min(free,limit-n.stock[m],rate*Math.max(32,back.delay));
  const pricePerTonne=purchasePrice(prices,m,delivered.get(m));
  return {nodeId:n.id,groupId:n.groupId,material:m,tonnes,pricePerTonne,
    costRubles:tonnes*pricePerTonne,producerGroupId:back.producer};
}

// A design check must not treat the current inventory of a full buffer or
// one filled pipe as a permanent source. Keep the proven reachable inlets
// for the steady solver, without posting a physical commissioning receipt.
export function designStartup(world){
  return commissioning(world,true);
}

export function startupPurchases(world){
  if(world.time>0||world.startupPurchases?.length)return [];
  return commissioning(world,false);
}

function commissioning(world,design){
  const {operations,reachable}=network(world,design);
  const seeded=new Set(),plan=[];
  let supplied=reachable(seeded);
  for(;;){
    const choices=[];
    for(const op of operations){
      const missing=op.inputs.filter(p=>!supplied.has(p.key));
      // At least one independent feed must be available. A ring of
      // otherwise empty units is not a source of make-up material.
      if(!missing.length||missing.length===op.inputs.length)continue;
      const [first]=missing;
      if(!delivered.has(first.material)||!missing.every(p=>p.material===first.material))continue;
      choices.push(missing);
    }
    // Prefer starting with hydrogen to buying an intermediate hydrocarbon.
    choices.sort(([a],[b])=>Number(b.material===M.hydrogen)-Number(a.material===M.hydrogen)||a.rate-b.rate);
    let advanced=false;
    for(const ports of choices){
      const trial=reachable(new Set([...seeded,...ports.map(p=>p.key)]));
      // The trial bypasses a demand only. Its physical inlet still has to
      // be reached independently via the actual downstream return line.
      if(!ports.every(p=>trial.get(p.key)?.producer))continue;
      const lots=ports.map(p=>design?{groupId:p.node.groupId,material:p.material}:lot(p,trial.get(p.key),world.prices));
      if(!design&&lots.some(r=>!positive(r.tonnes)))continue;
      for(const p of ports)seeded.add(p.key);
      plan.push(...lots);
      supplied=trial;
      advanced=true;
      break;
    }
    if(!advanced)return design?{lots:plan,reached:(n,m)=>supplied.has(inlet(n,m))}:plan;
  }
}

export function chargeStartup(world){
  const plan=startupPurchases(world);
  if(!plan.length||plan.reduce((sum,p)=>sum+p.costRubles,0)>availableFunds(world))return;
  beginLedger(world);
  const byId=new Map(world.nodes.map(n=>[n.id,n]));
  for(const {nodeId,material:m,tonnes,costRubles} of plan){
    const n=byId.get(nodeId),sample=passport(m);
    // Fill the cofeed compartment as an external receipt, before sampling.
    // This transfer has no repeating source meter in the campaign solver.
    receiveQuality(n,m,n.stock[m]-(n.finished?.[m]??0),sample,tonnes);
    n.stock[m]+=tonnes;
    recordTransaction(world,'received',m,tonnes,costRubles,n,null,sample);
    world.input+=tonnes;
    world.inputByMaterial[m]+=tonnes;
    postMoney(world,'purchases',costRubles);
    postMoney(world,'cash',-costRubles);
  }
  world.startupPurchases=plan;
}

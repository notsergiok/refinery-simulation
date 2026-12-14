// Hydraulic check for the automatic wizard. The network allocator estimates
// the *current* flow. A dedicated line also has to pass the next campaign's
// peak. Rates here are tonnes per second, including on utility branches.
import {GROUP_TYPES,invalidateOperatingPoint} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {receivedMaterial} from './feed-services.mjs';
import {currentPortDuties} from './process-routing.mjs';
import {isDewax} from './diesel-season.mjs';
import {calculateGameProcess} from './game-process.mjs';
import {connectionDesignRate,adjustableProcessLine} from './game-sizing.mjs';
import {constructionCost} from './construction.mjs';
import {availableFunds,postMoney} from './game-money.mjs';

const EPS=1e-9;
const key=(id,m)=>id+'|'+m;
const sum=(values,amount)=>values.reduce((s,v)=>s+amount(v),0);
const utility=new Set([M.water,M.deminWater,M.steam,M.air,M.oxygen,M.methane,M.fuelGas,
  M.steamCondensate,M.hydrogen,M.leanAmine,M.demulsifier,M.acidMakeup,M.catalystMakeup,M.caustic]);
const handling=new Set(['tank','market','offsites','primaryStorage','primaryRail','finishedDieselPark','wastewater']);

// A parallel terminal has a meter, transfer or loading equipment and
// connecting lines. Expand these together. Never duplicate its inventory.
export function sizeBank(world,group,needed){
  const count=group.capitalLanes??1;
  if(needed<=count)return false;
  const cost=constructionCost(world,group.type)*(needed-count);
  if(cost>availableFunds(world))throw Error('Не хватает средств на строительство ОЗХ.');
  const factor=needed/count;
  for(const n of world.nodes)if(n.groupId===group.id){
    n.capacity*=factor;
    n.nominalRate*=factor;
    n.equipmentCount=needed;
  }
  for(const e of world.edges)if(e.groupId===group.id&&!e.schematic){
    e.throughput*=factor;
    e.cellCapacity*=factor;
  }
  group.capitalLanes=needed;
  group.label=group.label.replace(/ ×\d+$/,'')+' ×'+needed;
  postMoney(world,'construction',cost);
  postMoney(world,'cash',-cost);
  return true;
}

function peakDuties(world,groups){
  const duties=currentPortDuties(world,null,{includeInventory:false});
  const inputs=new Map(duties.inlets.map(p=>[key(p.node.id,p.material),p]));
  const outputs=new Map(duties.outlets.map(p=>[key(p.node.id,p.material),p]));
  // The maximum diesel yield occurs in bypass. Arctic operation draws
  // extra hydrogen and returns additional light naphtha to the gasoline pool.
  const cold=new Map();
  for(const n of world.nodes.filter(isDewax)){
    const mode=groups.get(n.groupId).operatingMode??'normal';
    const run=calculateGameProcess(n.type,n.key,{},mode,{dieselGrade:'arctic'});
    const rate=n.nominalRate*n.setting;
    const output=new Map(run.outputs.map(([m,q])=>[m,q*rate]));
    output.set(M.diesel,rate);
    cold.set(n.groupId,output);
    const p=inputs.get(key(n.id,M.hydrogen));
    if(p)p.capacity=Math.max(p.capacity,rate*new Map(run.inputs).get(M.hydrogen));
  }
  for(const p of outputs.values()){
    const n=p.node;
    if(n.type==='diesel'&&n.key==='finish')
      p.capacity=Math.max(p.capacity,cold.get(n.groupId)?.get(p.material)??0);
  }
  // The ordinary planner reserves this margin for sourer feed on a
  // dedicated HDS leg. A header or a second H₂ consumer needs it too.
  for(const p of inputs.values())if(p.material===M.hydrogen&&
    ['card:2.04','card:2.05','diesel'].includes(p.node.type)&&!isDewax(p.node)){
    const n=p.node,design=GROUP_TYPES[n.type].units.find(u=>u.key===n.key);
    const ratio=design?.recipe?.inputs.find(([m])=>m===M.hydrogen)?.[1];
    if(ratio)p.capacity=Math.max(p.capacity,n.nominalRate*n.setting*ratio*1.5);
  }
  return {inputs,outputs};
}

export function capacityCheck(world,start,edgeStart){
  const originalGroups=new Set(world.groups.slice(0,start).map(g=>g.id));
  const originalEdges=new Set(world.edges.slice(0,edgeStart).map(e=>e.id));
  const pipes=new Set(),banks=new Set();
  const markBank=g=>{if(originalGroups.has(g.id))banks.add(g.id);};
  function inspect(){
    if(world.reference||!world.edges.some(e=>!e.groupId&&!e.schematic))return;
    const groups=new Map(world.groups.map(g=>[g.id,g]));
    const {inputs,outputs}=peakDuties(world,groups);
    const consumers=new Map(),lines=[];
    const supplies=new Map();
    for(const e of world.edges){
      if(e.groupId||e.schematic)continue;
      for(const m of e.materials){
        const src=key(e.from,m),dst=key(e.to,receivedMaterial(e,m));
        const source=outputs.get(src),target=inputs.get(dst);
        if(!source||!target)continue;
        const adjustable=adjustableProcessLine(e,target.node,!originalEdges.has(e.id));
        const line={e,m,source,target,adjustable,src,dst};
        if(!consumers.has(src))consumers.set(src,[]);
        consumers.get(src).push(line);
        if(!supplies.has(dst))supplies.set(dst,[]);
        supplies.get(dst).push(line);
        lines.push(line);
      }
    }
    const bankDuty=new Map(),receipts=new Map();
    // A selector has two possible delivery pumps, either of which may
    // receive the entire lot. Their nameplates are not two incoming flows.
    for(const p of inputs.values())if(p.role==='buffer'){
      const k=key(p.node.groupId,p.material);
      receipts.set(k,(receipts.get(k)??0)+Math.max(0,p.capacity-p.free));
    }
    function available(p){
      const inward=receipts.get(key(p.node.groupId,p.material));
      return inward==null?p.rate:Math.min(inward,p.rate);
    }
    function requireBank(p,rate){
      const g=groups.get(p.node.groupId);
      if(!g||g.sizing||!(rate>0))return;
      const spec=GROUP_TYPES[g.type];
      if(!(handling.has(g.type)||spec?.boundary))return;
      const count=Math.ceil(rate/spec.nominalRate-1e-8);
      if(count>(g.capitalLanes??1))bankDuty.set(g,Math.max(count,bankDuty.get(g)??0));
    }
    // Consumers sharing a source need the SUM of the independent draws.
    // Avoid counting the same process twice when supplied from two sources.
    for(const links of consumers.values()){
      const p=links[0].source;
      if(p.role!=='import'||!utility.has(p.material)||!links.some(l=>l.adjustable))continue;
      const duty=sum(links,l=>l.adjustable&&supplies.get(l.dst).length===1?
        l.target.capacity:Math.min(l.e.throughput,l.target.capacity));
      requireBank(p,duty);
    }
    // Each product tank/rail lane is independent. Check the combined
    // receipts at the same inlet, never a sum across unrelated grades.
    for(const links of supplies.values()){
      const p=links[0].target;
      if(!['buffer','dispatch'].includes(p.role)||!links.some(l=>l.adjustable))continue;
      const duty=sum(links,l=>{
        const rate=available(l.source);
        if(!l.adjustable||consumers.get(l.src).length!==1)return Math.min(l.e.throughput,rate);
        return rate;
      });
      requireBank(p,duty);
      // The inlet reservation itself can be limited by its discharge pump.
      // Compare against offered sustained supply, not just accepted receipts.
      if(p.role==='buffer'){
        const k=key(p.node.groupId,p.material);
        receipts.set(k,Math.max(duty,receipts.get(k)??0));
      }
    }
    for(const [g,count] of bankDuty)if(sizeBank(world,g,count))markBank(g);
    // Re-evaluate the capacities of newly installed parallel pumps before
    // applying individual line limits.
    if(bankDuty.size)return true;
    // A legacy storage park can still have its old discharge pump after
    // expansion. Restore its design capacity up to the installed bank,
    // respecting an explicit restriction, shutdown or product nomination.
    let restored=false;
    for(const {source:p,adjustable,m} of lines){
      const n=p.node,g=groups.get(n.groupId);
      if(!adjustable||n.equipmentType!=='pump'||n.setting!==1||!g)continue;
      const supply=g.type==='source';
      if(!supply&&!handling.has(g.type))continue;
      const installed=g.sizing?.capacityTph/3600||GROUP_TYPES[g.type].nominalRate*(g.capitalLanes??1);
      const meter=supply&&world.nodes.find(v=>v.groupId===n.groupId&&v.process==='source');
      const target=Math.min(installed,meter?meter.nominalRate*meter.setting:receipts.get(key(n.groupId,m))??0);
      if(!(target>n.nominalRate+EPS))continue;
      n.nominalRate=installed;
      n.capacity=Math.max(n.capacity,installed*n.residence);
      n.equipmentCount=g.capitalLanes??g.sizing?.trainCount??1;
      markBank(g);
      restored=true;
    }
    if(restored)return true;
    let expanded=false;
    for(const {e,m,source:a,target:b,adjustable,src} of lines){
      if(!adjustable)continue;
      const from=a.node,to=b.node;
      const peers=consumers.get(src).filter(l=>l.e!==e&&l.e.priority!=='surplus');
      const service=utility.has(m)&&(a.role==='import'||m===M.hydrogen&&a.capacity+EPS>=
        b.capacity+sum(peers,l=>l.target.capacity));
      if(peers.length&&!service&&e.priority!=='surplus')continue;
      let duty=Math.min(a.capacity,b.capacity);
      if((m===M.acidGas&&to.type==='card:2.12')||(m===M.lpg&&to.type==='tank'))
        duty=Math.min(b.capacity,connectionDesignRate(from,to,e.materials));
      if(!(duty>e.throughput+EPS))continue;
      expanded=true;
      e.throughput=duty;
      e.cellCapacity=Math.max(e.cellCapacity,duty*e.transit/e.cells.length);
      if(originalEdges.has(e.id))pipes.add(e.id);
    }
    return expanded;
  }
  return {
    run(){
      // A wider inlet may raise actual receipts at the next pump and rail lane.
      for(let i=0;i<5;i++)if(!inspect())break;
      if(pipes.size||banks.size)invalidateOperatingPoint(world);
    },
    changes:()=>({upgradedEdges:[...pipes],upgradedGroups:[...banks]})
  };
}

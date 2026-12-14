// Missing process trains for one-click commissioning. This is a design study:
// no construction, purchases, pipe edits or withdrawals on the user's graph.
import {GROUP_TYPES,buildGroup,createEmptyWorld,portMaterials} from './engine.mjs';
import {M} from './scenario-data.mjs';
import {processes} from './model/catalog.mjs';
import {constructionQuote} from './construction.mjs';
import {intakeMaterial,substituteFeeds,receivedMaterial} from './feed-services.mjs';
import {currentPortDuties,planProcessRoutes,availableRouteGroups} from './process-routing.mjs';
import {sharedPrimary} from './pr-primary.mjs';
import {permitsSupply} from './routing-policy.mjs';

const EPS=1e-7,steady={includeInventory:false,dispatch:false};
const primary=['avt','elouAt','at','card:1.02'];
// External utilities and make-up are legitimate roots. Do not assume the
// availability of a distillate, reformate or some other target intermediate.
const roots=[M.crude,M.water,M.air,M.steam,M.steamCondensate,M.hydrogen,M.deminWater,M.methane,M.oxygen,
  M.leanAmine,M.demulsifier,M.propane,M.acidMakeup,M.catalystMakeup,M.caustic,M.dieselAdditive,M.methanol];
const append=(map,k,v)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(v);};
const add=(map,k,q)=>map.set(k,(map.get(k)??0)+q);
const input=(node,m,ratio,ports)=>({node,m,ratio,accepted:[m,...substituteFeeds(node,m)]
  .filter(i=>intakeMaterial(node,i,ports)===m)});
const pairs=table=>Object.entries(table).map(([k,q])=>[M[k],q]);

let templates;
function catalogue(){
  if(templates)return templates;
  templates=Object.values(processes).map(p=>{
    const ins=pairs(p.inputs);
    return {type:p.id,inputs:ins.map(([m,q])=>input({type:p.id},m,q,ins.map(([i])=>i))),
      outputs:pairs(p.outputs),operation:GROUP_TYPES[p.id].recipe.cost};
  });
  // Combined units have several reactions. Derive their battery-limit
  // coefficients from the same external ports as the hookup wizard.
  const base=100;
  for(const type of ['avt','elouAt','at','gasoline','blend','psa']){
    const trial=createEmptyWorld();trial.engineeringMode=true;
    buildGroup(trial,type,0,0,{capacityTph:base});
    const {inlets,outlets}=currentPortDuties(trial,null,steady),output=new Map();
    const inputs=inlets.map(p=>input(p.node,p.material,p.capacity*3600/base,portMaterials(p.node,'inputs')));
    for(const p of outlets)add(output,p.material,p.capacity*3600/base);
    templates.push({type,inputs,outputs:[...output],operation:type==='gasoline'?3500:1300});
  }
  return templates;
}

function survey(world){
  const routes=planProcessRoutes(world,null,steady);
  const {inlets,outlets}=currentPortDuties(world,routes,steady);
  const online=availableRouteGroups(world),stopped=new Set(),connected=new Set();
  for(const node of world.nodes)if(!online.has(node.groupId)||node.online===false||!node.setting)
    for(const m of portMaterials(node,'outputs'))stopped.add(m);
  for(const e of world.edges)if(!e.groupId)for(const m of e.materials)
    connected.add(e.to+'|'+receivedMaterial(e,m));
  const inputs=new Map(),outputs=new Map(),available=new Map(),goals=[];
  for(const p of inlets){
    if(p.role!=='process'||p.free<p.capacity-EPS||p.node.type==='utility'&&p.material===M.richGas)continue;
    const slot=input(p.node,p.material,p.capacity*3600,portMaterials(p.node,'inputs'));
    append(inputs,p.node.groupId,slot);
    if(!connected.has(p.node.id+'|'+p.material)&&!slot.accepted.some(m=>stopped.has(m)))goals.push(slot);
  }
  for(const p of outlets){
    if(p.reclaimable>EPS)add(available,p.material,p.reclaimable*3600);
    else if(p.role==='process'&&p.rate<EPS)append(outputs,p.node.groupId,[p.material,p.capacity*3600]);
  }
  const pending=world.groups.filter(g=>outputs.has(g.id)).map(g=>({
    type:g.type,owner:g.id,inputs:inputs.get(g.id)??[],outputs:outputs.get(g.id)
  }));
  return {available,goals,pending};
}

// Prices are not dispatch decisions. Compare paths by required tonnes of
// virgin charge plus process duties, normalized to the selected side draw.
// A real installed source always takes precedence over a new investment.
function compare(a,b){return a.rank-b.rank||a.cost-b.cost;}
function best(slot,offers,consumer){
  let choice;
  for(const m of slot.accepted){
    const option=offers.get(m);
    if(!option||option.path.has(consumer))continue;
    if(choice&&slot.node.type==='blend'&&choice.m===slot.m&&option.rank===3)continue;
    if(!choice||compare(option,choice)<0)choice=option;
  }
  return choice;
}
function search(world,study,recipes){
  const offers=new Map();
  const source=(m,rank,cost,max=Infinity)=>offers.set(m,{m,rank,cost,max,path:new Set()});
  for(const m of roots)if(permitsSupply(world,m))source(m,2,m===M.crude?1:m===M.hydrogen?3:.02);
  // Polymer pyrolysis is a dedicated raw-material chain, not a general
  // source of make-up fuel gas for an oil refinery.
  if(world.groups.some(g=>g.type==='card:6.05'||g.type==='card:6.06'))
    source(M.polyolefinWaste,2,1);
  for(const [m,q] of study.available)source(m,0,0,q);
  // A mixed gas fractionator can stabilize an installed atmospheric
  // column's light ends with a separate LPG charge.
  if(permitsSupply(world,M.lpg)&&!offers.has(M.lpg)&&
      world.groups.some(g=>g.type==='card:1.02'))source(M.lpg,2,1.5);
  const decisions=new Map();
  function relax(units,passes=units.length+1){
    for(let pass=0;pass<passes;pass++){
      let changed=false;
      for(const r of units){
        const id=r.owner??r.type;
        const feeds=r.inputs.map(slot=>best(slot,offers,id));
        if(feeds.includes(undefined))continue;
        const path=new Set([id]);
        let demand=(r.operation??0)/10000+.25,limit=Infinity;
        for(const [i,s] of feeds.entries()){
          for(const key of s.path)path.add(key);
          demand+=s.cost*r.inputs[i].ratio;
          limit=Math.min(limit,s.max/r.inputs[i].ratio);
        }
        for(const [m,yieldT] of r.outputs){
          // Never turn recycle of a plant's own charge into a fresh feed.
          if(!(yieldT>EPS)||feeds.some(s=>s.m===m))continue;
          if(!r.owner&&m===M.hydrogen&&r.type!=='psa'&&permitsSupply(world,m))continue;
          if(!r.owner&&r.type==='psa'&&feeds[0].rank!==0)continue;
          const rank=r.owner?1:r.type==='psa'&&m===M.hydrogen?1:3;
          const option={m,rank,cost:r.owner?0:demand/yieldT,max:yieldT*Math.min(limit,r.owner?1:Infinity),path,r,feeds,yieldT};
          const prior=offers.get(m);
          // Each installed producer is activated once. Sum parallel
          // outlets before sizing their common downstream equipment.
          if(r.owner&&prior&&(prior.rank===0||prior.r?.owner)){
            offers.set(m,{...prior,max:prior.max+option.max});
          }else if(!prior||compare(option,prior)<-1e-10||
            (compare(option,prior)===0&&option.max>prior.max+EPS)){
            offers.set(m,option);changed=true;
          }
        }
      }
      if(!changed)break;
    }
  }
  // Settle installed units from upstream to downstream. Once a unit has
  // been reached, freeze its supplies: an aromatic raffinate newly returned
  // by BTX must not replace the virgin feed needed to start that same BTX.
  const waiting=study.pending.slice();
  relax(recipes);
  while(waiting.length){
    let choice,score=Infinity;
    for(const row of waiting){
      const needs=row.inputs.map(slot=>best(slot,offers,row.owner));
      if(needs.includes(undefined))continue;
      const dependencies=row.inputs.filter((slot,i)=>needs[i].rank>1&&waiting.some(r=>
        r!==row&&r.outputs.some(([m])=>slot.accepted.includes(m)))).length;
      const price=needs.reduce((sum,s)=>sum+s.cost,0);
      const rank=dependencies*1e6+price;
      if(rank<score){choice={row,needs};score=rank;}
    }
    if(!choice)break;
    const {row,needs}=choice;
    waiting.splice(waiting.indexOf(row),1);
    row.inputs.forEach((slot,i)=>decisions.set(slot,needs[i]));
    relax([row],1);
    relax(recipes);
  }
  for(const goal of study.goals)if(!decisions.has(goal))decisions.set(goal,best(goal,offers,goal.node.groupId));
  return decisions;
}

// Merge obligations before sizing. Parallel users of a single grade add
// together; co-products of one reaction share the same extent.
function equipment(goals,offers){
  const builds=new Map(),result=[];
  let missing=0,cost=0;
  function supply(s,slot,q,goal,targetType){
    if(!s?.r||s.r.owner)return;
    const {type}=s.r;
    let item=builds.get(type);
    if(!item){
      item={rates:new Map(),capacityTph:0,type,nodeId:goal.node.id,origin:goal.node.groupId,
        material:s.m,inputMaterial:slot.m,targetType};
      builds.set(type,item);
    }
    add(item.rates,s.m,q);
    let wanted=Math.min(item.rates.get(s.m),s.max)/s.yieldT;
    // The kerosene side draw returns to the distillate pool if unused.
    // A combined CDU must meet the sum of both draws, not just the larger.
    if(['at','avt','elouAt'].includes(type)&&(s.m===M.kerosene||s.m===M.distillate)){
      const combined=(item.rates.get(M.kerosene)??0)+(item.rates.get(M.distillate)??0);
      const yieldT=s.r.outputs.find(([m])=>m===M.distillate)[1];
      wanted=Math.min(s.max/s.yieldT,Math.max(wanted,combined/yieldT));
    }
    if(wanted<=item.capacityTph+EPS)return;
    const before=item.capacityTph;
    item.capacityTph=Math.min(1e6,Math.max(.001,wanted));
    for(const [i,feed] of s.feeds.entries()){
      const child=s.r.inputs[i];
      supply(feed,child,(item.capacityTph-before)*child.ratio,goal,type);
    }
    if(!before)result.push(item);
  }
  for(const goal of goals){
    const s=offers.get(goal);
    if(!s){missing++;continue;}
    supply(s,goal,goal.ratio,goal,goal.node.type);
  }
  for(const item of result){
    item.requiredTph=item.rates.get(item.material);
    delete item.rates;
    cost+=constructionQuote(item.type,item.capacityTph).usdMillion;
  }
  return {result,missing,cost};
}

// Compare complete alternatives rather than building a separate CDU for
// every missing cut. A VDU or desalter can complement an existing column.
export function productionPaths(world,{allowPrimary=true,exclude=[]}={}){
  const study=survey(world);
  if(!study.goals.length)return [];
  const blocked=new Set([...exclude,...world.groups.map(g=>g.type)]);
  if(!study.available.has(M.methane))blocked.add('card:5.09');
  if(!study.available.has(M.unstableNaphtha)&&!world.groups.some(g=>g.type==='card:1.02'))blocked.add('card:1.05');
  if(!study.available.has(M.crude)&&!world.groups.some(g=>g.type==='card:1.01'||g.type==='import:desalted'))blocked.add('at');
  const units=catalogue().filter(r=>!blocked.has(r.type));
  const cases=[null,...(allowPrimary?primary.filter(t=>!blocked.has(t)):[])];
  const scenarios=cases.map(type=>{
    const recipes=units.filter(r=>!primary.includes(r.type)||type===r.type);
    const design=options=>equipment(study.goals,search(world,study,options));
    const result=design(recipes);
    const fcc=result.result.filter(p=>/^card:4\.0[123]/.test(p.type));
    if(fcc.length<2)return result;
    return [result,...fcc.map(p=>design(recipes.filter(r=>!/^card:4\.0[123]/.test(r.type)||r.type===p.type)))]
      .sort((a,b)=>a.missing-b.missing||a.cost-b.cost)[0];
  });
  scenarios.sort((a,b)=>a.missing-b.missing||a.cost-b.cost||a.result.length-b.result.length);
  return sharedPrimary(world,scenarios[0].result);
}

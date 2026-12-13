// Compile physical ports once for a sequence of linear subproblems. A card
// has one production extent even when the feeds react at different vessels.
// Operating conditions are re-evaluated from incoming streams, never inherited
// from a previous operating regime or from a different source's tank heel.
import {evaluateTrain} from './train-operation.mjs';
import {M} from './scenario-data.mjs';
import {isNodeOnline,GROUP_TYPES} from './engine.mjs';
import {calculateGameProcess,gameProcessSpec} from './game-process.mjs';
import {receivedMaterial} from './feed-services.mjs';
import {inventoryQuality,mixedAssay,rekeyAssay,supplyQuality,passport} from './game-transport.mjs';
import {createProductParkControls,planDieselDose,isRoadDiesel} from './game-product-park.mjs';
import {annualDewax,campaignShares} from './production-diesel.mjs';
import {validBlendRatio} from './game-transport-process.mjs';

const key=(node,m)=>node.id+'|'+m;
const append=(map,k,v)=>{
  if(!map.has(k))map.set(k,[]);
  map.get(k).push(v);
};
const flow=(line,previous)=>previous?.[line.index]??(line.edge.deliveryRates?.[line.slot]??0)*3600;
const mixture=(list,defaultBatch)=>{
  let batch,weight=0;
  for(const [s,q] of list){
    if(!s||!(q>0))continue;
    batch=weight?mixedAssay(batch,weight,s,q):s;weight+=q;
  }
  return batch??defaultBatch;
};
function makeOperation(nodes,groups){
  const owner=nodes.find(n=>n.recipe.primaryBasis)??nodes[0];
  const spec=gameProcessSpec(owner.type,owner.key);
  const group=groups.get(owner.groupId);
  const mode=group?.operatingMode??'normal';
  const fixed=validBlendRatio(owner.blendRatio)?owner.blendRatio:null;
  const mixer=owner.type==='blend'&&owner.key==='mixer';
  const parts=[];
  const inputs=new Map();
  const base=nodes.map(n=>GROUP_TYPES[n.type]?.units.find(u=>u.key===n.key)?.recipe??n.recipe);
  for(const [j,node] of nodes.entries()){
    const split=field=>base[j][field].map(([m,q])=>{
      const total=base.reduce((sum,recipe)=>sum+(recipe[field].find(([i])=>i===m)?.[1]??0),0);
      return [m,q/total];
    });
    const part={node,inputs:split('inputs'),outputs:split('outputs')};
    for(const [m,share] of part.inputs)append(inputs,m,{node,share});
    parts.push(part);
  }
  return {owner,spec,group,mode,parts,inputs,mixer,fixed,nodes};
}

export function physicalNetwork(world){
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  const nodes=new Map(world.nodes.filter(n=>n.process!=='design'&&isNodeOnline(world,n)).map(n=>[n.id,n]));
  const coupled=new Map(),byGroup=new Map(),operations=[],products=new Map();
  for(const n of world.nodes){
    append(byGroup,n.groupId,n);
    if(!n.recipe)continue;
    if(n.recipe.coupled)append(coupled,n.groupId,n);
    else if(nodes.has(n.id))operations.push(makeOperation([n],groups));
  }
  for(const [id,parts] of coupled){
    const members=byGroup.get(id);
    const complete=members.length===GROUP_TYPES[parts[0].type].units.length&&members.every(n=>isNodeOnline(world,n));
    if(complete)operations.push(makeOperation(parts,groups));
    else for(const n of members)nodes.delete(n.id);
  }
  for(const op of operations)for(const part of op.parts)for(const [m] of part.outputs)
    products.set(key(part.node,m),op);
  const pipes=[],inlets=new Map(),outlets=new Map(),lines=[];
  for(const edge of world.edges){
    if(edge.schematic||edge.kind==='design')continue;
    const from=nodes.get(edge.from),to=nodes.get(edge.to);
    if(!from||!to)continue;
    const pipe={edge,lines:[]};pipes.push(pipe);
    for(const [slot,m] of edge.materials.entries()){
      const target=receivedMaterial(edge,m);
      const line={edge,from,to,m,target,index:lines.length,slot};
      lines.push(line);pipe.lines.push(line);
      append(inlets,key(to,target),line);
      append(outlets,from.id,line);
    }
  }
  const parks=createProductParkControls(world);
  const selectors=new Map(parks.map(p=>[p.nodes.diesel,p]));
  return {world,groups,nodes,operations,products,pipes,lines,inlets,outlets,parks,selectors};
}

function annualDieselSchedule(net,flows,hours,warnings){
  const sections=net.world.studyBasis==='continuous'?[]:net.operations.filter(op=>op.spec?.id==='game:dewax');
  const seasonalSources=new Set();
  if(!sections.length)return {seasonalSources};
  const incoming=(n,m)=>net.inlets.get(key(n,m))??[];
  const rates=sections.map(({mode,owner})=>({mode,feedTph:flows?
    incoming(owner,M.sweetDiesel).reduce((s,l)=>s+flows[l.index],0):owner.nominalRate*3600*owner.setting}));
  const shares=campaignShares(rates,hours,net.world.dieselPlan,warnings);
  // Trace only active hydrogen supply paths. An isolated supplier must not
  // inherit an unrelated reactor's seasonal capacity reservation.
  const visited=new Set();
  function trace(n){
    if(visited.has(n))return;
    visited.add(n);
    for(const l of incoming(n,M.hydrogen))if(flows[l.index]>1e-10&&l.m===M.hydrogen){
      if(l.from.process==='source')seasonalSources.add(l.from);
      else if(!l.from.recipe)trace(l.from);
    }
  }
  if(flows&&Object.values(shares).filter(f=>f>1e-10).length>1)
    for(const {owner} of sections)trace(owner);
  return {shares,seasonalSources};
}

// Solve quality recursively between converged junctions. A feedback stream
// needs the preceding iteration's value to cut the loop during this pass.
export function evaluateAssays(net,previous,hours=8640){
  const flows=previous?.flows;
  const samples=new Map(),runs=new Map(),evaluating=new Set(),visiting=new Set();
  const parkSamples=new Map(),lineQuality=[],warnings=[];
  const {shares,seasonalSources}=annualDieselSchedule(net,flows,hours,warnings);
  function feed(node,m,filter){
    const incoming=(net.inlets.get(key(node,m))??[]).filter(l=>filter?filter(l):true);
    if(!incoming.length)return inventoryQuality(node,m);
    const withFlow=incoming.filter(l=>flow(l,flows)>1e-10);
    const use=withFlow.length?withFlow:incoming;
    return mixture(use.map(l=>[received(l),withFlow.length?flow(l,flows):1]),passport(m));
  }
  function received(line){
    if(lineQuality[line.index])return lineQuality[line.index];
    const selector=net.selectors.get(line.from);
    let q;
    if(selector){
      const road=line.edge===selector.routes.selectA;
      q=feed(line.from,line.m,l=>isRoadDiesel(received(l))===road);
    }else q=output(line.from,line.m);
    return lineQuality[line.index]=rekeyAssay(q,line.target);
  }
  function output(node,m){
    const id=key(node,m);
    if(samples.has(id))return samples.get(id);
    const op=net.products.get(id);
    if(visiting.has(id)||evaluating.has(op))return previous?.samples.get(id)??inventoryQuality(node,m);
    visiting.add(id);
    let q;
    if(node.process==='source')q=supplyQuality(node);
    else if(op)q=run(op)?.outputQuality[m]??passport(m);
    else q=feed(node,m);
    visiting.delete(id);
    samples.set(id,q);
    return q;
  }
  function run(op){
    if(runs.has(op))return runs.get(op);
    evaluating.add(op);
    const {owner,inputs,spec,mode}=op;
    const qualities={};
    for(const [m,ports] of inputs)
      qualities[m]=mixture(ports.map(({node,share})=>[feed(node,m),share]),passport(m));
    const ratio=op.mixer?(op.fixed??previous?.ratios.get(op)):null;
    let result=null;
    try{
      if(shares&&spec?.id==='game:dewax')result=annualDewax(qualities,mode,shares,net.world.prices);
      else if(spec)result=calculateGameProcess(owner.type,owner.key,qualities,mode,ratio?
        {inputRatios:{[M.reformate]:1,[M.isomerate]:ratio}}:{etherShare:owner.etherShare});
      else if(owner.recipe.train)result=evaluateTrain(owner.recipe,qualities);
      else result={...owner.recipe,outputQuality:{},energy:null};
      result.qualities=qualities;
    }catch(error){
      if(!(error instanceof RangeError))throw error;
      warnings.push((op.group?.label??owner.label)+' · '+error.message);
    }
    evaluating.delete(op);
    runs.set(op,result);
    return result;
  }
  for(const op of net.operations)run(op);
  const saleAssays=new Map();
  for(const n of net.nodes.values())if(n.process==='sale')
    saleAssays.set(n,new Map(n.inputs.map(m=>[m,feed(n,m)])));
  for(const park of net.parks){
    const {nodes,material}=park;
    const a=feed(nodes.dieselA,material),b=feed(nodes.dieselB,material);
    const blend=park.group.dieselStrategy==='blend'?planDieselDose(a,b,1,1e8):null;
    parkSamples.set(park,{a,b,ratio:blend?.b>0?blend.b/blend.a:0});
    for(const line of net.inlets.get(key(nodes.diesel,material))??[])received(line);
  }
  if(net.world.studyBasis==='continuous')for(const line of net.lines)received(line);
  return {runs,saleAssays,parkSamples,samples,lineQuality,warnings,seasonalSources};
}

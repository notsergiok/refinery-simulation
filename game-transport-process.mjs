// One conversion extent can span several sites of the same process card.
// Preserve each published stream's allocation to its physical apparatus.
import {M} from './scenario-data.mjs';
import {gameProcessSpec,calculateGameProcess} from './game-process.mjs';
import {rawQuality,passport,mixedAssay,sameAssay} from './game-transport.mjs';

// The two mass meters share the operating range already used by automatic dosing.
export const validBlendRatio=value=>Number.isFinite(value)&&value>=.05&&value<=12;
const working=new WeakMap();
const identity=new WeakMap();
export function duties(energy) {
  const terms={};
  for(const name of ['boundaryInput','boundaryOutput','explicitFuel','reaction','ancillaryWork','processLoss','furnaceLoss','exhaustRejection','recovered','residual'])
    terms[name+'KWh']=(energy[name+'MW']??0)*1000;
  return {...terms,electricityKWh:energy.electricityMW*1000,generatedKWh:energy.generatedMW*1000,
    fuelKWh:energy.fuelMW*1000,coolingKWh:energy.coolingMW*1000,heatingKWh:energy.heatingMW*1000};
}
export function attachProcesses(world,graph,types) {
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  const sets=[...graph.coupledGroups,...graph.ordinary.filter(s=>s.node.recipe).map(s=>[s.node])];
  graph.operations=[];
  for(const nodes of sets) {
    const n=nodes[0],spec=gameProcessSpec(n.type,n.key);
    if(!spec)continue;
    const base=nodes.map(node=>types[node.type]?.units?.find(u=>u.key===node.key)?.recipe??node.recipe);
    const inputSites=[];
    for(const material of Object.keys(spec.inputs)){
      const i=M[material];
      inputSites.push([i,nodes.flatMap((s,k)=>base[k].inputs.some(([m])=>m===i)?[s]:[])]);
    }
    const parts=nodes.map((node,j)=>{
      const sides={};
      for(const field of ['inputs','outputs']){
        sides[field]=base[j][field].map(([m,q])=>{
          const total=base.reduce((acc,r)=>acc+(r[field].find(([i])=>i===m)?.[1]??0),0);
          return [m,q/total];
        });
      }
      const stage=types[node.type]?.units?.find(u=>u.key===node.key);
      const designDispatch=stage?.outputRateFactor??base[j].outputs.reduce((t,[,q])=>t+q,0);
      return {node,base:base[j],designDispatch,...sides};
    });
    const op={nodes,group:groups.get(n.groupId),type:n.type,key:n.key,inputSites,parts,spec};
    for(const node of nodes)identity.set(node,op);
    graph.operations.push(op);
    if(n.calculationBasis && n.calculationBasis.mode===(op.group?.operatingMode??'normal')){
      const {mode,samples,ratio}=n.calculationBasis;
      try{
        applyOperation(op,calculateGameProcess(op.type,op.key,samples,mode,mixerOptions(op,ratio)),samples,ratio);
        op.mode=mode;
      }catch{ /* Re-evaluate old or incompatible saved assays against the current passport. */ }
    }
  }
  refreshProcesses(graph);
}
function inletSamples(op) {
  const samples={};
  for(const [m,sites] of op.inputSites){
    let sample,held=0;
    for(const site of sites) {
      const mass=site.stock[m]-(site.finished?.[m]??0);
      if(mass<=1e-14)continue;
      const s=rawQuality(site,m);
      sample=held?mixedAssay(sample,held,s,mass):s;held+=mass;
    }
    samples[m]=sample??op.samples?.[m]??passport(m);
  }
  return samples;
}
function mixerOptions(op,ratio){
  if(op.spec.id==='game:dewax')return {dieselGrade:op.nodes[0].dieselGrade};
  if(op.type==='etherDosing')return {etherShare:op.nodes[0].etherShare};
  return ratio>0?{inputRatios:{[M.reformate]:1,[M.isomerate]:ratio}}:undefined;
}
function applyOperation(op,run,samples,ratio) {
  run.inputQuality=samples;
  const outputSamples=Object.fromEntries(Object.entries(run.outputQuality).map(([m,q])=>[m,{...q,tph:1}]));
  const quantities={inputs:new Map(run.inputs),outputs:new Map(run.outputs)};
  for(const part of op.parts) {
    const {node,base}=part;
    const side=key=>part[key].map(([m,fraction])=>[m,(quantities[key].get(m)??0)*fraction]);
    const recipe={...base,inputs:side('inputs'),outputs:side('outputs')};
    if(run.dewaxing?.bypass)recipe.cost=0;
    else if(run.dewaxing?.grade==='arctic')recipe.cost=base.cost*1.25;
    node.recipe=recipe;
    const dispatch=recipe.outputs.reduce((sum,[,v])=>sum+v,0);
    node.outputRateFactor=Math.max(part.designDispatch,dispatch);
    const owner=!base.coupled||base.primaryBasis>0;
    working.set(node,{outputs:outputSamples,energy:owner?duties(run.energy):null,
      maxLoadFraction:run.hydrotreating?.maxLoadFraction});
  }
  op.dieselGrade=op.nodes[0].dieselGrade;op.samples=samples;op.ratio=ratio;op.etherShare=op.nodes[0].etherShare;op.result=run;op.problem=null;
  op.nodes[0].calculationBasis={mode:run.mode,samples,ratio:ratio??null};
}
export function refreshProcesses(graph,force=false) {
  for(const op of graph.operations) {
    const mode=op.group?.operatingMode??'normal';
    const samples=inletSamples(op);
    let ratio=null,fixed=false;
    if(op.type==='blend'&&op.key==='mixer'){
      const {stock,blendRatio}=op.nodes[0];
      fixed=validBlendRatio(blendRatio);
      ratio=fixed?blendRatio:stock[M.reformate]>1e-8 && stock[M.isomerate]>1e-8
        ?Math.max(.05,Math.min(12,stock[M.isomerate]/stock[M.reformate])):op.ratio??null;
    }
    const ratioStable=ratio===op.ratio || !fixed && ratio && op.ratio && Math.abs(ratio-op.ratio)<.0001*ratio;
    if(!force && op.dieselGrade===op.nodes[0].dieselGrade && ratioStable && op.etherShare===op.nodes[0].etherShare && mode===op.mode && op.samples && op.inputSites.every(([i])=>sameAssay(samples[i],op.samples[i],0.00005)))continue;
    op.mode=mode;
    try{
      const run=calculateGameProcess(op.type,op.key,samples,mode,mixerOptions(op,ratio));
      applyOperation(op,run,samples,ratio);
    }catch(error){
      // A custom assay can be chemically incompatible with the selected set
      // of outlets. Keep feed on site until an admissible batch is available.
      op.problem=String(error.message);op.samples=samples;op.result=null;
      for(const n of op.nodes)working.set(n,{blocked:true});
    }
  }
}
export const processWork=node=>working.get(node);
export function operatingCase(node) {
  const op=identity.get(node);
  return op?.result??(op?.problem?{error:op.problem,mode:op.mode}:null);
}

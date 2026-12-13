import {annualReferenceProgramme} from './reference-season.mjs';
// Stationary refinery program. All columns are nonnegative rates in tonnes
// per operating hour. A separate equality at each physical material port
// prevents an unconnected tank or an unsold coproduct disappearing.
import {M,MATERIALS} from './scenario-data.mjs';
import {isRoadDiesel} from './game-product-park.mjs';
import {quoteSale} from './game-market.mjs';
import {calculateGameProcess} from './game-process.mjs';
import {screeningLimits} from './model/product-standards.mjs';
import {purchasePrice,salePrice,operatingPrice} from './project-prices.mjs';
import {physicalNetwork,evaluateAssays} from './production-network-assay.mjs';
import {solveLP} from './lp-solver.mjs';

const sum=(items,fn)=>items.reduce((s,x)=>s+fn(x),0);
const termsValue=(terms,x)=>sum(terms,([j,q])=>x[j]*q);
const statusMessages={
  infeasible:'Для текущих ограничений нет совместного решения. Проверьте минимальные объёмы, загрузку, наличие сырья и отвод продуктов.',
  numerical:'Недостаточная численная точность решения.',
  unbounded:'Для одного из потоков отсутствует верхняя граница.',
  limit:'Достигнут предел итераций линейного решателя.'
};
const duty=n=>n.drumSlot==null?1:.5;
const nCapacity=n=>n.nominalRate*3600*duty(n);
function add(map,key,...entries){
  if(!map.has(key))map.set(key,[]);
  map.get(key).push(...entries);
}
function settings(world,options){
  const hours=options.hours??8640;
  if(!Number.isFinite(hours)||hours<=0||hours>8784)throw new RangeError('Проверьте число часов расчёта.');
  const objective=options.objective??'profit';
  if(!['profit','throughput'].includes(objective))throw new RangeError('Неизвестный критерий оптимизации.');
  const range=(min,max,ceiling=Infinity)=>{
    if([min,max].some(v=>v!=null&&(!Number.isFinite(v)||v<0||v>ceiling)))
      throw new RangeError('Проверьте ограничения по объёмам и загрузке.');
    return {min:min??0,max:max??Infinity};
  };
  function limits(input){
    const result=new Map();
    for(const [key,v] of Object.entries(input??{})){
      const m=Object.hasOwn(M,key)?M[key]:Number(key);
      if(!Number.isInteger(m)||MATERIALS[m]==null)throw new RangeError('Нет потока '+key);
      result.set(m,range(v.minT,v.maxT));
    }
    return result;
  }
  const sales=limits(options.sales),purchases=limits(options.purchases),loads=new Map();
  const crude=range(options.minCrudeT,options.maxCrudeT);
  if(crude.min>0||crude.max<Infinity){
    const base=purchases.get(M.crude);
    purchases.set(M.crude,{min:Math.max(base?.min??0,crude.min),max:Math.min(base?.max??Infinity,crude.max)});
  }
  for(const [id,v] of Object.entries(options.loads??{})){
    if(!world.groups.some(g=>g.id===id)&&!world.nodes.some(n=>!n.groupId&&n.id===id))
      throw new RangeError('Ограничение задано для отсутствующей установки '+id);
    loads.set(id,range(v.min,v.max,1));
  }
  return {sales,purchases,loads,hours,objective};
}

// The premium is discontinuous at the grade boundary. For an unfixed
// gasoline mixer solve both an unrestricted case and, where needed, a
// second LP that requires the measured AI-92 properties at the outlet.
function roadBlend(row,j,iso,qualities){
  const limits=screeningLimits('ai-92');
  const a=qualities[M.reformate],b=qualities[M.isomerate];
  if([a,b].some(q=>!Number.isFinite(q.ron)||!Number.isFinite(q.sulfurWtPct)||!(q.densityKgM3>0))){
    row([[j,1]],'=',0);return;
  }
  // Sulfur is mass weighted. Both the octane surrogate and additive
  // component volumes use the same density convention as model/quality.
  const restriction=fn=>row([[j,fn(a)],[iso,fn(b)]],'<=',0);
  restriction(q=>q.sulfurWtPct-limits.sulfurWtPct.max);
  restriction(q=>(limits.ron.min-q.ron)*1000/q.densityKgM3);
  restriction(q=>1000/q.densityKgM3-1000/limits.densityKgM3.min);
  restriction(q=>1000/limits.densityKgM3.max-1000/q.densityKgM3);
}

// The mixer utility meter is per actual volume. At fixed inlet assays
// its duty is affine in the mass ratio, so separate the two components'
// marginal costs rather than pricing every blend like the initial one.
function mixerCosts(op,run,prices){
  const {owner,mode}=op;
  const delta=ratio=>{
    const {energy}=calculateGameProcess(owner.type,owner.key,run.qualities,mode,
      {inputRatios:{[M.reformate]:1,[M.isomerate]:ratio}});
    return operatingPrice(owner.recipe,energy,prices,true);
  };
  const both=delta(1),secondary=delta(2)-both;
  return [owner.recipe.cost+both-secondary,secondary];
}

function compile(net,samples,options,road){
  const {world,operations,lines,nodes}=net,{hours}=options;
  const objective=[],constraints=[],upper=[],balances=new Map();
  const edges=new Map(),meters=[],processes=[],groups=new Map(),purchases=new Map(),sales=new Map();
  const column=(amount,limit)=>{
    objective.push(amount/1000);upper.push(limit);return upper.length-1;
  };
  const row=(terms,op,rhs)=>constraints.push({terms,op,rhs});
  function limit(terms,range,factor){
    const min=range.min*factor,max=range.max*factor;
    if(min===max)row(terms,'=',min);
    else{
      if(min>0)row(terms,'>=',min);
      if(max<Infinity)row(terms,'<=',max);
    }
  }
  // Product and fresh charge of the same designation cannot bypass a
  // conversion. On a transfer vessel inlet and outlet share one balance.
  function mass(node,m,side,j,q){
    const lane=node.overlap.includes(m)?side:'';
    add(balances,node.id+'|'+m+lane,[j,q]);
  }
  for(const {edge,lines:channels} of net.pipes){
    const terms=[];
    for(const line of channels){
      const {m,from,to,target}=line;
      const quota=edge.compartmentLimits?.[m];
      let capacity=edge.throughput*3600;
      if(quota!=null)capacity=Math.min(capacity,quota*edge.cells.length*3600/edge.transit);
      if(to.drumSlot!=null)capacity*=.5;
      if(m===M.coke&&from.drumSlot!=null)capacity*=150/360;
      const j=column(0,capacity);
      terms.push([j,1]);
      mass(from,m,'out',j,-1);
      mass(to,target,'in',j,1);
    }
    if(terms.length>1)row(terms,'<=',edge.throughput*3600);
    edges.set(edge,terms);
  }
  const selector=net.selectors;
  for(const n of nodes.values()){
    const outgoing=net.outlets.get(n.id);
    if(outgoing?.length){
      const terms=outgoing.map(l=>[l.index,1]);
      const cap=n.nominalRate*3600*n.setting*n.outputRateFactor;
      if(!n.recipe)row(terms,'<=',Math.min(cap,n.capacity*3600/n.residence));
      // A fixed side draw shares its source assay with the remaining
      // material of that cut. Never include unrelated co-products.
      for(const line of outgoing){
        const fraction=line.edge.drawFraction;
        if(!(fraction>0&&fraction<1))continue;
        const sameCut=outgoing.filter(l=>l.m===line.m);
        row(sameCut.map(l=>[l.index,(l===line?1:0)-fraction]),'=',0);
      }
      if(n.equalBranches&&outgoing.length>1){
        for(const [j] of terms.slice(1))row([[terms[0][0],1],[j,-1]],'=',0);
      }
      if(selector.has(n)){
        // A clean lot and an industrial lot do not share a single tank.
        const park=selector.get(n);
        const qualified=lines.filter(l=>l.to===n&&l.target===park.material&&isRoadDiesel(samples.lineQuality[l.index]));
        row([...(edges.get(park.routes.selectA)??[]),...qualified.map(l=>[l.index,-1])],'=',0);
        const a=edges.get(park.routes.aMixer)??[],b=edges.get(park.routes.bMixer)??[];
        const ratio=samples.parkSamples.get(park).ratio;
        if(ratio>0)row([...b,...a.map(([j])=>[j,-ratio])],'=',0);
        else row([...a,...b],'=',0);
      }
    }
    if(!['source','sale','sink'].includes(n.process))continue;
    const source=n.process==='source',sale=n.process==='sale';
    const cap=nCapacity(n)*n.setting;
    const entries=[];
    for(const m of source?n.outputs:n.inputs){
      const assay=sale?samples.saleAssays.get(n).get(m):null;
      const offer=sale?quoteSale(m,assay,world.prices):null;
      const price=sale?offer.pricePerTonne:source?purchasePrice(world.prices,m,n.price):0;
      // Retain the candidate price throughout the grade-constrained solve.
      // A transient off-spec iteration must not shut down the very mixer
      // being adjusted. The final comparison still uses actual sale assays.
      const premium=sale&&m===M.gasoline&&road;
      const j=column(premium?salePrice(world.prices,m):source?-price:price,cap);
      mass(n,m,source?'out':'in',j,source?1:-1);
      if(source||sale)add(source?purchases:sales,m,[j,1]);
      entries.push({j,m,price});
    }
    if(entries.length>1)row(entries.map(e=>[e.j,1]),'<=',cap);
    meters.push({n,entries});
  }

  const drums=new Map();
  for(const op of operations){
    const run=samples.runs.get(op),{owner}=op;
    const cap=run?Math.min(...op.nodes.map(n=>nCapacity(n)*Math.min(n.setting,run.hydrotreating?.maxLoadFraction??1))):0;
    const cost=run?.operatingCost??operatingPrice(owner.recipe,run?.energy,world.prices);
    const j=column(-cost,cap);
    let iso=null;
    if(run&&op.mixer&&!op.fixed){
      iso=column(0,owner.outputRateFactor*cap);
      if(world.prices&&Object.keys(world.prices).some(k=>k.startsWith('utility:'))){
        const [first,second]=mixerCosts(op,run,world.prices);
        objective[j]=-first/1000;objective[iso]=-second/1000;
      }
      // The flow split can vary between the two physical meter stops.
      row([[iso,1],[j,-.05]],'>=',0);
      row([[iso,1],[j,-12]],'<=',0);
      if(road)roadBlend(row,j,iso,run.qualities);
      mass(owner,M.reformate,'in',j,-1);mass(owner,M.isomerate,'in',iso,-1);
      mass(owner,M.gasoline,'out',j,1);mass(owner,M.gasoline,'out',iso,1);
    }else if(run){
      const inputs=new Map(run.inputs),outputs=new Map(run.outputs);
      for(const part of op.parts){
        for(const [m,f] of part.inputs)mass(part.node,m,'in',j,-f*inputs.get(m));
        for(const [m,f] of part.outputs)mass(part.node,m,'out',j,f*outputs.get(m));
      }
    }
    const id=owner.groupId??owner.id;
    const item={op,j,iso,cost};
    processes.push(item);
    const drum=owner.drumSlot!=null;
    if(drum)add(drums,id,[j,1]);
    if(!groups.has(id)){
      const g=op.group??owner;
      groups.set(id,{id,label:g.label,type:g.type,mode:op.mode,primary:run?.primaryIndex??owner.recipe.inputs[0]?.[0],
        nominal:op.group?.sizing?.capacityTph??owner.nominalRate*3600,terms:[[j,1]],
        minLoad:op.spec?.modes?.[op.mode]?.minLoad??0});
    }else if(drum)groups.get(id).terms.push([j,1]);
  }
  for(const pair of drums.values())if(pair.length===2)row([pair[0],[pair[1][0],-1]],'=',0);
  for(const g of groups.values())row(g.terms,'<=',g.nominal);
  for(const [id,range] of options.loads){
    const g=groups.get(id);
    if(g)limit(g.terms,range,g.nominal);
    else{
      // Support a manually bounded custody meter as well as a process.
      const meter=meters.find(({n})=>(n.groupId??n.id)===id&&n.process==='source');
      if(meter)limit(meter.entries.map(e=>[e.j,1]),range,net.groups.get(id)?.sizing?.capacityTph??nCapacity(meter.n));
      else if(range.min>0)row([],'>=',1);
    }
  }
  for(const [m,v] of options.purchases)limit(purchases.get(m)??[],v,1/hours);
  for(const [m,v] of options.sales)limit(sales.get(m)??[],v,1/hours);
  for(const terms of balances.values())row(terms,'=',0);
  const volume=purchases.get(M.crude)??[...sales.values()].flat();
  return {model:{objective,upper,constraints},volume,meters,processes,groups,balances,samples,net,options};
}

// Parallel feeds with equal branch rates can leave many equivalent bases
// at a binding crude limit. Retry that same LP in physical units if the
// range-scaled simplex stalls. Keep all constraints and feasibility checks.
function solveRates(model){
  const result=solveLP(model);
  return result.status==='limit'?solveLP({...model,scaleByRange:false}):result;
}

function solve(problem){
  const {model,options,volume}=problem;
  if(options.objective==='throughput'&&volume.length){
    const objective=model.objective.map(()=>0);
    for(const [j,q] of volume)objective[j]=q;
    const first=solveRates({...model,objective});
    if(first.status!=='optimal')return first;
    model.constraints.push({terms:volume,op:'>=',rhs:Math.max(0,first.value-1e-9)});
  }
  return solveRates(model);
}

function report(problem,result,passes,converged){
  const {model,net,options,processes,meters,balances,samples}=problem;
  const {solution:x}=result,{hours}=options;
  const groups=[],sales=[],offsite=[],purchases=[],edges=[],warnings=[...samples.warnings];
  const controls={nodes:[],edges:[],blends:[]};
  let operating=0;
  function control(n,tph,force){
    // A year-average hydrogen, water, air or methane setting must not throttle the
    // winter peak. Keep the installed ceiling unless explicitly constrained.
    const service=!force&&n.process==='source'&&(samples.seasonalSources.has(n)||
      n.baseDuty!=null&&net.world.reference?.seasonalCapacity);
    const setting=service?n.setting:Math.max(0,Math.min(n.setting,tph/nCapacity(n)));
    controls.nodes.push({id:n.id,setting,force,rateTph:tph});
  }
  for(const {n,entries} of meters){
    const source=n.process==='source',sale=n.process==='sale';
    let force=options.loads.get(n.groupId??n.id)?.max<Infinity;
    for(const {j,m,price} of entries){
      const tonnes=x[j]*hours;
      if((source||sale)&&(source?options.purchases:options.sales).get(m)?.max<Infinity)force=true;
      if(tonnes<1e-8)continue;
      if(source)purchases.push({material:m,tonnes,purchaseRubles:tonnes*price,nodeId:n.id});
      else if(sale){
        const offer=quoteSale(m,samples.saleAssays.get(n).get(m),net.world.prices);
        sales.push({material:m,tonnes,revenue:tonnes*offer.pricePerTonne,nodeId:n.id,
          quality:offer.quality,marketId:offer.marketId,channel:offer.channel});
      }
      else offsite.push({material:m,tonnes,nodeId:n.id});
    }
    control(n,sum(entries,e=>x[e.j]),force);
  }
  for(const {op,j,cost,iso} of processes){
    const energy=samples.runs.get(op)?.energy;
    operating+=(iso==null?cost:operatingPrice(op.owner.recipe,energy,net.world.prices))*x[j]*hours;
    const id=op.owner.groupId??op.owner.id;
    const force=options.loads.get(id)?.max<Infinity&&problem.groups.get(id).terms.some(([col])=>col===j);
    for(const n of op.nodes)control(n,x[j],force);
    if(iso!=null&&x[j]>1e-10)controls.blends.push({id:op.owner.id,ratio:Math.min(12,Math.max(.05,x[iso]/x[j]))});
  }
  for(const {edge,m,index,from,to,target} of net.lines){
    const rateTph=x[index];
    controls.edges.push({id:edge.id,material:m,rateTph});
    edges.push({id:edge.id,material:m,inputMaterial:target,tonnes:rateTph*hours,from:from.id,to:to.id});
  }
  for(const {terms,nominal,minLoad,...g} of problem.groups.values()){
    const tph=termsValue(terms,x),load=tph/nominal;
    const intermittent=load>1e-9&&load<minLoad-1e-8;
    const nodeIds=[],extentNodeIds=[];
    for(const [column] of terms){
      const {op}=processes.find(p=>p.j===column);
      nodeIds.push(...(op.inputs.get(g.primary)??[]).map(p=>p.node.id));
      extentNodeIds.push(op.owner.id);
    }
    groups.push({...g,nodeIds,extentNodeIds,throughputT:tph*hours,capacityT:nominal*hours,load,minLoad,intermittent});
    if(intermittent)warnings.push(g.label+' · средняя подача ниже минимальной нагрузки. Проверьте возможность работы кампаниями.');
  }
  const money={revenue:sum(sales,r=>r.revenue),purchases:sum(purchases,r=>r.purchaseRubles),operating};
  money.operatingResult=money.revenue-money.purchases-operating;
  const residualT=sum(purchases,r=>r.tonnes)-sum(sales,r=>r.tonnes)-sum(offsite,r=>r.tonnes);
  let maxResidualT=0;
  for(const terms of balances.values())maxResidualT=Math.max(maxResidualT,Math.abs(termsValue(terms,x))*hours);
  if(!converged)warnings.push('Свойства потоков зависят от распределения. Итерации не сошлись, нужна проверка годовым расчётом.');
  return {status:'optimal',hours,money,sales,purchases,offsite,groups,edges,controls,residualT,maxResidualT,warnings,
    converged,passes,columns:x.length,rows:model.constraints.length,iterations:result.iterations};
}

// A fixed LP has no nonlinear mixing. Rebuild its coefficients from the
// solved inlet mass splits until the same physical routing is recovered.
function evaluateProgram(net,bounds,road,solver=solve,measure){
  let previous;
  for(let pass=1;pass<=7;pass++){
    const samples=evaluateAssays(net,previous,bounds.hours);
    const problem=compile(net,samples,bounds,road);
    const result=solver(problem);
    if(result.status!=='optimal')return {status:result.status==='infeasible'?'infeasible':'error',
      reason:statusMessages[result.status]??'Ошибка расчёта программы.'};
    const flows=result.solution.slice(0,net.lines.length);
    const stable=previous&&flows.every((q,j)=>Math.abs(q-previous.flows[j])<1e-8*Math.max(1,q));
    const ratios=new Map(previous?.ratios);
    for(const {op,j,iso} of problem.processes)if(iso!=null&&result.solution[j]>1e-10)
      ratios.set(op,Math.max(.05,Math.min(12,result.solution[iso]/result.solution[j])));
    previous={flows,samples:samples.samples,ratios};
    if(stable||pass===7){
      if(!stable)problem.samples=evaluateAssays(net,previous,bounds.hours);
      if(measure)measure(problem,result.solution);
      return report(problem,result,pass,!!stable);
    }
  }
}

// Retain the solved columns inside the worker for metering the same flows,
// including internal apparatus. Never re-fit the results to target outputs.
export function continuousNetwork(world){
  let columns;
  const programme=evaluateProgram(physicalNetwork(world),settings(world,{objective:'throughput'}),false,solve,
    (problem,x)=>{columns={...problem,x};});
  if(programme.status!=='optimal')throw Error(programme.reason);
  if(programme.maxResidualT>.001)throw Error('Расчёт не прошёл проверку материальных балансов');
  return {programme,...columns};
}

// Offline studies can fit physical flow meters using the same graph,
// mass equations and iterative assay updates as the economic optimizer.
export function calibrateNetwork(world,options,solver){
  return evaluateProgram(physicalNetwork(world),settings(world,options),false,solver);
}

export function optimizeNetwork(world,options={}){
  try{
    world=annualReferenceProgramme(world);
    const bounds=settings(world,options);
    const net=physicalNetwork(world);
    const base=evaluateProgram(net,bounds,false);
    if(base.status!=='optimal'||!net.operations.some(op=>op.mixer&&!op.fixed))return base;
    const gas=base.sales.filter(s=>s.material===M.gasoline);
    if(base.converged&&gas.length&&gas.every(s=>s.marketId==='roadGasoline'))return base;
    const road=evaluateProgram(net,bounds,true);
    if(road.status!=='optimal'||(!road.converged&&base.converged))return base;
    if(bounds.objective==='throughput'){
      const crude=world.nodes.some(n=>n.process==='source'&&n.outputs[0]===M.crude);
      const volume=p=>crude?sum(p.purchases,r=>r.material===M.crude?r.tonnes:0):sum(p.sales,r=>r.tonnes);
      const d=volume(road)-volume(base);
      if(Math.abs(d)>.001)return d>0?road:base;
    }
    return road.money.operatingResult>base.money.operatingResult+.01?road:base;
  }catch(error){return {status:'error',reason:error.message};}
}

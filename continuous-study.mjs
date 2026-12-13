// A stationary programme for industrial trains. Solve all port balances
// together, including return lines. The same solution drives the daily
// journal, playback, prices and equipment meters. No startup stock or
// transient is implied by these operating-day averages.
import {referenceSeasons} from './reference-season.mjs';
import {continuousNetwork} from './production-network.mjs';
import {advanceLedgerTime,DAY_SECONDS,recordProcessing,recordTransaction,bindPipeHistory} from './game-ledger.mjs';
import {postMoney} from './game-money.mjs';
import {supplyQuality,passport,rekeyAssay,mixedAssay} from './game-transport.mjs';
import {M} from './scenario-data.mjs';
import {duties} from './game-transport-process.mjs';
import {quoteSale} from './game-market.mjs';

const hours=24;
export function continuousStudy(world){
  const seasons=referenceSeasons(world);
  let cold=seasons?.cold(1);
  const solve=initial=>seasons?seasons.apply(cold,()=>continuousProgramme(world,initial)):continuousProgramme(world,initial);
  let integrate=solve(true);
  return ()=>{
    const month=1+Math.floor(world.time/(30*DAY_SECONDS));
    if(seasons&&seasons.cold(month)!==cold){
      cold=!cold;
      integrate=solve(false);
    }
    return advanceLedgerTime(world,DAY_SECONDS,integrate);
  };
}

function continuousProgramme(world,initial){
  const {programme,net,samples,x,meters,processes}=continuousNetwork(world);
  const lines=[],stages=[],boundary=[];
  // The design is copied before solving. Establish steady hold-up before
  // taking the opening inventory, so both journal snapshots and the map
  // see the same in-service lines and the same material in transit.
  function hold(n,m,rate,q){
    // A steady campaign changes duty, without rewriting the opening
    // inventory, physical tonnes in the pipes or accumulated counters.
    if(!initial){n.quality[m]=q;return;}
    const mass=rate*n.residence*(n.recipe ? .5 : 1);
    const assays=n.quality??={};
    if(n.stock[m]>0)assays[m]=mixedAssay(assays[m],n.stock[m],q,mass);
    else assays[m]=q;
    n.stock[m]+=mass;
  }
  for(const n of world.nodes){
    if(initial){
      n.stock.fill(0);
      n.finished?.fill(0);
      n.quality={};
      n.processedTonnes=n.reactionExtent=0;
      n.boundaryByMaterial?.fill(0);
    }
    n.rate=n.dischargeRate=n.travelRate=0;
  }
  for(const e of world.edges)if(!e.schematic){
    e.rate=0;
    if(initial)for(const cell of e.cells)cell.fill(0);
    for(const k of ['flow','travelRate','injectionRates','deliveryRates'])e[k]?.fill(0);
  }
  for(const line of net.lines){
    const {edge,from,to,m,index,slot}=line,rate=x[index]/3600;
    if(!(rate>1e-16))continue;
    const q=samples.lineQuality[index]??passport(m);
    const out=rekeyAssay(q,m);
    lines.push({edge,from,to,m,out,t:rate*DAY_SECONDS});
    if(from.process==='source'||from.recipe)hold(from,m,rate,out);
    hold(to,line.target,rate,q);
    from.dischargeRate+=rate;
    edge.rate+=rate;
    edge.injectionRates[slot]=edge.deliveryRates[slot]=rate;
    edge.cellQuality??=edge.cells.map(()=>({}));
    for(let j=0;j<edge.cells.length;j++){
      if(initial)edge.cells[j][m]=rate*edge.transit/edge.cells.length;
      edge.flow[j]+=rate;
      edge.travelRate[j]+=rate;
      edge.cellQuality[j][m]=out;
    }
  }
  for(const n of world.nodes){
    if(n.process==='transfer')n.rate=n.travelRate=n.dischargeRate;
    const mass=n.stock.reduce((s,v)=>s+v,0);
    if(mass>n.capacity)for(let i=0;i<n.stock.length;i++)n.stock[i]*=n.capacity/mass;
  }
  for(const {op,j,iso} of processes){
    const t=x[j]*hours;
    if(!(t>0))continue;
    const run=samples.runs.get(op),inputs=new Map(run.inputs),outputs=new Map(run.outputs);
    // Variable dosing uses a separate LP column for each feed. Use the
    // solved masses, including where the ratio is at the metering limit.
    if(iso!=null){
      inputs.set(M.reformate,1);
      inputs.set(M.isomerate,x[iso]/x[j]);
      outputs.set(M.gasoline,1+x[iso]/x[j]);
    }
    const perT=run.energy?.electricityMW!=null?duties(run.energy):run.energy;
    for(const part of op.parts){
      const {node:n}=part;
      const rows=(pairs,coefficients)=>pairs.map(([m,f])=>[m,f*(coefficients.get(m)??0)]);
      const recipe={...n.recipe,inputs:rows(part.inputs,inputs),outputs:rows(part.outputs,outputs)};
      const energy=n===op.owner?perT:null;
      stages.push({operation:{node:n,recipe},energy,t,assays:{inputs:run.qualities,outputs:run.outputQuality}});
      n.rate=n.travelRate=t/DAY_SECONDS;
    }
  }
  for(const {n,entries} of meters)for(const {j,m,price} of entries){
    const t=x[j]*hours;
    if(!(t>0))continue;
    const source=n.process==='source',sale=n.process==='sale';
    const q=source?supplyQuality(n):sale?samples.saleAssays.get(n).get(m):n.quality?.[m]??passport(m);
    const quote=sale?quoteSale(m,q,world.prices):null;
    const field=source?'input':sale?'sold':'offsite';
    boundary.push({n,m,t,field,kind:source?'received':field,q,quote,cost:t*price});
    n.rate+=t/DAY_SECONDS;
    n.travelRate=n.rate;
  }
  const {operating,revenue,purchases}=programme.money;
  function integrate(h){
    if(h!==DAY_SECONDS)throw Error('Для непрерывной программы нужен полный день');
    for(const line of lines){
      const {m,out,t}=line;
      const put=line.put??=bindPipeHistory(world,line.edge,line.from,line.to);
      put?.(m,t,out,'in');
      put?.(m,t,out,'out');
    }
    for(const {operation,t,energy,assays} of stages){
      const {node:n,recipe}=operation;
      n.processedTonnes+=t*(recipe.primaryBasis??1);
      n.reactionExtent+=t;
      if(recipe.distillation)world.distilledTonnes+=t;
      world.generatedKWh+=(energy?.generatedKWh??0)*t;
      world.consumedKWh+=(energy?.electricityKWh??0)*t;
      recordProcessing(world,operation,t,energy,assays);
      const month=world.dieselCampaign?.months[Math.floor(world.time/(30*DAY_SECONDS))];
      if(month&&recipe.train?.id==='winter'){
        month.feedT+=t;
        month.hydrogenT+=t*recipe.inputs.find(([m])=>m===M.hydrogen)[1];
      }
      if(month&&['summer','winter','arctic'].includes(recipe.train?.grade)){
        month[recipe.train.grade+'T']+=t*recipe.outputs.find(([m])=>m===M.finishedDiesel)[1];
      }
    }
    for(const {n,m,t,field,kind,q,quote,cost} of boundary){
      world[field]+=t;
      world[field+'ByMaterial'][m]+=t;
      if(field==='sold')n.soldTonnes+=t;
      (n.boundaryByMaterial??=world.soldByMaterial.map(()=>0))[m]+=t;
      recordTransaction(world,kind,m,t,cost,n,quote,q);
    }
    const days=programme.hours/hours;
    postMoney(world,'revenue',revenue/days);
    postMoney(world,'purchases',purchases/days);
    postMoney(world,'operating',operating/days);
    postMoney(world,'cash',(revenue-purchases-operating)/days);
    world.time+=h;
    return {projectedSeconds:h};
  }
  return integrate;
}

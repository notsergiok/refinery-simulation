// Refinery battery limit. Actual metered streams remain immutable. Each
// counterfactual reallocates a given export or offsite parcel at most once.
import {M,MATERIALS} from './scenario-data.mjs';
import {defaultLHV} from './model/energy-properties.mjs';
import {domesticFuels as fuels,domesticShare,utilityDemand,dryAirOxygenFraction} from './utility-dispatch.mjs';

const poolIds=[...fuels.map(([m])=>m),M.vacuumResidue,M.coke,M.wetCoke,M.richGas,M.methane,M.propane];
const deposits=new Set(['card:3.02','card:4.01','card:4.02','card:4.03','card:4.08']);
const generators=new Map([['card:5.05',M.fuelGas],['card:5.06',M.vacuumResidue]]);
// The integrated energy train fires a blend. The PSA tail gas is modelled
// with the same screening LHV as the utility system in reference-design.
const trainFuels=[M.fuelGas,M.lpg,M.methane,M.richGas,M.propane];
const heatingValues=new Map([...fuels,[M.methane,defaultLHV.methane],[M.richGas,16],[M.propane,46.35],[M.vacuumResidue,defaultLHV.vacuumResidue]]);
const nonnegative=x=>Math.max(0,x??0);
const percent=(t,base)=>base>0?100*t/base:null;
const total=(rows,f)=>rows.reduce((s,r)=>s+f(r),0);
// Sum of hundreds of process meters vs. a single generator. Keep round-off
// in the raw readings, but do not treat it as a purchase or a CHP deficit.
function gridDemandMWh({powerMWh,generatedMWh}){
  const net=powerMWh-generatedMWh;
  return net>Math.max(1,powerMWh,generatedMWh)*1e-10?net:0;
}

function scenario(site,pools,local){
  // For a sensitivity only, replace imported steam with steam from a
  // hypothetical CHP and boiler. Count useful recovered CHP heat once.
  const demand=utilityDemand({fuelKWh:site.furnaceMWh*1000,electricityKWh:gridDemandMWh(site)*1000},site.steamReceivedT,local);
  const chpMWh=demand.chpKWh/1000,steamMWh=demand.steamKWh/1000;
  const cogeneratedSteamMWh=demand.recoveredKWh/1000,boilerMWh=demand.boilerKWh/1000;
  const requiredMWh=demand.requiredKWh/1000;
  let remaining=requiredMWh;
  const rows=[];
  // Offsite fuel gas is an available candidate, not proof of combustion.
  // Keep bought liquids and LPG out of the domestic fuel budget. Process
  // allocations, occupied stocks and intermediate transfers are untouchable.
  for(const [material,lhv] of fuels){
    const p=pools.get(material),rate=lhv/3.6;
    const eligible=local||material===M.fuelGas;
    const fromOffsiteT=eligible?Math.min(p.offsiteT*p.ownShare,remaining/rate):0;
    const fromSalesT=eligible?Math.min(p.soldT*p.ownShare,nonnegative(remaining/rate-fromOffsiteT)):0;
    const energyMWh=(fromOffsiteT+fromSalesT)*rate;
    remaining=nonnegative(remaining-energyMWh);
    if(p.soldT||p.offsiteT)rows.push({material,label:p.label,lhv,fromOffsiteT,fromSalesT,
      afterT:p.soldT-fromSalesT,energyMWh});
  }
  const externalGasT=local?0:remaining*3.6/defaultLHV.methane;
  const uncoveredMWh=local?remaining:0;
  const offsiteUsedT=total(rows,r=>r.fromOffsiteT),divertedT=total(rows,r=>r.fromSalesT);
  const ownFuelT=site.explicitOwnT+site.burnedCokeT+offsiteUsedT+divertedT;
  const soldAfterT=site.soldT-divertedT;
  const ownFuelLossT=ownFuelT+site.lossT;
  const ownFuelLossPct=percent(ownFuelLossT,site.crudeT);
  const residualMWh=requiredMWh-total(rows,r=>r.energyMWh)-externalGasT*defaultLHV.methane/3.6-uncoveredMWh;
  return {requiredMWh,chpMWh,steamMWh,cogeneratedSteamMWh,boilerMWh,
    externalGasT,uncoveredMWh,shortfallOilT:uncoveredMWh*3.6/40,offsiteUsedT,divertedT,soldAfterT,ownFuelT,ownFuelLossT,ownFuelLossPct,
    grossFuelLossPct:percent(ownFuelLossT+site.explicitT-site.explicitOwnT+externalGasT,site.crudeT),
    residualMWh,rows};
}

function fuelPools(materials,assignedMethaneT,steady){
  const qty=(m,key)=>nonnegative(materials.get(m)?.[key]);
  return new Map(poolIds.map(material=>{
    const receivedT=qty(material,'received'),producedT=qty(material,'produced');
    const reclassifiedT=qty(material,'reclassifiedIn');
    // Steady in-line inventory is already circulating at the same mix.
    // Only inventory drawn down can constitute a separate supply.
    const stock=qty(material,'opening')-(steady?qty(material,'closing'):0);
    const ownShare=domesticShare(producedT,receivedT,Math.max(0,stock),reclassifiedT,
      material===M.fuelGas?assignedMethaneT:0);
    return [material,{material,label:MATERIALS[material],receivedT,producedT,reclassifiedT,
      consumedT:qty(material,'consumed'),soldT:qty(material,'sold'),offsiteT:qty(material,'offsite'),ownShare}];
  }));
}

// Both comparisons must start from the same uncommitted exports. Undo the
// gate postings only in a private copy, including conversion of heavy cuts
// into marine blends. The main report and the displayed pools stay physical.
function beforeDispatch(materials,gate){
  const original=new Map([...materials].map(([m,row])=>[m,{...row}]));
  function adjust({material,tonnes},key,sign){
    if(!original.has(material))original.set(material,{material});
    const row=original.get(material);
    row[key]=(row[key]??0)+sign*tonnes;
  }
  for(const pool of gate.pools??[]){
    adjust(pool,'produced',-1);
    adjust(pool,'sold',-1);
    for(const parcel of pool.inputs){
      adjust(parcel,'consumed',-1);
      adjust(parcel,'sold',1);
    }
  }
  const u=gate.utilities;
  if(u){
    for(const w of u.withdrawals)adjust(w,w.from==='sale'?'sold':'offsite',1);
    for(const row of u.purchases)adjust(row,'received',-1);
    for(const row of u.replacements)adjust(row,'received',1);
    for(const row of u.inputs)adjust(row,'consumed',-1);
    for(const row of u.outputs)adjust(row,'produced',-1);
  }
  return original;
}

function actualFuel(site,utilities){
  // A physical energy train already posts every burner withdrawal. There
  // need not be an additional battery-limit fuel dispatch for these sites.
  if(!utilities&&!site.generation.some(g=>g.type==='train:utilities'))return null;
  const totals=utilities?.totals;
  const ownFuelLossT=site.explicitOwnT+site.burnedCokeT+(totals?.ownFuelT??0)+site.lossT;
  const grossFuelLossT=ownFuelLossT+site.explicitT-site.explicitOwnT+(totals?.methaneT??0);
  return {mode:'metered',...utilities,totals:{...totals,ownFuelLossT,grossFuelLossT,
    ownFuelLossPct:percent(ownFuelLossT,site.crudeT),grossFuelLossPct:percent(grossFuelLossT,site.crudeT)}};
}

// Old archives may lack part of the detailed ledger or include dismantled
// units. The plant total can still be shown, but its fuel split is unknown.
export function coveredFuelBalance(world,report){
  const coverage=report.scopeCoverage;
  if(!coverage||coverage.start!==report.start||coverage.end!==report.end)return null;
  const known=new Set(world.groups.map(g=>g.id));
  if(!report.streams?.every(s=>!['consumed','produced'].includes(s.direction)||known.has(s.groupId)||s.groupId?.startsWith('site-gate-')))return null;
  return fuelBalance(world,report);
}

export function fuelBalance(world,report){
  if(report?.scope?.kind&&report.scope.kind!=='plant')throw Error('Нужен сводный отчёт НПЗ');
  const energy=report.energy;
  if(!energy||energy.incomplete||!Array.isArray(report.streams)||
    ![energy.fuelKWh,energy.explicitFuelKWh,energy.electricityKWh,energy.generatedKWh].every(Number.isFinite))return null;
  const materials=new Map(report.materials.map(r=>[r.material,r]));
  const qty=(m,key)=>nonnegative(materials.get(m)?.[key]);
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  const feeds=new Map(),products=new Map();
  for(const s of report.streams){
    if(s.direction!=='consumed'&&s.direction!=='produced')continue;
    const rows=s.direction==='consumed'?feeds:products;
    if(!rows.has(s.groupId))rows.set(s.groupId,new Map());
    const values=rows.get(s.groupId);
    values.set(s.material,(values.get(s.material)??0)+s.tonnes);
  }
  const h2={purchasedT:qty(M.hydrogen,'received'),producedT:qty(M.hydrogen,'produced'),
    consumedT:qty(M.hydrogen,'consumed'),methaneToBurnersT:0,methaneT:0,fuelGasT:0,lpgT:0,
    steamT:0,tailGasT:0,steamReformerFuelT:0,steamReformerH2T:0,bySource:[]};
  const generation=[],explicitRows=[],gasSources=[];
  const firedMethane=new Map(),burnerDeliveries=new Map();
  const burnerService=g=>g?.type==='card:2.09'||g?.type==='card:5.05'||g?.type==='train:utilities';
  for(const s of report.streams){
    if(s.direction!=='incoming'||s.fromGroupId===s.toGroupId||
      (s.acceptedMaterial??s.material)!==M.fuelGas||!burnerService(groups.get(s.toGroupId)))continue;
    burnerDeliveries.set(s.toGroupId,(burnerDeliveries.get(s.toGroupId)??0)+s.tonnes);
    if(s.material===M.methane)firedMethane.set(s.toGroupId,(firedMethane.get(s.toGroupId)??0)+s.tonnes);
  }
  // A metered CH4 substitution at a burner cannot also be resold or
  // attributed to the refinery-gas pool. For a mixed burner, apportion
  // actual consumption by delivered mass, capped at measured receipts.
  const assignedMethaneT=Math.min(qty(M.fuelGas,'reclassifiedIn'),total([...firedMethane],([id,t])=>{
    const delivered=burnerDeliveries.get(id),used=feeds.get(id)?.get(M.fuelGas)??0;
    return delivered>0?Math.min(1,used/delivered)*t:0;
  }));
  const utilities=report.gate?.utilities,extra=utilities?.totals;
  const steady=world.studyBasis==='continuous';
  const pools=fuelPools(materials,assignedMethaneT,steady);
  const baseline=report.gate?fuelPools(beforeDispatch(materials,report.gate),assignedMethaneT,steady):pools;
  let explicitT=0,explicitOwnT=0,burnedCokeT=0;
  for(const [id,{type,label}] of groups){
    const input=m=>feeds.get(id)?.get(m)??0,output=m=>products.get(id)?.get(m)??0;
    if(input(M.air)>0||output(M.flueGas)>0){
      gasSources.push({id,label,airT:input(M.air),flueGasT:output(M.flueGas)});
    }
    if(output(M.hydrogen)>0)h2.bySource.push({id,type,label,hydrogenT:output(M.hydrogen)});
    if(type==='card:2.09'||type==='train:smr'){
      h2.methaneT+=input(M.methane);
      h2.steamT+=input(M.steam)+input(M.hpSteam);
      h2.steamReformerH2T+=output(M.hydrogen);
      if(type==='train:smr'){
        // This train receives heat from the central energy system. Its dry
        // gas and LPG are chemical feedstock. Only the returned PSA gas
        // actually consumed by the energy train contributes to fuel losses.
        h2.fuelGasT+=input(M.fuelGas);
        h2.lpgT+=input(M.lpg);
        h2.tailGasT+=output(M.richGas);
      }else{
        h2.methaneToBurnersT+=firedMethane.get(id)??0;
        h2.steamReformerFuelT+=input(M.fuelGas);
      }
    }
    // The combustion products include the air fed to the regenerator.
    // Only the mass gain represents carbon deposition in these recipes.
    if(deposits.has(type))burnedCokeT+=nonnegative(output(M.flueGas)-input(M.air));
    const train=type==='train:utilities',material=type==='card:2.09'?M.fuelGas:generators.get(type);
    if(!train&&material==null)continue;
    const burned=[];
    for(const m of train?trainFuels:[material]){
      const fuelT=input(m);
      if(!fuelT)continue;
      explicitT+=fuelT;
      explicitOwnT+=fuelT*baseline.get(m).ownShare;
      const row={id,label,material:m,fuelT,energyMWh:fuelT*heatingValues.get(m)/3.6};
      burned.push(row);
      explicitRows.push(row);
    }
    if(!train&&!generators.has(type))continue;
    const meters=(energy.meters??[]).filter(r=>r.groupId===id);
    generation.push({id,type,label,material,fuels:burned,fuelT:total(burned,r=>r.fuelT),
      methaneToBurnersT:(firedMethane.get(id)??0)+(train?input(M.methane):0),
      generatedMWh:total(meters,r=>(r.generatedKWh??0)/1000),
      heatingMWh:train?total(meters,r=>(r.heatingKWh??0)/1000):0,
      steamT:output(M.steam)+output(M.hpSteam)});
  }
  explicitOwnT=nonnegative(explicitOwnT-assignedMethaneT*baseline.get(M.fuelGas).ownShare);
  // The virtual utility meter is outside world.groups. Its journal and its
  // dispatch totals represent the same fuel, so include it exactly once.
  if(extra?.airT||extra?.flueGasT)gasSources.push({id:'site-gate-energy',label:'Дополнительное сжигание',
    airT:extra.airT,flueGasT:extra.flueGasT});
  const site={gasSources,assignedMethaneT,crudeT:qty(M.crude,'received'),soldT:report.balance.sold,lossT:qty(M.loss,'offsite')+qty(M.loss,'sold'),
    furnaceMWh:nonnegative(energy.fuelKWh-(extra?.chpKWh??0)-(extra?.boilerKWh??0))/1000,
    explicitMWh:energy.explicitFuelKWh/1000,
    gasReceivedT:qty(M.methane,'received'),steamReceivedT:qty(M.steam,'received')+qty(M.hpSteam,'received'),
    powerMWh:energy.electricityKWh/1000,generatedMWh:energy.generatedKWh/1000,
    h2,burnedCokeT,explicitT,explicitOwnT,explicitRows,generation,pools:[...pools.values()]};
  const previous=extra?{...site,soldT:site.soldT+extra.divertedT,
    steamReceivedT:site.steamReceivedT+extra.steamT,
    generatedMWh:nonnegative(site.generatedMWh-extra.generatedKWh/1000)}:site;
  const scenarios={imported:scenario(previous,baseline,false),autonomous:scenario(previous,baseline,true)};
  return {...site,gridMWh:gridDemandMWh(site),actual:actualFuel(site,utilities),scenarios};
}

// IPCC 2006, vol. 2, table 1.4, kg CO₂/GJ on a net calorific basis.
// PSA tail gas is approximated by refinery gas, propane by LPG. This is
// gross CO₂ in the combustion products, never a second mass posting.
const gasFactors=new Map([[M.fuelGas,57.6],[M.richGas,57.6],[M.methane,56.1],[M.propane,63.1],[M.lpg,63.1]]);
export function combustionSummary(fuel){
  if(!fuel)return null;
  const extra=fuel.actual?.totals;
  const generators=fuel.generation.filter(g=>g.type==='train:utilities'||g.type==='card:5.05');
  const ids=new Set(generators.map(g=>g.id));
  const sources=fuel.gasSources.filter(s=>ids.has(s.id)||s.id==='site-gate-energy');
  const airT=total(sources,s=>s.airT),flueGasT=total(sources,s=>s.flueGasT);
  if(!airT||!flueGasT)return null;
  let fuelT=(extra?.ownFuelT??0)+(extra?.methaneT??0);
  let ipccT=0;
  for(const g of generators){
    // Feed to a reformer, a gasifier or a Claus unit is not burner fuel.
    for(const row of g.fuels){
      const factor=gasFactors.get(row.material);
      if(factor==null)return null;
      fuelT+=row.fuelT;
      ipccT+=row.energyMWh*3.6*factor/1000;
    }
  }
  const elementalT=extra?.co2T??0;
  const co2T=ipccT+elementalT;
  if(!(co2T>0&&co2T<=flueGasT&&fuelT>0))return null;
  return {airT,inertAirT:airT*(1-dryAirOxygenFraction),flueGasT,fuelT,ipccT,elementalT,co2T};
}

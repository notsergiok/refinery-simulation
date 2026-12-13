// Refinery battery limit. Actual metered streams remain immutable. Each
// counterfactual reallocates a given export or offsite parcel at most once.
import {M,MATERIALS} from './scenario-data.mjs';
import {defaultLHV} from './model/energy-properties.mjs';

// MJ/kg = GJ/t. The LPG and liquid values are screening assumptions.
// Coke burned within process cards already enters net reaction enthalpy.
const fuels=[
  [M.fuelGas,defaultLHV.fuelGas],[M.lpg,46],[M.atmosphericResidue,40],
  [M.visResidue,40],[M.bunkerFuel,40]
];
const poolIds=[...fuels.map(([m])=>m),M.vacuumResidue,M.coke,M.wetCoke,M.richGas,M.methane];
const deposits=new Set(['card:3.02','card:4.01','card:4.02','card:4.03','card:4.08']);
const generators=new Map([['card:5.05',M.fuelGas],['card:5.06',M.vacuumResidue]]);
const nonnegative=x=>Math.max(0,x??0);
const percent=(t,base)=>base>0?100*t/base:null;
const total=(rows,f)=>rows.reduce((s,r)=>s+f(r),0);

function scenario(site,pools,local){
  // For a sensitivity only, replace imported steam with steam from a
  // hypothetical CHP and boiler. Count useful recovered CHP heat once.
  const chpMWh=local?nonnegative(site.powerMWh-site.generatedMWh)/.35:0;
  const steamMWh=local?site.steamReceivedT*.75:0;
  const cogeneratedSteamMWh=Math.min(steamMWh,chpMWh*.40);
  const boilerMWh=(steamMWh-cogeneratedSteamMWh)/.9;
  const requiredMWh=site.furnaceMWh+chpMWh+boilerMWh;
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

export function fuelBalance(world,report){
  if(report?.scope?.kind&&report.scope.kind!=='plant')throw Error('Нужен сводный отчёт НПЗ');
  const energy=report.energy;
  if(!energy||energy.incomplete||!Array.isArray(report.streams)||
    ![energy.fuelKWh,energy.explicitFuelKWh,energy.electricityKWh,energy.generatedKWh].every(Number.isFinite))return null;
  const materials=new Map(report.materials.map(r=>[r.material,r]));
  const qty=(m,key)=>nonnegative(materials.get(m)?.[key]);
  const pools=new Map(poolIds.map(material=>{
    const receivedT=qty(material,'received'),producedT=qty(material,'produced');
    // Conservative attribution for a mixed material. Initial stocks and
    // reclassifications have no verified domestic origin.
    const reclassifiedT=qty(material,'reclassifiedIn');
    const available=receivedT+producedT+qty(material,'opening')+reclassifiedT;
    return [material,{material,label:MATERIALS[material],receivedT,producedT,reclassifiedT,
      consumedT:qty(material,'consumed'),soldT:qty(material,'sold'),offsiteT:qty(material,'offsite'),
      ownShare:available>0?producedT/available:0}];
  }));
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
    consumedT:qty(M.hydrogen,'consumed'),methaneToBurnersT:0,methaneT:0,steamReformerFuelT:0,steamReformerH2T:0,bySource:[]};
  const generation=[];
  const firedMethane=new Map(),burnerDeliveries=new Map();
  const burnerService=g=>g?.type==='card:2.09'||g?.type==='card:5.05';
  for(const s of report.streams){
    if(s.direction!=='incoming'||s.fromGroupId===s.toGroupId||
      (s.acceptedMaterial??s.material)!==M.fuelGas||!burnerService(groups.get(s.toGroupId)))continue;
    burnerDeliveries.set(s.toGroupId,(burnerDeliveries.get(s.toGroupId)??0)+s.tonnes);
    if(s.material===M.methane)firedMethane.set(s.toGroupId,(firedMethane.get(s.toGroupId)??0)+s.tonnes);
  }
  // A metered CH4 substitution at a burner cannot also be resold or
  // attributed to the refinery-gas pool. For a mixed burner, apportion
  // actual consumption by delivered mass, capped at measured receipts.
  const fuel=pools.get(M.fuelGas);
  const assignedMethaneT=Math.min(fuel.reclassifiedT,total([...firedMethane],([id,t])=>{
    const delivered=burnerDeliveries.get(id),used=feeds.get(id)?.get(M.fuelGas)??0;
    return delivered>0?Math.min(1,used/delivered)*t:0;
  }));
  const mixedT=fuel.producedT+fuel.receivedT+qty(M.fuelGas,'opening')+fuel.reclassifiedT-assignedMethaneT;
  fuel.ownShare=mixedT>0?fuel.producedT/mixedT:0;
  let explicitT=0,explicitOwnT=0,burnedCokeT=0;
  for(const [id,{type,label}] of groups){
    const input=m=>feeds.get(id)?.get(m)??0,output=m=>products.get(id)?.get(m)??0;
    if(output(M.hydrogen)>0)h2.bySource.push({id,type,label,hydrogenT:output(M.hydrogen)});
    if(type==='card:2.09'){
      h2.methaneT+=input(M.methane);
      h2.methaneToBurnersT+=firedMethane.get(id)??0;
      h2.steamReformerFuelT+=input(M.fuelGas);
      h2.steamReformerH2T+=output(M.hydrogen);
    }
    // The combustion products include the air fed to the regenerator.
    // Only the mass gain represents carbon deposition in these recipes.
    if(deposits.has(type))burnedCokeT+=nonnegative(output(M.flueGas)-input(M.air));
    const material=type==='card:2.09'?M.fuelGas:generators.get(type);
    if(material==null)continue;
    const fuelT=input(material);
    explicitT+=fuelT;
    explicitOwnT+=fuelT*pools.get(material).ownShare;
    if(generators.has(type))generation.push({id,type,label,fuelT,material,methaneToBurnersT:firedMethane.get(id)??0,
      generatedMWh:total(energy.meters??[],r=>r.groupId===id?(r.generatedKWh??0)/1000:0),
      steamT:output(M.steam)+output(M.hpSteam)});
  }
  explicitOwnT=nonnegative(explicitOwnT-assignedMethaneT*fuel.ownShare);
  const site={assignedMethaneT,crudeT:qty(M.crude,'received'),soldT:report.balance.sold,lossT:qty(M.loss,'offsite')+qty(M.loss,'sold'),
    furnaceMWh:energy.fuelKWh/1000,explicitMWh:energy.explicitFuelKWh/1000,
    gasReceivedT:qty(M.methane,'received'),steamReceivedT:qty(M.steam,'received')+qty(M.hpSteam,'received'),
    powerMWh:energy.electricityKWh/1000,generatedMWh:energy.generatedKWh/1000,
    h2,burnedCokeT,explicitT,explicitOwnT,generation,pools:[...pools.values()]};
  const scenarios={imported:scenario(site,pools,false),autonomous:scenario(site,pools,true)};
  return {...site,scenarios};
}

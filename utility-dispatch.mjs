// Battery-limit dispatch for one accounting period. Only unused parcels at
// the gate can be recalled. No material, inventory or cash meter is mutated.
import {usesFuelDispatch} from './site-policy.mjs';
import {M} from './scenario-data.mjs';
import {defaultLHV} from './model/energy-properties.mjs';
import {materialQuality} from './model/quality-properties.mjs';
import {boundaryOptions} from './process-boundaries.mjs';
import {purchasePrice,salePrice} from './project-prices.mjs';

export const dryAirOxygenFraction=.232;
const keys=Object.keys(M);
const tariffs=new Map(boundaryOptions.import.map(o=>[o.material,o.unitPrice]));
const nonnegative=x=>Number.isFinite(x)?Math.max(0,x):0;
const kWhPerT=lhv=>lhv*1000/3.6;

// Priority order and screening LHVs in GJ/t. Coke combustion, explicit
// burner fuels and SMR feedstock are already in the individual process cards.
export const domesticFuels=[
  [M.fuelGas,defaultLHV.fuelGas],[M.lpg,46],[M.atmosphericResidue,40],
  [M.visResidue,40],[M.bunkerFuel,40]
];

export function domesticShare(produced,received,opening,reclassified,assigned=0){
  const pool=produced+received+opening+Math.max(0,reclassified-assigned);
  return pool>0?produced/pool:0;
}

// Installed generators have already produced their metered electricity.
// cogeneration covers only the net deficit. Bypass unused recoverable heat.
export function utilityDemand(energy,steamT,local){
  const furnaceKWh=nonnegative(energy.fuelKWh);
  const generatedKWh=local?nonnegative(energy.electricityKWh-nonnegative(energy.generatedKWh)):0;
  const chpKWh=generatedKWh/.35;
  const steamKWh=local?steamT*750:0;
  const recoveredKWh=Math.min(chpKWh*.40,steamKWh);
  const boilerKWh=(steamKWh-recoveredKWh)/.90;
  const requiredKWh=furnaceKWh+chpKWh+boilerKWh;
  const lossKWh=chpKWh+boilerKWh-generatedKWh-steamKWh;
  return {furnaceKWh,chpKWh,boilerKWh,requiredKWh,generatedKWh,steamKWh,recoveredKWh,lossKWh};
}

function measuredSulfur(source){
  const value=source?.sulfurWtPct??(Number.isFinite(source?.sulfurMgKg)?source.sulfurMgKg/10000:null);
  return Number.isFinite(value)&&value>=0&&value<=100?value:null;
}

function qualityOf(material,source){
  const quality=materialQuality(keys[material]);
  const sulfurWtPct=measuredSulfur(source)??quality.sulfurWtPct;
  return {...quality,...source,sulfurWtPct,sulfurMgKg:sulfurWtPct*10000,
    densityKgM3:nonnegative(source?.densityKgM3)||quality.densityKgM3};
}

// Complete combustion screening on a mass basis. The sulphur-free fractions
// are C, H, ash and inert remainder. Air contains 23.2% O2 by mass with
// 10% excess air for gaseous fuels and 15% for liquid residues. CO2 and SO2
// are constituents of wet stack gas, never separate mass withdrawals.
function burn(totals,{material,tonnes,quality}){
  const [c,h,ash,lambda]=material===M.methane?[.75,.25,0,1.10]:
    material===M.fuelGas?[.73,.23,0,1.10]:
    material===M.lpg?[.82,.18,0,1.10]:[.86,.11,.001,1.15];
  const sulfurT=tonnes*quality.sulfurWtPct/100;
  const basis=tonnes-sulfurT;
  totals.airT+=((c*32/12+h*8)*basis+sulfurT)*lambda/dryAirOxygenFraction;
  totals.co2T+=c*basis*44/12;
  totals.so2T+=2*sulfurT;
  totals.ashT+=ash*basis;
}

export function dispatchUtilities({mode,lots=[],offsite={},offsiteQuality={},received={},
  produced={},consumed={},opening={},reclassifiedIn={},assignedMethaneT=0,
  energy={},prices,purchaseRubles={}}){
  if(!usesFuelDispatch(mode))throw new RangeError('Неизвестный режим энергоснабжения НПЗ');
  const local=mode==='chp',withdrawals=[],purchases=[],replacements=[],inputs=[],outputs=[];
  const delivered=m=>purchasePrice(prices,m,tariffs.get(m));
  const parcel=(material,tonnes,unitPrice)=>({
    material,tonnes,unitPrice,costRubles:unitPrice*tonnes,quality:qualityOf(material)
  });
  let steamT=0,steamCreditRubles=0;
  if(local)for(const m of [M.steam,M.hpSteam]){
    const tonnes=Math.min(nonnegative(received[m]),nonnegative(consumed[m]));
    if(!tonnes)continue;
    const tariff=Number.isFinite(purchaseRubles[m])?purchaseRubles[m]/received[m]:delivered(m);
    const steam=parcel(m,tonnes,tariff);
    replacements.push(steam);
    outputs.push({material:m,tonnes,quality:steam.quality});
    steamCreditRubles+=steam.costRubles;
    steamT+=tonnes;
  }
  const totals={...utilityDemand(energy,steamT,local),steamT,steamCreditRubles,
    fuelKWh:0,ownFuelT:0,methaneT:0,airT:0,ashT:0,co2T:0,so2T:0,estimatedSulfurFuelT:0,
    divertedT:0,offsiteUsedT:0,lostRevenueRubles:0,purchasedRubles:0,operatingCreditRubles:0};
  function buy(material,tonnes){
    if(!tonnes)return;
    const purchase=parcel(material,tonnes,delivered(material));
    purchases.push(purchase);
    totals.purchasedRubles+=purchase.costRubles;
    inputs.push({material,tonnes,quality:purchase.quality});
    return purchase;
  }
  // Avoid recalling a sliver of the next grade because of floating-point
  // round-off in the preceding kWh → tonnes → kWh conversion.
  function remaining(){
    const gap=totals.requiredKWh-totals.fuelKWh;
    return gap>Number.EPSILON*totals.requiredKWh*4?gap:0;
  }
  for(const [material,lhv] of domesticFuels){
    if(mode==='gas'&&material!==M.fuelGas)break;
    let available=nonnegative(produced[material]);
    if(!remaining()||!available)continue;
    // Methane already burned on a dedicated delivery to a burner cannot
    // dilute a separate domestic fuel gas export. Unverified stocks and
    // reclassified/imported liquids are never credited as refinery fuel.
    const assigned=material===M.fuelGas?Math.min(nonnegative(consumed[material]),nonnegative(assignedMethaneT)):0;
    const share=domesticShare(available,nonnegative(received[material]),
      nonnegative(opening[material]),nonnegative(reclassifiedIn[material]),assigned);
    const rate=kWhPerT(lhv);
    function recall(id,from,quantity,source,unitPrice,domesticT){
      const limit=nonnegative(quantity);
      const eligible=domesticT==null?limit*share:Math.min(nonnegative(domesticT),limit);
      const tonnes=Math.min(available,eligible,remaining()/rate);
      if(!tonnes)return;
      const energyKWh=tonnes*rate,quality=qualityOf(material,source);
      const row={id,from,material,tonnes,quality,unitPrice,energyKWh};
      withdrawals.push(row);
      inputs.push({material,tonnes,quality});
      if(measuredSulfur(source)==null)totals.estimatedSulfurFuelT+=tonnes;
      burn(totals,row);
      available-=tonnes;
      totals.fuelKWh+=energyKWh;
      totals.ownFuelT+=tonnes;
      if(from==='offsite')totals.offsiteUsedT+=tonnes;
      else{
        totals.divertedT+=tonnes;
        totals.lostRevenueRubles+=unitPrice*tonnes;
      }
    }
    recall('offsite:'+material,'offsite',offsite[material],offsiteQuality[material],0);
    for(const lot of lots){
      if(!remaining()||!available)break;
      if(lot.material!==material||lot.external||lot.imported)continue;
      recall(lot.id,'sale',lot.tonnes,lot.quality,
        lot.unitPrice??salePrice(prices,material,lot.marketId),lot.domesticT);
    }
  }
  if(remaining()){
    totals.methaneT=remaining()/kWhPerT(defaultLHV.methane);
    burn(totals,buy(M.methane,totals.methaneT));
    totals.fuelKWh+=totals.methaneT*kWhPerT(defaultLHV.methane);
  }
  buy(M.air,totals.airT);
  buy(M.deminWater,steamT);
  totals.flueGasT=totals.ownFuelT+totals.methaneT+totals.airT-totals.ashT;
  if(totals.flueGasT)outputs.push({material:M.flueGas,tonnes:totals.flueGasT,
    quality:qualityOf(M.flueGas,{sulfurWtPct:50*totals.so2T/totals.flueGasT})});
  if(totals.ashT)outputs.push({material:M.ashSlag,tonnes:totals.ashT,
    quality:qualityOf(M.ashSlag,{sulfurWtPct:0})});
  const {furnaceKWh,chpKWh,boilerKWh,generatedKWh,steamKWh,recoveredKWh}=totals;
  // The process heat account already contains furnace duty and its losses.
  // Here only CHP and boiler losses are incremental to that account.
  totals.residualKWh=totals.fuelKWh-totals.requiredKWh;
  totals.heatResidualKWh=totals.fuelKWh-furnaceKWh-generatedKWh-steamKWh-totals.lossKWh;
  const consumers=[
    {kind:'furnace',fuelKWh:furnaceKWh,generatedKWh:0,steamKWh:0,lossKWh:0},
    {kind:'chp',fuelKWh:chpKWh,generatedKWh,steamKWh:recoveredKWh,lossKWh:chpKWh-generatedKWh-recoveredKWh},
    {kind:'boiler',fuelKWh:boilerKWh,generatedKWh:0,steamKWh:steamKWh-recoveredKWh,lossKWh:boilerKWh-(steamKWh-recoveredKWh)}
  ];
  return {mode,withdrawals,purchases,replacements,inputs,outputs,totals,consumers};
}

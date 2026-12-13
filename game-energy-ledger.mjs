// One kWh meter per thermodynamic boundary. A coupled card posts its entire
// process duty once, on its primary apparatus. It is never prorated over the
// shells, connecting lines or downstream product tanks.
export const energyFields=['electricityKWh','fuelKWh','coolingKWh','generatedKWh','heatingKWh','boundaryInputKWh','boundaryOutputKWh',
  'explicitFuelKWh','reactionKWh','ancillaryWorkKWh','processLossKWh','furnaceLossKWh','exhaustRejectionKWh','recoveredKWh','residualKWh'];

export function recordEnergy(data,operation,extent,perT){
  const plant=data.plant;
  const node=operation.node??operation;
  const signed=operation.recipe.energyKWhPerT??0;
  if(!perT && !signed)return;
  const local=data.energyByProcess;
  const id='process:'+node.id;
  // Pre-meter archives keep their plant ledger. Do not invent local readings
  // for a period that had already started before the first local measurement.
  const row=local && (local[id]??={thermalBasisT:0,coupled:!!operation.recipe.coupled,energy:{}});
  if(perT?.boundaryInputKWh!=null){
    plant.thermalBasisT+=extent;
    if(row)row.thermalBasisT+=extent;
  }
  const duties=perT??{generatedKWh:Math.max(0,signed),electricityKWh:Math.max(0,-signed)};
  for(const k of energyFields){
    const v=duties[k];
    if(!Number.isFinite(v)){
      plant.energyIncomplete=true;
      if(row)row.incomplete=true;
      continue;
    }
    const delta=v*extent;
    plant.energy[k]=(plant.energy[k]??0)+delta;
    if(row)row.energy[k]=(row.energy[k]??0)+delta;
  }
}

export function mergeEnergyByProcess(dst,src){
  if(!dst.energyByProcess||!src.energyByProcess){delete dst.energyByProcess;return;}
  for(const [id,meter] of Object.entries(src.energyByProcess)){
    const row=dst.energyByProcess[id]??={thermalBasisT:0,coupled:meter.coupled,energy:{}};
    row.thermalBasisT+=meter.thermalBasisT;
    if(meter.incomplete)row.incomplete=true;
    for(const [k,n] of Object.entries(meter.energy))row.energy[k]=(row.energy[k]??0)+n;
  }
}

// Signs refer to the first law in model/energy.mjs. An exothermic conversion
// is an input; sub-reference feed enthalpy reverses sides. External useful
// heating is already in furnace fuel. Recovered heat is internal circulation.
const firstLaw=[
  ['boundaryInputKWh','Энтальпия сырья и реагентов',1],
  ['boundaryOutputKWh','Энтальпия продуктов',-1],
  ['electricityKWh','Электроэнергия на входе',1],
  ['generatedKWh','Выработка электроэнергии',-1],
  ['fuelKWh','Топливо внешнего нагрева по НТС',1],
  ['explicitFuelKWh','Топливо в сырьевых потоках по НТС',1],
  ['reactionKWh','Тепловой эффект реакций',-1],
  ['coolingKWh','Внешнее охлаждение',-1],
  ['ancillaryWorkKWh','Вспомогательная работа',-1],
  ['processLossKWh','Потери тепла оборудованием',-1],
  ['furnaceLossKWh','Потери внешних печей',-1],
  ['exhaustRejectionKWh','Сброс с уходящими газами',-1]
];
export function heatAccount(e){
  if(!(e?.thermalBasisT>0)||e.incomplete||firstLaw.some(([k])=>!Number.isFinite(e[k])))return null;
  let inputKWh=0,outputKWh=0;
  const rows=firstLaw.map(([key,label,sign])=>{
    const q=sign*e[key],incoming=Math.max(0,q),outgoing=Math.max(0,-q);
    inputKWh+=incoming;outputKWh+=outgoing;
    return {key,label,incoming,outgoing};
  });
  // Reconcile the posted extensive quantities separately from the solver's
  // integrated round-off. A missing or duplicated posting must stay visible.
  const residualKWh=inputKWh-outputKWh;
  const toleranceKWh=Math.max(.001,Math.max(inputKWh,outputKWh)*1e-9);
  return {rows,inputKWh,outputKWh,residualKWh,toleranceKWh,
    closed:Math.max(Math.abs(residualKWh),Math.abs(e.residualKWh))<=toleranceKWh};
}

function sumMeters(detail,book,scope){
  if(!detail||detail.data.some(b=>!b.energyByProcess))return null;
  const target={energyByProcess:{}};
  for(const bucket of detail.data)mergeEnergyByProcess(target,bucket);
  const meters=[];
  for(const [id,row] of Object.entries(target.energyByProcess)){
    const process=book.scopes[id];
    if(!process)continue;
    if(scope.kind==='group' && process.groupId!==scope.groupId)continue;
    if(scope.kind==='process' && id!==scope.id)continue;
    const label=process.stage??process.label;
    meters.push({...row.energy,thermalBasisT:row.thermalBasisT,incomplete:!!row.incomplete,
      coupled:row.coupled,id,nodeId:process.nodeId,groupId:process.groupId,label,
      groupLabel:book.scopes['group:'+process.groupId]?.label});
  }
  return meters;
}

export function reportEnergy(detail,book,scope,plant=null,legacy=false){
  const meters=legacy?null:sumMeters(detail,book,scope);
  if(!plant&&!meters?.length)return null;
  const sources=plant?[plant.energy]:meters;
  const energy={meters,thermalBasisT:plant?plant.thermalBasisT:meters.reduce((s,m)=>s+m.thermalBasisT,0),
    incomplete:plant?!!plant.energyIncomplete:meters.some(m=>m.incomplete)};
  for(const k of energyFields){
    energy[k]=sources.reduce((s,r)=>s+(r[k]??0),0);
    if(energy.thermalBasisT>0 && sources.some(r=>!Number.isFinite(r[k])))energy.incomplete=true;
  }
  energy.netElectricityKWh=energy.electricityKWh-energy.generatedKWh;
  energy.account=heatAccount(energy);
  return energy;
}

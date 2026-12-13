import {M} from './scenario-data.mjs';
import {energyFields} from './game-energy-ledger.mjs';
import {passport,rekeyAssay} from './game-transport.mjs';
import {componentAssays,mixReferenceGrade} from './reference-products.mjs';

const keys=Object.keys(M);
const named=rows=>Object.fromEntries(rows.map(([i,v])=>[keys[i],v]));
function duties(t){
  const meter=Object.fromEntries(energyFields.map(k=>[k,0]));
  // Energy exchange at the battery limit. Heat from the central utility
  // plant is received at the process, not bought as a second fuel.
  const g=t.generator;
  if(g){
    meter.explicitFuelKWh=g.energy;
    meter.generatedKWh=g.electricity;
    meter.heatingKWh=g.heat;
    meter.boundaryOutputKWh=g.heat+g.steam*750;
    meter.exhaustRejectionKWh=g.rejection;
  }else{
    meter.electricityKWh=t.electric;
    meter.ancillaryWorkKWh=t.electric;
    meter.boundaryInputKWh=t.heat;
    meter.coolingKWh=t.heat;
  }
  return meter;
}

// Component assays are design targets of the relevant purification steps.
// Recompute each blend from the actual, separately routed incoming assays.
export function evaluateTrain(recipe,qualities){
  const t=recipe.train,outputQuality={};
  const incoming=qualities[recipe.inputs[0][0]];
  const mix=t.grade&&mixReferenceGrade(t.grade,named(recipe.inputs),
    Object.fromEntries(recipe.inputs.map(([m])=>[keys[m],qualities[m]])));
  const outputs=recipe.outputs.map(([m,v])=>[m,v]);
  const f=incoming?.tbpFractions;
  const amount=m=>outputs.find(([k])=>m===k);
  if(f&&t.id.startsWith('atm')){
    const q=1-amount(M.loss)[1];
    amount(M.kerosene)[1]=f[2]*q;
    amount(M.distillate)[1]=f[3]*q;
    amount(M.atmosphericResidue)[1]=(f[4]+f[5])*q;
    const ends=amount(M.fuelGas)[1]+amount(M.lpg)[1];
    const light=(f[0]+f[1])*q;
    if(light<ends){
      for(const m of [M.fuelGas,M.lpg])amount(m)[1]*=light/ends;
    }
    amount(M.naphtha)[1]=Math.max(0,light-ends);
  }else if(f&&t.id.startsWith('vac')&&f[4]+f[5]>0){
    amount(M.vgo)[1]=f[4]/(f[4]+f[5]);
    amount(M.vacuumResidue)[1]=f[5]/(f[4]+f[5]);
  }
  for(const [m] of outputs){
    const name=keys[m],base=passport(m);
    let q={...base,...componentAssays[name],...(mix||{})};
    // The generic passport contains an estimated six-cut profile. Preserve
    // its shape, but reconcile the cuts with the actual component or blend.
    if((mix||componentAssays[name])&&base.tbpFractions){
      if(base.tbpSulfurWtPct&&q.sulfurWtPct!==base.sulfurWtPct)
        q.tbpSulfurWtPct=base.tbpSulfurWtPct.map(s=>base.sulfurWtPct?s*q.sulfurWtPct/base.sulfurWtPct:q.sulfurWtPct);
      if(base.tbpDensityKgM3&&q.densityKgM3!==base.densityKgM3)
        q.tbpDensityKgM3=base.tbpDensityKgM3.map(d=>d*q.densityKgM3/base.densityKgM3);
    }
    if(t.id.startsWith('wash')&&m===M.desalted)q=rekeyAssay(incoming,m);
    if(t.id.startsWith('atm')||t.id.startsWith('vac')){
      const cuts=m===M.atmosphericResidue?[4,5]:m===M.naphtha?[0,1]:m===M.kerosene?[2]:
        m===M.distillate?[3]:m===M.vgo?[4]:m===M.vacuumResidue?[5]:null;
      const weight=cuts?.reduce((s,i)=>s+(f?.[i]??0),0);
      if(weight){
        const contributions=f.map((v,i)=>cuts.includes(i)?v/weight:0);
        q.tbpFractions=contributions;
        const sulfur=incoming.tbpSulfurWtPct;
        if(sulfur){
          q.tbpSulfurWtPct=sulfur;
          q.sulfurWtPct=contributions.reduce((s,v,i)=>s+v*sulfur[i],0);
        }
      }
    }
    if(t.deliveryC?.[m]!=null)q={...q,temperatureC:t.deliveryC[m]};
    outputQuality[m]=q;
  }
  return {...recipe,outputs,outputQuality,energy:duties(t)};
}

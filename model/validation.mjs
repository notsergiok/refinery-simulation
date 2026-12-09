import { processes } from './catalog.mjs';
import { makeStream, transform } from './quality.mjs';
import { energyBalance } from './energy.mjs';

function referenceCharge(p) {
  return Object.fromEntries(Object.entries(p.inputs).map(([m,k])=>[m,makeStream(m,k*p.nominalTph)]));
}
function checkRun(p, feeds, mode, check) {
  const x = transform(p,feeds,mode);
  const energy = energyBalance(p,x.consumed,x.outputs,mode);
  const mass = Math.abs(x.massInTph - x.massOutTph), sulfur = Math.abs(x.sulfurInTph - x.sulfurOutTph);
  if (!Number.isFinite(mass+sulfur+energy.residualMW) || mass>1e-7 || sulfur>1e-7 || Math.abs(energy.residualMW)>1e-7) {
    throw new Error('Незамкнутый баланс ' + p.id + ' ' + JSON.stringify({mass,sulfur,energy:energy.residualMW}));
  }
  for(const s of Object.values(x.outputs)) {
    if (!Number.isFinite(s.tph+s.temperatureC+s.pressureBar+s.sulfurWtPct+s.densityKgM3)
        || s.tph<0 || s.sulfurWtPct<0 || s.sulfurWtPct>100 || s.densityKgM3<=0 || s.pressureBar<=0) {
      throw new Error('Некорректный выход ' + p.id + ' ' + s.material);
    }
  }
  check.maxMassResidualTph=Math.max(check.maxMassResidualTph,mass);
  check.maxSulfurResidualTph=Math.max(check.maxSulfurResidualTph,sulfur);
  check.maxEnergyResidualMW=Math.max(check.maxEnergyResidualMW,Math.abs(energy.residualMW));
  return x.outputs;
}
export function numericCoverage() {
  const stats={modeRuns:0,portRuns:0,maxMassResidualTph:0,maxSulfurResidualTph:0,maxEnergyResidualMW:0};
  const reference=new Map();
  for(const p of Object.values(processes)) {
    for(const [name,mode] of Object.entries(p.modes)) {
      const out=checkRun(p,referenceCharge(p),mode,stats);
      if(name==='normal') reference.set(p.id,out);
      stats.modeRuns++;
    }
  }
  // Exercise every declared directed grade link with real producer quality.
  // All other receiver inputs are independently supplied at reference quality.
  for(const [source, outputs] of reference) {
    for(const receiver of Object.values(processes)) {
      for(const m of Object.keys(receiver.inputs)) {
        const sample=outputs[m];
        if(!sample)continue;
        if(!sample.tph) {
          (stats.dryPorts ??= []).push({source,receiver:receiver.id,material:m});
          continue;
        }
        const feeds=referenceCharge(receiver);
        const throughput=Math.min(receiver.nominalTph,sample.tph/receiver.inputs[m]);
        for(const [key,base] of Object.entries(feeds)) {
          feeds[key]=makeStream(key,throughput*receiver.inputs[key],key===m?sample:base);
        }
        try {checkRun(receiver,feeds,receiver.modes.normal,stats);}
        catch(error) {throw new Error([source,m,receiver.id,error.message].join(' → '),{cause:error});}
        stats.portRuns++;
      }
    }
  }
  return stats;
}

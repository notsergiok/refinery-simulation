// Re-evaluate converted cold sites without changing the original workbooks
// or imposing the reported product tonnage as a sales order.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setSourceQuality} from '../engine.mjs';
import {M} from '../scenario-data.mjs';
import {currentPortDuties} from '../process-routing.mjs';
import {makeStream,densityProfile} from '../model/quality.mjs';
import {crudeAssays} from '../model/assays.mjs';
import {poolGoals} from './refine-pool.mjs';
import {freshC4Rates} from './upgrade-c4.mjs';
import {refitPool} from './calibrate-gasoline.mjs';
import {recoverHydrogen,preferCokerFuel} from './recover-hydrogen.mjs';
import {startupPurchases} from '../startup-feed.mjs';
import {auditConnections} from './repair-connections.mjs';
import {applySchemeLayout} from '../scheme-optimizer.mjs';
import {layoutCandidates} from '../auto-layout.mjs';

// Preserve the shape of the actual distillation curve. Adjust volume and
// sulphur on their correct bases instead of stretching a whole-oil density
// and sulphur content over an unusually light set of fractions.
export function reweightAssay(fractions,reference=makeStream('crude',1)){
  const densities=densityProfile(reference),sulfur=reference.tbpSulfurWtPct;
  if(!densities||!sulfur||!Array.isArray(fractions)||fractions.length!==6||
    !fractions.every(v=>Number.isFinite(v)&&v>=0)||Math.abs(fractions.reduce((a,b)=>a+b,0)-1)>1e-6)
    throw Error('Для сценария нужен полный паспорт и шесть выходов');
  const average=fn=>fractions.reduce((s,q,i)=>s+q*fn(i),0);
  return {densityKgM3:1/average(i=>1/densities[i]),sulfurWtPct:average(i=>sulfur[i]),
    tbpFractions:fractions.slice(),tbpDensityKgM3:densities.slice(),tbpSulfurWtPct:sulfur.slice()};
}

// A dedicated air branch may have been sized when only the first feed
// was connected. More gas oil can enter later from secondary processing.
// This is an optional design variant, never a change to an operating site.
export function sizeRegeneratorAir(world){
  if(world.time)throw Error('Нужна холодная схема для проверки воздухоснабжения');
  const {inlets,outlets}=currentPortDuties(world,null,{includeInventory:false});
  const sources=new Map(outlets.filter(p=>p.material===M.air&&p.node.type==='import:air').map(p=>[p.node.id,p]));
  const changes=[];
  for(const p of inlets){
    if(p.material!==M.air||p.node.type!=='card:4.01')continue;
    const lines=world.edges.filter(e=>!e.groupId&&!e.schematic&&e.to===p.node.id&&e.materials.includes(M.air));
    if(lines.length!==1)continue;
    const [e]=lines,src=sources.get(e.from);
    if(!src||e.materials.length!==1||e.compartmentLimits||e.cells.some(c=>c.some(Boolean)))continue;
    // The former supply dispatch follows the old plan. Its nameplate
    // bounds the branch. The new plan still constrains total source flow.
    const rate=Math.min(src.node.nominalRate,p.capacity);
    if(!(rate>e.throughput+1e-10))continue;
    changes.push({id:e.id,previousTph:e.throughput*3600,capacityTph:rate*3600});
    e.throughput=rate;
    e.cellCapacity=rate*e.transit/e.cells.length;
  }
  return changes;
}

function recordExpansions(expanded,changes){
  for(const change of changes){
    const prior=expanded.find(e=>e.id===change.id);
    if(prior)prior.capacityTph=change.capacityTph;
    else expanded.push(change);
  }
}

export function updateUtilities(data,recipe,imports,overrides={}){
  const {record:{world:w},simulation:s}=data;
  if(w.calibrationVersion!==3||w.time)throw Error('Нужна исходная холодная схема третьей версии');
  const previous=freshC4Rates(w);
  const review={...recipe.review,...overrides};
  const supply=w.nodes.find(n=>n.process==='source'&&n.outputs.includes(M.crude));
  const notes=[];
  const air=review.fccAir?sizeRegeneratorAir(w):[];
  recordExpansions(s.repair.expanded,air);
  if(review.condensate){
    const analogy=review.condensate==='analog';
    const q=reweightAssay(supply.sourceQuality.tbpFractions,analogy?crudeAssays.gorgonCondensate:undefined);
    setSourceQuality(w,supply.id,q);
    supply.assayName=analogy?'Сценарий · свойства погонов Gorgon Condensate':'Сценарий · конденсат по выходам фракций';
    notes.push('Паспорта конденсата нет. Сохранены выходы фракций. Плотность и содержание серы пересчитаны из свойств отдельных погонов '+(analogy?'Gorgon Condensate.':'базового паспорта Urals. Это оценка чувствительности к составу сырья.'));
  }
  const psa=recoverHydrogen(data,review.psa);
  if(psa){
    notes.push(...psa.notes);
    s.repair.added.push(...psa.added);
    recordExpansions(s.repair.expanded,psa.resized);
    s.repair.newGroups=[psa.groupId];
    s.repair.after=auditConnections(w);
    applySchemeLayout(w,layoutCandidates(w)[1]);
  }
  w.calibrationVersion=air.length?5:4;
  if(psa||review.condensate||air.length){
    const goals=poolGoals(data,recipe.components,imports,review);
    const duties=s.repair.loads.slice();
    for(const id of s.repair.changed)if(!duties.some(r=>r.id===id)){
      const g=w.groups.find(g=>g.id===id);
      if(g.sizing)duties.push({id,kt:g.sizing.capacityTph*8.64});
    }
    refitPool(data,{...recipe,review},goals,previous,duties);
    if(preferCokerFuel(w))notes.push('В печах УПВ в первую очередь используется доступный газ коксования. Это позволяет начать выработку водорода до поступления хвостового газа КЦА.');
    // Ignore only purchases below one kilogram per year.
    for(const n of w.nodes)if(n.process==='source'&&n.outputs[0]===M.hydrogen&&n.setting*n.nominalRate*8640*3600<.001)n.setting=0;
  }
  if(air.length)notes.push('В сценарии увеличена пропускная способность подачи воздуха к регенератору каталитического крекинга в пределах мощности входа. Проверить характеристики воздуходувок и фактическую загрузку по данным площадки.');
  s.repair.notes.push(...notes);
  s.utilities={psa:psa?.groupId??null,notes};
  return data;
}

if(import.meta.main){
  const [source,study,...ids]=process.argv.slice(2);
  const json=(...path)=>JSON.parse(readFileSync(join(...path)));
  const recipes=json(study,'recipes/internal.json'),imports=json(study,'evidence/imports.json'),options=json(study,'options.json');
  for(const id of ids.length?ids:Object.keys(recipes)){
    if(!/^[-A-Za-z0-9]+$/.test(id))throw Error('Код площадки');
    try{
      const d=updateUtilities(json(source,'final',id+'.json'),recipes[id],imports[id],options[id]);
      const {record:{world:w},simulation:s}=d;
      writeFileSync(join(study,'final',id+'.json'),JSON.stringify(d),{mode:0o600});
      console.log(id,Math.round(s.primary),s.converged,s.utilities.psa,
        'external',w.nodes.filter(n=>n.process==='source'&&n.outputs[0]===M.hydrogen).map(n=>n.setting*n.nominalRate*31104),
        'seed',startupPurchases(w).map(p=>[p.material,p.tonnes]));
    }catch(e){console.error(id,e.stack);process.exitCode=1;}
  }
}

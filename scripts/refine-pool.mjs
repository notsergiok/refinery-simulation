// Update an existing cold design without re-adding its import terminals,
// imposing product sales, or replacing the owner's saved projects.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {M} from '../scenario-data.mjs';
import {clearProductionTargets} from '../production-controls.mjs';
import {componentMasses,refitPool} from './calibrate-gasoline.mjs';
import {upgradeC4,freshC4Rates} from './upgrade-c4.mjs';
import {applySchemeLayout} from '../scheme-optimizer.mjs';
import {layoutCandidates} from '../auto-layout.mjs';

export function refinePool(data,recipe,imports){
  const {record:{world:w},simulation:s,mapping}=data;
  if(w.time||w.calibrationVersion!==1)throw Error('Нужен исходный проект после первого этапа калибровки.');
  w.calibrationVersion=2;
  const notes=s.calibrationNotes??=[];
  const edges=w.edges.length;
  const {components,review={}}=recipe;
  upgradeC4(w,mapping,notes,review);
  if(edges!==w.edges.length)applySchemeLayout(w,layoutCandidates(w)[1]);
  if(edges===w.edges.length&&!w.groups.some(g=>['card:2.02','card:4.01','card:4.02','card:4.03'].includes(g.type)))return data;
  const startupRates=freshC4Rates(w);
  const goals=poolGoals(data,components,imports,review);
  return refitPool(data,recipe,goals,startupRates);
}

// Keep the same blend meter targets in successive studies.
export function poolGoals({record:{world:w},simulation:s,mapping},components,imports,review){
  const {local,external}=componentMasses(components,imports);
  if(Number.isFinite(review.etherLimitKt)&&local.has(M.mtbe))
    local.set(M.mtbe,Math.min(local.get(M.mtbe),review.etherLimitKt));
  if(!components.length){
    // No metered demand in a capacity scenario. Feasible component use
    // is rewarded up to the physical capacity of existing blending units.
    const design=mapping.units.filter(g=>g.type==='blend').reduce((t,g)=>t+g.capacityKty,0);
    for(const key of ['isomerate','reformate','sweetFccNaphtha','fccNaphtha','alkylate','mtbe','oligomerGasoline'])local.set(M[key],design);
  }
  clearProductionTargets(w);
  for(const n of w.nodes){
    if(n.type==='blend'&&n.key==='mixer'&&!w.nodes.some(b=>b.groupId===n.groupId&&b.key==='ref'&&b.poolFeeds?.includes(M.sweetFccNaphtha)&&!b.poolFeeds.includes(M.reformate)))delete n.blendRatio;
    if(n.process!=='source')continue;
    const m=n.outputs[0],limit=m===M.crude?s.targetCrude:external.get(m);
    n.setting=limit==null?1:Math.min(1,limit/(8.64*n.nominalRate*3600));
  }
  const goals=[local,external].flatMap((list,i)=>[...list].map(([material,kt])=>({material,external:i===1,tonnes:kt*1000})));
  return goals;
}
if(import.meta.main){
  const [source,study,...ids]=process.argv.slice(2);
  const json=(...path)=>JSON.parse(readFileSync(join(...path)));
  const recipes=json(study,'recipes/internal.json'),imports=json(study,'evidence/imports.json');
  for(const id of ids.length?ids:Object.keys(recipes)){
    if(!/^[-A-Za-z0-9]+$/.test(id))throw Error('Код площадки');
    try{
      const result=refinePool(json(source,'final',id+'.json'),recipes[id],imports[id]);
      writeFileSync(join(study,'final',id+'.json'),JSON.stringify(result),{mode:0o600});
      console.log(id,result.simulation.primary,result.simulation.converged);
    }catch(e){console.error(id,e.stack);process.exitCode=1;}
  }
}

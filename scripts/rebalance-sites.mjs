// Recalibrate the private offline study on empty copies. Input evidence,
// market assumptions, old and new design snapshots remain outside git.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {poolGoals} from './refine-pool.mjs';
import {refitPool} from './calibrate-gasoline.mjs';
import {freshC4Rates} from './upgrade-c4.mjs';
import {sizeFeedBranches} from './branch-capacity.mjs';
import {useLpgOnly} from './lpg-only.mjs';
import {auditConnections,repairConnections} from './repair-connections.mjs';
import {applySchemeLayout} from '../scheme-optimizer.mjs';
import {layoutCandidates} from '../auto-layout.mjs';

export function rebalance(data,recipe,imports,loads=[],overrides={}){
  const {record:{world:w},simulation:s,mapping}=data;
  if(w.time||w.calibrationVersion!==2)throw Error('Нужен проект второго этапа до пуска.');
  const previous=freshC4Rates(w);
  const before=auditConnections(w);
  const review={...recipe.review,...overrides};
  const notes=[...review.remarks??[]];
  const changed=useLpgOnly(w,mapping,notes,{groups:s.groups,lpgOnly:review.lpgOnly});
  const {added,after}=repairConnections(w,review.connections);
  const expanded=sizeFeedBranches(w);
  if(added.length||changed.length)applySchemeLayout(w,layoutCandidates(w)[1]);
  const goals=poolGoals(data,recipe.components,imports,review);
  // An optional LPG split is limited by actual local supply. Preserve the
  // distinction between a scenario aim and a metered production target.
  const duties=loads.slice();
  for(const id of changed)if(!loads.some(r=>r.id===id)){
    const g=w.groups.find(g=>g.id===id);
    if(g.sizing) duties.push({id,kt:g.sizing.capacityTph*8.64});
  }
  w.calibrationVersion=3;
  const prior=s.groups.map(({id,throughputT})=>({id,throughputT}));
  refitPool(data,{...recipe,review},goals,previous,duties);
  s.repair={before,after,added,expanded,changed,prior,loads,notes};
  s.note+=' Повторно проверены подвод сырья, отвод и пропускная способность линий. После подбора компонентов учитываются доступные задания загрузки. Для варианта ГФУ на СУГ проверяется разделение доступной фракции. Доход от реализации избытка водорода исключён из цели подбора без подтверждённого спроса. Физический сбыт сохранён.';
  return data;
}

if(import.meta.main){
  const [source,study,...ids]=process.argv.slice(2);
  const json=(...path)=>JSON.parse(readFileSync(join(...path)));
  const recipes=json(study,'recipes/internal.json'),imports=json(study,'evidence/imports.json');
  const loads=json(study,'loads.json'),settings=existsSync(join(study,'options.json'))?json(study,'options.json'):{};
  for(const id of ids.length?ids:Object.keys(recipes)){
    if(!/^[-A-Za-z0-9]+$/.test(id))throw Error('Код площадки');
    try{
      const d=rebalance(json(source,'final',id+'.json'),recipes[id],imports[id],loads[id],settings[id]);
      writeFileSync(join(study,'final',id+'.json'),JSON.stringify(d),{mode:0o600});
      const s=d.simulation;
      console.log(id,Math.round(s.primary),s.converged,'added',s.repair.added.length,'expanded',s.repair.expanded.length,
        'idle',s.repair.prior.filter(g=>g.throughputT<.001).length,s.groups.filter(g=>g.throughputT<.001).length);
    }catch(e){console.error(id,e.stack);process.exitCode=1;}
  }
}

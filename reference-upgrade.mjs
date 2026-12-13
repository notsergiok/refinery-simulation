// v1 and v2 share the price catalogue but the apparatus IDs, streams and
// design loads can differ. Reapply compatible planning inputs as a draft.
// Never replay old actuator positions, optimizer undo data or archived flows.
import {setProjectPrices} from './project-prices.mjs';
import {programOptions} from './production-options.mjs';
import {investmentSettings} from './investment.mjs';

function uniqueUnits(groups){
  const byType=new Map();
  for(const g of groups)byType.set(g.type,byType.has(g.type)?null:g.id);
  return byType;
}

export function copyReferenceSettings(world,previous){
  if(!previous?.reference||previous.reference.version!==1||world.reference?.version!==2||
      previous.reference.mode!==world.reference.mode)return;
  if(previous.prices)setProjectPrices(world,previous.prices);
  if(previous.investment)world.investment=investmentSettings(previous.investment);
  const form=previous.programSettings;
  if(!form)return;
  const old=uniqueUnits(previous.groups),current=uniqueUnits(world.groups);
  const next={...form,loads:{},modes:{}};
  for(const [type,id] of current){
    const from=old.get(type);
    if(!id||!from)continue;
    for(const key of ['loads','modes'])if(form[key]?.[from]!=null)next[key][id]=form[key][from];
  }
  for(const [key,proc,dir] of [['sales','sale','inputs'],['purchases','source','outputs']]){
    const available=new Set(world.nodes.filter(n=>n.process===proc).flatMap(n=>n[dir]));
    next[key]=Object.fromEntries(Object.entries(form[key]??{}).filter(([id])=>available.has(+id)));
  }
  world.programSettings=programOptions(world,next);
}

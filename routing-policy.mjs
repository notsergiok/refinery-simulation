// The reference cases constrain automatic construction and routing only.
// Manual topology edits remain under the designer's control.
import {M} from './scenario-data.mjs';

const energyFeeds=new Set([M.methane,M.fuelGas,M.steam,M.hpSteam,M.hydrogen,M.lpg,M.richGas,
  M.syngas,M.propane,M.nButane,M.iButane,M.offGas,M.coal]);

export function permitsSupply(world,material){
  return world.reference?.mode!=='island'||!energyFeeds.has(material);
}

export function permitsSale(world,material){
  const mode=world.reference?.mode;
  return material!==M.hydrogen||(mode!=='island'&&mode!=='grid');
}

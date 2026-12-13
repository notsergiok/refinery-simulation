// One boundary around all blending units. Meter the material received on
// each outside line before regrading, not the preblend going to an ether skid.
import {M,MATERIALS} from './scenario-data.mjs';

const keys=new Map(Object.entries(M).map(([k,m])=>[m,k]));
const mixers=new Set(['blend','etherDosing','card:1.06']);
export const gasolineGate='site-gate-gasoline';

// Include fresh components sent directly from a terminal to the final pool.
// Base gasoline entering the same pool already crossed the mixer boundary.
export function gasolineFeeds(world,report){
  const groups=new Map(world.groups.map(g=>[g.id,g.type]));
  return (report?.streams??[]).filter(line=>{
    if(line.direction!=='incoming'||!(line.tonnes>0)||line.fromGroupId===line.toGroupId)return false;
    if(line.toGroupId===gasolineGate)return line.material!==M.gasoline;
    return mixers.has(groups.get(line.toGroupId))&&!mixers.has(groups.get(line.fromGroupId));
  });
}
export function gasolineReceipts(world,report){
  const groups=new Map(world.groups.map(g=>[g.id,g.type]));
  const lots=[],excluded=[];
  for(const line of gasolineFeeds(world,report)){
    const material=keys.get(line.material),quality=line.quality;
    const external=groups.get(line.fromGroupId)?.startsWith('import:')??false;
    const lot={lotId:line.edgeId,material,available:line.tonnes,label:MATERIALS[line.material],external,
      tank:line.fromGroupLabel??line.fromLabel,quality};
    const screened=quality?.densityKgM3>0&&Number.isFinite(quality.ron)&&
      (Number.isFinite(quality.sulfurWtPct)||Number.isFinite(quality.sulfurMgKg));
    (screened?lots:excluded).push(lot);
  }
  return {lots,excluded};
}

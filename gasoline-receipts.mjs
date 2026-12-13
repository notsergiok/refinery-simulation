// One boundary around all blending units. Meter the material received on
// each outside line before regrading, not the preblend going to an ether skid.
import {M,MATERIALS} from './scenario-data.mjs';

const keys=new Map(Object.entries(M).map(([k,m])=>[m,k]));
const mixers=new Set(['blend','etherDosing','card:1.06']);
export function gasolineReceipts(world,report){
  const groups=new Map(world.groups.map(g=>[g.id,g.type]));
  const lots=[],excluded=[];
  for(const line of report?.streams??[]){
    if(line.direction!=='incoming'||!(line.tonnes>0)||line.fromGroupId===line.toGroupId||
      !mixers.has(groups.get(line.toGroupId))||mixers.has(groups.get(line.fromGroupId)))continue;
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

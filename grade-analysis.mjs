// Additional assays for named grades. Use flat extensive sums throughout
// so calendar rollups and partial sale reversals have the same semantics.
// Reports show observations, not a new blend made from annual averages.
import {referenceGrade} from './reference-products.mjs';
const common=new Set(['sulfurMgKg','densityKgM3','ron','cetane','olefinsVolPct']);
const byVolume=key=>key.endsWith('VolPct')||key==='mon';
const credit=(s,k,n)=>{s[k]=(s[k]??0)+n;};
export function recordGradeAnalysis(sample,q,mass,volume){
  const grade=referenceGrade(q.productGrade);
  if(!grade)return;
  credit(sample,'namedT',mass);
  credit(sample,'grade:'+grade.id,mass);
  for(const k in grade.rules)if(!common.has(k)&&Number.isFinite(q[k])){
    credit(sample,k+'Sum',q[k]*(byVolume(k)?volume:mass));
    credit(sample,k+'Mass',mass);
  }
}
export function gradeAnalysis(s,tonnes,volume){
  if(!s?.namedT||!(tonnes>0&&volume>0))return;
  const coverage=tonnes*(1-1e-9);
  for(const tag in s)if(tag.startsWith('grade:')&&s[tag]>=coverage){
    const grade=referenceGrade(tag.slice(6));
    if(!grade)continue;
    const q={productGrade:grade.id};
    for(const k in grade.rules)if(!common.has(k)&&s[k+'Mass']>=coverage)
      q[k]=s[k+'Sum']/(byVolume(k)?volume:tonnes);
    return q;
  }
}

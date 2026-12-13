// Closed intervals store one row per grade, source and duty. Never re-solve
// the LP against the average quality of a week, month or year.
import {assayBasis,addAssay,readAssay} from './game-history-assay.mjs';

function mergeQuantities(dst,src){
  for(const [k,v] of Object.entries(src))if(Number.isFinite(v))dst[k]=(dst[k]??0)+v;
}
function average(a,b,x,y){
  return Number.isFinite(a)&&Number.isFinite(b)?(a*x+b*y)/(x+y):null;
}
function mixedQuality(a,b,x,y){
  const result=readAssay(addAssay(addAssay(null,assayBasis(a),x),assayBasis(b),y));
  // Do not turn partial assay coverage into a fully measured product.
  for(const key of ['ron','cetane','olefinsVolPct','densityKgM3','sulfurWtPct','sulfurMgKg']){
    if(!Number.isFinite(a?.[key])||!Number.isFinite(b?.[key]))result[key]=null;
  }
  if(a?.density20KgM3 && b?.density20KgM3)result.density20KgM3=(x+y)/(x/a.density20KgM3+y/b.density20KgM3);
  return result;
}
function mergeRows(rows,sources){
  for(const row of sources){
    const current=rows.find(r=>r.id===row.id && r.material===row.material && r.kind===row.kind);
    if(!current){
      const copy={...row};
      if(row.inputs){copy.inputs=[];mergeRows(copy.inputs,row.inputs);}
      rows.push(copy);
      continue;
    }
    if(row.kind){mergeQuantities(current,row);continue;}
    const x=current.tonnes,y=row.tonnes;
    current.quality=mixedQuality(current.quality,row.quality,x,y);
    if(row.quote)current.quote={...current.quote,quality:current.quality,
      pricePerTonne:average(current.quote.pricePerTonne,row.quote.pricePerTonne,x,y)};
    if(row.unitPrice!=null)current.unitPrice=average(current.unitPrice,row.unitPrice,x,y);
    for(const k of ['tonnes','deltaRubles','energyKWh','costRubles'])if(row[k]!=null)current[k]+=row[k];
    if(row.inputs)mergeRows(current.inputs,row.inputs);
  }
}
export function mergeGate(dst,src){
  dst??={pools:[],poolsEnabled:false,utilities:null};
  mergeQuantities(dst,src);
  dst.poolsEnabled||=src.poolsEnabled;
  mergeRows(dst.pools,src.pools);
  if(src.utilities){
    const from=src.utilities,to=dst.utilities??={mode:from.mode,totals:{}};
    if(to.mode!==from.mode)to.mode='mixed';
    mergeQuantities(to.totals,from.totals);
    for(const key of ['withdrawals','inputs','outputs','replacements','purchases','consumers'])
      mergeRows(to[key]??=[],from[key]);
  }
  return dst;
}

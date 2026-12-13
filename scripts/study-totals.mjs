// Offline reconciliation of independent annual runs. No UI or login dependencies.
const known=Number.isFinite;
const sumBy=(rows,f)=>rows.reduce((s,r)=>s+f(r),0);
const pools=['gasoline','diesel','kerosene','fuelOil'];

// A group profile has one product total, even when several sites share it.
// Use the frozen group run so hiding a site cannot change its siblings' error.
export function gasolineStudy(items){
  const periods=new Map();
  for(const {summary:s,id,label} of items){
    const r=s.gasoline;
    if(!r)continue;
    const period=r.year+'|'+!!r.scenario,code=s.group??s.site;
    if(!periods.has(period))periods.set(period,{year:r.year,scenario:!!r.scenario,groups:new Map()});
    const {groups}=periods.get(period);
    if(!groups.has(code))groups.set(code,{code,sites:[],target:r.target,
      before:r.grouped?r.groupBefore:r.before,after:r.grouped?r.groupAfter:r.after,
      road:r.grouped?r.groupRoad:r.road,roadBefore:r.grouped?r.groupRoadBefore:r.roadBefore});
    groups.get(code).sites.push({site:s.site,id,label});
  }
  const result=[];
  for(const {year,scenario,groups} of periods.values()){
    const rows=[...groups.values()];
    const comparable=rows.filter(r=>[r.target,r.before,r.after].every(known));
    const sum=fn=>comparable.length?comparable.reduce((total,row)=>total+fn(row),0):null;
    const target=sum(r=>r.target);
    const errors=key=>target>0?sum(r=>Math.abs(r[key]-r.target))/target*100:null;
    const roadSum=key=>comparable.every(r=>known(r[key]))?sum(r=>r[key]):null;
    result.push({year,scenario,rows,count:comparable.length,target,
      roadBefore:roadSum('roadBefore'),road:roadSum('road'),
      before:sum(r=>r.before),after:sum(r=>r.after),wapeBefore:errors('before'),wapeAfter:errors('after')});
  }
  return result.sort((a,b)=>a.year-b.year);
}

// Document grades are published at group level. Simulated sales and pools
// stay within a site, including groups with more than one refinery.
export function fuelStudy(items){
  const periods=new Map();
  for(const item of items){
    const {gasoline:r,fuels:f,group,site}=item.summary;
    if(!r||!f)continue;
    const key=r.year+'|'+!!r.scenario;
    if(!periods.has(key))periods.set(key,{year:r.year,scenario:!!r.scenario,groups:new Map(),sites:[]});
    const p=periods.get(key);
    if(!p.groups.has(group??site))p.groups.set(group??site,f.grades);
    p.sites.push(item);
  }
  return [...periods.values()].map(({year,scenario,groups,sites})=>({
    year,scenario,sites,grades:[...groups.values()].flat()
  })).sort((a,b)=>a.year-b.year);
}

// Combine only comparable annual boundaries. A single source profile may
// cover multiple sites. The run meters themselves belong to each site.
export function utilityGroups(items){
  const unique=new Map();
  for(const {summary:{utility:u}} of items){
    if(u?.comparable)unique.set(u.group,u.aggregate);
  }
  const all=[...unique.values()];
  const stats=rows=>{
    const sum=k=>sumBy(rows,x=>x[k]);
    const crude=sum('crude'),fuel=sum('fuel'),loss=sum('loss');
    return [rows.length,crude,fuel,loss,crude?(fuel+loss)/crude*100:null];
  };
  return [all,all.filter(x=>x.gas>0),all.filter(x=>x.gas===0),all.filter(x=>!known(x.gas))].map(stats);
}

// One dispatch per run, including sites which share an annual profile.
// Weight the model by its own crude receipts, separately from source totals.
export function dispatchTotals(items){
  const sites=items.filter(x=>x.summary.utility?.dispatch);
  const total=f=>sumBy(sites,x=>f(x.summary.utility.dispatch));
  const crudeT=sumBy(sites,x=>x.summary.operation.actual.crude)*1000;
  const ownFuelT=total(d=>d.ownFuelT),externalFuelT=total(d=>d.externalFuelT),lossT=total(d=>d.lossT);
  const pct=t=>crudeT>0?100*(t+lossT)/crudeT:null;
  return {ownFuelT,externalFuelT,lossT,ownPct:pct(ownFuelT),grossPct:pct(ownFuelT+externalFuelT),
    divertedT:total(d=>d.divertedT),poolGainRubles:total(d=>d.poolGainRubles),
    poolT:Object.fromEntries(pools.map(k=>[k,total(d=>d.poolT[k])]))};
}

// The source may aggregate several sites. Compare the two ratios on the
// same cohort, weighting each side by its own throughput after exclusions.
export function dispatchComparison(rows){
  const comparable=rows.filter(x=>x.summary.utility?.dispatch&&x.summary.utility.comparable);
  if(!comparable.length)return null;
  const [groups,,,,sourcePct]=utilityGroups(comparable)[0];
  const {ownPct,grossPct}=dispatchTotals(comparable);
  return {groups,sites:comparable.length,sourcePct,ownPct,grossPct};
}

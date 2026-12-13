// Calendar months, counted from the start of the feasibility study. The 9/52/39 EPC split follows Siddiqui (2020).
// Preliminary studies (1%) and long-lead share of procurement (40%) are assumptions.
// NETL Table 3-1 supplies annual profiles before escalation (docs/investment.md).
const epc=.99,longLead=.4;
export const projectStages=[
  {key:'feasibility',name:'ТЭО',title:'Технико-экономическое обоснование',months:12,share:.01},
  {key:'design',name:'ПД/РД',title:'Проектная и рабочая документация',months:12,share:epc*.09},
  {key:'construction',name:'Строительство',title:'Обычные закупки, строительно-монтажные и пусковые работы',months:36,share:epc*(.39+.52*(1-longLead))},
  {key:'delivery',name:'ОДЦИ',title:'Поставка оборудования длительного цикла изготовления',months:18,share:epc*.52*longLead}
];

const annualProfiles=[
  [1],
  [.5,.5],
  [.1,.6,.3],
  [.157,.372,.355,.116],
  [.1,.3,.25,.2,.15]
];
// Monotone cubic interpolation of cumulative spending. At an internal knot,
// the harmonic mean joins neighbouring slopes without negative monthly draws.
function cumulative(shares,t){
  if(t<=0)return 0;
  if(t>=1)return 1;
  const position=t*shares.length;
  const i=Math.floor(position),u=position-i;
  const slope=(a,b)=>a&&b?2*a*b/(a+b):0;
  const left=slope(shares[i-1],shares[i]),right=slope(shares[i],shares[i+1]);
  return shares.slice(0,i).reduce((x,y)=>x+y,0)+
    u*u*(3-2*u)*shares[i]+u*(1-u)*((1-u)*left-u*right);
}
function progress(stage,k){
  const t=k/stage.months;
  if(stage.key!=='construction')return cumulative(annualProfiles[0],t);
  // Blend normalised profiles between whole-year durations. Extend the nearest
  // profile in time outside the 1–5 year range reported by NETL.
  const index=Math.max(0,Math.min(4,stage.months/12-1));
  const first=Math.floor(index),mix=index-first;
  const a=cumulative(annualProfiles[first],t);
  return mix?a+mix*(cumulative(annualProfiles[first+1],t)-a):a;
}
export function investmentPhasing(settings){
  const {feasibility,design,construction,delivery}=settings;
  const starts={feasibility:0,design:feasibility,construction:feasibility+design,delivery:feasibility+design};
  const duration=feasibility+design+Math.max(construction,delivery);
  const stages=projectStages.map(stage=>({...stage,start:starts[stage.key],months:settings[stage.key]}));
  // A zero duration folds that work into the main construction contract.
  const work=stages.find(s=>s.key==='construction');
  for(const stage of stages)if(!stage.months){
    work.share+=stage.share;
    stage.share=0;
  }
  const months=Array.from({length:duration},()=>({feasibility:0,design:0,construction:0,delivery:0,total:0}));
  for(const stage of stages){
    let previous=0;
    for(let i=0;i<stage.months;i++){
      const m=months[stage.start+i];
      const next=progress(stage,i+1);
      m[stage.key]=stage.share*(next-previous);
      m.total+=m[stage.key];
      previous=next;
    }
  }
  return {duration,stages,months};
}

// A balanced reference campaign uses a common set of named ports, even
// when a secondary component becomes the largest feed in one month.
import {M} from './scenario-data.mjs';
import {isNodeOnline} from './engine.mjs';
import {dieselPlan} from './diesel-season.mjs';
import {refineryPlan} from './reference-design.mjs';
import {referenceGrade} from './reference-products.mjs';

const names=Object.keys(M);
const toRate=kt=>kt*1000/(8640*3600);
const gradeNames=['summer','winter','arctic'];
const affected=new Set(['winter','blend-summer','blend-winter','blend-arctic','smr','demin','utilities']);
const key=n=>n.type.slice(6);

export function needsSeasonalReserve(world){
  return ['grid','island'].includes(world.reference?.mode)&&world.studyBasis==='continuous'&&
    !world.reference.seasonalCapacity&&world.groups.some(g=>g.type==='train:winter');
}

// Peak design envelope, in kt per 360 operating days at the *instantaneous*
// flow. Each pair gives the first inlet and the total primary product. The
// three grades share a finite feed pool and cannot attain all peaks at once.
// No upstream crude capacity, operator setting or existing routing is changed.
export function installSeasonalReserve(world){
  if(!needsSeasonalReserve(world))return false;
  const island=world.reference.mode==='island';
  const limit=island?5506:6990;
  const profiles={
    winter:[limit,limit*.937],
    'blend-summer':[6990,8740],
    'blend-winter':[1750,8740],
    'blend-arctic':[limit*.937,limit*1.01],
    smr:[island?164:320,island?117:128],
    utilities:[island?1700:1860,island?2200:735],
    demin:island?[2350,2200]:[785,735]
  };
  const services={
    'import:water':island?2600:1000,'import:air':island?60500:37000,'import:methane':430,
    'dispatch:co2':710,'dispatch:reactionWater':200,'dispatch:flueGas':island?64000:38500,
    'dispatch:brine':island?150:50,'dispatch:lpg':1750
  };
  const groups=new Map(world.groups.map(g=>[g.id,g])),nodes=new Map(world.nodes.map(n=>[n.id,n]));
  // Keep an ordinary terminal added to a reference site unchanged.
  const trains=new Set(world.nodes.filter(n=>n.recipe?.train&&affected.has(key(n))).map(n=>n.groupId));
  const terminals=new Set();
  for(const e of world.edges){
    const from=nodes.get(e.from),to=nodes.get(e.to);
    if(trains.has(from.groupId))terminals.add(to.groupId);
    if(trains.has(to.groupId))terminals.add(from.groupId);
  }
  const duties=new Map();
  for(const g of groups.values()){
    const p=trains.has(g.id)&&profiles[key(g)];
    if(p&&g.sizing){
      const [inlet,outlet]=p.map(v=>toRate(v)*1.08);
      duties.set(g.id,{inlet,outlet});
      const design=g.sizing;
      const cap=design.capacityTph=Math.max(design.capacityTph,inlet*3600);
      design.installedTph=cap;
      const perTrain=key(g).startsWith('blend-')?230:520;
      design.trainCount=Math.max(design.trainCount,Math.ceil(Math.max(cap,outlet*3600)/perTrain));
      for(const stage of design.equipment){
        stage.count=stage.parallel=design.trainCount;
        stage.capacityPerUnitTph=(stage.key==='out'?outlet*3600:cap)/design.trainCount;
      }
    }else if(terminals.has(g.id)){
      const grade=gradeNames.find(k=>referenceGrade(k).label===g.productLabel);
      const kt=grade?profiles['blend-'+grade][1]:services[g.type];
      if(kt)duties.set(g.id,{inlet:toRate(kt),outlet:toRate(kt)});
    }
  }
  for(const n of nodes.values()){
    const sizes=duties.get(n.groupId);
    if(!sizes)continue;
    const old=n.nominalRate;
    // Leave the baseline port demand available to the wiring assistant.
    // The seasonal increase is a limit, not a request for extra imports.
    n.baseDuty=old*(trains.has(n.groupId)?1/1.08:1);
    n.nominalRate=Math.max(old,n.key==='out'?sizes.outlet:sizes.inlet);
    if(old)n.capacity*=n.nominalRate/old;
    if(trains.has(n.groupId)){
      const g=groups.get(n.groupId);
      n.equipmentCount=g.sizing.trainCount;
      if(n.key==='unit')n.capacity=Math.max(n.capacity,sizes.outlet*125);
    }
  }
  function raise(e,q){
    if(q>e.throughput){
      e.baseDuty=e.throughput;
      e.cellCapacity*=q/e.throughput;
      e.throughput=q;
    }
  }
  for(const e of world.edges){
    const a=nodes.get(e.from),b=nodes.get(e.to);
    const ma=duties.get(a.groupId),mb=duties.get(b.groupId);
    if(e.groupId){
      if(ma)raise(e,1.2*(b.key==='out'?ma.outlet:ma.inlet));
      continue;
    }
    if(!ma&&!mb)continue;
    if(!e.materials||e.materials.length!==1)continue;
    const m=names[e.materials[0]];
    // Independent lateral feeds to the three grade mixers, SMR and CHP.
    let kt;
    if(b.type==='train:winter')kt=m==='sweetDiesel'?limit:m==='hydrogen'?limit*.007:0;
    if(b.type==='train:blend-summer')kt=m==='hydroDiesel'?1750:6990;
    if(b.type==='train:blend-winter')kt=m==='hydroDiesel'?1750:m==='sweetDiesel'?1800:limit*.937;
    if(b.type==='train:blend-arctic')kt=m==='sweetDiesel'?550:limit*.937;
    if(b.type==='train:smr')kt=({steam:735,methane:320,lpg:125,fuelGas:120})[m];
    if(b.type==='train:utilities')kt=({methane:190,deminWater:island?2200:735,richGas:65,air:services['import:air']})[m];
    if(a.type==='train:atm1'&&b.type==='train:utilities'&&(m==='fuelGas'||m==='lpg'))kt=190;
    if(a.type==='train:winter'&&(m==='fuelGas'||m==='lpg'))kt=limit*.035;
    if(b.type==='train:demin')kt=profiles.demin[0];
    if(b.type.startsWith('dispatch:')&&mb&&a.type!=='train:winter')raise(e,mb.inlet);
    if(kt)raise(e,toRate(kt));
  }
  world.reference={...world.reference,seasonalCapacity:true};
  return true;
}

function setRecipe(node,s){
  const old=node.recipe,primary=names[old.inputs[0][0]],basis=s.inputs[primary];
  if(!(basis>0))throw Error('Неверный основной поток '+s.label);
  const side=(pairs,amounts)=>pairs.map(([m])=>[m,amounts[names[m]]/basis]);
  const train={...old.train,electric:s.power*s.basis/basis,heat:s.heat*s.basis/basis};
  if(s.generator)train.generator=Object.fromEntries(Object.entries(s.generator).filter(([k])=>k!=='fuel').map(([k,v])=>[k,v/basis]));
  node.recipe={...old,inputs:side(old.inputs,s.inputs),outputs:side(old.outputs,s.outputs),
    cost:(s.shape==='mixer'?155:s.shape==='column'?490:890)*s.basis/basis,train};
}

function recipes(world){
  const plan=dieselPlan(world.dieselPlan);
  const months=new Set(plan.months);
  const crew=type=>world.nodes.filter(n=>n.type==='train:'+type);
  const online=type=>{
    const nodes=crew(type);
    return nodes.length===3&&nodes.every(n=>n.setting>0&&isNodeOnline(world,n));
  };
  const available=online('winter');
  const demand=grade=>available&&online('blend-'+grade)?plan[grade+'T']:0;
  const annualFactor=12/months.size/1000;
  const programme=cold=>{
    const p=refineryPlan(world.reference.mode,{winter:cold?demand('winter')*annualFactor:0,arctic:cold?demand('arctic')*annualFactor:0});
    return new Map(p.steps.map(s=>[s.id,s]));
  };
  return {months,cold:programme(true),warm:programme(false)};
}

const seasonalTrain=n=>n.recipe?.train&&affected.has(key(n));
export function referenceSeasons(world){
  if(!['grid','island'].includes(world.reference?.mode))return null;
  const active=world.nodes.filter(seasonalTrain);
  if(!active.length)return null;
  const monthly=Array.from({length:12},(_,i)=>({month:i+1,summerT:0,winterT:0,arcticT:0,feedT:0,hydrogenT:0}));
  const campaign=world.dieselCampaign={months:monthly};
  if(!world.dieselPlan)return null;
  if(!world.reference.seasonalCapacity){
    campaign.note='Для сезонного режима требуется резерв мощностей. Сохранена непрерывная программа.';
    return null;
  }
  const {months,cold,warm}=recipes(world);
  // Mark deliberate grade omissions separately from a unit outage. A
  // fully subscribed cold pool can leave no fuel for the summer mixer.
  campaign.summerMonths=monthly.filter(row=>(months.has(row.month)?cold:warm).has('blend-summer')).map(row=>row.month);
  const achieved=grade=>(cold.get('blend-'+grade)?.outputs.finishedDiesel??0)*months.size/12*1000;
  const shortage=['winter','arctic'].some(g=>achieved(g)<world.dieselPlan[g+'T']-.001);
  if(shortage){
    const limited=world.reference.mode==='island'&&cold.get('winter')?.inputs.sweetDiesel>5505;
    campaign.note=(limited?'Подача сухого газа на УПВ ограничена. ':'Часть заказа недоступна при выбранных мощностях и качестве компонентов. ')+
      'Проверьте загрузку секций и число месяцев кампании.';
  }
  const settings=new Map(active.map(n=>[n,n.setting]));
  return {
    cold:month=>months.has(month),
    apply(winter,solve){
      const steps=winter?cold:warm;
      try{
        for(const node of active){
          const step=steps.get(key(node));
          if(step)setRecipe(node,step);
          else node.setting=0;
        }
        return solve();
      }finally{
        // Seasonal stops must not turn into operator outages on the
        // next annual run, including when December is a summer month.
        for(const [node,setting] of settings)node.setting=setting;
      }
    }
  };
}

// One LP for the year. Average material *amounts*, not blend fractions.
// The same weighting carries generator duty, hydrogen and utilities into
// the initial programme. Commissioning still meters each season separately.
export function annualReferenceProgramme(world){
  if(!world.reference?.seasonalCapacity||!world.dieselPlan)return world;
  const {months,cold,warm}=recipes(world);
  const f=months.size/12;
  function weighted(a,b){
    if(f===1)return a;
    if(!a)return b;
    if(!b)return a;
    const mix=(x,y)=>Object.fromEntries(Object.keys(x).map(k=>[k,x[k]*f+y[k]*(1-f)]));
    const avg={...a,basis:a.basis*f+b.basis*(1-f),inputs:mix(a.inputs,b.inputs),outputs:mix(a.outputs,b.outputs)};
    if(a.generator){
      const {fuel,...hot}=a.generator;
      avg.generator=mix(hot,b.generator);
    }
    return avg;
  }
  return {...world,nodes:world.nodes.map(node=>{
    if(!seasonalTrain(node))return node;
    const id=key(node),current=weighted(cold.get(id),warm.get(id));
    const n={...node};
    if(current)setRecipe(n,current);
    else n.setting=0;
    return n;
  })};
}

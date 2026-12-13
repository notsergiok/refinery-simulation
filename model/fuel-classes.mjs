// Selected criteria from TR CU 013/2011, Annexes 2 and 3. See docs/fuel-classes.md.
// These screens say nothing about permission to supply a market.
export const fuelLabels=Object.freeze({
  sulfurMgKg:'Сера, мг/кг',ron:'ИОЧ',mon:'МОЧ',benzeneVolPct:'Бензол, % об.',
  aromaticsVolPct:'Ароматика, % об.',olefinsVolPct:'Олефины, % об.',
  oxygenWtPct:'Кислород, % мас.',ethanolVolPct:'Этанол, % об.',ethersVolPct:'Эфиры C₅+, % об.',
  monomethylanilineVolPct:'Монометиланилин, % об.',vaporPressureKPa:'Давление насыщенных паров, кПа',
  cetane:'Цетановое число',flashClosedC:'Вспышка в закрытом тигле, °C',t95VolC:'Перегонка 95 % об., °C',
  polyaromaticsWtPct:'Полициклическая ароматика, % мас.',lubricityUm:'Пятно износа, мкм',
  fameVolPct:'Метиловые эфиры жирных кислот, % об.',cfppC:'Предельная температура фильтруемости, °C'
});

const classTable={
  K5:{gasS:10,dieselS:10,benzene:1,mma:0,aromatics:35,flash:55,poly:8},
  K4:{gasS:50,dieselS:50,benzene:1,mma:1,aromatics:35,flash:55,poly:11},
  K3:{gasS:150,dieselS:350,benzene:1,mma:1,aromatics:42,flash:40,poly:11},
  K2:{gasS:500,dieselS:500,benzene:5,mma:1.3,flash:40}
};
const classesByPriority=Object.keys(classTable);
// Commercial slate. The regulatory class screen below remains independent
// of the minimum octane accepted by the refinery's product programme.
export const gasolineRons=Object.freeze([92,95,100]);
const gradesByPriority=[...gasolineRons].reverse();
const cfpp={transition:-15,winter:-20,arctic:-38};
const seasons=['summer','winter','arctic','transition'];
const min=value=>({min:value}),max=value=>({max:value});

export function classLimits(product,ecoClass,season='summer'){
  if(!classesByPriority.includes(ecoClass))throw new RangeError('Неизвестный экологический класс');
  if(!seasons.includes(season))throw new RangeError('Неизвестный сезон');
  const k2=ecoClass==='K2',row=classTable[ecoClass];
  if(product==='gasoline')return {
    sulfurMgKg:max(row.gasS),benzeneVolPct:max(row.benzene),
    ron:min(80),mon:min(76),vaporPressureKPa:{min:35,max:season==='summer'?80:100},
    monomethylanilineVolPct:max(row.mma),
    ...(!k2&&{oxygenWtPct:max(2.7),aromaticsVolPct:max(row.aromatics),olefinsVolPct:max(18),
      ethanolVolPct:max(5),ethersVolPct:max(15)})
  };
  if(product!=='diesel')throw new RangeError('Ожидается бензин или дизельное топливо');
  const cold=season==='winter'||season==='arctic';
  return {
    sulfurMgKg:max(row.dieselS),flashClosedC:min(cold?30:row.flash),
    t95VolC:max(360),fameVolPct:max(7),
    ...(season==='summer'&&{cetane:min(k2?45:51)}),
    ...(cold&&!k2&&{cetane:min(47)}),
    ...(season!=='summer'&&{cfppC:max(cfpp[season])}),
    ...(!k2&&{polyaromaticsWtPct:max(row.poly),lubricityUm:max(460)})
  };
}

// GOST 32513–2013, table 1 for 92 and 95. The 100/88 pair is contractual.
export function gradeLimits(grade){
  if(!gradesByPriority.includes(grade))throw new RangeError('Неизвестная марка бензина');
  return {ron:min(grade),mon:min(grade===92?83:grade===95?85:88)};
}

function sulfur(sample){
  const {sulfurMgKg:mg,sulfurWtPct:wt}=sample??{};
  if(wt==null)return mg;
  if(!Number.isFinite(wt))return NaN;
  if(mg==null)return wt*1e4;
  // Do not silently select a convenient value when two units disagree.
  return Number.isFinite(mg)&&Math.abs(mg-wt*1e4)<1e-8?mg:NaN;
}

function valid(key,value){
  if(!Number.isFinite(value))return false;
  if(key.endsWith('C'))return value>=-273.15;
  if(value<0)return false;
  if(key.endsWith('Pct'))return value<=100;
  if(key==='sulfurMgKg')return value<=1e6;
  if(key==='ron'||key==='mon'||key==='cetane')return value<=150;
  return true;
}

// Compile the small fixed tables once. Exposed limit builders still return
// fresh values so a planner can tighten its own contractual limits safely.
function criteria(limits){
  return Object.entries(limits).map(([key,{min=-Infinity,max=Infinity}])=>({key,min,max}));
}
const gradeChecks=gradesByPriority.map(id=>({id,rules:criteria(gradeLimits(id))}));
const classChecks=new Map();
for(const product of ['gasoline','diesel']){
  const profiles=new Map();
  for(const season of seasons){
    profiles.set(season,classesByPriority.map(id=>{
      const limits=classLimits(product,id,season);
      return {id,rules:criteria(limits),maxSulfur:limits.sulfurMgKg.max};
    }));
  }
  classChecks.set(product,profiles);
}

function evaluate(sample,rules,sulfurValue){
  const checked=[],missing=[],failed=[],invalid=[];
  for(const {key,min,max} of rules){
    const value=key==='sulfurMgKg'?sulfurValue:sample?.[key];
    if(value==null){missing.push(key);continue;}
    if(!valid(key,value)){invalid.push(key);failed.push(key);continue;}
    checked.push(key);
    // Protect inclusive bounds against unit conversion and mixing roundoff.
    if(value<min-1e-9||value>max+1e-9)failed.push(key);
  }
  const status=failed.length?'fail':!checked.length?'unknown':missing.length?'partial':'pass';
  return {status,checked,missing,failed,invalid};
}

export function screenFuel(product,sample={},{season='summer'}={}){
  const profile=classChecks.get(product)?.get(season);
  if(!profile)throw new RangeError('Неизвестный вид топлива или сезон');
  const sulfurValue=sulfur(sample);
  const sulfurMgKg=valid('sulfurMgKg',sulfurValue)?sulfurValue:null;
  const classes={},grades={};
  let sulfurClass=null,ecoClass=null,grade=null;
  for(const {id,rules,maxSulfur} of profile){
    const check=classes[id]=evaluate(sample,rules,sulfurValue);
    if(sulfurMgKg!==null&&sulfurMgKg<=maxSulfur+1e-9){
      sulfurClass??=id;
      if(!check.failed.length)ecoClass??=id;
    }
  }
  // An invalid measurement in a field that is unregulated for K2 should
  // trigger a review, never an automatic downgrade to K2.
  if(classes.K5.invalid.length)ecoClass=null;
  if(product==='gasoline')for(const {id,rules} of gradeChecks){
    const check=grades[id]=evaluate(sample,rules);
    if(check.checked.includes('ron')&&!check.failed.length)grade??=id;
  }
  return {sulfurMgKg,sulfurClass,ecoClass,grade,classes,grades};
}

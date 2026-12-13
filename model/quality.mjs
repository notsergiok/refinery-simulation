import {hydrotreatingPlan} from './hydrotreating.mjs';
import {materials} from './catalog.mjs';
import {materialQuality,URALS_TBP} from './quality-properties.mjs';
import {URALS_SULFUR,URALS_QUALITY_REFERENCE} from '../urals-assay.mjs';
import {enthalpyKJkg,thermalProperties} from './energy-properties.mjs';

const H2S_S=32/34;
const supplyState={steam:[184,10],hpSteam:[350,40],steamCondensate:[90,1.01325],
  ethylene:[25,25],propylene:[25,16],electrodePitch:[155,1.01325]};
const cutDensities=[665,743,799,845,928,1013];
const streamFields=new Set(['phase','temperatureC','pressureBar','densityKgM3','sulfurWtPct','ron','cetane','olefinsVolPct','tbpFractions','tbpSulfurWtPct','tbpDensityKgM3','material','tph']);
const sum=values=>values.reduce((a,b)=>a+b,0);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const sulfurFlow=s=>s.tph*s.sulfurWtPct/100;
const total=(streams,measure)=>sum(Object.values(streams).map(measure));
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const fixedSulfur={hydrogen:0,oxygen:0,nitrogen:0,air:0,airBallast:0,co2:0,capturedCO2:0,methane:0,
  steam:0,hpSteam:0,steamCondensate:0,deminWater:0,water:0,methanol:0,ethanol:0,mtbe:0,benzene:0,
  toluene:0,xylenes:0,caustic:0,spentElectrolyte:0,nButane:0,iButane:0,propane:0,sulfur:100,acidGas:100*H2S_S};
function number(value,name,lower,upper=Infinity) {
  if(typeof value!=='number'||!Number.isFinite(value)||value<lower||value>upper)throw new RangeError(name+' вне допустимого диапазона');
  return value;
}
function positive(value,name) {
  number(value,name,0);
  if(!value)throw new RangeError(name+' должен быть положительным');
  return value;
}
function checkVector(value,name,upper) {
  if(!Array.isArray(value)||value.length!==6)throw new TypeError(name+' должен содержать шесть интервалов TBP');
  return value.map(x=>number(x,name,0,upper));
}
const temperature=v=>number(v,'Температура, °C',-273.149999);
const pressure=v=>positive(v,'Абсолютное давление, бар');
function propertyWeights(target,masses,preferences,caps) {
  const allocations=masses.map(()=>0);
  let available=masses.map((m,i)=>i).filter(i=>masses[i]>0 && caps[i]>0);
  let unassigned=target;
  while(available.length && unassigned>0) {
    const weight=i=>masses[i]*Math.max(1e-8,preferences[i]);
    const weightSum=sum(available.map(weight));
    const full=available.filter(i=>unassigned*weight(i)/weightSum>=masses[i]*caps[i]);
    if(!full.length){
      for(const i of available)allocations[i]=unassigned*weight(i)/weightSum;
      unassigned=0;
    }else{
      for(const i of full){allocations[i]=masses[i]*caps[i];unassigned-=allocations[i];}
      available=available.filter(i=>!full.includes(i));
    }
  }
  if(unassigned>1e-10*Math.max(target,1e-12))throw new RangeError('С заданным содержанием серы и указанными продуктами баланс физически несовместим');
  return allocations;
}
function sulfurProfile(tbp,bulkPct) {
  const mass=propertyWeights(bulkPct/100,tbp,[.025,.11,.24,.68,1.3,2.1],Array(6).fill(1));
  return mass.map((s,i)=>tbp[i]>0?s/tbp[i]*100:0);
}
// A measured cut profile has priority over the generic gravity curve.
// In either case the cut volumes must add up to the whole sample volume.
function specificVolume(fractions,densities) {
  return sum(fractions.map((f,i)=>f/densities[i]));
}
function matchDensity(densities,fractions,bulk) {
  const scale=bulk*specificVolume(fractions,densities);
  return densities.map(d=>positive(d*scale,'Плотность фракции, кг/м³'));
}
export function densityProfile(stream) {
  if(!stream.tbpFractions)return null;
  return stream.tbpDensityKgM3??matchDensity(cutDensities,stream.tbpFractions,stream.densityKgM3);
}
// Share the same per-cut mixing rule with the inventory/pipe model.
export function blendCuts(streams,masses) {
  if(!streams.every(s=>s.tbpFractions))return {tbpFractions:null,tbpSulfurWtPct:null,tbpDensityKgM3:null};
  const throughput=sum(masses),bins=Array(6).fill(0),sulfur=Array(6).fill(0);
  const volumes=streams.some(s=>s.tbpDensityKgM3)?Array(6).fill(0):null;
  for(let j=0;j<streams.length;j++){
    const s=streams[j],density=volumes&&densityProfile(s);
    for(let i=0;i<6;i++){
      const m=masses[j]*s.tbpFractions[i];
      bins[i]+=m;
      sulfur[i]+=m*s.tbpSulfurWtPct[i];
      if(volumes)volumes[i]+=m/density[i];
    }
  }
  return {tbpFractions:bins.map(m=>m/throughput),
    tbpSulfurWtPct:bins.map((m,i)=>m?sulfur[i]/m:0),
    tbpDensityKgM3:volumes&&bins.map((m,i)=>m?m/volumes[i]:cutDensities[i])};
}
// A named sale lot carries additional grade and certification fields.
// Forward only the process assay into the strict technology model while
// leaving the complete commercial sample untouched for pricing and reports.
export function processAssay(sample){
  if(!sample||Object.keys(sample).every(k=>streamFields.has(k)))return sample;
  return Object.fromEntries(Object.entries(sample).filter(([k])=>streamFields.has(k)));
}
export function makeStream(material,tph,overrides={}) {
  if(typeof material!=='string'||!own(materials,material))throw new RangeError('Неизвестный сорт '+material);
  number(tph,'Массовый расход, т/ч',0);
  if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))throw new TypeError('Ожидался объект свойств потока');
  const defaults=materialQuality(material,materials[material].phase);
  for(const key of Object.keys(overrides))if(!streamFields.has(key))throw new RangeError('Неизвестное свойство потока '+key);
  const phase=materials[material].physicalPhase;
  if(own(overrides,'phase')&&overrides.phase!==phase)throw new RangeError('Фаза не соответствует паспорту сорта '+material);
  const q={...defaults,...overrides};
  const sulfurWtPct=number(q.sulfurWtPct,'Сера, мас. %',0,100);
  if(own(fixedSulfur,material)&&Math.abs(sulfurWtPct-fixedSulfur[material])>1e-7)
    throw new RangeError('Сера несовместима с составом '+material);
  const tbpFractions=q.tbpFractions===null?null:checkVector(q.tbpFractions,'Доли TBP',1);
  if(tbpFractions && Math.abs(sum(tbpFractions)-1)>1e-9)throw new RangeError('Сумма массовых долей TBP должна быть 1');
  let tbpSulfurWtPct=null;
  if(q.tbpSulfurWtPct!=null) {
    if(!tbpFractions)throw new RangeError('Для профиля серы требуется TBP');
    tbpSulfurWtPct=checkVector(q.tbpSulfurWtPct,'Сера в разрезе TBP',100);
    const mean=sum(tbpFractions.map((f,i)=>f*tbpSulfurWtPct[i]));
    if(Math.abs(mean-sulfurWtPct)>1e-7)throw new RangeError('Сера по фракциям TBP не совпадает с серой всей пробы');
  }else if(tbpFractions){
    const urals=(material==='crude'||material==='desalted') && sulfurWtPct===URALS_QUALITY_REFERENCE.sulfurWtPct &&
      q.densityKgM3===defaults.densityKgM3 && tbpFractions.every((v,i)=>Math.abs(v-URALS_TBP[i])<1e-12);
    tbpSulfurWtPct=urals?URALS_SULFUR.slice():sulfurProfile(tbpFractions,sulfurWtPct);
  }
  const densityKgM3=positive(q.densityKgM3,'Справочная плотность, кг/м³');
  let tbpDensityKgM3=null;
  if(q.tbpDensityKgM3!=null){
    if(!tbpFractions)throw new RangeError('Для профиля плотности требуется TBP');
    const values=checkVector(q.tbpDensityKgM3,'Плотность фракции, кг/м³');
    if(values.some(x=>x<=0))throw new RangeError('Плотность фракции должна быть положительной');
    tbpDensityKgM3=matchDensity(values,tbpFractions,densityKgM3);
  }
  return {material,tph,phase,temperatureC:temperature(q.temperatureC??supplyState[material]?.[0]??15),pressureBar:pressure(q.pressureBar??supplyState[material]?.[1]??1.01325),
    densityKgM3,sulfurWtPct,tbpDensityKgM3,
    ...(q.olefinsVolPct==null?{}:{olefinsVolPct:number(q.olefinsVolPct,'Олефины, % об.',0,100)}),
    ron:q.ron===null?null:number(q.ron,'Исследовательское октановое число',0,150),
    cetane:q.cetane===null?null:number(q.cetane,'Цетановое число',0,120),tbpFractions,tbpSulfurWtPct};
}
function checkedStream(stream) {
  if(!stream||typeof stream!=='object')throw new TypeError('Ожидался материальный поток');
  return makeStream(stream.material,stream.tph,stream);
}
function equalEnthalpyTemperature(inlets,outlet) {
  const phaseOf=s=>thermalProperties(s,materials[s.material].phase);
  const target=sum(inlets.map(s=>s.tph*enthalpyKJkg(phaseOf(s),s.temperatureC)))/outlet.tph;
  const properties=phaseOf(outlet);
  const h=t=>enthalpyKJkg(properties,t);
  const guess=outlet.temperatureC;
  if(Math.abs(h(guess)-target)<1e-11)return guess;
  // Enthalpy of a declared phase increases monotonically with temperature.
  // Different Cp or a throttled steam supply can put the final T outside the
  // interval spanned by the inlet temperatures, even without external heat.
  const floor=-273.149999;
  let lower=Math.max(floor,Math.min(...inlets.map(s=>s.temperatureC))-5);
  let upper=Math.max(...inlets.map(s=>s.temperatureC))+5;
  for(let span=10;h(lower)>target && lower>floor;span*=2)lower=Math.max(floor,lower-span);
  if(h(lower)>target+1e-9)throw new RangeError('Теплосодержание смеси несовместимо с указанными фазами');
  for(let span=10;h(upper)<target;span*=2)upper+=span;
  for(let i=0;i<52;i++){
    const mid=lower+(upper-lower)/2;
    if(h(mid)>target)upper=mid;else lower=mid;
  }
  return (upper+lower)/2;
}
function mixedQuality(streams,material) {
  const flowing=streams.filter(s=>s.tph>0), throughput=sum(flowing.map(s=>s.tph));
  if(!throughput)return makeStream(material,0);
  const volume=s=>s.tph/s.densityKgM3, volumeSum=sum(flowing.map(volume));
  const prop=(name,volumeBasis=false)=>{
    if(flowing.some(s=>s[name]==null))return null;
    return sum(flowing.map(s=>(volumeBasis?volume(s):s.tph)*s[name]))/(volumeBasis?volumeSum:throughput);
  };
  const result=makeStream(material,throughput,{temperatureC:prop('temperatureC'),pressureBar:Math.min(...flowing.map(s=>s.pressureBar)),
    densityKgM3:throughput/volumeSum,sulfurWtPct:prop('sulfurWtPct'),ron:prop('ron',true),cetane:prop('cetane',true),
    olefinsVolPct:prop('olefinsVolPct',true),...blendCuts(flowing,flowing.map(s=>s.tph))});
  result.temperatureC=equalEnthalpyTemperature(flowing,result);
  return result;
}
export function mixStreams(streams) {
  if(!Array.isArray(streams)||!streams.length)throw new RangeError('Пустой список потоков');
  const checked=streams.map(checkedStream);
  if(checked.some(s=>s.material!==checked[0].material))throw new RangeError('Для суммирования нужен один сорт');
  return mixedQuality(checked,checked[0].material);
}

const cutTemperature={unstableNaphtha:44,kerosene:174,distillate:248,atmosphericResidue:340,vgo:285,vacuumResidue:352};
function outletState(key,mode,distillation) {
  const gas=materials[key].phase==='gas';
  const baseC=key==='desalted'?(mode.temperatureC??125)-3:distillation&&own(cutTemperature,key)?cutTemperature[key]:
    ({steam:184,hpSteam:370,steamCondensate:95,flueGas:145,offGas:63,wetCoke:45,coke:65,bitumen:165})[key]
      ?? (['heavy','solid'].includes(materials[key].phase)?95:gas?35:42);
  const reactorTemperature=mode.temperatureC??baseC;
  const designPressure=mode.pressureBar??1.01325;
  const p=distillation?designPressure:({hpSteam:125,steam:9,capturedCO2:110})[key]??Math.min(designPressure,gas?5:3);
  return {temperatureC:temperature(mode.outletTemperaturesC?.[key]??Math.min(reactorTemperature,baseC)),
    pressureBar:pressure(mode.outletPressuresBar?.[key]??p)};
}

function distil(id,feed,severity) {
  if(!feed.tbpFractions)throw new RangeError('Перегонка требует массовую кривую TBP');
  const keys=id==='1.02'?['unstableNaphtha','kerosene','distillate','atmosphericResidue']:['vgo','vacuumResidue'];
  const cut=id==='1.02'?[0,0,1,2,3,3]:[0,0,0,0,0,1];
  const split=Object.fromEntries(keys.map(k=>[k,Array(6).fill(0)]));
  const drift=clamp((severity-1)*.5,-.20,.20);
  for(let i=0;i<6;i++) {
    const nominal=cut[i],adjacent=drift>0?cut[i-1]:cut[i+1];
    const moved=adjacent!=null && adjacent!==nominal?Math.abs(drift):0;
    const m=feed.tph*feed.tbpFractions[i];
    split[keys[nominal]][i]+=m*(1-moved);
    if(moved>0)split[keys[adjacent]][i]+=m*moved;
  }
  return cutProperties(feed,split);
}
function cutProperties(feed,split){
  const densities=densityProfile(feed);
  const output={};
  for(const [key,bins] of Object.entries(split)) {
    const tph=sum(bins);
    if(!tph){output[key]={tph:0};continue;}
    const tbpFractions=bins.map(m=>m/tph);
    const tbpSulfurWtPct=feed.tbpSulfurWtPct.map((s,i)=>bins[i]>0?s:0);
    output[key]={tph,densityKgM3:1/specificVolume(tbpFractions,densities),tbpDensityKgM3:feed.tbpDensityKgM3,
      tbpFractions,tbpSulfurWtPct,sulfurWtPct:sum(tbpFractions.map((f,i)=>f*tbpSulfurWtPct[i]))};
  }
  return output;
}
// A cut near 100 °C recovers the first measured TBP interval. The reference
// mixture at the normal point gives the passport split; other supplies carry
// their own bin masses and sulfur. Resolving individual C5/C6 isomers would
// require a composition analysis beyond these six intervals.
function splitNaphtha(process,feed,mode){
  const reference=materialQuality('sweetNaphtha','liquid');
  const deltaC=(mode.temperatureC??process.modes.normal.temperatureC)-process.modes.normal.temperatureC;
  const recovery=clamp(process.outputs.lightNaphtha/reference.tbpFractions[0]+deltaC*.0008,0,1);
  const fractions=[recovery,clamp(deltaC*.0005,0,.03),0,0,0,0];
  const light=feed.tbpFractions.map((f,i)=>feed.tph*f*fractions[i]);
  const heavy=feed.tbpFractions.map((f,i)=>Math.max(0,feed.tph*f-light[i]));
  const cuts=cutProperties(feed,{lightNaphtha:light,heavyNaphtha:heavy});
  return Object.fromEntries(Object.entries(cuts).map(([m,cut])=>{
    const base=materialQuality(m,'liquid');
    const ron=feed.ron===null?null:clamp(base.ron+.75*(feed.ron-reference.ron),0,150);
    return [m,makeStream(m,cut.tph,{...outletState(m,mode,false),...cut,ron})];
  }));
}
const hydroRemoval={
  '2.01':.985,'2.03':.985,'2.06':.975,'2.07':.91,'2.08':.72,
  // Full conversion includes upstream hydrotreating. At 2 wt% feed sulfur
  // the reference retains about 5 mg S per kg of feed across the products.
  '4.04':.99975,'4.05':.9,'4.06':.85,'6.02':.985
};
const conversionPairs={
  '4.01':['fccSlurry','fccNaphtha'],'4.02':['fccSlurry','fccNaphtha'],'4.03':['fccSlurry','c3OlefinCut'],
  '4.04':['hydroDiesel','lightNaphtha'],'4.05':['fccFeed','hydroDiesel'],'4.06':['vacuumResidue','hydroDiesel'],
  '4.07':['cokerHeavy','lightGasOil'],'4.08':['cokerHeavy','lightGasOil'],'4.09':['visResidue','lightGasOil'],
  '4.10':['visResidue','lightGasOil'],'3.01':['reformate','lpg'],'3.02':['reformate','lpg']
};
function changeConversion(id,process,charge,yields,severity) {
  const pair=conversionPairs[id];
  if(!pair)return 0;
  const [heavy,light]=pair,feed=charge[process.primary],ref=materialQuality(feed.material,materials[feed.material].phase);
  const fraction=s=>s.tbpFractions?s.tbpFractions[4]+2*s.tbpFractions[5]:0;
  // A secondary feed changes the conversion response as well as sulfur and
  // heat input. Only mix the metered hydrocarbon components, not air/water/H2.
  let heavyFraction=fraction(feed),density=feed.densityKgM3;
  if(process.feedMix?.length && feed.tph>0){
    const feeds=process.feedMix.map(({material})=>charge[material]);
    const mass=sum(feeds.map(s=>s.tph));
    heavyFraction=sum(feeds.map(s=>s.tph*fraction(s)))/mass;
    density=mass/sum(feeds.map(s=>s.tph/s.densityKgM3));
  }
  const response=.4*(severity-1)-.13*(heavyFraction-fraction(ref))-.5*(density/ref.densityKgM3-1);
  const available=response>=0?yields[heavy]:yields[light],shift=available*clamp(response,-.45,.45);
  yields[heavy]-=shift;yields[light]+=shift;
  return shift;
}
function redistribute(yields,carrier,newTph,candidates) {
  const delta=newTph-yields[carrier];
  const rest=sum(candidates.map(k=>yields[k]));
  if(delta>rest+1e-10*Math.max(rest,1e-12)||(!rest&&delta!==0))throw new RangeError('Несовместимые выходы для '+carrier);
  if(rest)for(const k of candidates)yields[k]*=Math.max(0,1-delta/rest);
  yields[carrier]=newTph;
}
function organicProducts(yields) {
  return Object.keys(yields).filter(k=>materialQuality(k,materials[k].phase).tbpFractions);
}
function assignSulfur(id,charge,yields,severity,hds) {
  const sulfurIn=total(charge,sulfurFlow),locked={};
  if(id==='2.12') {
    locked.sulfur=sulfurIn;
  }else if(id==='2.11') {
    // The sulfur entering with the sour water is predominantly dissolved H2S.
    // The model keeps a small organosulfur fraction in separated oily sludge.
    const organic=Math.min(sulfurIn*.005/severity,yields.sludge*.04);
    const stripped=sulfurIn-organic;
    const gasCarrier=yields.stripperAcidGas*.72; // lumped NH3 and water vapour
    redistribute(yields,'stripperAcidGas',gasCarrier+stripped/H2S_S,['water']);
    locked.sludge=organic;
    locked.stripperAcidGas=stripped;
  }else if(hds) {
    const basis=(charge.distillate??charge.fccNaphtha).tph;
    const receiver=own(yields,'acidGas')?'acidGas':'sourGas';
    const liquids=organicProducts(yields);
    redistribute(yields,receiver,(hds.carrier+hds.dryGas)*basis,liquids);
    for(const k of Object.keys(yields))locked[k]=liquids.includes(k)?yields[k]*hds.productSulfurMgKg/1e6:0;
    locked[receiver]=(hds.removedSulfur-hds.dissolved)*basis;
    if(own(yields,'sourWater'))locked.sourWater=hds.dissolved*basis;
    return locked;
  }else if(['4.01','4.02','4.03'].includes(id)){
    // FCC is a sulfur conversion process. The old reference-spec weighting
    // assigned virtually no S to the wet gas and overstated gasoline sulfur.
    // Shares of incoming elemental sulfur, see hydrotreating.md. The existing
    // gas outlet contains the H2S lump before downstream amine treatment.
    locked.fccNaphtha=.04*sulfurIn;
    // JRC REF BREF §3.5 p.169, 45 % gaseous H2S, 5 % regenerator
    // SO2. For residual cracking assume 20 % to the regenerator.
    locked.fuelGas=Math.min(.45*sulfurIn,yields.fuelGas*H2S_S);
    locked.flueGas=(id==='4.02'?.20:.05)*sulfurIn;
    if(own(yields,'sourWater'))locked.sourWater=Math.min(.01*sulfurIn,yields.sourWater*.02);
    // The balance is assigned by cut mass and reference sulfur to gas oils,
    // slurry and trace carryover into recovered C3/C4.
  }else if(own(hydroRemoval,id)) {
    const solvent=charge.leanAmine,solventS=solvent?sulfurFlow(solvent):0;
    const donorS=sulfurIn-solventS;
    const removal=1-Math.pow(1-hydroRemoval[id],severity);
    const captured=Math.min(donorS*removal,(charge.hydrogen?.tph??0)*16);
    const receiver=['acidGas','sourGas','richAmine'].find(k=>own(yields,k));
    if(receiver) {
      // The dry non-H2S gas is a scenario share. Amine uptake increases solvent mass.
      const carrier=receiver==='sourGas'?yields.sourGas*.4:receiver==='richAmine'?solvent.tph:0;
      const dissolved=own(yields,'sourWater') ? Math.min(captured*.02,yields.sourWater*.006) : 0;
      if(own(yields,'sourWater'))locked.sourWater=dissolved;
      redistribute(yields,receiver,carrier+(captured-dissolved)/H2S_S,organicProducts(yields));
      locked[receiver]=captured-dissolved+(receiver==='richAmine'?solventS:0);
    }
  }else if(own(yields,'acidGas')) {
    if(id==='2.10'&&charge.richAmine){
      const captured=sulfurIn*(1-Math.pow(.01,severity));
      redistribute(yields,'acidGas',captured/H2S_S,['leanAmine']);
      locked.leanAmine=sulfurIn-captured;
    }else if(id==='2.10') {
      const captured=sulfurIn*(1-Math.pow(.002,severity));
      redistribute(yields,'acidGas',captured/H2S_S,['fuelGas']);
    }else{
      // The weighed source gas yield is an upper bound when its inlet carries less sulfur.
      const available=Math.min(yields.acidGas,sulfurIn/H2S_S);
      if(available<yields.acidGas){
        let candidates=organicProducts(yields);
        if(!candidates.length)candidates=['syngas','flueGas','fuelGas','co2'].filter(k=>own(yields,k));
        redistribute(yields,'acidGas',available,candidates);
      }
    }
    locked.acidGas=yields.acidGas*H2S_S;
  }
  if(id==='3.05'&&charge.acidMakeup)locked.spentAcid=sulfurFlow(charge.acidMakeup);
  for(const [k,q] of Object.entries(yields)) {
    if(own(fixedSulfur,k) && !own(locked,k))locked[k]=q*fixedSulfur[k]/100;
  }
  const assignable=Object.keys(yields).filter(k=>!own(locked,k));
  const residual=sulfurIn-sum(Object.values(locked));
  const tolerance=1e-10*Math.max(sulfurIn,1e-12);
  if(residual < -tolerance)throw new RangeError('Заданные продукты требуют больше серы, чем содержит сырьё');
  const sulfur=propertyWeights(Math.max(0,residual),assignable.map(k=>yields[k]),
    assignable.map(k=>materialQuality(k,materials[k].phase).sulfurWtPct),
    assignable.map(k=>k==='sourWater'?.02:k==='reactionWater'?.001:k==='flueGas'||k==='offGas'?0.5:k==='sourGas'||k==='stripperAcidGas'?H2S_S:1));
  for(let i=0;i<assignable.length;i++)locked[assignable[i]]=sulfur[i];
  return locked;
}
function validateModeKeys(mode,process) {
  for(const [field,validate] of [['outletTemperaturesC',temperature],['outletPressuresBar',pressure]]) {
    if(mode[field]===undefined)continue;
    if(!mode[field]||typeof mode[field]!=='object'||Array.isArray(mode[field]))throw new TypeError('Неверные параметры '+field);
    for(const [k,v] of Object.entries(mode[field])){
      if(!own(process.outputs,k))throw new RangeError('Неизвестный выход '+k);
      validate(v);
    }
  }
}
function blendQuality(feed,material) {
  const mixed=mixedQuality(Object.values(feed),material);
  // A small additive without a cetane number has no modeled ignition response.
  if(material==='finishedDiesel'&&mixed.cetane===null){
    const fuels=Object.values(feed).filter(s=>s.material!=='dieselAdditive'&&s.tph>0);
    if(fuels.length && fuels.every(s=>s.cetane!==null)){
      const volume=s=>s.tph/s.densityKgM3;
      mixed.cetane=sum(fuels.map(s=>s.cetane*volume(s)))/sum(fuels.map(volume));
    }
  }
  return mixed;
}
// Stoichiometric demand for a requested operating point. Unlike transform(),
// this helper sizes a supply, without assuming it has actually arrived.
export function processCharge(process,qualities={},mode=process.modes.normal,rateTph=1){
  const streams=Object.fromEntries(Object.entries(process.inputs).map(([m,q])=>
    [m,makeStream(m,q*rateTph,qualities[m]??{})]));
  const hds=hydrotreatingPlan(process,streams,mode);
  if(hds)streams.hydrogen.tph=rateTph*hds.hydrogenKgPerT/1000;
  return streams;
}
export function transform(process,feeds,mode=process?.modes?.normal) {
  if(!process?.inputs||!process.outputs||!own(process.inputs,process.primary))throw new TypeError('Неверный паспорт процесса');
  if(!feeds||typeof feeds!=='object'||Array.isArray(feeds))throw new TypeError('Ожидался набор потоков');
  if(!mode||typeof mode!=='object')throw new TypeError('Требуется объект рабочего режима');
  const severity=positive(mode.severity,'Жёсткость режима');
  if(mode.temperatureC!==undefined)temperature(mode.temperatureC);
  if(mode.pressureBar!==undefined)pressure(mode.pressureBar);
  validateModeKeys(mode,process);
  const id=process.id.replace(/^card:/,'').split(':')[0];
  const inputs=Object.keys(process.inputs),outputs=Object.keys(process.outputs);
  for(const k of Object.keys(feeds))if(!own(process.inputs,k))throw new RangeError('Лишняя подача '+k);
  for(const k of inputs)positive(process.inputs[k],'Коэффициент входа '+k);
  for(const k of outputs)positive(process.outputs[k],'Коэффициент выхода '+k);
  const stoich=sum(Object.values(process.inputs));
  if(!outputs.length||Math.abs(stoich-sum(Object.values(process.outputs)))>1e-9*stoich)throw new RangeError('Исходная рецептура не замыкается по массе');
  const available={};
  for(const k of inputs) {
    available[k]=own(feeds,k)?checkedStream(feeds[k]):makeStream(k,0);
    if(available[k].material!==k)throw new RangeError('Сорт потока не соответствует вводу '+k);
  }
  const hydrotreating=hydrotreatingPlan(process,available,mode);
  const demand=hydrotreating?{...process.inputs,hydrogen:hydrotreating.hydrogenKgPerT/1000}:process.inputs;
  const extent=Math.min(...inputs.map(k=>available[k].tph/demand[k]));
  const consumed={},remaining={};
  for(const k of inputs) {
    const stream=available[k],tph=Math.min(stream.tph,demand[k]*extent);
    consumed[k]={...stream,tph};remaining[k]={...stream,tph:Math.max(0,stream.tph-tph)};
  }
  const yields=Object.fromEntries(outputs.map(k=>[k,process.outputs[k]*extent])),result={};
  if(hydrotreating)yields[id==='2.02'?'sweetFccNaphtha':'sweetDiesel']+=(demand.hydrogen-process.inputs.hydrogen)*extent;
  const isColumn=id==='1.02'||id==='1.03';
  const conversionShiftTph=changeConversion(id,process,consumed,yields,severity);
  if(extent===0) {
    for(const k of outputs)result[k]=makeStream(k,0,outletState(k,mode,isColumn));
  }else if(isColumn) {
    const normal=process.modes.normal;
    const thermalShift=((mode.temperatureC??normal.temperatureC)-normal.temperatureC)/200;
    const pressureShift=.02*Math.log(normal.pressureBar/(mode.pressureBar??normal.pressureBar));
    const cuts=distil(id,consumed[process.primary],severity+thermalShift+pressureShift);
    for(const k of outputs) {
      const cut=cuts[k];
      const tph=cut?.tph??yields[k];
      result[k]=makeStream(k,tph,{...outletState(k,mode,true),sulfurWtPct:0,...cut});
    }
  }else if(id==='1.04'&&consumed[process.primary].tbpFractions){
    Object.assign(result,splitNaphtha(process,consumed[process.primary],mode));
  }else if(['1.06','1.07','1.08'].includes(id)) {
    const k=outputs[0],mixed=blendQuality(consumed,k);
    result[k]=makeStream(k,mixed.tph,{...mixed,temperatureC:mode.outletTemperaturesC?.[k]??mixed.temperatureC,
      pressureBar:mode.outletPressuresBar?.[k]??mixed.pressureBar});
  }else{
    const sulfur=assignSulfur(id,consumed,yields,severity,hydrotreating);
    for(const k of outputs) {
      const tph=yields[k], s= tph>0 ? (own(fixedSulfur,k)?fixedSulfur[k]:clamp(sulfur[k]/tph*100,0,100)) :
        materialQuality(k,materials[k].phase).sulfurWtPct;
      const q={...outletState(k,mode,false),sulfurWtPct:s};
      if(own(hydroRemoval,id)&&['sweetDiesel','sweetKerosene','sweetFccNaphtha','sweetNaphtha'].includes(k)) {
        const feed=consumed[process.primary],feedRef=materialQuality(feed.material,materials[feed.material].phase);
        const productRef=materialQuality(k,materials[k].phase);
        if(id==='2.01'&&feed.tbpFractions){
          q.densityKgM3=feed.densityKgM3*productRef.densityKgM3/feedRef.densityKgM3;
          q.tbpFractions=feed.tbpFractions;
          q.tbpDensityKgM3=feed.tbpDensityKgM3;
          if(feed.sulfurWtPct>0){
            const scaled=feed.tbpSulfurWtPct.map(x=>x*s/feed.sulfurWtPct);
            if(scaled.every(x=>x<=100))q.tbpSulfurWtPct=scaled;
          }
        }
        for(const [key,sensitivity] of [['ron',-1.6],['cetane',1.8]])
          if(productRef[key]!=null && feed[key]!=null && feedRef[key]!=null)
            q[key]=clamp(productRef[key]+(feed[key]-feedRef[key])*.8+sensitivity*(severity-1),0,key==='ron'?150:120);
      }
      if(hydrotreating&&k==='sweetFccNaphtha'){
        q.ron=hydrotreating.productRon;
        q.olefinsVolPct=hydrotreating.productOlefinsVolPct;
        q.densityKgM3=hydrotreating.productDensityKgM3;
      }
      if(hydrotreating&&k==='sweetDiesel'){
        q.cetane=hydrotreating.productCetane;
        q.densityKgM3=hydrotreating.productDensityKgM3;
      }
      if(((id==='3.01'||id==='3.02')&&k==='reformate')||(id==='3.03'&&k==='isomerate')){
        const feed=consumed[process.primary],feedRef=materialQuality(feed.material,'liquid');
        const base=materialQuality(k,'liquid');
        // Illustrative local response around the published mass-balance point.
        const slope=k==='isomerate'?12:20;
        q.ron=feed.ron===null?null:clamp(base.ron+.55*(feed.ron-feedRef.ron)+slope*(severity-1),0,150);
      }
      if(id==='1.01'&&k==='desalted'){
        q.densityKgM3=consumed.crude.densityKgM3;
        q.tbpFractions=consumed.crude.tbpFractions;
        q.tbpDensityKgM3=consumed.crude.tbpDensityKgM3;
        if(q.tbpFractions && consumed.crude.sulfurWtPct>0) {
          const scale=s/consumed.crude.sulfurWtPct;
          q.tbpSulfurWtPct=consumed.crude.tbpSulfurWtPct.map(x=>x*scale);
          if(q.tbpSulfurWtPct.some(x=>x>100))delete q.tbpSulfurWtPct;
        }
      }
      result[k]=makeStream(k,tph,q);
    }
  }
  const primaryTph=consumed[process.primary].tph, massInTph=total(consumed,s=>s.tph),massOutTph=total(result,s=>s.tph);
  const sulfurInTph=total(consumed,sulfurFlow),sulfurOutTph=total(result,sulfurFlow);
  if(Math.abs(massOutTph-massInTph)>1e-9*Math.max(massInTph,1e-12) ||
     Math.abs(sulfurOutTph-sulfurInTph)>1e-9*Math.max(sulfurInTph,1e-12))throw new Error('Внутренняя ошибка материального баланса '+process.id);
  return {outputs:result,consumed,remaining,primaryTph,massInTph,massOutTph,sulfurInTph,sulfurOutTph,conversionShiftTph,...(hydrotreating?{hydrotreating}:{})};
}

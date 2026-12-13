import {materials} from './catalog.mjs';
import {transform,processCharge} from './quality.mjs';
import {defaultLHV,enthalpyKJkg,thermalProperties,waterCp} from './energy-properties.mjs';
import {supplementalFuelLHV,utilityBoundary} from './energy-offsites.mjs';
export {utilityBoundary};

const sum=list=>list.reduce((total,x)=>total+x,0);
const own=(object,key)=>Object.hasOwn(object,key);
const reactiveSteam=new Set(['2.09','5.04','5.06','5.07','5.09','5.10']);
// Internal overhead condensation and partial reboil, in kJ/kg recovered cut.
// Internal circulation has equal heating/cooling duties and never adds saleable tonnes.
const overheadCuts={
  '1.02':['unstableNaphtha','kerosene','distillate'],
  '1.03':['vgo'], '1.04':['lightNaphtha'],
  '1.05':['propane','iButane','nButane'],
};
function number(x,name,min=-Infinity,max=Infinity){
  if(typeof x!=='number'||!Number.isFinite(x)||x<min||x>max)throw new RangeError('Некорректное значение '+name);
  return x;
}
function operatingMode(process,mode){
  const selected=typeof mode==='string'?process.modes?.[mode]:mode??process.modes?.normal;
  if(!selected)throw new RangeError('Неизвестный режим '+mode);
  number(selected.temperatureC,'температура режима',-273.14);
  return selected;
}
function validateBoundary(rows){
  if(!rows||typeof rows!=='object'||Array.isArray(rows))throw new TypeError('Нужны потоки по сортам');
  for(const [k,s] of Object.entries(rows)){
    if(!s||s.material!==k||!own(materials,k))throw new RangeError('Неизвестная среда или ключ '+k);
    number(s.tph,k+'.tph',0);
    number(s.temperatureC,k+'.temperatureC',-273.14);
    number(s.pressureBar,k+'.pressureBar',.000001);
    number(s.densityKgM3,k+'.densityKgM3',.000001);
  }
}

// Each signed duty is heating (+) or cooling (−). Temperatures identify the
// actual grade of heat, including isothermal duties at their transition point.
function addDuty(legs,duty,fromC,toC,service){
  if(Math.abs(duty)>1e-14)legs.push({duty,fromC,toC,service});
}
function sensibleLeg(legs,props,flow,from,to,steam,service){
  const pieces=Math.max(1,Math.min(12,Math.ceil(Math.abs(to-from)/100)));
  let prev=from;
  for(let i=1;i<=pieces;i++){
    const t=from+(to-from)*i/pieces;
    addDuty(legs,flow*(enthalpyKJkg(props,t,steam)-enthalpyKJkg(props,prev,steam))/3600,prev,t,service);
    prev=t;
  }
}

// First create the material legs between battery limits and their local
// accounting temperatures. The Kirchhoff correction in the balance then uses
// the same anchors. Steam exchanging latent heat does so at saturation.
function materialLegs(rows,incoming,processTemperatureC,processId,legs){
  let boundaryMW=0,anchorMW=0;
  for(const s of Object.values(rows)){
    if(!s.tph)continue;
    const phase=materials[s.material].phase,props=thermalProperties(s,phase);
    const t=s.temperatureC,tsat=props.saturation?.temperatureC;
    const condensing=props.steam && (!incoming||!reactiveSteam.has(processId));
    const liquidAnchor=props.water && (!props.steam||condensing);
    const anchor=liquidAnchor?Math.min(tsat,processTemperatureC):processTemperatureC;
    boundaryMW+=s.tph*enthalpyKJkg(props,t)/3600;
    anchorMW+=s.tph*enthalpyKJkg(props,anchor,props.steam&&!condensing)/3600;
    if(condensing){
      const latent=s.tph*(enthalpyKJkg(props,tsat,true)-enthalpyKJkg(props,tsat,false))/3600;
      if(incoming){
        sensibleLeg(legs,props,s.tph,t,tsat,true,'feed');
        addDuty(legs,-latent,tsat,tsat,'steam');
        sensibleLeg(legs,props,s.tph,tsat,anchor,false,'feed');
      }else{
        sensibleLeg(legs,props,s.tph,anchor,tsat,false,'product');
        addDuty(legs,latent,tsat,tsat,'steam');
        sensibleLeg(legs,props,s.tph,tsat,t,true,'product');
      }
    }else{
      sensibleLeg(legs,props,s.tph,incoming?t:anchor,incoming?anchor:t,props.steam,incoming?'feed':'product');
    }
  }
  return {boundaryMW,anchorMW};
}

// Shift hot streams down and cold streams up by half the minimum approach.
// A top-down enthalpy cascade allows heat to move only towards colder loads.
function heatCascade(legs,approach){
  const events=new Map();
  function event(t){
    if(!events.has(t))events.set(t,{slope:0,point:0});
    return events.get(t);
  }
  let coldMW=0,hotMW=0;
  for(const leg of legs){
    const q=leg.duty,shift=(q>0?1:-1)*approach/2;
    if(q>0)coldMW+=q;else hotMW-=q;
    const low=Math.min(leg.fromC,leg.toC)+shift,high=Math.max(leg.fromC,leg.toC)+shift;
    if(high===low){event(high).point-=q;continue;}
    const slope=-q/(high-low);
    event(high).slope+=slope;event(low).slope-=slope;
  }
  let last=0,slope=0,balance=0,minimum=0,pinchShiftedC=null;
  for(const t of [...events.keys()].sort((a,b)=>b-a)){
    balance+=slope*(last-t);
    // Cold demand just above an isothermal hot utility cannot use it.
    if(balance<minimum){minimum=balance;pinchShiftedC=t;}
    const crossing=event(t);
    balance+=crossing.point;
    if(balance<minimum){minimum=balance;pinchShiftedC=t;}
    slope+=crossing.slope;last=t;
  }
  return {coldMW,hotMW,maximumRecoveryMW:Math.max(0,Math.min(hotMW,coldMW,coldMW+minimum)),pinchShiftedC};
}

// Joule/reaction heat released in the electrolyte already resides in the
// cell. It covers its feed warming and wall loss before external exchangers.
function directCellHeating(legs,temperatureC){
  const release=legs.find(l=>l.service==='conversion' && l.duty<0);
  if(!release)return 0;
  let used=0;
  for(const leg of legs){
    if(leg.duty<=0 || !['feed','surfaceLoss'].includes(leg.service) || Math.max(leg.fromC,leg.toC)>temperatureC)continue;
    const heat=Math.min(leg.duty,-release.duty);
    leg.duty-=heat;release.duty+=heat;used+=heat;
  }
  return used;
}

const serviceEquipmentTypes={
  feed:['exchanger','furnace','boiler','mixer'],
  product:['exchanger','separator','drum','filter'],
  steam:['boiler','exchanger','column','stripper'],
  reboil:['boiler','furnace','column'],
  condenser:['exchanger','separator','drum'],
};

function exchangerSizing(q,conditions,minApproach){
  if(conditions==null)return null;
  const {hotInC,hotOutC,coldInC,coldOutC}=conditions;
  for(const [name,value] of Object.entries({hotInC,hotOutC,coldInC,coldOutC}))
    number(value,name,-273.14);
  const d1=hotInC-coldOutC,d2=hotOutC-coldInC;
  if(hotInC<hotOutC || coldOutC<coldInC || Math.min(d1,d2)<=0 || Math.min(d1,d2)<minApproach)
    throw new RangeError('Концевые температуры теплообменника не обеспечивают заданный напор');
  const u=number(conditions.overallUWm2K,'коэффициент теплопередачи',.000001);
  const f=number(conditions.correctionFactor??1,'поправка на ход потоков',.000001,1);
  const delta=Math.abs(d1-d2)<1e-10*Math.max(d1,d2)?(d1+d2)/2:(d1-d2)/Math.log(d1/d2);
  return {dutyMW:q,lmtdK:delta,correctionFactor:f,uaKWPerK:1000*q/(f*delta),areaM2:1e6*q/(u*f*delta)};
}

export function energyBalance(process,feeds,outputs,mode,options={}){
  if(!process?.utilities||typeof process.primary!=='string')throw new TypeError('Нужен паспорт процесса');
  validateBoundary(feeds);validateBoundary(outputs);
  const selected=operatingMode(process,mode),u=process.utilities;
  const tph=feeds[process.primary]?.tph??0;
  const feedMass=sum(Object.values(feeds).map(s=>s.tph)),productMass=sum(Object.values(outputs).map(s=>s.tph));
  if(Math.abs(feedMass-productMass)>1e-9*Math.max(1,feedMass,productMass))
    throw new RangeError('Тепловому балансу нужны согласованные материальные потоки');
  if(feedMass>0 && !tph)throw new RangeError('Не задан расход основного сырья '+process.primary);
  const key=process.cardId??String(process.id).replace(/^card:/,'').split(':')[0];
  const opC=selected.temperatureC;
  const approach=number(options.minApproachC??15,'температурный напор',0,200);
  const recovery=number(options.heatRecoveryFraction??u.heatRecoveryFraction,'доля рекуперации',0,1);
  const efficiency=number(options.heaterEfficiency??u.heaterEfficiency,'КПД печи',.000001,1);
  const lossFraction=number(options.heatLossFraction??u.heatLossFraction,'доля потерь',0,1);
  const offsites=options.utilityBoundary??{};
  const deltaWater=number(options.coolingWaterRiseC??offsites.coolingWaterRiseC??10,'нагрев охлаждающей воды',.000001,80);
  const waterDensity=number(options.coolingWaterDensityKgM3??offsites.coolingWaterDensityKgM3??998,'плотность охлаждающей воды',1);
  const coolingWaterFraction=number(options.coolingWaterFraction??offsites.coolingWaterFraction??1,'доля водяного охлаждения',0,1);
  const fuelLHV=supplementalFuelLHV(offsites.fuel,options.externalFuelLHVMJkg??offsites.externalFuelLHVMJkg);
  const legs=[];
  const ins=materialLegs(feeds,true,opC,key,legs);
  const outs=materialLegs(outputs,false,opC,key,legs);
  // Scale the representative hydrogenation heat by actual fresh H₂ uptake.
  const hydrogenScale=['card:2.02','card:2.04','card:2.05','game:dewax'].includes(process.id) && tph>0
    ? feeds.hydrogen.tph/(tph*process.inputs.hydrogen):1;
  const desorptionScale=process.id==='card:2.10:amine'&&tph>0
    ?outputs.acidGas.tph/(tph*process.outputs.acidGas):1;
  const reactionMW=number(u.reactionKJPerKg,'тепловой эффект')*tph*hydrogenScale*desorptionScale/3600;
  const reactionAtOperatingMW=reactionMW+outs.anchorMW-ins.anchorMW;
  const electricityMW=tph*number(u.electricityKWhPerT,'электропотребление',0)/1000;
  const generatedMW=tph*number(u.generatedKWhPerT??0,'отпуск электроэнергии',0)/1000;
  const electricalWorkMW=electricityMW*number(u.electricWorkFraction??0,'доля электрической работы',0,1);
  const ancillaryWorkMW=electricityMW-electricalWorkMW;
  addDuty(legs,reactionAtOperatingMW-electricalWorkMW+generatedMW,opC,opC,'conversion');
  let internalVaporizationMW=0;
  for(const cut of overheadCuts[key]??[]){
    const stream=outputs[cut];
    if(!stream?.tph)continue;
    const latent=materials[cut].phase==='heavy'?200:300;
    const q=stream.tph*latent/3600;
    const condenseC=Math.min(opC,Math.max(stream.temperatureC,opC*.68));
    addDuty(legs,q,opC,opC,'reboil');
    addDuty(legs,-q,condenseC,condenseC,'condenser');
    internalVaporizationMW+=q;
  }
  const explicitFuelByMaterial={};
  let explicitFuelMW=0;
  for(const [material,fraction] of Object.entries(u.explicitFuel??{})){
    const consumed=(feeds[material]?.tph??0)*number(fraction,'доля сгорающего '+material,0,1);
    const lhv=number(options.fuelLHVMJkg?.[material]??defaultLHV[material],'НТС '+material,.000001);
    const mw=consumed*lhv/3.6;
    explicitFuelByMaterial[material]={tph:consumed,lhvMJkg:lhv,mw};explicitFuelMW+=mw;
  }
  // Standing loss scales with the thermal throughput, never with wall time
  // on an idle unit. External furnace stack losses are accounted separately.
  const processLossMW=lossFraction*Math.max(explicitFuelMW,sum(legs.map(l=>Math.max(0,l.duty))),Math.abs(reactionAtOperatingMW));
  addDuty(legs,processLossMW,opC,opC,'surfaceLoss');
  // Service duties before cross-exchange are grouped by their function.
  // Equipment references identify the relevant train, not a division of duty
  // among exchangers with unknown UA and utility connections.
  const services={};
  for(const {service,duty,fromC,toC} of legs){
    const row=services[service]??={heatingMW:0,coolingMW:0,minTemperatureC:Infinity,maxTemperatureC:-Infinity};
    if(duty>0)row.heatingMW+=duty;else row.coolingMW-=duty;
    row.minTemperatureC=Math.min(row.minTemperatureC,fromC,toC);
    row.maxTemperatureC=Math.max(row.maxTemperatureC,fromC,toC);
  }
  for(const [key,row] of Object.entries(services)){
    const included=serviceEquipmentTypes[key]??[];
    row.equipmentIds=(process.equipment??[]).filter(eq=>key==='conversion'
      ?eq.id===process.primaryEquipmentKey:included.includes(eq.type)).map(eq=>eq.id);
  }
  const directHeatingMW=process.family==='electro'?directCellHeating(legs,opC):0;
  const cascade=heatCascade(legs,approach),recoveredMW=recovery*cascade.maximumRecoveryMW;
  const usefulHeatMW=Math.max(0,cascade.coldMW-recoveredMW);
  const internalFuelUsedMW=Math.min(explicitFuelMW,usefulHeatMW);
  const heatingMW=Math.max(0,usefulHeatMW-internalFuelUsedMW),fuelMW=heatingMW/efficiency;
  const furnaceLossMW=fuelMW-heatingMW,exhaustRejectionMW=explicitFuelMW-internalFuelUsedMW;
  const coolingMW=Math.max(0,cascade.hotMW-recoveredMW);
  const residualMW=ins.boundaryMW+fuelMW+explicitFuelMW+electricityMW-outs.boundaryMW-reactionMW
    -generatedMW-ancillaryWorkMW-coolingMW-processLossMW-furnaceLossMW-exhaustRejectionMW;
  const steamTph=rows=>(rows.steam?.tph??0)+(rows.hpSteam?.tph??0);
  const waterEquivalent=coolingMW*3.6e6/(waterCp*deltaWater*waterDensity);
  const utilityFlows={fuelTph:fuelMW*3.6/fuelLHV,coolingWaterM3h:coolingWaterFraction*waterEquivalent,
    coolingWaterEquivalentM3h:waterEquivalent,coolingWaterMW:coolingWaterFraction*coolingMW,otherCoolingMW:(1-coolingWaterFraction)*coolingMW,
    materialSteamInTph:steamTph(feeds),materialSteamOutTph:steamTph(outputs)};
  const result={heatingMW,coolingMW,electricityMW,generatedMW,fuelMW,residualMW,recoveredMW,
    boundaryInputMW:ins.boundaryMW,boundaryOutputMW:outs.boundaryMW,reactionMW,reactionAtOperatingMW,
    electricWorkMW:electricalWorkMW,ancillaryWorkMW,explicitFuelMW,explicitFuelByMaterial,
    usefulHeatMW,internalFuelUsedMW,processLossMW,furnaceLossMW,exhaustRejectionMW,internalVaporizationMW,directHeatingMW,
    grossHeatingMW:cascade.coldMW+directHeatingMW,grossCoolingMW:cascade.hotMW+directHeatingMW,maximumRecoveryMW:cascade.maximumRecoveryMW,
    minApproachC:approach,pinchShiftedC:cascade.pinchShiftedC,services,recoveryExchanger:exchangerSizing(recoveredMW,options.recoveryExchanger,approach),
    fuelTph:utilityFlows.fuelTph,coolingWaterM3h:utilityFlows.coolingWaterM3h,utilityFlows};
  result.utilityBoundary=utilityBoundary(result,{...offsites,externalFuelLHVMJkg:fuelLHV,
    coolingWaterFraction,coolingWaterRiseC:deltaWater,coolingWaterDensityKgM3:waterDensity});
  return result;
}

export function specificEnergy(process,mode,options={}){
  const selected=operatingMode(process,mode),feedConditions=options.feeds??{};
  const feeds=processCharge(process,feedConditions,selected);
  const predicted=transform(process,feeds,selected).outputs;
  const outputs=Object.fromEntries(Object.entries(predicted).map(([m,s])=>[m,{...s,...options.outputs?.[m],material:m,tph:s.tph}]));
  return energyBalance(process,feeds,outputs,selected,options);
}

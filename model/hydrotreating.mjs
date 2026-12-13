// Screening model on 1 t of primary feed, not a catalyst design correlation.
// See hydrotreating.md for the assumptions, calibration and operating envelope.
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
const target=severity=>severity<1?50:severity>1?5:8;
const H2S_PER_S=34/32;
// Selective HDS of FCC gasoline, on one tonne of whole cracked naphtha.
// Parameters and the scope of the sulfur pool are recorded in hydrotreating.md.
function selectiveGasolinePlan(process,feed,mode){
  const normal=process.modes.normal;
  const sulfur=feed.sulfurWtPct/100,inletSulfurMgKg=1e6*sulfur;
  const targetSulfurMgKg=target(mode.severity);
  const temperatureK=273.15+(mode.temperatureC??normal.temperatureC);
  const pressure=(mode.pressureBar??normal.pressureBar)/normal.pressureBar;
  const activation=28500/8.314*(1/(273.15+normal.temperatureC)-1/temperatureK);
  const resistance=clamp((feed.densityKgM3-754)/115,-.2,1.6);
  const k=5.6*Math.sqrt(pressure)*Math.exp(activation-resistance);
  const needed=Math.log(Math.max(1,inletSulfurMgKg/(.98*targetSulfurMgKg)));
  const minLoad=mode.minLoad??normal.minLoad,maxLoad=mode.maxLoad??normal.maxLoad;
  const maxLoadFraction=clamp(needed?k/needed:maxLoad,minLoad,maxLoad);
  const contactFactor=1/maxLoadFraction;
  const remaining=sulfur*Math.exp(-Math.min(needed,k*contactFactor));
  const removedSulfur=sulfur-remaining;
  // Competing mono-olefin hydrogenation, C7H14 + H2 -> C7H16.
  const inletOlefinsVolPct=feed.olefinsVolPct??30;
  const saturationFraction=1-Math.exp(-.38*Math.exp(activation)*pressure*contactFactor);
  const saturated=inletOlefinsVolPct*saturationFraction;
  const saturationHydrogenKgPerT=10*saturated*720/feed.densityKgM3*2/98;
  // Thiophene equivalent C4H4S + 4 H2 -> C4H10 + H2S. Trace makeup
  // covers light end saturation even for an olefin-free, sulfur-free feed.
  const sulfurHydrogenKgPerT=250*removedSulfur;
  const lightEndsHydrogenKgPerT=.05;
  const hydrogenKgPerT=sulfurHydrogenKgPerT+saturationHydrogenKgPerT+lightEndsHydrogenKgPerT;
  const dryGas=removedSulfur*H2S_PER_S,carrier=process.outputs.sourGas*.4;
  const liquid=1+hydrogenKgPerT/1000-carrier-dryGas;
  if(liquid<=remaining)throw new RangeError('Невозможен баланс серы селективной гидроочистки');
  const productSulfurMgKg=1e6*remaining/liquid;
  const targetAchieved=productSulfurMgKg<=targetSulfurMgKg;
  const productDensityKgM3=Math.max(1,feed.densityKgM3-.3*saturated);
  const productOlefinsVolPct=clamp((inletOlefinsVolPct-saturated)*productDensityKgM3/feed.densityKgM3/liquid,0,100);
  const productRon=feed.ron==null?null:Math.max(0,feed.ron-.19*saturated);
  const ronLoss=productRon==null?null:feed.ron-productRon;
  const note=!targetAchieved?'Цель по сере недостижима даже при минимальной загрузке. Проверьте подготовку сырья каткрекинга и режим очистки.':
    maxLoadFraction<1?'Подача ограничена для увеличения времени контакта с катализатором.':'';
  return {inletSulfurMgKg,targetSulfurMgKg,productSulfurMgKg,targetAchieved,note,
    inletOlefinsVolPct,productOlefinsVolPct,saturationFraction,ronLoss,productRon,productDensityKgM3,
    maxLoadFraction,contactFactor,hydrogenKgPerT,sulfurHydrogenKgPerT,saturationHydrogenKgPerT,
    lightEndsHydrogenKgPerT,removedSulfur,dissolved:0,dryGas,carrier};
}

export function hydrotreatingPlan(process,feeds,mode){
  if(process.id==='card:2.02')return selectiveGasolinePlan(process,feeds.fccNaphtha,mode);
  if(!['card:2.04','card:2.05'].includes(process.id))return null;
  const feed=feeds.distillate;
  const kero=process.inputs.kerosene??0;
  const sulfur=(feed.sulfurWtPct+kero*(feeds.kerosene?.sulfurWtPct??0))/100;
  const inletSulfurMgKg=1e6*sulfur/(1+kero);
  const targetSulfurMgKg=target(mode.severity);
  // Allow a small margin for the loss of light ends in the next unit.
  const setpoint=Math.min(inletSulfurMgKg*.96,targetSulfurMgKg*.96);
  const normal=process.modes.normal;
  const relativeSeverity=clamp((mode.severity-1)/.06,-1,1);
  const temperatureK=273.15+(mode.temperatureC??normal.temperatureC);
  const pressure=(mode.pressureBar??normal.pressureBar)/normal.pressureBar;
  const densityIndex=(feed.densityKgM3-840)/100;
  const cetaneDeficit=47-(feed.cetane??47);
  // Effective rate times nominal contact time. A heavier or cracked cut
  // generally contains more refractory sulfur and hydrogenation competitors.
  const resistance=clamp(.48*densityIndex+.015*cetaneDeficit,-.2,1.6);
  const activation=40000/8.314*(1/(273.15+normal.temperatureC)-1/temperatureK);
  const k=7.65*Math.sqrt(pressure)*Math.exp(activation-resistance);
  const needed=inletSulfurMgKg?Math.log(inletSulfurMgKg/setpoint):0;
  const minLoad=mode.minLoad??normal.minLoad,maxLoad=mode.maxLoad??normal.maxLoad;
  const maxLoadFraction=clamp(needed?k/needed:maxLoad,minLoad,maxLoad);
  const contactFactor=1/maxLoadFraction;
  // The controller trims severity up to the limit. At minimum throughput
  // there can still be more refractory sulfur left than the setpoint permits.
  const remaining=sulfur*Math.exp(-Math.min(needed,k*contactFactor));
  const removedSulfur=sulfur-remaining;
  // A finite hydrogenation allowance, expressed as estimated cetane gain.
  // Very poor cracked gas oil can still fail the cetane requirement.
  const gain=clamp(5+.85*cetaneDeficit+(relativeSeverity<0?2.5:1.4)*relativeSeverity,
    0,8.2+relativeSeverity*1.6);
  const productCetane=feed.cetane==null?null:Math.min(120,feed.cetane+gain);
  const productDensityKgM3=Math.max(1,feed.densityKgM3-7-.65*(gain-5));
  // Reference 2.04 net makeup 5 kg/t at 0.86 wt% S, CN 47. Two moles
  // of H₂ per mole of sulfur for the model dibenzothiophene pathway.
  const referenceRemovedKg=(8.6+kero*2)-(1+kero)*8*.96/1000;
  const sulfurHydrogenKgPerT=125*removedSulfur;
  const saturationHydrogenKgPerT=process.inputs.hydrogen*1000-.125*referenceRemovedKg+.32*(gain-5);
  const hydrogenKgPerT=sulfurHydrogenKgPerT+saturationHydrogenKgPerT;
  const dissolved=Math.min(removedSulfur*.02,(process.outputs.sourWater??0)*.006);
  const dryGas=(removedSulfur-dissolved)*H2S_PER_S;
  const carrier=(process.outputs.sourGas??0)*.4;
  const fixed=Object.entries(process.outputs).reduce((total,[m,q])=>
    ['fuelGas','loss','sourWater'].includes(m)?total+q:total,0);
  const liquid=1+kero+hydrogenKgPerT/1000-fixed-carrier-dryGas;
  if(liquid<=remaining)throw new RangeError('С заданным содержанием серы и указанными продуктами баланс физически несовместим');
  const productSulfurMgKg=1e6*remaining/liquid;
  const targetAchieved=productSulfurMgKg<=targetSulfurMgKg;
  const notes=[];
  if(!targetAchieved)notes.push('Цель по сере недостижима даже при минимальной загрузке. Снизьте долю тяжёлого сырья или добавьте ступень очистки.');
  else if(maxLoadFraction<1)notes.push('Подача ограничена для увеличения времени контакта с катализатором.');
  if(productCetane==null || productCetane<51)notes.push('Для дорожной партии проверьте цетановое число. Добавьте высокоцетановый компонент или уменьшите долю вторичных газойлей.');
  return {inletSulfurMgKg,targetSulfurMgKg,productSulfurMgKg,productCetane,productDensityKgM3,
    maxLoadFraction,contactFactor,hydrogenKgPerT,sulfurHydrogenKgPerT,saturationHydrogenKgPerT,
    removedSulfur,dissolved,dryGas,carrier,targetAchieved,note:notes.join(' ')};
}

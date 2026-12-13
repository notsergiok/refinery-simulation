// Stream enthalpy in kJ/kg, relative to 25 °C. Water and steam use the same
// liquid-water reference. Other substances use their declared handling phase.
const referenceC=25;
export const waterCp=4.18, vaporCp=1.96;
export const steamGrades=new Set(['steam','hpSteam']);
const waterGrades=new Set(['water','deminWater','steamCondensate','sourWater','reactionWater','brine','saltConcentrate']);
const aqueousSolutions=new Set(['caustic','spentElectrolyte','leanAmine','richAmine','spentAmine','sulfuricAcid','spentAcid']);
const gases={
  ethylene:[1.53,.0020],
  hydrogen:[14.31,.0010],methane:[2.22,.0024],fuelGas:[2.1,.0017],richGas:[5.5,.0010],
  air:[1.005,.00016],airBallast:[1.04,.00015],nitrogen:[1.04,.00016],oxygen:[.92,.00020],
  co2:[.85,.00055],capturedCO2:[.85,.00055],flueGas:[1.07,.00023],acidGas:[1.02,.00040],
};
const pureLiquids={propylene:2.46,methanol:2.53,ethanol:2.44,benzene:1.75,toluene:1.70,xylenes:1.73};
const solids={sulfur:.72,coal:1.25,coke:1.05,ashSlag:.87,
  calcinedCoke:.84,needleCoke:1.05,electrode:.75,polyethylene:2.05,polypropylene:1.90};
export const defaultLHV=Object.freeze({fuelGas:47,methane:50,vacuumResidue:39.5}); // MJ/kg LHV
const bounded=(x,low,high)=>Math.max(low,Math.min(x,high));

// Rounded saturated water values (IAPWS-IF97): bar absolute, °C,
// saturated liquid enthalpy in kJ/kg, heat of vaporization in kJ/kg.
const saturation=[
  [.006117,.01,.04,2500.9],[.03170,25,104.83,2441.7],[.1235,50,209.34,2382.7],
  [.4737,80,334.95,2308.1],[1.01325,100,419.10,2256.5],[2,120.21,504.7,2201.6],
  [5,151.83,640.1,2108.0],[10,179.88,762.7,2014.6],[20,212.38,908.6,1889.8],
  [40,250.35,1087.4,1713.5],[60,275.59,1213.8,1571.0],[100,311.0,1407.9,1317.1],
  [160,347.36,1649.7,931.1],[200,365.75,1827.1,584.3],[220.64,373.95,2086.3,0],
];
function interpolation(x,x0,x1,y0,y1){return y0+(y1-y0)*(x-x0)/(x1-x0);}
function saturatedAt(pressureBar){
  const p=bounded(pressureBar,saturation[0][0],saturation.at(-1)[0]);
  const i=Math.max(1,saturation.findIndex(row=>row[0]>=p)),a=saturation[i-1],b=saturation[i];
  const byPressure=j=>interpolation(Math.log(p),Math.log(a[0]),Math.log(b[0]),a[j],b[j]);
  return {temperatureC:byPressure(1),latent:byPressure(3)};
}
function liquidEnthalpy(t){
  if(t<saturation[0][1])return waterCp*(t-.01)+saturation[0][2]-104.83;
  const i=saturation.findIndex(row=>row[1]>=t);
  if(i<0){const last=saturation.at(-1);return last[2]+waterCp*(t-last[1])-104.83;}
  const a=saturation[Math.max(0,i-1)],b=saturation[i];
  return (a===b ? a[2] : interpolation(t,a[1],b[1],a[2],b[2]))-104.83;
}

// Clipping Cp, not the enthalpy, keeps extrapolated end segments continuous.
function sensible(t,a,b,minCp,maxCp){
  const dt=t-referenceC;
  if(!b)return a*dt;
  const at=bounded(a+b*dt,minCp,maxCp);
  const clippedDt=(at-a)/b;
  return (a+at)*clippedDt/2+(dt-clippedDt)*at;
}
export function thermalProperties(stream,phase){
  if(steamGrades.has(stream.material)||waterGrades.has(stream.material))
    return {water:true,steam:steamGrades.has(stream.material),saturation:saturatedAt(stream.pressureBar)};
  if(aqueousSolutions.has(stream.material))return {cp:3.55,slope:.0004,cap:4.15};
  if(phase==='gas') {
    const [cp,slope]=gases[stream.material]??[1.75,.00065];
    return {cp,slope,cap:cp*1.7};
  }
  if(phase==='solid'){
    const cp=solids[stream.material]??1.05;
    return {cp,slope:.0005,cap:Math.max(1.8,cp*1.35)};
  }
  // Distillates including TS-1 and Jet A-1 use their respective blend
  // densities in the petroleum-fraction correlation.
  const cp=pureLiquids[stream.material]??bounded(1.95+(850-stream.densityKgM3)*.0008,1.66,2.38);
  return {cp,slope:.0026,cap:3.55};
}
export function enthalpyKJkg(properties,t,vapor=properties.steam){
  if(properties.water){
    if(!vapor)return liquidEnthalpy(t);
    const {temperatureC:sat,latent}=properties.saturation;
    return liquidEnthalpy(sat)+latent+vaporCp*(t-sat);
  }
  return sensible(t,properties.cp,properties.slope,properties.cp*.72,properties.cap);
}

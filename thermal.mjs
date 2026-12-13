import { M } from './scenario-data.mjs';
import { gameProcessSpec } from './game-process.mjs';
import { effectiveGroupOnline, inventoryQuality } from './engine.mjs';

// Scenario operating temperatures (°C). Insulated lines carry the temperature
// of their source stream. This display calculation is separate from mass flow.
const storage = new Map([
  [M.atmosphericResidue,105], [M.vacuumResidue,115], [M.vgo,80], [M.cokerHeavy,85],
  [M.electrodePitch,155], [M.propylene,25], [M.visResidue,90], [M.distillate,45], [M.diesel,35], [M.gasoline,30], [M.naphtha,35],
]);
const atmosphericCuts = {
  [M.naphtha]:115, [M.distillate]:250, [M.atmosphericResidue]:335, [M.fuelGas]:100, [M.lpg]:100,
};
const processes = {
  avt:{feed:120, desalter:125, heater:355, tower:atmosphericCuts, over:38,
    strip:240, vacHeater:395, vac:{[M.vgo]:285,[M.vacuumResidue]:350}},
  gasoline:{heater:290, hds:315, strip:125, split:{[M.lightNaphtha]:85,[M.heavyNaphtha]:150},
    iso:160, reform:505, isoSep:40, refSep:42},
  coker:{feed:310, heater:495, drumA:455, drumB:455,
    fractionator:{[M.cokerHeavy]:325,[M.distillate]:230,[M.naphtha]:105,[M.lpg]:90,[M.fuelGas]:90}, over:40, silo:45},
  diesel:{feed:325, hds:345, strip:210, dewax:335, finish:42},
  utility:{water:20,h2in:35,psa:40},psa:{psa:40},
  column:{feed:210,heater:355,tower:atmosphericCuts,cond:40,cool:45,strip:240},
  cracker:{feed:300,heater:465,soaker:450,cond:45,cool:90},
};
const display = new WeakMap();
const unknown = Object.freeze({inlet:null,outlet:null});
const stops = [[20,[77,161,255]], [110,[54,221,200]], [250,[255,204,94]], [380,[255,139,84]], [510,[255,75,105]]];
const palette = Array.from({length:511},(_,t)=>{
  const right=stops.findIndex(([limit])=>t<=limit);
  const a=stops[Math.max(0,right-1)], b=stops[right];
  const f=a===b ? 0 : (t-a[0])/(b[0]-a[0]);
  return '#'+a[1].map((v,i)=>Math.round(v+(b[1][i]-v)*f).toString(16).padStart(2,'0')).join('');
});
export function temperatureColor(t) {
  return Number.isFinite(t) ? palette[Math.max(0,Math.min(510,Math.round(t)))] : '#64758d';
}
function weighted(stock, value, fallback) {
  let total=0, reference=null, heatDelta=0;
  for(let i=0;i<stock.length;i++) if(stock[i]>1e-10) {
    const t=value(i);
    if(!Number.isFinite(t))return null;
    reference??=t;
    total+=stock[i]; heatDelta+=stock[i]*(t-reference);
  }
  return total ? reference+heatDelta/total : fallback;
}
const sourceTemperature = material => material===M.steam ? null : material===M.hydrogen ? 35 : 20;
function portTemperature(record, material) {
  const {node, inlet, active, target}=record;
  // Catalogue balances specify tonnes and yields. Only the intake carries
  // a known upstream temperature; a reactor outlet needs an operating point.
  if(record.massBalanceOnly)return node.equipmentType==='inlet'?inlet:null;
  if (!active && Number.isFinite(node.displayOutletC)) {
    if (target && typeof target==='object') return target[material] ?? node.displayOutletC;
    return node.displayOutletC;
  }
  if (typeof target==='number') return target;
  if (target && Number.isFinite(target[material])) return target[material];
  if (node.process==='source') return sourceTemperature(material);
  if (['crudeTank','productTank','heatedTank','sphere'].includes(node.equipmentType)) return storage.get(material) ?? 20;
  return inlet;
}

export function updateThermalState(world) {
  const online=new Map(world.groups.map(g=>[g.id,effectiveGroupOnline(world,g)]));
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  const records=new Map();
  for(const node of world.nodes) {
    if(node.process==='design') continue;
    const train=node.type==='at' || node.type==='elouAt' ? 'avt' : node.type;
    let target=node.recipe?.train?.deliveryC??processes[train]?.[node.key];
    if(world.studyBasis==='continuous'&&node.process==='transfer'){
      const supplied=node.outputs.map(m=>[m,node.quality?.[m]?.temperatureC]).filter(([,t])=>Number.isFinite(t));
      if(supplied.length)target=Object.fromEntries(supplied);
    }
    const spec=node.recipe && gameProcessSpec(node.type,node.key);
    if(spec){
      const mode=spec.modes[groups.get(node.groupId)?.operatingMode??'normal'];
      if(mode && (target===undefined || typeof target==='number'))target=mode.temperatureC;
      else if(mode && target && typeof target==='object')target=Object.fromEntries(Object.entries(target)
        .map(([i,t])=>[i,t+mode.temperatureC-spec.modes.normal.temperatureC]));
    }
    const massBalanceOnly=node.type?.startsWith('card:') && target===undefined;
    records.set(node.id,{node,target,feeds:[],massBalanceOnly,
      active:node.online!==false && online.get(node.groupId)!==false && (node.rate>0 || node.dischargeRate>0),
      inlet:node.displayInletC ?? (massBalanceOnly?null:weighted(node.stock,i=>storage.get(i) ?? sourceTemperature(i),20))});
  }
  const lines=[];
  for(const edge of world.edges) {
    const source=records.get(edge.from), dest=records.get(edge.to);
    if(!source || !dest || !edge.cells?.length || edge.schematic)continue;
    const last=edge.cells.length-1, stock=edge.cells[last];
    const total=stock.reduce((a,b)=>a+b,0), flow=edge.flow?.[last] ?? 0;
    if(total>1e-10 && flow>0) {
      // The inlet mix follows the actual delivered material. Products leaving
      // different draw-offs on one column retain distinct temperatures.
      for(const i of edge.materials) if(stock[i]>0) dest.feeds.push([source,i,flow*stock[i]/total]);
    }
    lines.push({edge,source});
  }
  // Propagate through passive chains in either construction order. Blend by
  // incoming mass flow (constant specific heat, no independent energy ledger).
  for(let pass=0;pass<records.size;pass++) {
    let residual=0;
    for(const r of records.values()) {
      if(!r.feeds.length)continue;
      let amount=0,heat=0;
      for(const [up,i,rate] of r.feeds) {
        const t=portTemperature(up,i);
        if(!Number.isFinite(t)){amount=0;break;}
        amount+=rate;heat+=rate*t;
      }
      const inlet=amount>0?heat/amount:null;
      if(inlet!==r.inlet)residual=Math.max(residual,inlet==null || r.inlet==null ? Infinity : Math.abs(inlet-r.inlet));
      r.inlet=inlet;
    }
    if(residual<.05)break;
  }
  for(const r of records.values()) {
    const n=r.node;
    if(!n.stock.some(v=>v>1e-10) && !r.active) {display.set(n,unknown);continue;}
    const get=i=>portTemperature(r,i);
    let outlet;
    if(n.recipe?.outputs?.length) {
      const pairs=n.recipe.outputs, total=pairs.reduce((s,[,f])=>s+f,0);
      outlet=pairs.every(([i])=>Number.isFinite(get(i)))?pairs.reduce((s,[i,f])=>s+f*get(i),0)/total:null;
    } else outlet=weighted(n.stock,get,get(n.outputs[0]));
    n.displayInletC=n.process==='source' ? outlet : r.inlet; n.displayOutletC=outlet;
    display.set(n,{inlet:n.displayInletC,outlet});
  }
  for(const {edge,source} of lines) {
    const previous=edge.displayCellC ?? [];
    edge.displayCellC=edge.cells.map((cell,j)=>weighted(cell,i=>{
      if(!edge.groupId && edge.cellQuality?.[j]?.[i])return inventoryQuality(edge,i,j).temperatureC;
      return portTemperature(source,i);
    },null));
    for(let i=0;i<edge.cells.length;i++) if(edge.displayCellC[i]!==null && !edge.flow?.[i] && Number.isFinite(previous[i])) edge.displayCellC[i]=previous[i];
  }
}

export function thermalRange(node) {
  return display.get(node) ?? unknown;
}
export function pipeTemperature(edge,index=0) {
  return edge.displayCellC?.[index] ?? null;
}
export function thermalReadout(object) {
  if(object.type?.startsWith('card:') && !Number.isFinite(thermalRange(object).outlet)){
    const inlet=thermalRange(object).inlet;
    return Number.isFinite(inlet)?'Вход '+Math.round(inlet)+' °C · выход не рассчитан':'Тепловой режим не задан';
  }
  const values=object.cells ? (object.displayCellC || []).filter(Number.isFinite) :
    Object.values(thermalRange(object)).filter(Number.isFinite);
  if(!values.length)return 'Нет данных о температуре';
  const first=Math.round(values[0]), last=Math.round(values[values.length-1]);
  return (first===last ? first : first+' → '+last)+' °C';
}
export function thermalLegendHTML() {
  const gradient=stops.map(([t])=>temperatureColor(t)).join(',');
  return '<span class="thermal-key"><i aria-hidden="true" style="display:inline-block;width:64px;height:5px;border-radius:2px;background:linear-gradient(90deg,'+gradient+')"></i> Температура · 20–510 °C · оценка</span>';
}

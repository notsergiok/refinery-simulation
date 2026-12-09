// Projection of the converged unit ledger onto the original engineering drawing.
// Nothing in this module advances a simulation or infers unmeasured circulation.
import {makeStream} from './quality.mjs';
import {PROCESS_TYPES} from '../process-catalog.mjs';
import {M} from '../scenario-data.mjs';
import {CARD_LIGHT_PATHS} from '../process-light-stages.mjs';
import {CARD_STREAM_PATHS} from '../process-heavy-stages.mjs';

// The boundary recipe gives ONE total for these physically separate named
// connections. The drawing does not state their individual shares.
const pooledPorts={
  '1.02':[['inputs','steam',[1,2]]],
  '1.03':[['outputs','vgo',[0,1]]],
  '2.02':[['inputs','hydrogen',[1,2]]],
  '2.11':[['outputs','water',[3,4]]],
  '5.01':[['inputs','steam',[1,2]]],
  '5.06':[['inputs','air',[0,2]]],
  '5.08':[['inputs','hydrogen',[1,2]]],
  '5.10':[['inputs','water',[1,3]]],
  '6.04':[['inputs','hydrogen',[1,2]]],
  '6.06':[['inputs','hydrogen',[1,2]]],
};
// The specified T/P location may differ from the main conversion ledger site.
const setpointEquipment={'1.05':'e','2.09':'f','5.05':'f','6.08':'r'};
const setpointSegments={'2.09':['f','b'],'5.05':['e','f']};
const own=(o,k)=>Object.hasOwn(o,k);
const sum=list=>list.reduce((a,b)=>a+b,0);
const cache=new WeakMap();

function topology(process) {
  if(cache.has(process))return cache.get(process);
  const model=PROCESS_TYPES[process.id];
  if(!model)throw new RangeError('Неизвестный технологический паспорт '+process.id);
  const paths=model.paths??CARD_LIGHT_PATHS[process.cardId]??CARD_STREAM_PATHS[process.cardId];
  const ports={inputs:[],outputs:[]},pipes=new Map();
  const lines=process.streams.map((s,i)=>{
    const side=s.a==='+'?'inputs':s.b==='-'?'outputs':null;
    const line={id:'line:'+i,name:s.name,kind:s.k,from:s.a,to:s.b,side,origin:'drawing',bindings:[]};
    if(side)ports[side].push(line);
    else {
      const pair=s.a+'>'+s.b;
      if(pipes.has(pair))throw new Error('Возможны несколько параллельных линий '+process.id+' '+pair);
      pipes.set(pair,line);
    }
    return line;
  });
  const pooled=(pooledPorts[process.cardId]??[]).map(([side,material,ordinals])=>{
    const branches=ordinals.map(i=>ports[side][i]);
    const id=side+':'+material;
    if(branches.some(l=>!l))throw new Error('Не найдена ветвь групповой нормы '+id);
    for(const line of branches)line.aggregateId=id;
    return {id,side,material,lineIds:branches.map(l=>l.id)};
  });
  const endpoints=Object.fromEntries(process.equipment.map(e=>[e.id,{inputs:[],outputs:[]}]));
  for(const side of ['inputs','outputs']){
    const incoming=side==='inputs';
    for(const material of Object.keys(process[side])){
      const binding={side,material};
      if(pooled.some(g=>g.id===side+':'+material))continue;
      const port=model[incoming?'inputPorts':'outputPorts'][M[material]];
      let boundary;
      if(Number.isInteger(port))boundary=ports[side][port];
      else if(port?.at && own(endpoints,port.at)){
        boundary={id:'extra:'+side+':'+material,name:port.name,kind:'balance',side,
          from:incoming?'+':port.at,to:incoming?port.at:'-',origin:'balanceSupplement',bindings:[]};
        lines.push(boundary);
      }
      if(!boundary)throw new Error('Не найден порт '+process.id+' '+material);
      boundary.bindings.push(binding);
      const path=paths[side][material],entry=incoming?boundary.to:boundary.from;
      if(!path?.length || path[incoming?0:path.length-1]!==entry)throw new Error('Неверная граница пути '+material);
      for(let i=1;i<path.length;i++){
        const segment=pipes.get(path[i-1]+'>'+path[i]);
        if(!segment)throw new Error('Не найден именованный участок '+process.id+' '+path.slice(i-1,i+1));
        segment.bindings.push(binding);
      }
      // These endpoints anchor the bookkeeping tracer. They do not prove a
      // discrete local reaction or the existence of a pure grade at this point.
      endpoints[incoming?path.at(-1):path[0]][side].push(binding);
    }
  }
  const skeleton={lines,pooled,endpoints};
  cache.set(process,skeleton);
  return skeleton;
}

function readBoundaries(process,consumed,outputs) {
  const values={inputs:consumed,outputs};
  const idle=Object.keys(consumed).length===0 && Object.keys(outputs).length===0;
  for(const side of ['inputs','outputs']){
    const expected=process[side],actual=values[side];
    for(const key of Object.keys(actual))if(!own(expected,key))throw new RangeError('Лишняя среда '+key);
    if(idle)continue;
    for(const material of Object.keys(expected)){
      const s=actual[material];
      if(!s || s.material!==material || !Number.isFinite(s.tph) || s.tph<0 ||
        !Number.isFinite(s.sulfurWtPct) || s.sulfurWtPct<0 || s.sulfurWtPct>100 ||
        !Number.isFinite(s.temperatureC) || !Number.isFinite(s.pressureBar) || s.pressureBar<=0)
        throw new RangeError('Недостаточно данных об учтённом потоке '+material);
    }
  }
  return values;
}
function contribution(binding,values) {
  const s=values[binding.side][binding.material];
  return {material:binding.material,boundary:binding.side,tph:s?.tph??0,
    sulfurTph:s?s.tph*s.sulfurWtPct/100:0,sulfurWtPct:s?.tph?s.sulfurWtPct:null};
}
function commonState(sources,field){
  const first=sources[0]?.[field];
  return sources.length && sources.every(s=>Math.abs(s[field]-first)<1e-8)?first:null;
}
function projectLine(line,values) {
  const basis=line.kind==='power'?'energy':line.aggregateId?'unallocated':!line.bindings.length?'unknown':
    line.side?'boundary':'traced';
  const components=line.bindings.map(b=>{
    const c=contribution(b,values),s=values[b.side][b.material];
    if(line.side){
      c.temperatureC=s?.tph?s.temperatureC:null;
      c.pressureBar=s?.tph?s.pressureBar:null;
    }
    return c;
  });
  const tracedTph=components.length?sum(components.map(c=>c.tph)):null;
  const tracedSulfurTph=components.length?sum(components.map(c=>c.sulfurTph)):null;
  const tracedSulfurWtPct=tracedTph>0?100*tracedSulfurTph/tracedTph:null;
  const sources=line.side?line.bindings.map(b=>values[b.side][b.material]).filter(s=>s?.tph>0):[];
  return {id:line.id,from:line.from,to:line.to,name:line.name,kind:line.kind,origin:line.origin,basis,
    aggregateId:line.aggregateId??null,components,tracedTph,tracedSulfurTph,tracedSulfurWtPct,
    tph:basis==='boundary'?tracedTph:null,sulfurWtPct:basis==='boundary'?tracedSulfurWtPct:null,
    temperatureC:commonState(sources,'temperatureC'),pressureBar:commonState(sources,'pressureBar'),
    stateBasis:sources.length?'boundary':null,energyMW:null};
}
// A scenario specifies only the conserved circulating component, not the
// unmeasured gross duty of a multiphase line or the purge/chemical conversion.
function calibratedLoops(parameters,lines,primaryTph){
  const loops=parameters?.recirculations??[];
  if(!Array.isArray(loops))throw new TypeError('recirculations должен быть массивом');
  const byId=new Map(lines.map(l=>[l.id,l])),ids=new Set(),routes=new Set();
  return loops.map(loop=>{
    if(!loop || typeof loop.id!=='string' || !loop.id.trim() || ids.has(loop.id))
      throw new RangeError('Требуется уникальное обозначение контура');
    ids.add(loop.id);
    if(typeof loop.source!=='string'||!loop.source.trim())throw new RangeError('Укажите источник нормы рецикла '+loop.id);
    if(!Number.isFinite(loop.ratioTperT)||loop.ratioTperT<0)throw new RangeError('Неверная норма рецикла '+loop.id);
    if(!Array.isArray(loop.lineIds) || loop.lineIds.length<2)throw new RangeError('Замкнутому контуру нужны внутренние линии');
    const path=loop.lineIds.map(id=>{
      const l=byId.get(id);
      if(!l || l.origin!=='drawing' || l.from==='+' || l.to==='-' || l.kind==='power')
        throw new RangeError('Недопустимая линия рецикла '+id);
      return l;
    });
    if(path.some((l,i)=>l.to!==path[(i+1)%path.length].from) || new Set(path.map(l=>l.from)).size!==path.length)
      throw new RangeError('Линии должны образовать простой замкнутый направленный контур '+loop.id);
    const signature=JSON.stringify([loop.material,[...loop.lineIds].sort()]);
    if(routes.has(signature))throw new RangeError('Повторная норма для того же сорта и контура '+loop.id);
    routes.add(signature);
    const tph=primaryTph*loop.ratioTperT;
    const knownSulfur=loop.sulfurWtPct!==undefined;
    const stream=makeStream(loop.material,tph,knownSulfur?{sulfurWtPct:loop.sulfurWtPct}:{});
    if(path.some(l=>l.kind==='h2') && stream.phase!=='gas')
      throw new RangeError('Требуется газовая среда для линии водородного контура '+loop.id);
    const sulfurWtPct=knownSulfur?stream.sulfurWtPct:null;
    const sulfurTph=knownSulfur?tph*stream.sulfurWtPct/100:tph===0?0:null;
    const component={id:loop.id,material:stream.material,tph,sulfurTph,sulfurWtPct};
    for(const l of path){
      (l.recirculations??=[]).push({...component});
      l.recirculationTph=(l.recirculationTph??0)+tph;
      if(l.basis==='unknown')l.basis='recirculation';
    }
    return {...component,ratioTperT:loop.ratioTperT,source:loop.source,lineIds:[...loop.lineIds]};
  });
}
function circulatingThrough(lines){
  const measured=lines.filter(l=>l.recirculations?.length);
  return measured.length?sum(measured.map(l=>l.recirculationTph)):null;
}
export function inspectInternals(process,consumed,outputs,mode,thermal=null,parameters={}){
  const selected=typeof mode==='string'?process.modes[mode]:mode??process.modes.normal;
  if(!selected||!Number.isFinite(selected.temperatureC)||!Number.isFinite(selected.pressureBar)||selected.pressureBar<=0)
    throw new RangeError('Неизвестная рабочая точка '+process.id);
  const values=readBoundaries(process,consumed,outputs);
  const model=topology(process);
  const primaryTph=consumed[process.primary]?.tph??0;
  const lines=model.lines.map(line=>projectLine(line,values));
  const recirculations=calibratedLoops(parameters,lines,primaryTph);
  const pointEquipment=setpointEquipment[process.cardId]??process.primaryEquipmentKey;
  const operatingPoint={equipmentId:pointEquipment,location:process.operatingLocation,
    temperatureC:selected.temperatureC,pressureBar:selected.pressureBar,severity:selected.severity,
    basis:'modeSetpoint',active:primaryTph>0};
  const segment=setpointSegments[process.cardId];
  if(segment && primaryTph>0){
    const l=lines.find(l=>l.from===segment[0]&&l.to===segment[1]);
    if(!l)throw new Error('Выбранная точка отсутствует в схеме '+process.id);
    Object.assign(l,{temperatureC:selected.temperatureC,pressureBar:selected.pressureBar,stateBasis:'modeSetpoint'});
  }
  const aggregateBindings=model.pooled.map(pool=>({...pool,...contribution(pool,values)}));
  if(process.cardId==='6.07' && thermal){
    const electrical=lines.find(l=>l.kind==='power' && l.from==='+' && l.to==='e');
    electrical.energyMW=thermal.electricWorkMW;
  }
  if(['5.05','5.06'].includes(process.cardId)){
    const generators=lines.filter(l=>l.kind==='power' && l.to==='-');
    for(const l of generators)l.aggregateId='netGeneration';
    aggregateBindings.push({id:'netGeneration',side:'outputs',material:null,energyMW:thermal?.generatedMW??null,
      lineIds:generators.map(l=>l.id)});
  }
  const thermalServices=Object.fromEntries(Object.entries(thermal?.services??{}).map(([key,row])=>[key,{
    heatingMW:row.heatingMW,coolingMW:row.coolingMW,minTemperatureC:row.minTemperatureC,
    maxTemperatureC:row.maxTemperatureC,equipmentIds:row.equipmentIds,basis:'unitService'}]));
  const equipment=process.equipment.map(item=>{
    const inbound=lines.filter(l=>l.to===item.id),outbound=lines.filter(l=>l.from===item.id);
    const anchor=model.endpoints[item.id];
    const tracedInTph=sum(inbound.map(l=>l.tracedTph??0)),tracedOutTph=sum(outbound.map(l=>l.tracedTph??0));
    const recirculationInTph=circulatingThrough(inbound),recirculationOutTph=circulatingThrough(outbound);
    const hasTraces=[...inbound,...outbound].some(l=>l.components.length);
    return {id:item.id,label:item.label,type:item.type,count:item.count,inventoryUnit:item.inventoryUnit,
      status:!primaryTph?'noProcessFeed':tracedInTph>0||tracedOutTph>0?'withNetTrace':recirculationInTph>0?'withRecirculation':'unmeasured',
      recirculationInTph,recirculationOutTph,
      incomingLineIds:inbound.map(l=>l.id),outgoingLineIds:outbound.map(l=>l.id),
      tracedInTph:hasTraces?tracedInTph:null,tracedOutTph:hasTraces?tracedOutTph:null,
      anchors:{consumed:anchor.inputs.map(b=>contribution(b,values)),produced:anchor.outputs.map(b=>contribution(b,values))},
      operatingPoint:item.id===pointEquipment?operatingPoint:null,
      thermalServiceRefs:Object.keys(thermalServices).filter(k=>thermalServices[k].equipmentIds.includes(item.id))};
  });
  const coverage={};
  for(const l of lines)coverage[l.basis]=(coverage[l.basis]??0)+1;
  return {processId:process.id,primaryTph,operatingPoint,equipment,lines,aggregateBindings,thermalServices,recirculations,coverage};
}

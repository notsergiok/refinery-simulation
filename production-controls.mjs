// Translate a steady-state network solution to an operating point without
// rebuilding apparatus, replacing parcels or resizing transport links.
import {invalidateOperatingPoint} from './engine.mjs';
import {validEtherShare} from './scenario-recipes.mjs';
import {validBlendRatio} from './game-transport-process.mjs';
import {configureSupply} from './game-transport.mjs';

const epsilon=1e-8;
const byId=items=>new Map(items.map(o=>[o.id,o]));
const copy=o=>o==null?o:JSON.parse(JSON.stringify(o));
const reassign=(object,key,value)=>{
  if(value===undefined)delete object[key];
  else object[key]=value;
};
const check=(ok,text='Схема изменилась. Повторите расчёт производственной программы.')=>{
  if(!ok)throw new RangeError(text);
};
function fraction(value){
  check(Number.isFinite(value)&&value>=-epsilon&&value<=1+epsilon,'Загрузка должна быть в пределах 0–100 %.');
  return Math.min(1,Math.max(0,value));
}

// Snapshots survive JSON round trips. Include the configured quality of future
// deliveries, never a vessel's assay or the stock at the moment of planning.
export function snapshotProductionControls(world){
  return {
    version:1,
    groups:world.groups.map(({id,type,operatingMode,dieselStrategy})=>({id,type,operatingMode,dieselStrategy})),
    nodes:world.nodes.map(n=>({id:n.id,groupId:n.groupId,type:n.type,nominalRate:n.nominalRate,setting:n.setting,
      blendRatio:n.blendRatio,etherShare:n.etherShare,...(n.process==='source'?{assayName:n.assayName,sourceQuality:copy(n.sourceQuality)}:{})})),
    edges:world.edges.map(e=>({id:e.id,from:e.from,to:e.to,throughput:e.throughput,
      materials:e.materials?.join(','),targets:copy(e.productionTargets)}))
  };
}

export function setEtherShare(world,groupId,share){
  const mixer=world.nodes.find(n=>n.groupId===groupId&&n.type==='etherDosing'&&n.key==='mixer');
  check(mixer&&validEtherShare(share),'Укажите массовую долю МТБЭ больше нуля и не выше 10 %.');
  mixer.etherShare=share;
  invalidateOperatingPoint(world);
}

export function checkProductionTargets(edge,targets){
  check(targets&&typeof targets==='object'&&!Array.isArray(targets)&&!edge.schematic&&
    Array.isArray(edge.materials)&&Number.isFinite(edge.throughput)&&edge.throughput>0,
    'Не удалось прочитать уставки линии '+edge.id+'.');
  let total=0;
  for(const [key,tph] of Object.entries(targets)){
    const m=Number(key);
    check(Number.isInteger(m)&&String(m)===key&&edge.materials.includes(m),'У линии нет такого потока.');
    check(Number.isFinite(tph)&&tph>=0,'Проверьте расход по линии.');
    total+=tph;
  }
  const cap=edge.throughput*3600;
  check(total<=cap+epsilon*Math.max(1,cap),'Расход превышает пропускную способность линии '+edge.id+'.');
}

export function clearProductionTargets(world){
  for(const edge of world.edges)delete edge.productionTargets;
  invalidateOperatingPoint(world);
}

// Act only at true branches of the same outgoing grade. Parallel internal
// duties (e.g. coke drums and separate diesel quality lanes) have controllers
// of their own. Do not bypass those controllers or close an idle safety path.
function branchSettings(world,rows){
  const edges=byId(world.edges),requested=new Map(),splits=new Map();
  for(const {id,material,rateTph} of rows){
    const edge=edges.get(id);
    check(edge&&Number.isInteger(material)&&Number.isFinite(rateTph)&&rateTph>=-epsilon);
    if(!requested.has(edge))requested.set(edge,{});
    const entry=requested.get(edge);
    check(!Object.hasOwn(entry,material),'Повтор уставки одного потока на линии '+id+'.');
    entry[material]=Math.max(0,rateTph);
    const key=edge.from+'|'+material;
    if(!splits.has(key))splits.set(key,[]);
    splits.get(key).push({edge,material,tph:entry[material]});
  }
  for(const [e,targets] of requested)checkProductionTargets(e,targets);
  const updates=new Map();
  for(const rows of splits.values()){
    if(rows.length<2||rows.every(r=>r.edge.groupId)||rows.every(r=>r.tph===0))continue;
    for(const {edge,material,tph} of rows){
      if(!updates.has(edge))updates.set(edge,{});
      updates.get(edge)[material]=tph;
    }
  }
  return updates;
}

// The LP describes average tonnes, not instantaneous actuator limits. Set
// primary feeds and explicit operator ceilings. Let each dependent stage
// absorb temporary surges (e.g. unloading drums). Keep feedback-controlled
// make-up and the automatic mixer flexible unless explicitly constrained.
export function applyProductionControls(world,controls,{applyBlends=false}={}){
  check(controls&&typeof controls==='object'&&!Array.isArray(controls));
  const {nodes=[],edges=[],blends=[]}=controls;
  check([nodes,edges,blends].every(Array.isArray));
  const equipment=byId(world.nodes),loads=new Map(),ratios=new Map();
  for(const {id,setting,force=false} of nodes){
    const n=equipment.get(id);
    check(n&&n.process!=='design'&&!loads.has(n)&&typeof force==='boolean');
    const target=fraction(setting);
    loads.set(n,force||n.process==='source'&&!n.control?target:n.setting);
  }
  if(applyBlends)for(const {id,ratio} of blends){
    const n=equipment.get(id);
    check(n?.type==='blend'&&n.key==='mixer'&&!ratios.has(n));
    check(ratio===null||validBlendRatio(ratio),'Проверьте отношение изомеризата к риформату.');
    ratios.set(n,ratio??undefined);
  }
  const targets=branchSettings(world,edges);
  const undo=snapshotProductionControls(world);
  // Commit only after the complete request passes validation.
  for(const [n,value] of loads)n.setting=value;
  for(const [n,value] of ratios)reassign(n,'blendRatio',value);
  clearProductionTargets(world);
  for(const [e,value] of targets)e.productionTargets=value;
  return undo;
}

function verifySnapshot(items,rows,validate){
  check(Array.isArray(rows)&&items.length===rows.length);
  const records=byId(rows);
  return items.map(item=>{
    const record=records.get(item.id);
    check(record);
    validate(item,record);
    return [item,record];
  });
}

export function restoreProductionControls(world,undo){
  check(undo?.version===1);
  const groups=verifySnapshot(world.groups,undo.groups,(g,r)=>{
    check(g.type===r.type);
    check(r.operatingMode===undefined||['low','normal','high'].includes(r.operatingMode));
    check(r.dieselStrategy===undefined||['separate','blend'].includes(r.dieselStrategy));
  });
  const nodes=verifySnapshot(world.nodes,undo.nodes,(n,r)=>{
    check(n.type===r.type&&n.groupId===r.groupId&&n.nominalRate===r.nominalRate&&fraction(r.setting)===r.setting);
    if(r.blendRatio!==undefined)check(n.type==='blend'&&n.key==='mixer'&&validBlendRatio(r.blendRatio));
    if(r.etherShare!==undefined)check(n.type==='etherDosing'&&n.key==='mixer'&&validEtherShare(r.etherShare));
    if(r.sourceQuality!==undefined){
      const sample=configureSupply({...n},r.sourceQuality);
      check(sample.material===r.sourceQuality.material&&r.sourceQuality.tph===1);
    }
    if(r.assayName!==undefined)check(n.process==='source'&&typeof r.assayName==='string');
  });
  const lines=verifySnapshot(world.edges,undo.edges,(e,r)=>{
    check(e.from===r.from&&e.to===r.to&&e.throughput===r.throughput&&e.materials?.join(',')===r.materials);
    if(r.targets!==undefined)checkProductionTargets(e,r.targets);
  });
  for(const [g,r] of groups){
    reassign(g,'operatingMode',r.operatingMode);
    reassign(g,'dieselStrategy',r.dieselStrategy);
  }
  for(const [n,r] of nodes){
    n.setting=r.setting;
    reassign(n,'blendRatio',r.blendRatio);
    reassign(n,'etherShare',r.etherShare);
    if(n.process==='source'){
      reassign(n,'assayName',r.assayName);
      reassign(n,'sourceQuality',copy(r.sourceQuality));
    }
  }
  for(const [e,r] of lines)reassign(e,'productionTargets',copy(r.targets));
  invalidateOperatingPoint(world);
}

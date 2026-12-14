import {constructionCost,pipeCost,siteDistance} from './construction.mjs';
import {bindHydrogenReturns,chargeStartup} from './startup-feed.mjs';
import {intakeMaterial,receivedMaterial} from './feed-services.mjs';
import {makeSharedReceivers,allocateReceipts,updateHeaderPriority} from './plant-headers.mjs';
import {dieselDispatchLanes,dieselService} from './diesel-routing.mjs';
import {postMoney,availableFunds} from './game-money.mjs';
import {purchasePrice,operatingPrice} from './project-prices.mjs';
import {advanceCampaign,campaignSlice} from './campaign.mjs';
import {inventoryQuality,rekeyAssay,receiveQuality,mixedAssay,rawQuality,productQuality,passport,supplyQuality,configureSupply} from './game-transport.mjs';
import {attachProcesses,refreshProcesses,processWork,operatingCase,validBlendRatio} from './game-transport-process.mjs';
import {gameProcessSpec} from './game-process.mjs';
import {meterSale,meterReaction,meterOffsite,meterPipe} from './game-transport-sample.mjs';
import {saleOffer} from './game-transport-market.mjs';
import {createProductParkControls,prepareProductPark,setProductParkStrategy as updateStrategy} from './game-product-park.mjs';
import {beginLedger,resetLedger,recordProcessing,recordTransaction,advanceLedgerTime,DAY_SECONDS,bindPipeHistory} from './game-ledger.mjs';
export {inventoryQuality};
import {GROUP_TYPES, INITIAL_GROUPS, INITIAL_LINKS} from './plant.mjs';
import {sizedGroupSpec,connectionDesignRate,adjustableProcessLine} from './game-sizing.mjs';
import {ratedProduct} from './gas-capacity.mjs';
import {designGroupSpec, insertBlueprint, isBlueprintType} from './blueprint.mjs';
export {GROUP_TYPES};
// Fixed one-second balances. Inventories are tonnes, cash flows are roubles.
// Crude is a lumped feed blend. The column resolves its assay into sale fractions.
import {M, MATERIALS, COLORS, PRICES, MATERIAL_PHASES} from './scenario-data.mjs';
export {MATERIALS, COLORS, PRICES, MATERIAL_PHASES};
const ALL = MATERIALS.map((_, i) => i);

// NPZ_data.json, balances R01 and R11. Published masses in tonnes per
// 100 t feed, grouped here without re-normalizing or discarding any product.
// R01 keeps dry gas separate from LPG. R11 only reports C1–C4 together;
// send this whole mixed gas stream to fuel gas service with no inferred LPG cut.
const assay = [0, 0.1, 14.15 + 1.2, 20.27 + 11.94 + 12.65, 38.79, 0, 0.9];
const visbreaking = [0, 2.5, 5.9, 13.5, 0, 78.1, 0];
function legacyRecipe(source, feed, percentages, cost) {
  const yields = MATERIALS.map((_, i) => (percentages[i] ?? 0) / 100);
  return {source, inputs:[[feed, 1]], outputs:yields.flatMap((v,i) => v > 0 ? [[i,v]] : []),
    yields, cost, distillation:source === 'R01'};
}
const distillationRecipe = legacyRecipe('R01', 0, assay, 1750);
// The buildable legacy train, unlike its archived single-node R01 batch,
// has a physical side draw. Live coefficients follow the actual feed assay.
const columnRecipe = legacyRecipe('R01', 0, {...assay,[M.distillate]:11.94+12.65,[M.kerosene]:20.27}, 1750);
const visbreakingRecipe = legacyRecipe('R11', 4, visbreaking, 3000);

// NPZ_I_data.json, 6 Mt/y case, 1.02: 8,000 operating h/y, 750 t/h design.
// NPZ_data.json, units[VSB].capacity.quantiles[2] is a fleet median (Mt/y).
// Using the same operating year is a composite scenario assumption.
const secondsPerOperatingYear = 8000 * 3600;
const crudeRate = 6e6 / secondsPerOperatingYear;
const visbreakingRate = 1.20534375e6 / secondsPerOperatingYear;
export const TYPES = {
  source: {label: 'Приём нефти', prefix: 'S', cost: 400000, capacity: 25, rate: crudeRate, inputs: [], outputs: [0]},
  column: {label: 'Колонна перегонки', prefix: 'C', cost: 1400000, capacity: 35, rate: crudeRate,
    inputs: [0], outputs: [1, 2, 3, 4, 6], recipe: distillationRecipe},
  cracker: {label: 'Висбрекинг', prefix: 'K', cost: 1900000, capacity: 25, rate: visbreakingRate,
    inputs: [4], outputs: [1, 2, 3, 5], recipe: visbreakingRecipe},
  tank: {label: 'Резервуар', prefix: 'T', cost: 230000, capacity: 140, rate: 0.3, inputs: ALL, outputs: ALL},
  market: {label: 'Отгрузка', prefix: 'M', cost: 300000, capacity: 25, rate: 0.4, inputs: ALL, outputs: []}
};
const pipeState = () => [0, 0, 0, 0];
const empty = () => Array(MATERIALS.length).fill(0);
const sum = a => a.reduce((total, mass) => total + mass, 0);
const edgeMass = edge => edge.cells.reduce((total, cell) => total + sum(cell), 0);
const inventory = world => world.nodes.reduce((total, node) => total + sum(node.stock), 0)
  + world.edges.reduce((total, edge) => total + edgeMass(edge), 0);
const topology = new WeakMap();
const pipeJournal = new WeakMap();
// Forecast calibration is keyed to the graph. Batch changes to a set of
// operating controls must also invalidate an already sampled campaign.
export function invalidateOperatingPoint(world) { topology.delete(world); }

function accepts(kind, material) {
  const phase = MATERIAL_PHASES[material];
  return (kind === 'all' && phase !== 'solid') || phase === kind || (kind === 'liquid' && phase === 'heavy');
}

function requireNode(world, id) {
  const node = world.nodes.find(n => n.id === id);
  if (!node) throw new Error('Установка не найдена.');
  return node;
}

function purchase(world, cost) {
  if (availableFunds(world) < cost) throw new Error('Недостаточно средств на строительство.');
  beginLedger(world);
  postMoney(world,'cash',-cost);
  postMoney(world,'construction',cost);
}

function makeNode(world, type, groupId, spec, x, y, nominalRate) {
  const recipe = spec.recipe ?? (spec.process === 'column' ? columnRecipe :
    spec.process === 'visbreak' ? visbreakingRecipe : null);
  const overlap = recipe?.inputs.filter(([i]) => recipe.outputs.some(([j]) => j === i)).map(([i]) => i) ?? [];
  const node = {
    id:(TYPES[type]?.prefix || 'A') + '-' + world.nextId++, type, groupId,
    key:spec.key, label:spec.label, equipmentType:spec.equipmentType, process:spec.process,
    ...(spec.cardId ? {cardId:spec.cardId,apparatusId:spec.apparatusId,stageName:spec.stageName} : {}),
    description:spec.description ?? null, recipe, capacity:spec.capacity, nominalRate:spec.nominalRate ?? nominalRate,
    // Nameplate for a reaction is expressed per tonne of recipe basis.
    // Product-side piping also transports the mass of all co-feeds.
    outputRateFactor:spec.outputRateFactor ?? (recipe ? recipe.outputs.reduce((t,[,q]) => t + q,0) : 1),
    residence:spec.residence ?? 1, price:spec.price ?? null, online:true,
    inputs:[...spec.inputs], outputs:[...spec.outputs], x, y, stock:empty(), rate:0, setting:spec.setting ?? 1,
    drumSlot:spec.drumSlot ?? null, drumPhase:spec.drumSlot == null ? null : 'fill',
    travel:0, travelRate:0, dischargeRate:0, soldTonnes:0, processedTonnes:0, overlap,
    // If feed and product share a material index, keep a sub-ledger inside the
    // total stock. Fresh feed must go through the reactor before it is dispatched.
    finished:overlap.length ? empty() : null
  };
  if (recipe?.inputs.length > 1) {
    const basis = recipe.inputs.reduce((total,[,coefficient]) => total + coefficient,0);
    node.feedLimits = recipe.inputs.map(([i,coefficient]) => [i,spec.capacity * coefficient / basis]);
  }
  if(spec.limits?.length) {
    node.feedLimits=spec.limits.map(pair=>[...pair]);
    node.compartmentLimits=Object.fromEntries(node.feedLimits);
  }
  if(recipe?.coupled)node.reactionExtent=0;
  world.nodes.push(node);
  return node;
}

// Single-unit API retained for callers building a custom flowsheet.
export function addNode(world, type, x, y) {
  if (!Object.prototype.hasOwnProperty.call(TYPES, type)) throw new Error('Неизвестная установка.');
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Укажите место на схеме.');
  const desc = TYPES[type];
  purchase(world,constructionCost(world,type,desc.rate*3600,desc.cost));
  const process = {source:'source', column:'column', cracker:'visbreak', tank:'transfer', market:'sale'}[type];
  const node = makeNode(world, type, null, {...desc, key:type, equipmentType:type, process}, x, y, desc.rate);
  topology.delete(world);
  return node;
}

const checkedGroups = new WeakSet();

function checkGroupSpec(spec) {
  if (checkedGroups.has(spec)) return;
  const byKey = new Map(spec.units.map(stage => [stage.key,stage]));
  if (byKey.size !== spec.units.length) throw new Error('В описании блока повторяется обозначение аппарата.');
  for (const stage of spec.units) {
    if (!stage.recipe) continue;
    const {inputs,outputs} = stage.recipe;
    const sideMass = rows => rows.reduce((total,[i,quantity]) => {
      if (!Number.isInteger(i) || i < 0 || i >= MATERIALS.length || !Number.isFinite(quantity) || quantity <= 0)
        throw new Error('Некорректный коэффициент рецепта: ' + stage.label);
      return total + quantity;
    },0);
    const balance=sideMass(inputs)-sideMass(outputs);
    if (!stage.recipe.coupled && (!inputs.length || !outputs.length || Math.abs(balance)>1e-8))
      throw new Error('Рецепт не замыкает материальный баланс: ' + stage.label);
  }
  if(spec.cardId) {
    for(const dir of ['inputs','outputs']){
      const actual=empty(),expected=empty();
      for(const [i,q] of spec.recipe[dir])expected[i]+=q;
      for(const stage of spec.units)for(const [i,q] of stage.recipe?.[dir]??[])actual[i]+=q;
      if(actual.some((v,i)=>Math.abs(v-expected[i])>1e-8)) throw new Error('Незамкнутая граница '+spec.cardId);
    }
    if(Math.abs(sum(spec.recipe.inputs.map(r=>r[1]))-sum(spec.recipe.outputs.map(r=>r[1])))>1e-8)
      throw new Error('Незамкнутый общий баланс '+spec.cardId);
  }
  for (const pipe of spec.links) {
    const upstream = byKey.get(pipe.from), downstream = byKey.get(pipe.to);
    if (!upstream || !downstream || upstream === downstream) throw new Error('Неизвестный порт в описании блока.');
    if (pipe.schematic) continue;
    const possible = upstream.outputs.filter(i => downstream.inputs.includes(i) && accepts(pipe.kind,i));
    selectedProducts(possible, pipe.materials);
  }
  checkedGroups.add(spec);
}

export function buildGroup(world, type, x, y, options = {}) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Укажите место на схеме.');
  const blueprint = isBlueprintType(type) && !GROUP_TYPES[type];
  const spec = options.capacityTph!==undefined ? sizedGroupSpec(type,options.capacityTph,world) : blueprint ? designGroupSpec(type) : GROUP_TYPES[type];
  if (!spec || !Number.isFinite(spec.width)) throw new Error('Неизвестный технологический блок.');
  if (world.groups.some(g => Math.abs(g.x - x) * 2 < g.width + spec.width &&
      Math.abs(g.y - y) * 2 < g.height + spec.height))
    throw new Error('Для этого блока нужна свободная площадка.');
  if (blueprint) {
    const group = insertBlueprint(world, type, x, y, MATERIALS.length);
    topology.delete(world);
    return group;
  }
  checkGroupSpec(spec);
  purchase(world,constructionCost(world,type,spec.sizing?.capacityTph,spec.cost));
  return instantiateGroup(world,type,x,y,spec);
}

// Site-specific design equipment uses the same port, inventory, pipe and
// transaction model as a standard catalogue block. Its complete recipe and
// exposed media travel with the project, including across worker boundaries.
export function installTrain(world,type,x,y,spec){
  checkGroupSpec(spec);
  const recipe=spec.units.find(n=>n.recipe?.train)?.recipe;
  purchase(world,constructionCost(world,type,spec.sizing?.capacityTph,spec.cost,recipe));
  const g=instantiateGroup(world,type,x,y,spec);
  for(const node of world.nodes)if(node.groupId===g.id){
    node.externalMedia=spec.externalMedia[node.key]??{inputs:[],outputs:[]};
  }
  return g;
}

function instantiateGroup(world,type,x,y,spec) {
  const group = {id:'B-' + world.nextId++, type, label:spec.label, x,y,
    width:spec.width, height:spec.height, reference:spec.reference, online:true};
  if(spec.sizing)group.sizing=spec.sizing;
  if(spec.cardId) Object.assign(group,{cardId:spec.cardId,qualitative:false});
  world.groups.push(group);
  const units = new Map();
  const equipmentCounts = new Map(spec.sizing?.equipment.map(e=>[e.key,e.count]));
  for (const stage of spec.units) {
    const node = makeNode(world, type, group.id, stage, x + stage.x, y + stage.y, spec.nominalRate);
    if (equipmentCounts.has(stage.key)) node.equipmentCount=equipmentCounts.get(stage.key);
    units.set(stage.key, node);
  }
  for (const stage of spec.units) {
    if (!stage.control) continue;
    const {target,low,high} = stage.control;
    units.get(stage.key).control = {targetId:units.get(target).id,low,high};
  }
  for (const pipe of spec.links) {
    const from=units.get(pipe.from), to=units.get(pipe.to);
    if(pipe.schematic) {
      world.edges.push({id:'L-'+world.nextId++,from:from.id,to:to.id,kind:'design',groupId:group.id,
        label:pipe.label,streamType:pipe.streamType,schematic:true,cells:[],rate:0});
    } else makePipe(world,from,to,pipe.kind,group.id,pipe);
  }
  topology.delete(world);
  return group;
}

// Project drawings stored no model inventory. Reuse their site coordinates,
// public IDs and manual switches when promoting them to working equipment,
// leaving the surrounding plant's capital and material ledger untouched.
export function upgradeCardGroup(world,group) {
  if(!group?.cardId || !group.qualitative) return group;
  const type='card:'+group.cardId,spec=GROUP_TYPES[type];
  if(!spec) throw new Error('Неизвестная сохранённая карточка: '+group.cardId);
  checkGroupSpec(spec);
  const previous=world.nodes.filter(n=>n.groupId===group.id);
  const oldNodes=new Map(previous.map(n=>[n.apparatusId??n.key,n]));
  const oldEdges=world.edges.filter(e=>e.groupId===group.id);
  const oldLinks=new Map(oldEdges.map(e=>[[e.from,e.to,e.label].join('|'),e]));
  const promoted=instantiateGroup(world,type,group.x,group.y,spec);
  const ids=new Map(),restoredNodes=new Map();
  for(const n of world.nodes.filter(n=>n.groupId===promoted.id)) {
    const before=oldNodes.get(n.key);
    ids.set(n.id,before?.id??n.id);
    n.id=ids.get(n.id);n.groupId=group.id;
    restoredNodes.set(n.id,n);
    if(before){n.x=before.x;n.y=before.y;n.online=before.online!==false;
      if(before.siteX!=null){n.siteX=before.siteX;n.siteY=before.siteY;}}
  }
  for(const e of world.edges.filter(e=>e.groupId===promoted.id)) {
    e.from=ids.get(e.from);e.to=ids.get(e.to);e.groupId=group.id;
    const key=[e.from,e.to,e.label].join('|'),saved=oldLinks.get(key);
    if(saved){e.id=saved.id;oldLinks.delete(key);}
    if(!e.schematic){
      const oldCapacity=e.cellCapacity;
      e.transit=Math.max(4,siteDistance(restoredNodes.get(e.from),restoredNodes.get(e.to))/24);
      e.cellCapacity=e.throughput*e.transit/e.cells.length;
      if(e.compartmentLimits)for(const m of e.materials)e.compartmentLimits[m]*=e.cellCapacity/oldCapacity;
    }
  }
  const removeNodes=new Set(previous),removeEdges=new Set(oldEdges);
  world.nodes=world.nodes.filter(n=>!removeNodes.has(n));world.edges=world.edges.filter(e=>!removeEdges.has(e));
  world.groups.splice(world.groups.indexOf(promoted),1);
  Object.assign(group,{type,qualitative:false,reference:spec.reference,width:spec.width,height:spec.height,online:group.online!==false});
  topology.delete(world);
  return group;
}

export function transportable(a, b, kind) {
  if (a.id === b.id || !['all','liquid','heavy','gas','solid'].includes(kind)) return [];
  return a.outputs.filter(i => b.inputs.includes(i) && accepts(kind,i));
}

// A process vessel may carry several internal streams, although only one
// product crosses the battery limit through the external port at that vessel.
export function portMaterials(node, direction) {
  if(node.externalMedia)return node.externalMedia[direction];
  const descriptor = GROUP_TYPES[node.type];
  const ports = descriptor?.ports;
  if (node.groupId && ports && !ports[direction].includes(node.key)) return [];
  return descriptor?.externalMedia?.[direction]?.[node.key] ?? node[direction];
}

// The line has the designation of its delivered source lot. At an external
// battery limit the receiver may classify that same lot into its feed pool.
function connectableMaterials(a,b,kind) {
  if(a.groupId===b.groupId)return transportable(a,b,kind);
  if(!['all','liquid','heavy','gas','solid'].includes(kind))return [];
  const inputs=portMaterials(b,'inputs');
  return portMaterials(a,'outputs').filter(i=>accepts(kind,i) && intakeMaterial(b,i,inputs)!=null);
}

export function validReceiptMapping(edge,from,to) {
  // Only a declared internal return may change the service of a cut within
  // the battery limit. Restoring a forged mapping would corrupt both stocks.
  if(edge.groupId && from && to){
    const spec=GROUP_TYPES[from.type]?.links?.find(l=>l.from===from.key&&l.to===to.key&&l.receivedAs);
    if(spec)return from.type===to.type && from.groupId===edge.groupId && to.groupId===edge.groupId &&
      edge.kind===spec.kind && edge.priority===spec.priority && edge.materials?.length===spec.materials.length &&
      Object.keys(edge.receivedAs??{}).length===Object.keys(spec.receivedAs).length &&
      spec.materials.every(m=>edge.materials.includes(m)&&receivedMaterial(edge,m)===spec.receivedAs[m]);
  }
  if(edge.receivedAs===undefined){
    // Existing saves use the literal material at both ends. A removed or
    // truncated alias map must not inject an unknown grade into the receiver.
    return Boolean(edge.groupId || edge.schematic) || !Array.isArray(edge.materials) ||
      edge.materials.every(m=>to?.inputs?.includes(m));
  }
  if(!edge.receivedAs || typeof edge.receivedAs!=='object' || Array.isArray(edge.receivedAs) ||
     !from || !to || edge.groupId || from.groupId===to.groupId || !Array.isArray(edge.materials))return false;
  const outputs=portMaterials(from,'outputs'),inputs=portMaterials(to,'inputs');
  if(!edge.materials.every(m=>outputs.includes(m) && accepts(edge.kind,m) &&
       receivedMaterial(edge,m)===intakeMaterial(to,m,inputs)))return false;
  return Object.entries(edge.receivedAs).every(([key,target])=>{
    const m=Number(key);
    return Number.isInteger(m) && String(m)===key && edge.materials.includes(m) && outputs.includes(m) &&
      Number.isInteger(target) && inputs.includes(target) && intakeMaterial(to,m,inputs)===target;
  });
}

function availableProducts(world, a, b, kind) {
  let offered=connectableMaterials(a,b,kind);
  if(a.groupId!==b.groupId && offered.some(dieselService)){
    const lanes=dieselDispatchLanes(world);
    offered=offered.filter(i=>lanes.compatible(a,b,i));
  }
  for (const edge of world.edges) {
    if (edge.from !== a.id || edge.to !== b.id || edge.schematic) continue;
    const occupied = edge.materials ?? offered;
    for (const i of occupied) {
      const index = offered.indexOf(i);
      if (index >= 0) offered.splice(index,1);
    }
  }
  return offered;
}

export function connectionOptions(world, from, to, kind = 'all') {
  const a = world.nodes.find(n => n.id === from);
  const b = world.nodes.find(n => n.id === to);
  return a && b ? availableProducts(world, a,b,kind) : [];
}

export function connectionCandidates(world, from, kind = 'all') {
  const a = requireNode(world,from);
  return world.nodes.flatMap(b => {
    const materials = availableProducts(world,a,b,kind);
    return materials.length ? [{nodeId:b.id,materials}] : [];
  });
}

function selectedProducts(options, materials) {
  if (materials === undefined) materials = options;
  if (!Array.isArray(materials) || materials.length === 0 || !materials.every(i => options.includes(i)))
    throw new Error('Для этой линии нет совместимых свободных потоков.');
  return [...new Set(materials)];
}

// A catalogue's hydrogen battery-limit meter may be separate from the
// reaction node. Size its branch against the reagent yield or requirement.
function boundaryDuty(world,node,material,side) {
  const descriptor=GROUP_TYPES[node.type];
  const ratio=descriptor?.recipe?.[side]?.find(([i])=>i===material)?.[1];
  if(ratio!=null && descriptor.ports[side].includes(node.key)){
    const group=world.groups.find(g=>g.id===node.groupId);
    return (group?.sizing?group.sizing.capacityTph/3600:descriptor.nominalRate)*ratio;
  }
  const local=node.recipe?.[side]?.find(([i])=>i===material)?.[1];
  if(local!=null)return node.nominalRate*local;
  if(descriptor?.header || node.process==='source')return node.nominalRate;
  return null;
}

function pipeRating(world,a,b,kind,groupId,materials,receivedAs,spec={}) {
  // Size dedicated hydrogen branches to their service. Otherwise the tiny
  // reagent flows would disappear into an oil-sized pipe inventory for hours
  // before pressure feedback reached the make-up valve.
  let throughput = (spec.throughput ?? (kind === 'gas' ? 0.12 : 0.32))*(spec.designScale??1);
  if(!groupId&&!spec.throughput&&world.groups.some(g=>g.sizing&&(g.id===a.groupId||g.id===b.groupId)))
    throughput=Math.max(throughput,connectionDesignRate(a,b,materials,materials.map(m=>receivedAs[m]??m)));
  if (!spec.throughput && materials.length === 1 && materials[0] === M.hydrogen) {
    const rates=[boundaryDuty(world,b,M.hydrogen,'inputs'),boundaryDuty(world,a,M.hydrogen,'outputs')].filter(q=>q!=null);
    if(rates.length)throughput=Math.min(throughput,1.5*Math.min(...rates));
  }
  return throughput;
}

function makePipe(world, a, b, kind, groupId, spec = {}) {
  const length = siteDistance(a,b);
  const transit = Math.max(4, length / 24);
  const materials = selectedProducts(connectableMaterials(a,b,kind),spec.materials);
  const receivedAs={...spec.receivedAs};
  if(a.groupId!==b.groupId){
    const inputs=portMaterials(b,'inputs');
    for(const m of materials){
      const accepted=intakeMaterial(b,m,inputs);
      if(accepted!==m)receivedAs[m]=accepted;
    }
  }
  const throughput=pipeRating(world,a,b,kind,groupId,materials,receivedAs,spec);
  const edge = {
    id: 'L-' + world.nextId++, from:a.id, to:b.id, kind, groupId, materials, spillAbove:spec.spillAbove ?? null, label:spec.label ?? null, rate: 0, throughput, transit,
    ...(spec.priority ? {priority:spec.priority} : {}),
    ...(Object.keys(receivedAs).length?{receivedAs}:{}),
    cells: Array.from({length: 4}, empty), flow: pipeState(), travelRate: pipeState(), travel: pipeState(),
    cellCapacity: throughput * transit / 4
  };
  if(materials.length>1 && (spec.weights || b.compartmentLimits || a.compartmentLimits)) {
    const weights=new Map(spec.weights ?? materials.map(i=>[i,b.compartmentLimits?.[receivedMaterial(edge,i)]??a.compartmentLimits?.[i]??1]));
    const total=sum(materials.map(i=>weights.get(i)));
    edge.compartmentLimits=Object.fromEntries(materials.map(i=>[i,edge.cellCapacity*weights.get(i)/total]));
  }
  world.edges.push(edge);
  return edge;
}



export function lineCost(from, to, world) {
  return pipeCost(from,to,world);
}

export function connect(world, from, to, kind = 'all', materials, options = {}) {
  const a = requireNode(world, from);
  const b = requireNode(world, to);
  if (from === to) throw new Error('Выберите другую установку.');
  const selected = selectedProducts(availableProducts(world,a,b,kind), materials);
  if(options.receiptPriority!=null && (!['normal','surplus'].includes(options.receiptPriority) || selected.length!==1 || a.groupId===b.groupId))
    throw new Error('Приоритет подачи задаётся отдельной внешней линии одного сорта.');
  if(options.receiptPriority==='surplus' && world.edges.some(e=>!e.groupId && e.to===to && e.materials.length>1 &&
    e.materials.some(m=>receivedMaterial(e,m)===intakeMaterial(b,selected[0],portMaterials(b,'inputs')))))
    throw new Error('Для переключения основной и резервной подачи нужны отдельные линии одного сорта.');
  if(options.priority!=null && !['metered','normal','branch','surplus'].includes(options.priority)) throw new Error('Неизвестный приоритет линии.');
  if(options.throughput!=null && (!Number.isFinite(options.throughput) || options.throughput<=0))
    throw new Error('Пропускная способность линии должна быть положительной.');
  if(options.spillAbove!=null && (!Number.isFinite(options.spillAbove) || options.spillAbove<0 || options.spillAbove>1))
    throw new Error('Порог отбора должен быть в пределах от 0 до 1.');
  purchase(world, lineCost(a,b,world));
  const edge = makePipe(world,a,b,kind,a.groupId === b.groupId ? a.groupId : null,{materials:selected,spillAbove:options.spillAbove,throughput:options.throughput,priority:options.priority});
  if(options.receiptPriority)edge.headerInletPriority=options.receiptPriority;
  if(a.groupId!==b.groupId && selected.some(dieselService))dieselDispatchLanes(world).reserve();
  topology.delete(world);
  return edge;
}

export function setHeaderPriority(world,id,edgeId,priority){
  const value=updateHeaderPriority(world,id,edgeId,priority);
  topology.delete(world);
  return value;
}

export function fillPercent(node) {
  return node.capacity > 0 ? Math.max(0, Math.min(100,sum(node.stock) * 100 / node.capacity)) : 0;
}

function lookupGroup(world, groupOrId) {
  return typeof groupOrId === 'string' ? world.groups.find(g => g.id === groupOrId) : groupOrId;
}

// Only explicitly linked project services interlock quantitative groups.
// Dependency direction is restricted to prevent cycles between production units.
export function serviceBlockers(world, groupOrId) {
  const group = lookupGroup(world,groupOrId);
  if (!group || !world.serviceDependencies?.length) return [];
  return world.serviceDependencies
    .filter(link => link.dependentId === group.id)
    .map(link => lookupGroup(world,link.serviceId))
    .filter(service => service?.online === false);
}

export function effectiveGroupOnline(world, groupOrId) {
  const group = lookupGroup(world,groupOrId);
  return Boolean(group && group.online !== false && serviceBlockers(world,group).length === 0);
}

export function setServiceDependency(world, serviceId, dependentId, enabled) {
  const service = lookupGroup(world,serviceId);
  const dependent = lookupGroup(world,dependentId);
  const links = world.serviceDependencies ??= [];
  const existing = links.findIndex(link => link.serviceId === serviceId && link.dependentId === dependentId);
  // An old project card can still appear as the provider of an existing
  // dependency after conversion to a working unit.
  if ((!service?.qualitative && existing < 0) || !dependent || dependent.qualitative || typeof enabled !== 'boolean')
    throw new Error('Выберите справочный объект обслуживания и работающую по расчётной модели установку.');
  if (enabled && existing < 0) links.push({serviceId, dependentId});
  if (!enabled && existing >= 0) links.splice(existing,1);
  if (!effectiveGroupOnline(world,dependent)) isolate(world,world.nodes.filter(n => n.groupId === dependentId));
  topology.delete(world);
}

export function isNodeOnline(world, nodeOrId) {
  const node = typeof nodeOrId === 'string' ? requireNode(world,nodeOrId) : nodeOrId;
  return node.online !== false && (!node.groupId || effectiveGroupOnline(world,node.groupId));
}

function isolate(world, nodes) {
  const ids = new Set(nodes.map(n => n.id));
  for (const node of nodes) {
    node.rate = 0;
    node.dischargeRate = 0;
    node.travelRate = 0;
  }
  for (const e of world.edges) {
    if (!ids.has(e.from) && !ids.has(e.to)) continue;
    e.rate = 0;
    e.flow?.fill(0);
    e.injectionRates?.fill(0);e.deliveryRates?.fill(0);
    e.travelRate?.fill(0);
  }
}

export function setNodeOnline(world, id, online) {
  const n = requireNode(world,id);
  if (typeof online !== 'boolean') throw new Error('Недоступный режим аппарата.');
  n.online = online;
  if (!online) isolate(world,[n]);
  topology.delete(world);
}

export function setGroupOnline(world, id, online) {
  const group = world.groups.find(g => g.id === id);
  if (!group || typeof online !== 'boolean') throw new Error('Недоступный режим установки.');
  group.online = online;
  if (!online) {
    const ids = new Set([id,...(world.serviceDependencies ?? [])
      .filter(link => link.serviceId === id).map(link => link.dependentId)]);
    isolate(world,world.nodes.filter(n => ids.has(n.groupId)));
  }
  topology.delete(world);
}

export function setSourceQuality(world,nodeId,overrides) {
  const result=configureSupply(requireNode(world,nodeId),overrides);
  topology.delete(world);
  return result;
}
export function setBlendRatio(world,id,ratio){
  const mixer=world.nodes.find(n=>n.groupId===id&&n.type==='blend'&&n.key==='mixer');
  if(!mixer)throw new RangeError('Нет смесителя изомеризата и риформата');
  if(ratio===null)delete mixer.blendRatio;
  else if(validBlendRatio(ratio))mixer.blendRatio=ratio;
  else throw new RangeError('Массовое отношение изомеризата к риформату должно быть от 0,05 до 12.');
  topology.delete(world);
}
export function setProductParkStrategy(world,id,strategy) {
  const result=updateStrategy(world,id,strategy);
  topology.delete(world);
  return result;
}
// A replay loads measured inventories without taking a physical solver step.
export function refreshDisplayProcesses(world){
  const active=topology.get(world);
  if(active)refreshProcesses(active);
}
export function getOperatingCase(world,nodeOrGroup) {
  graph(world);
  const id=typeof nodeOrGroup==='string'?nodeOrGroup:nodeOrGroup?.id;
  const n=world.nodes.find(n=>n.id===id)??world.nodes.find(n=>n.groupId===id && n.recipe && (!n.recipe.coupled||n.recipe.primaryBasis));
  return n?operatingCase(n):null;
}
export function setOperatingMode(world,id,mode) {
  const group=lookupGroup(world,id);
  if(!group || !['low','normal','high'].includes(mode))throw new Error('Неизвестный технологический режим.');
  const active=graph(world);
  const supported=active.operations.some(op=>op.group===group) || world.nodes.some(n=>n.groupId===group.id && n.recipe && gameProcessSpec(n.type,n.key));
  if(!supported)throw new Error('У этой группы нет технологических режимов.');
  group.operatingMode=mode;
  topology.delete(world);
  return mode;
}
export const setProcessMode=setOperatingMode;

function rateExistingPipe(edge,throughput){
  const old=edge.cellCapacity;
  edge.throughput=throughput;
  edge.cellCapacity=Math.max(throughput*edge.transit/edge.cells.length,...edge.cells.map(sum));
  if(edge.compartmentLimits){
    for(const m of edge.materials)
      edge.compartmentLimits[m]=Math.max(edge.compartmentLimits[m]*edge.cellCapacity/old,...edge.cells.map(c=>c[m]));
    edge.cellCapacity=Math.max(edge.cellCapacity,sum(Object.values(edge.compartmentLimits)));
  }
}

const primaryTypes=new Set(['avt','elouAt','at','column','card:1.01','card:1.02','card:1.03']);
export const isPrimaryPlant=type=>primaryTypes.has(type);

// A VDU is sized on atmospheric residue. Only the vacuum section within
// the integrated complex takes a fraction of that group's crude rating.
function primaryDuty(world,n,m,side){
  const {type}=n;
  if(!isPrimaryPlant(type)&&type!=='source'&&type!=='import:crude')
    return boundaryDuty(world,n,m,side)??n.nominalRate;
  const g=world.groups.find(group=>group.id===n.groupId),base=GROUP_TYPES[type];
  const rate=g?.sizing?.capacityTph/3600||base.nominalRate;
  if(base.recipe)return rate*(base.recipe[side].find(([i])=>i===m)?.[1]??0);
  if(m===M.crude)return rate;
  let duty=0;
  for(const stage of base.units){
    const recipe=stage.recipe??(stage.process==='column'?columnRecipe:null);
    if(!recipe)continue;
    const factor=stage.key==='vac'?base.units.find(u=>u.key==='tower').recipe.outputs
      .find(([i])=>i===M.atmosphericResidue)[1]:1;
    // The undrawn kerosene side cut returns to the distillate outlet.
    for(const [i,q] of recipe[side])if(m===i||m===M.distillate&&i===M.kerosene)duty+=factor*q;
  }
  return rate*duty;
}

// Automatic routing records the selected medium on each dedicated line.
// Preserve metered splits, explicit manual restrictions and parallel process
// allocations. A shared import header may have one branch per consumer.
function expandPrimaryLines(world,id){
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  for(const e of world.edges){
    const a=nodes.get(e.from),b=nodes.get(e.to);
    if(a.groupId!==id&&b.groupId!==id)continue;
    if(!isPrimaryPlant(a.type)&&!isPrimaryPlant(b.type))continue;
    if(!adjustableProcessLine(e,b))continue;
    const m=e.materials[0],input=receivedMaterial(e,m);
    const source=GROUP_TYPES[a.type]?.boundaryMode==='import'||a.type==='source';
    if(!source&&world.edges.some(p=>p!==e&&p.from===e.from&&!p.groupId&&p.priority!=='surplus'&&p.materials?.includes(m)))continue;
    const target=Math.min(primaryDuty(world,a,m,'outputs'),primaryDuty(world,b,input,'inputs'));
    if(target>e.throughput)rateExistingPipe(e,target);
  }
}

// Resize the source and its own pumping train together. Occupied storage and
// manual external routes keep their contents and independent design limits.
export function resizeCrudeIntake(world,id,capacityTph) {
  const group=world.groups.find(g=>g.id===id);
  if(!group){
    // Older sites may have a stand-alone custody meter without a tank group.
    const meter=world.nodes.find(n=>n.id===id && !n.groupId && n.process==='source' && n.outputs[0]===M.crude);
    if(!meter)throw new Error('Узел приёма нефти не найден.');
    const {sizing}=sizedGroupSpec('source',capacityTph,world);
    meter.nominalRate=sizing.installedTph/3600;
    meter.setting=capacityTph/sizing.installedTph;
    meter.capacity=Math.max(meter.capacity,meter.nominalRate);
    topology.delete(world);
    return;
  }
  if(!['source','import:crude'].includes(group.type))throw new Error('Узел приёма нефти не найден.');
  const spec=sizedGroupSpec(group.type,capacityTph,world);
  const units=world.nodes.filter(n=>n.groupId===id);
  const source=units.find(n=>n.process==='source' && n.outputs.includes(M.crude));
  if(!source)throw new Error('На объекте отсутствует узел учёта нефти.');
  // Value both capacities in today's currency. Changing the rate alone
  // cannot trigger a second charge for an existing installation.
  const peak=group.intakePeakTph??group.sizing?.capacityTph??GROUP_TYPES[group.type].nominalRate*3600;
  const previous=constructionCost(world,group.type,peak,group.intakeInvestment??group.sizing?.cost);
  if(spec.cost>previous)purchase(world,spec.cost-previous);
  group.intakePeakTph=Math.max(peak,capacityTph);
  group.intakeInvestment=Math.max(previous,spec.cost);
  group.sizing=spec.sizing;
  for(const node of units) {
    const stage=spec.units.find(u=>u.key===node.key);
    if(!stage)continue;
    node.nominalRate=stage.nominalRate;
    if(node===source||world.programLimits?.[node.id])node.setting=stage.setting;
    if(world.programLimits)delete world.programLimits[node.id];
    node.capacity=Math.max(node.capacity,stage.capacity);
    node.equipmentCount=spec.sizing.equipment.find(e=>e.key===node.key)?.count??1;
  }
  for(const pipe of world.edges)if(pipe.groupId===id && !pipe.schematic) {
    const from=units.find(u=>u.id===pipe.from),to=units.find(u=>u.id===pipe.to);
    const link=spec.links.find(link=>link.from===from?.key && link.to===to?.key);
    if(!link)continue;
    pipe.throughput=(link.throughput??0.32)*link.designScale;
    pipe.cellCapacity=Math.max(pipe.cellCapacity,pipe.throughput*pipe.transit/pipe.cells.length);
  }
  expandPrimaryLines(world,id);
  delete world.productionUndo;
  topology.delete(world);
}

export function resizePrimaryPlant(world,groupId,capacityTph){
  const group=world.groups.find(g=>g.id===groupId);
  if(!isPrimaryPlant(group?.type))throw new Error('Выберите установку первичной переработки.');
  return resizeCataloguePlant(world,group,capacityTph);
}

export function resizeGasPlant(world,groupId,capacityTph) {
  const group=world.groups.find(g=>g.id===groupId);
  if(!ratedProduct(group?.type))throw new Error('Выберите установку производства водорода или серы.');
  return resizeCataloguePlant(world,group,capacityTph);
}

// Resize catalogue plants in place so sampled inventory, assays, historical
// meters and existing connections remain attached to their original IDs.
function resizeCataloguePlant(world,group,capacityTph) {
  const groupId=group.id;
  if(!Number.isFinite(capacityTph))throw new RangeError('Укажите проектную мощность.');
  const {type}=group,base=GROUP_TYPES[type];
  const spec=sizedGroupSpec(type,capacityTph,world);
  const prior=group.sizing?.capacityTph??base.nominalRate*3600;
  if(prior===capacityTph&&!isPrimaryPlant(type))return group;
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const stages=new Map(spec.units.map(s=>[s.key,s]));
  const units=world.nodes.filter(n=>n.groupId===groupId);
  if(units.length!==stages.size||units.some(n=>!stages.has(n.key)))
    throw new Error('Состав оборудования этой установки отличается от каталога.');

  // Lines may have been sized by the automatic router at the old process
  // duty, by the normal pipe design rule, or capped to divide a supply.
  // Only recalculate dedicated design links, never a constrained branch.
  const recipe=base.recipe??spec.units.find(s=>s.recipe)?.recipe;
  const pipes=[];
  for(const e of world.edges){
    if(e.schematic)continue;
    const a=nodes.get(e.from),b=nodes.get(e.to);
    if(a.groupId!==groupId&&b.groupId!==groupId)continue;
    if(e.groupId){
      const link=spec.links.find(l=>!l.schematic&&l.from===a.key&&l.to===b.key);
      if(link)pipes.push({e,a,b,link});
      continue;
    }
    if(e.priority==='metered'||e.baseDuty!=null||e.productionTargets||e.headerInletPriority||e.drawFraction!=null)continue;
    const atRate=q=>Math.abs(e.throughput-q)<=1e-8*e.throughput;
    if(atRate(pipeRating(world,a,b,e.kind,null,e.materials,e.receivedAs??{}))){
      pipes.push({e,a,b});
    }else if(!isPrimaryPlant(type)&&e.materials.length===1){
      // A methane terminal can feed both the reformer and its furnace.
      // The fuel leg carries a 'branch' priority but also needs resizing.
      if(e.priority==='branch'&&GROUP_TYPES[a.type]?.boundaryMode!=='import')continue;
      const inlet=b.groupId===groupId,m=e.materials[0],input=receivedMaterial(e,m);
      const factor=recipe[inlet?'inputs':'outputs'].find(([i])=>i===(inlet?input:m))?.[1];
      if(factor&&atRate(prior*factor/3600)){
        const other=inlet?boundaryDuty(world,a,m,'outputs'):boundaryDuty(world,b,input,'inputs');
        pipes.push({e,a,b,rate:Math.min(capacityTph*factor/3600,other??Infinity)});
      }
    }
  }

  // Expansion is charged only above the previously funded size, at the
  // same exchange rate for both quotes. A smaller design has no cash refund.
  const peak=group.capacityPeakTph??prior;
  const paid=constructionCost(world,type,peak,group.capacityInvestment??group.sizing?.cost);
  if(spec.cost>paid)purchase(world,spec.cost-paid);
  group.capacityPeakTph=Math.max(peak,capacityTph);
  group.capacityInvestment=Math.max(paid,spec.cost);
  group.sizing=spec.sizing;
  const counts=new Map(spec.sizing.equipment.map(e=>[e.key,e.count]));
  for(const n of units){
    const stage=stages.get(n.key);
    n.nominalRate=stage.nominalRate;
    if(n.setting!==0||world.programLimits?.[n.id])n.setting=stage.setting;
    if(world.programLimits)delete world.programLimits[n.id];
    if(counts.has(n.key))n.equipmentCount=counts.get(n.key);
    // Keep space for every existing parcel when reducing the design.
    n.capacity=Math.max(stage.capacity,sum(n.stock));
    if(stage.limits){
      n.feedLimits=stage.limits.map(([m,q])=>[m,Math.max(q,n.stock[m])]);
      n.compartmentLimits=Object.fromEntries(n.feedLimits);
      n.capacity=Math.max(n.capacity,sum(n.feedLimits.map(([,q])=>q)));
    }else if(stage.recipe?.inputs.length>1){
      const basis=sum(stage.recipe.inputs.map(([,q])=>q));
      n.feedLimits=stage.recipe.inputs.map(([m,q])=>[m,Math.max(stage.capacity*q/basis,n.stock[m])]);
      n.capacity=Math.max(n.capacity,sum(n.feedLimits.map(([,q])=>q)));
    }
  }
  for(const {e,a,b,link,rate} of pipes){
    rateExistingPipe(e,rate??pipeRating(world,a,b,e.kind,e.groupId,e.materials,e.receivedAs??{},link));
    delete e.productionTargets;
  }
  if(isPrimaryPlant(type))expandPrimaryLines(world,groupId);
  delete world.productionUndo;
  topology.delete(world);
  return group;
}

export function setLoad(world, nodeId, setting) {
  if (!Number.isFinite(setting) || setting < 0 || setting > 1)
    throw new Error('Загрузка должна быть от 0 до 100 %.');
  const node = requireNode(world, nodeId);
  if (node.process === 'design') throw new Error('Справочная схема не имеет численного режима.');
  node.setting = setting;
  topology.delete(world);
}

export function removeEdge(world, id) {
  const index = world.edges.findIndex(e => e.id === id);
  if (index < 0) throw new Error('Линия не найдена.');
  beginLedger(world);
  const edge=world.edges[index];
  edge.cells.forEach((cell,j)=>{
    for(const m of edge.materials??[])if(cell[m]>0)recordTransaction(world,'removed',m,cell[m],0,edge,null,inventoryQuality(edge,m,j));
  });
  world.edges.splice(index,1);
  world.recovered += edgeMass(edge);
  topology.delete(world);
  return edge;
}

// Validate the new destination and fund the replacement before changing the old
// route. A multi-product user's line keeps its other services and their stock.
export function redirectMaterial(world, oldId, material, destinationId, kind) {
  const old=world.edges.find(e=>e.id===oldId);
  if(!old || old.groupId || !old.materials.includes(material))
    throw new Error('Внешняя линия для этого продукта не найдена.');
  if(old.to===destinationId) throw new Error('Выберите другой приёмник.');
  const replacement=connect(world,old.from,destinationId,kind,[material]);
  if(old.materials.length===1) {
    removeEdge(world,old.id);
  } else {
    const index=old.materials.indexOf(material);
    old.injectionRates?.splice(index,1);old.deliveryRates?.splice(index,1);
    old.materials=old.materials.filter(i=>i!==material);
    if(old.receivedAs)delete old.receivedAs[material];
    for(const [j,cell] of old.cells.entries()){
      recordTransaction(world,'removed',material,cell[material],0,old,null,inventoryQuality(old,material,j));
      world.recovered+=cell[material];
      cell[material]=0;
    }
  }
  return replacement;
}

export function removeNode(world, id) {
  const node = requireNode(world, id);
  for (const edge of world.edges.filter(e => e.from === id || e.to === id))
    removeEdge(world, edge.id);
  beginLedger(world);
  node.stock.forEach((v,i)=>{if(v>0)recordTransaction(world,'removed',i,v,0,node,null,inventoryQuality(node,i));});
  world.nodes.splice(world.nodes.indexOf(node), 1);
  world.recovered += sum(node.stock);
  topology.delete(world);
  return node;
}

export function removeGroup(world, id) {
  const index = world.groups.findIndex(g => g.id === id);
  if (index < 0) throw new Error('Технологический блок не найден.');
  for (const node of world.nodes.filter(n => n.groupId === id)) removeNode(world, node.id);
  world.serviceDependencies = (world.serviceDependencies ?? []).filter(link => link.serviceId !== id && link.dependentId !== id);
  topology.delete(world);
  return world.groups.splice(index, 1)[0];
}

// The inlet quotas partition raw feed. In an integrated reactor products
// occupy the same vessel for one residence time before they leave. When
// hydrogen arrives later than liquid, a full liquid compartment can otherwise
// leave no room to replenish hydrogen, even with surplus at its header.
function reserveProductRoom(node){
  if(!node.recipe||node.compartmentLimits||node.feedLimits?.length!==2)return;
  const hydrogen=node.feedLimits.find(([m])=>m===M.hydrogen);
  if(!hydrogen)return;
  const liquid=node.feedLimits.find(([m])=>m!==M.hydrogen);
  // Use the design factor on every rebuild. The working factor varies
  // with sulfur and would slowly change the quota on every save / edit.
  const stage=GROUP_TYPES[node.type]?.units?.find(n=>n.key===node.key);
  if(!liquid||!stage?.recipe)return;
  const factor=stage.outputRateFactor??stage.recipe.outputs.reduce((s,[,q])=>s+q,0);
  const holdUp=node.nominalRate*node.residence*factor;
  const room=node.capacity-hydrogen[1]-holdUp;
  // Keep enough raw inventory to sustain nameplate flow. Respect tighter
  // user limits and never remove stock from an already loaded vessel.
  if(room>=holdUp)liquid[1]=Math.min(liquid[1],room);
}

// Cache endpoints and material-compatible outlets until the topology changes.
// The cache is rebuilt automatically after restoring a JSON save.
function graph(world) {
  const cached = topology.get(world);
  if (cached) return cached;
  const groupState = new Map(world.groups.map(g => [g.id,effectiveGroupOnline(world,g)]));
  const nodes = new Map();
  for (const node of world.nodes) {
    if (node.process === 'design' || node.online === false || groupState.get(node.groupId) === false) continue;
    reserveProductRoom(node);
    const outlets=[];
    for(const i of node.outputs) outlets[i]=[];
    // Installed vessels handle only their own feed and product grades. Also
    // count any other material already present in an imported inventory.
    const grades=new Set([...node.inputs,...node.outputs]);
    const inventoryGrades=node.stock.flatMap((mass,i)=>mass>0 || grades.has(i)?[i]:[]);
    nodes.set(node.id, {node,outlets,inventoryGrades});
  }
  const pipes = [];
  const cokerGroups = new Map(), pendingControls = [];
  for (const station of nodes.values()) {
    const n = station.node;
    if (n.type==='coker' && (n.drumSlot!=null || n.key==='feed' || n.key==='heater')) {
      const group=world.groups.find(g=>g.id===n.groupId);
      // A saved train may have been sized with its pump at the full
      // installed rating. Keep its controls but respect the common furnace.
      const limit=group.sizing?.capacityTph/3600||GROUP_TYPES.coker.nominalRate;
      if(n.drumSlot!=null){
        if(!cokerGroups.has(group))cokerGroups.set(group,{drums:[],limit});
        station.charge=cokerGroups.get(group);
        station.charge.drums.push(n);
      }else station.maxFeed=limit;
    }
    if (n.control) pendingControls.push({node:n,target:world.nodes.find(dest => dest.id === n.control.targetId)});
  }
  for (const edge of world.edges) {
    if (edge.kind === 'design') continue;
    edge.flow ??= pipeState();
    edge.travelRate ??= pipeState();
    edge.travel ??= pipeState();
    const source = nodes.get(edge.from);
    const destination = nodes.get(edge.to);
    if (!source || !destination || edge.kind === 'design') continue;
    const dest = destination.node;
    delete edge.receiptAllowance;
    const materials = edge.materials ??= transportable(source.node,dest,edge.kind);
    if(edge.deliveryRates?.length!==materials.length)edge.deliveryRates=materials.map(()=>0);
    if(edge.injectionRates?.length!==materials.length)edge.injectionRates=materials.map(()=>0);
    for (const i of materials) source.outlets[i].push(edge);
    pipes.push({edge,dest,source:source.node,materials,inventoryGrades:destination.inventoryGrades});
  }
  bindHydrogenReturns(nodes,pipes);
  const stations=[...nodes.values()],coupled=new Map();
  for(const node of world.nodes) if(node.recipe?.coupled) {
    if(!coupled.has(node.groupId))coupled.set(node.groupId,[]);
    coupled.get(node.groupId).push(node);
  }
  const coupledGroups=[];
  for(const group of coupled.values()) {
    const members=world.nodes.filter(n=>n.groupId===group[0].groupId);
    const complete=members.length===GROUP_TYPES[group[0].type]?.units.length;
    if(complete && members.every(n=>n.online!==false) && group.every(n=>nodes.has(n.id))) coupledGroups.push(group);
    else for(const n of group)n.rate=0;
  }
  const ordinary=stations.filter(({node})=>!node.recipe?.coupled);
  const result = {stations,ordinary,coupledGroups,pipes,cokerGroups,pendingControls,parks:createProductParkControls(world)};
  for(const park of result.parks){
    const intake=nodes.get(park.nodes.diesel.id);
    if(intake){
      intake.selector=park;
      const n=intake.node,i=park.material;
      if(!n.receivingLots){
        const q=rawQuality(n,i),lane=saleOffer(i,q).eligible?0:1;
        n.receivingLots=[{mass:0,quality:q},{mass:0,quality:q}];
        n.receivingLots[lane].mass=n.stock[i];
      }
    }
  }
  for(const p of pipes){
    p.history=bindPipeHistory(world,p.edge,p.source,p.dest);
    p.active=result;
    pipeJournal.set(p.edge,p);
  }
  result.sharedReceivers=makeSharedReceivers(pipes,(n,m)=>boundaryDuty(world,n,m,'inputs'));
  attachProcesses(world,result,GROUP_TYPES);
  topology.set(world, result);
  return result;
}

function reactionLimit(node) {
  const active=processWork(node);
  if(active?.blocked)return 0;
  let extent=node.nominalRate*Math.min(node.setting,active?.maxLoadFraction??1);
  for (const [i,coefficient] of node.recipe.inputs) {
    if(coefficient<=0)continue;
    const raw=Math.max(0,node.stock[i]-(node.finished?.[i]??0));
    extent=Math.min(extent,raw/(coefficient*node.residence));
  }
  if(node.recipe.coupled) for(const [i,q] of node.recipe.outputs) {
    const net=q-(node.recipe.inputs.find(([m])=>m===i)?.[1]??0);
    if(net>0)extent=Math.min(extent,Math.max(0,node.compartmentLimits[i]-node.stock[i])/net);
  }
  return extent;
}

function process(world, node, jointExtent, active, maxCharge=Infinity) {
  const limit = node.nominalRate * node.setting * (node.control ? node.controlFactor ?? 1 : 1);
  const stock = node.stock;
  node.rate = 0;
  if (node.process === 'source') {
    const i = node.outputs[0];
    const price = purchasePrice(world.prices,i,node.price);
    node.rate = Math.min(limit, Math.max(0, node.capacity - sum(stock)), price > 0 ? availableFunds(world) / price : Infinity);
    const bill = node.rate * price;
    receiveQuality(node,i,stock[i],supplyQuality(node),node.rate);
    stock[i] += node.rate;
    if(active.recording && node.rate>0)recordTransaction(world,'received',i,node.rate,bill,node,null,supplyQuality(node));
    (node.boundaryByMaterial ??= empty())[i] += node.rate;
    world.input += node.rate;
    world.inputByMaterial[i] += node.rate;
    postMoney(world,'purchases',bill);
    postMoney(world,'cash',-bill);
  } else if (node.process === 'sale' || node.process === 'sink') {
    const available = sum(stock);
    if (!available) return;
    node.rate = Math.min(limit, available / node.residence);
    for (const i of node.inputs) {
      const amount = stock[i] * (node.rate / available);
      if(amount<=0)continue;
      stock[i] -= amount;
      (node.boundaryByMaterial ??= empty())[i] += amount;
      if (node.process === 'sink') {
        const sample=rawQuality(node,i);
        if(active.recording)recordTransaction(world,'offsite',i,amount,0,node,null,sample);
        if(active.measuring)meterOffsite(node,i,sample,amount);
        world.offsite += amount;
        world.offsiteByMaterial[i] += amount;
      } else {
        world.sold += amount;
        world.soldByMaterial[i] += amount;
        node.soldTonnes += amount;
        const q=rawQuality(node,i), offer=saleOffer(i,q,world.prices), revenue=amount*offer.pricePerTonne;
        postMoney(world,'cash',revenue);
        postMoney(world,'revenue',revenue);
        if(active.recording)recordTransaction(world,'sold',i,amount,revenue,node,offer,q);
        if(active.measuring)meterSale(node,i,amount,q,offer);
      }
    }
  } else if (node.recipe) {
    const {inputs,outputs,distillation} = node.recipe;
    if (node.drumPhase === 'unload') return;
    const work=processWork(node);
    const cost=operatingPrice(node.recipe,work?.energy,world.prices);
    const extent=jointExtent ?? Math.min(reactionLimit(node),maxCharge,cost>0?availableFunds(world)/cost:Infinity);
    node.rate = extent;
    if (extent <= 0) return;
    node.reactionExtent=(node.reactionExtent??0)+extent;
    const energy=work?.energy, legacy=work?0:(node.recipe.energyKWhPerT??0);
    world.generatedKWh=(world.generatedKWh??0)+extent*(energy?.generatedKWh??Math.max(0,legacy));
    world.consumedKWh=(world.consumedKWh??0)+extent*(energy?.electricityKWh??Math.max(0,-legacy));
    if(active.recording){
      const assays={inputs:{},outputs:{}};
      for(const [i] of inputs)assays.inputs[i]=rawQuality(node,i);
      for(const [i] of outputs)assays.outputs[i]=work?.outputs?.[i]??passport(i);
      recordProcessing(world,node,extent,energy,assays);
      if(active.measuring)meterReaction(node,extent,energy,assays);
    }
    for (const [i,coefficient] of inputs) {
      const amount = extent * coefficient;
      stock[i] -= amount;
      node.processedTonnes += amount;
    }
    for (const [i,coefficient] of outputs) {
      const amount = extent * coefficient;
      const finished=node.overlap.includes(i);
      receiveQuality(node,i,finished?node.finished[i]:stock[i],work?.outputs?.[i]??passport(i),amount,undefined,finished);
      stock[i] += amount;
      if (finished) node.finished[i] += amount;
    }
    if (distillation) world.distilledTonnes += extent * (node.recipe.primaryBasis ?? inputs[0][1]);
    postMoney(world,'cash',-extent*cost);
    postMoney(world,'operating',extent*cost);
  }
}

function streamMass(cell, materials) {
  let total = 0;
  for (const i of materials) total += cell[i];
  return total;
}

// Upwind finite-volume transport with backpressure; the last cell empties first,
// so fresh material cannot traverse multiple cells during the same tick.
function lotIndex(edge,i,last){
  const accepted=receivedMaterial(edge,i);
  return saleOffer(accepted,rekeyAssay(inventoryQuality(edge,i,last),accepted)).eligible?0:1;
}
function inletLane(dest,i,q) {
  return dest.receivingLots && i===dest.outputs[0]?dest.receivingLots[saleOffer(i,q).eligible?0:1]:null;
}
function acceptParcel(edge,dest,i,target,cell,amount,last,receiver) {
  const carried=inventoryQuality(edge,i,cell);
  if(last){
    const p=pipeJournal.get(edge);
    if(p.active.recording)p.history?.(i,amount,carried,'out');
    if(p.active.measuring)meterPipe(p,p.materials.indexOf(i),carried,amount,'out');
  }
  const batch=i===target?carried:rekeyAssay(carried,target);
  const lane=last?inletLane(dest,target,batch):null;
  if(lane){
    lane.quality=mixedAssay(lane.quality,lane.mass,batch,amount);
    lane.mass+=amount;
  }else receiveQuality(last?dest:edge,target,receiver[target]-(last?(dest.finished?.[target]??0):0),batch,amount,last?undefined:cell+1);
  receiver[target]+=amount;
}
function advancePipe(edge, dest, materials, meter, inventoryGrades) {
  let receiver = dest.stock;
  let room = dest.drumSlot != null && dest.drumPhase !== 'fill' ? 0 : dest.capacity - streamMass(receiver,inventoryGrades);
  if(edge.receiptAllowance!=null)room=Math.min(room,edge.receiptAllowance);
  const fraction = edge.cells.length / edge.transit;
  for (let j = edge.cells.length - 1; j >= 0; j--) {
    const cell = edge.cells[j];
    const mass = streamMass(cell,materials);
    let part = mass > 0 && room > 0 ? Math.min(fraction, room / mass) : 0;
    if(j===edge.cells.length-1 && part>0 && dest.receivingLots){
      // Two different incoming designations can feed the same quality pocket.
      const masses=[0,0];
      for(const i of materials)if(cell[i]>0 && receivedMaterial(edge,i)===dest.outputs[0])masses[lotIndex(edge,i,j)]+=cell[i];
      for(let k=0;k<masses.length;k++)if(masses[k]>0)
        part=Math.min(part,Math.max(0,dest.capacity/2-dest.receivingLots[k].mass)/masses[k]);
    }
    if (j === edge.cells.length - 1 && part > 0 && dest.feedLimits) {
      // An auxiliary stream cannot displace the primary feed. If more than
      // one carried grade joins the same feed pool, its quota is shared.
      for (const [i,cap] of dest.feedLimits) {
        let supply=cell[i];
        if(edge.receivedAs)supply=materials.reduce((q,m)=>q+(receivedMaterial(edge,m)===i?cell[m]:0),0);
        if (supply<=0)continue;
        const free=cap-dest.stock[i]+(dest.finished?.[i]??0);
        part=Math.min(part,Math.max(0,free/supply));
      }
    }
    edge.flow[j] = mass * part;
    edge.travelRate[j] = part;
    edge.travel[j] += part;
    if(j===edge.cells.length-1)
      for(let k=0;k<materials.length;k++)edge.deliveryRates[k]=cell[materials[k]]*part;
    if (part > 0) {
      if (meter && j === edge.cells.length-1)
        for(let k=0;k<materials.length;k++) meter[k]+=cell[materials[k]]*part;
      for (const i of materials) {
        const amount = cell[i] * part;
        const last=j===edge.cells.length-1;
        if(amount>0)acceptParcel(edge,dest,i,last?receivedMaterial(edge,i):i,j,amount,last,receiver);
        cell[i] -= amount;
      }
    }
    receiver = cell;
    room = edge.cellCapacity - streamMass(cell,materials);
  }
  edge.rate = 0;
}

// Independently metered media have individual shares of the common line
// capacity. A held component remains in its own cell at a saturated receiver.
function advanceMeteredPipe(edge,dest,materials,meter,inventoryGrades) {
  const fraction=edge.cells.length/edge.transit;
  for(let j=edge.cells.length-1;j>=0;j--){
    const last=j===edge.cells.length-1,source=edge.cells[j],receiver=last?dest.stock:edge.cells[j+1];
    let room=last?Math.max(0,dest.capacity-streamMass(receiver,inventoryGrades)):Math.max(0,edge.cellCapacity-streamMass(receiver,materials));
    if(last && edge.receiptAllowance!=null)room=Math.min(room,edge.receiptAllowance);
    if(last && dest.drumSlot!=null && dest.drumPhase!=='fill')room=0;
    let moved=0,mass=0;
    for(let k=0;k<materials.length;k++) {
      const i=materials[k],available=source[i];
      mass+=available;
      const target=last?receivedMaterial(edge,i):i;
      const cap=last?dest.compartmentLimits?.[target]??dest.feedLimits?.find(([m])=>m===target)?.[1]:edge.compartmentLimits?.[i];
      const lane=last && available>0 && dest.receivingLots && target===dest.outputs[0]?dest.receivingLots[lotIndex(edge,i,j)]:null;
      const take=Math.min(available*fraction,room,cap==null?Infinity:Math.max(0,cap-receiver[target]+(last?(dest.finished?.[target]??0):0)),lane?Math.max(0,dest.capacity/2-lane.mass):Infinity);
      if(take>0)acceptParcel(edge,dest,i,target,j,take,last,receiver);
      source[i]-=take;room-=take;moved+=take;
      if(last)edge.deliveryRates[k]=take;
      if(last && meter)meter[k]+=take;
    }
    edge.flow[j]=moved;edge.travelRate[j]=mass>0?moved/mass:0;edge.travel[j]+=edge.travelRate[j];
  }
  edge.rate=0;
}

function inletRoom(edge,material) {
  if (edge.gateClosed) return 0;
  const quota=edge.compartmentLimits?.[material];
  return Math.max(0,Math.min(edge.throughput-edge.rate,(edge.parkLimit??Infinity)-edge.rate,edge.cellCapacity-streamMass(edge.cells[0],edge.materials),
    quota==null?Infinity:quota-edge.cells[0][material]));
}

const priorities=['metered','normal','branch','surplus'];
function inject(edge,i,amount,quality) {
  receiveQuality(edge,i,edge.cells[0][i],quality,amount,0);
  edge.cells[0][i]+=amount;edge.rate+=amount;
  const k=edge.materials.indexOf(i);
  edge.injectionRates[k]+=amount;
  if(amount>0){
    const p=pipeJournal.get(edge);
    if(p.active.recording)p.history?.(i,amount,quality,'in');
    if(p.active.measuring)meterPipe(p,k,quality,amount,'in');
  }
}
function dispatch(targets,material,available,quality) {
  if(targets.length===1) {
    const edge=targets[0],amount=Math.min(available,inletRoom(edge,material));
    inject(edge,material,amount,quality);
    return amount;
  }
  let sent=0;
  // A planning target is a metering request, never a change in pipe bore
  // or storage capacity. During a shortage, satisfy hydrogen recovery
  // first, within its nomination. Share the balance in the planned ratio.
  // If a receiver is blocked or the feed is in excess, normal priorities
  // still route the remaining material (including to an overflow branch).
  let requested=0,reserved=0;
  for(const edge of targets){
    const tph=edge.productionTargets?.[material];
    if(!Number.isFinite(tph)||tph<=0)continue;
    requested+=tph;
    if(targets.essential?.has(edge))reserved+=tph;
  }
  if(requested>0){
    const priorityScale=reserved>0?Math.min(1/3600,available/reserved):0;
    const remaining=Math.max(0,available-priorityScale*reserved);
    const scale=requested>reserved?Math.min(1/3600,remaining/(requested-reserved)):0;
    for(const edge of targets){
      const tph=edge.productionTargets?.[material];
      if(!Number.isFinite(tph)||tph<=0)continue;
      const share=reserved>0&&targets.essential.has(edge)?priorityScale:scale;
      const amount=Math.min(available-sent,tph*share,inletRoom(edge,material));
      if(amount>0){inject(edge,material,amount,quality);sent+=amount;}
      if(sent>=available*(1-1e-14))return sent;
    }
  }
  for(const priority of priorities) {
    let room=0;
    for(const edge of targets) if((edge.priority??'normal')===priority)room+=inletRoom(edge,material);
    if(!room)continue;
    const fraction=Math.min(1,(available-sent)/room);
    for(const edge of targets) {
      if((edge.priority??'normal')!==priority)continue;
      const amount=inletRoom(edge,material)*fraction;
      inject(edge,material,amount,quality);sent+=amount;
    }
    if(sent>=available*(1-1e-14))break;
  }
  return sent;
}

function sendSelector(node,outlets,park) {
  const i=park.material, targets=outlets[i];
  node.dischargeRate=0;
  const factor=Math.min(1/node.residence,node.nominalRate*node.setting*node.outputRateFactor/(node.stock[i]||1));
  for(let k=0;k<2;k++){
    const lane=node.receivingLots[k],e=k===0?park.routes.selectA:park.routes.selectB;
    if(!e || !targets.includes(e) || lane.mass<=0)continue;
    const take=Math.min(lane.mass*factor,inletRoom(e,i));
    inject(e,i,take,lane.quality);lane.mass=Math.max(0,lane.mass-take);node.dischargeRate+=take;
  }
  node.stock[i]=node.receivingLots[0].mass+node.receivingLots[1].mass;
  node.rate=node.dischargeRate;
}
function send(node, outlets, maxFeed=Infinity) {
  node.dischargeRate = 0;
  const retainingCoke = node.drumSlot != null && node.drumPhase !== 'unload';
  let mobile = 0;
  for (const i of node.outputs)
    if (outlets[i].length && !(i === M.coke && retainingCoke)) mobile += node.overlap.includes(i) ? node.finished[i] : node.stock[i];
  if (!mobile) return;
  const fraction = Math.min(1 / node.residence, Math.min(maxFeed,node.nominalRate * node.setting * node.outputRateFactor) / mobile);
  for (const i of node.outputs) {
    if (i === M.coke && retainingCoke) continue;
    const separate = node.overlap.includes(i);
    const available = (separate ? node.finished[i] : node.stock[i]) * fraction;
    if (!available) continue;
    const targets = outlets[i];
    if (!targets.length) continue;
    const sent=dispatch(targets,i,available,separate?productQuality(node,i):rawQuality(node,i));
    node.stock[i] = Math.max(0, node.stock[i] - sent);
    if (separate) node.finished[i] = Math.max(0,node.finished[i] - sent);
    node.dischargeRate += sent;
    if (node.process === 'transfer') node.rate += sent;
  }
}

function startup(world,active){
  if(world.time||!world.engineeringMode||active.startupChecked)return;
  active.startupChecked=true;
  chargeStartup(world);
}

function simulate(world,dtSeconds,recording) {
  if (!Number.isFinite(dtSeconds) || dtSeconds < 0) throw new Error('Некорректный шаг времени.');
  world.remainder += dtSeconds;
  const ticks = Math.floor(world.remainder + 1e-10);
  world.remainder = Math.max(0, world.remainder - ticks);
  if(recording)beginLedger(world);
  const active=graph(world);
  if(recording&&ticks)startup(world,active);
  active.recording=recording;
  const {stations,ordinary,coupledGroups,pipes,cokerGroups,pendingControls} = active;
  for (let k = 0; k < ticks; k++) {
    if(world.time%8===0)refreshProcesses(active);
    for (const [group,{drums,limit}] of cokerGroups) {
      const tick = group.cycleSeconds ?? 0;
      const fillingSlot = Math.floor(tick / 180) % 2;
      // The tail of one charge overlaps the next fill briefly. Let the
      // previous drum finish first, independent of the order of the nodes.
      let filling,room=limit;
      for(const node of drums){
        if(node.drumSlot===fillingSlot){
          node.drumPhase='fill';
          filling=node;
        }else{
          node.drumPhase=tick%180<30?'finish':'unload';
          process(world,node,undefined,active,room);
          room-=node.rate;
        }
      }
      if(filling)process(world,filling,undefined,active,room);
      group.cycleSeconds = (tick + 1) % 360;
    }
    for (const {node,target} of pendingControls) {
      const {low,high} = node.control;
      node.controlFactor = target ? Math.max(0,Math.min(1,(high - fillPercent(target)/100)/(high-low))) : 0;
    }
    for (const {node} of ordinary) if(node.drumSlot==null)process(world,node,undefined,active);
    for(const group of coupledGroups) {
      let extent=Infinity,cost=0;
      for(const node of group) {extent=Math.min(extent,reactionLimit(node));cost+=operatingPrice(node.recipe,processWork(node)?.energy,world.prices);}
      if(cost>0)extent=Math.min(extent,availableFunds(world)/cost);
      for(const node of group)process(world,node,extent,active);
    }
    allocateReceipts(active.sharedReceivers,lotIndex);
    for (const {edge, source, dest, materials, campaignMeter, inventoryGrades} of pipes) {
      edge.injectionRates.fill(0);
      edge.gateClosed = dest.dieselGrade==='summer' && materials.length===1 && materials[0]===M.hydrogen
        || dest.drumSlot != null && dest.drumPhase !== 'fill'
        || edge.spillAbove != null && fillPercent(source)/100 < edge.spillAbove;
      const advance=edge.compartmentLimits||dest.compartmentLimits?advanceMeteredPipe:advancePipe;
      advance(edge,dest,materials,active.measuring?campaignMeter:null,inventoryGrades);
    }
    for(const park of active.parks)prepareProductPark(park,inventoryQuality,inletRoom);
    for (const {node, outlets, selector,maxFeed} of stations) {
      if(selector)sendSelector(node,outlets,selector);else send(node,outlets,maxFeed);
      // A drum can empty with no simultaneous chemical conversion.
      const movingRate = node.drumPhase === 'unload' ? node.dischargeRate : node.rate;
      node.travelRate = movingRate / node.nominalRate;
      node.travel = (node.travel ?? 0) + node.travelRate;
    }
    world.time++;
    if(recording && world.time%DAY_SECONDS===0)beginLedger(world);
  }
}

export function step(world,dtSeconds) {
  return simulate(world,dtSeconds,true);
}

// Calendar-scale simulation retains the one-second solver for transients.
export function advanceTime(world, seconds) {
  return advanceLedgerTime(world,seconds,part=>{
    const active=graph(world);
    if(world.remainder+part>=1-1e-10)startup(world,active);
    return advanceCampaign(world,part,active,step,world.prices);
  });
}

// Keep browser commands responsive during recalibration. The CLI can still
// integrate any interval synchronously with advanceTime.
export function advancePlaybackSlice(world, due, exactLimit, force=false) {
  const until=DAY_SECONDS-world.time%DAY_SECONDS-world.remainder;
  const seconds=campaignSlice(world,graph(world),Math.min(due,until),exactLimit,world.prices,force || due>=until);
  if(!(seconds>0))return {seconds:0,exactSeconds:0};
  return {seconds,...advanceTime(world,seconds)};
}

export function totals(world) {
  const stored = inventory(world);
  const output = world.sold + world.recovered + world.offsite;
  return {initial: world.initial, input: world.input, stored, output,
    sold: world.sold, offsite: world.offsite, recovered: world.recovered,
    generatedKWh:world.generatedKWh??0,consumedKWh:world.consumedKWh??0,
    error: world.initial + world.input - stored - output, revenue: world.revenue,
    purchases: world.purchases, operating: world.operating, construction: world.construction,
    expenses: world.purchases + world.operating + world.construction};
}

export function createEmptyWorld() {
  return {groups:[], nodes:[], edges:[], serviceDependencies:[], time:0, remainder:0, cash:15000000, nextId:101,
    input:0, inputByMaterial:empty(), distilledTonnes:0, offsite:0, offsiteByMaterial:empty(), sold:0, soldByMaterial:empty(), recovered:0, initial:0,
    revenue:0, purchases:0, operating:0, construction:0,generatedKWh:0,consumedKWh:0};
}

export function createWorld() {
  const world = createEmptyWorld();
  world.cash = 1e9; // Seed plant and initial inventories are scenario endowments.
  const byGroup = new Map();
  for (const [type,x,y,uniqueName=type,displayLabel] of INITIAL_GROUPS) {
    const group = buildGroup(world, type, x, y);
    group.scenarioKey = uniqueName;
    if (displayLabel) group.label = displayLabel;
    const units = new Map(world.nodes.filter(n => n.groupId === group.id).map(n => [n.key,n]));
    byGroup.set(uniqueName, units);
  }
  for (const [up,from,down,to,kind,materials,options] of INITIAL_LINKS)
    connect(world, byGroup.get(up).get(from).id, byGroup.get(down).get(to).id, kind, materials, options);
  // Fill the longer logistics routes before handing the flowing plant to the
  // player. Historical production and sales are excluded from the new ledger.
  simulate(world,1500,false);
  Object.assign(world, {initial:inventory(world), input:0, inputByMaterial:empty(), distilledTonnes:0, offsite:0, offsiteByMaterial:empty(),
    sold:0, soldByMaterial:empty(), recovered:0, cash:5000000, purchases:0, operating:0,
    construction:0, revenue:0, generatedKWh:0,consumedKWh:0,time:0});
  for (const node of world.nodes) { node.soldTonnes = 0; node.processedTonnes = 0; node.boundaryByMaterial?.fill(0); }
  delete world.moneyRounding;
  resetLedger(world);
  return world;
}

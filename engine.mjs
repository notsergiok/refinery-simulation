import {advanceCampaign} from './campaign.mjs';
import {GROUP_TYPES, INITIAL_GROUPS, INITIAL_LINKS} from './plant.mjs';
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
  if (world.cash < cost) throw new Error('Недостаточно средств на строительство.');
  world.cash -= cost;
  world.construction += cost;
}

function makeNode(world, type, groupId, spec, x, y, nominalRate) {
  const recipe = spec.recipe ?? (spec.process === 'column' ? distillationRecipe :
    spec.process === 'visbreak' ? visbreakingRecipe : null);
  const overlap = recipe?.inputs.filter(([i]) => recipe.outputs.some(([j]) => j === i)).map(([i]) => i) ?? [];
  const node = {
    id:(TYPES[type]?.prefix || 'A') + '-' + world.nextId++, type, groupId,
    key:spec.key, label:spec.label, equipmentType:spec.equipmentType, process:spec.process,
    description:spec.description ?? null, recipe, capacity:spec.capacity, nominalRate:spec.nominalRate ?? nominalRate,
    // Nameplate for a reaction is expressed per tonne of recipe basis.
    // Product-side piping also transports the mass of all co-feeds.
    outputRateFactor:recipe ? recipe.outputs.reduce((t,[,q]) => t + q,0) : 1,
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
  world.nodes.push(node);
  return node;
}

// Single-unit API retained for callers building a custom flowsheet.
export function addNode(world, type, x, y) {
  if (!Object.prototype.hasOwnProperty.call(TYPES, type)) throw new Error('Неизвестная установка.');
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Укажите место на схеме.');
  const desc = TYPES[type];
  purchase(world, desc.cost);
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
    if (!inputs.length || !outputs.length || Math.abs(sideMass(inputs) - sideMass(outputs)) > 1e-8)
      throw new Error('Рецепт не замыкает материальный баланс: ' + stage.label);
  }
  for (const pipe of spec.links) {
    const upstream = byKey.get(pipe.from), downstream = byKey.get(pipe.to);
    if (!upstream || !downstream || upstream === downstream) throw new Error('Неизвестный порт в описании блока.');
    const possible = upstream.outputs.filter(i => downstream.inputs.includes(i) && accepts(pipe.kind,i));
    selectedProducts(possible, pipe.materials);
  }
  checkedGroups.add(spec);
}

export function buildGroup(world, type, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Укажите место на схеме.');
  const blueprint = isBlueprintType(type);
  const spec = blueprint ? designGroupSpec(type) : GROUP_TYPES[type];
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
  purchase(world, spec.cost);
  const group = {id:'B-' + world.nextId++, type, label:spec.label, x,y,
    width:spec.width, height:spec.height, reference:spec.reference, online:true};
  world.groups.push(group);
  const units = new Map();
  for (const stage of spec.units) {
    const node = makeNode(world, type, group.id, stage, x + stage.x, y + stage.y, spec.nominalRate);
    units.set(stage.key, node);
  }
  for (const stage of spec.units) {
    if (!stage.control) continue;
    const {target,low,high} = stage.control;
    units.get(stage.key).control = {targetId:units.get(target).id,low,high};
  }
  for (const pipe of spec.links)
    makePipe(world, units.get(pipe.from), units.get(pipe.to), pipe.kind, group.id, pipe);
  topology.delete(world);
  return group;
}

function transportable(a, b, kind) {
  if (a.id === b.id || !['all','liquid','heavy','gas','solid'].includes(kind)) return [];
  return a.outputs.filter(i => b.inputs.includes(i) && accepts(kind,i));
}

// A process vessel may carry several internal streams, although only one
// product crosses the battery limit through the external port at that vessel.
export function portMaterials(node, direction) {
  const descriptor = GROUP_TYPES[node.type];
  const ports = descriptor?.ports;
  if (node.groupId && ports && !ports[direction].includes(node.key)) return [];
  return descriptor?.externalMedia?.[direction]?.[node.key] ?? node[direction];
}

function availableProducts(world, a, b, kind) {
  if (a.groupId !== b.groupId) {
    const from = a.groupId ? GROUP_TYPES[a.type]?.ports : null;
    const to = b.groupId ? GROUP_TYPES[b.type]?.ports : null;
    if ((from && !from.outputs.includes(a.key)) || (to && !to.inputs.includes(b.key))) return [];
  }
  let offered = transportable(a,b,kind);
  if (a.groupId !== b.groupId) {
    const outputs=portMaterials(a,'outputs'), inputs=portMaterials(b,'inputs');
    offered=offered.filter(i=>outputs.includes(i) && inputs.includes(i));
  }
  for (const edge of world.edges) {
    if (edge.from !== a.id || edge.to !== b.id || edge.kind !== kind) continue;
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

function makePipe(world, a, b, kind, groupId, spec = {}) {
  const length = siteDistance(a,b);
  const transit = Math.max(4, length / 24);
  const materials = selectedProducts(transportable(a,b,kind),spec.materials);
  // Size dedicated hydrogen branches to their service. Otherwise the tiny
  // reagent flows would disappear into an oil-sized pipe inventory for hours
  // before pressure feedback reached the make-up valve.
  let throughput = spec.throughput ?? (kind === 'gas' ? 0.12 : 0.32);
  if (!spec.throughput && materials.length === 1 && materials[0] === M.hydrogen) {
    const inputRatio = b.recipe?.inputs.find(([i]) => i === M.hydrogen)?.[1];
    const outputRatio = a.recipe?.outputs.find(([i]) => i === M.hydrogen)?.[1];
    // 50% nominal spare capacity is an illustrative sizing allowance.
    const service = inputRatio ? b.nominalRate * inputRatio :
      outputRatio ? a.nominalRate * outputRatio : a.process === 'source' ? a.nominalRate : null;
    if (service != null) throughput = Math.min(throughput,1.5 * service);
  }
  const edge = {
    id: 'L-' + world.nextId++, from:a.id, to:b.id, kind, groupId, materials, spillAbove:spec.spillAbove ?? null, label:spec.label ?? null, rate: 0, throughput, transit,
    cells: Array.from({length: 4}, empty), flow: pipeState(), travelRate: pipeState(), travel: pipeState(),
    cellCapacity: throughput * transit / 4
  };
  world.edges.push(edge);
  return edge;
}

function siteDistance(a,b) {
  return Math.hypot((a.siteX ?? a.x)-(b.siteX ?? b.x),(a.siteY ?? a.y)-(b.siteY ?? b.y));
}

export function lineCost(from, to) {
  return Math.round(10000 + siteDistance(from,to)*90);
}

export function connect(world, from, to, kind = 'all', materials, options = {}) {
  const a = requireNode(world, from);
  const b = requireNode(world, to);
  if (from === to) throw new Error('Выберите другую установку.');
  const selected = selectedProducts(availableProducts(world,a,b,kind), materials);
  purchase(world, lineCost(a,b));
  const edge = makePipe(world,a,b,kind,a.groupId === b.groupId ? a.groupId : null,{materials:selected,spillAbove:options.spillAbove,throughput:options.throughput});
  topology.delete(world);
  return edge;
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
  if (!service?.qualitative || !dependent || dependent.qualitative || typeof enabled !== 'boolean')
    throw new Error('Выберите справочный объект обслуживания и работающую по расчётной модели установку.');
  const links = world.serviceDependencies ??= [];
  const existing = links.findIndex(link => link.serviceId === serviceId && link.dependentId === dependentId);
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
  const [edge] = world.edges.splice(index, 1);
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
    old.materials=old.materials.filter(i=>i!==material);
    for(const cell of old.cells){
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

// Cache endpoints and material-compatible outlets until the topology changes.
// The cache is rebuilt automatically after restoring a JSON save.
function graph(world) {
  const cached = topology.get(world);
  if (cached) return cached;
  const groupState = new Map(world.groups.map(g => [g.id,effectiveGroupOnline(world,g)]));
  const nodes = new Map();
  for (const node of world.nodes) {
    if (node.process === 'design' || node.online === false || groupState.get(node.groupId) === false) continue;
    nodes.set(node.id, {node, outlets:ALL.map(() => [])});
  }
  const pipes = [];
  const cokerGroups = new Map(), pendingControls = [];
  for (const station of nodes.values()) {
    const n = station.node;
    if (n.drumSlot != null) {
      const group = world.groups.find(g => g.id === n.groupId);
      if (!cokerGroups.has(group)) cokerGroups.set(group,[]);
      cokerGroups.get(group).push(n);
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
    const materials = edge.materials ??= transportable(source.node,dest,edge.kind);
    for (const i of materials) source.outlets[i].push(edge);
    pipes.push({edge,dest,source:source.node,materials});
  }
  const result = {stations: [...nodes.values()], pipes, cokerGroups, pendingControls};
  topology.set(world, result);
  return result;
}

function process(world, node) {
  const limit = node.nominalRate * node.setting * (node.control ? node.controlFactor ?? 1 : 1);
  const stock = node.stock;
  node.rate = 0;
  if (node.process === 'source') {
    const i = node.outputs[0];
    const price = node.price ?? PRICES[i];
    node.rate = Math.min(limit, Math.max(0, node.capacity - sum(stock)), price > 0 ? world.cash / price : Infinity);
    const bill = node.rate * price;
    stock[i] += node.rate;
    (node.boundaryByMaterial ??= empty())[i] += node.rate;
    world.input += node.rate;
    world.inputByMaterial[i] += node.rate;
    world.purchases += bill;
    world.cash = Math.max(0, world.cash - bill);
  } else if (node.process === 'sale' || node.process === 'sink') {
    const available = sum(stock);
    if (!available) return;
    node.rate = Math.min(limit, available / node.residence);
    for (const i of node.inputs) {
      const amount = stock[i] * (node.rate / available);
      stock[i] -= amount;
      (node.boundaryByMaterial ??= empty())[i] += amount;
      if (node.process === 'sink') {
        world.offsite += amount;
        world.offsiteByMaterial[i] += amount;
      } else {
        world.sold += amount;
        world.soldByMaterial[i] += amount;
        node.soldTonnes += amount;
        world.cash += amount * PRICES[i];
        world.revenue += amount * PRICES[i];
      }
    }
  } else if (node.recipe) {
    const {inputs,outputs,cost=0,distillation} = node.recipe;
    if (node.drumPhase === 'unload') return;
    let extent = Math.min(limit, cost > 0 ? world.cash / cost : Infinity);
    for (const [i,coefficient] of inputs) {
      const raw = Math.max(0, stock[i] - (node.finished?.[i] ?? 0));
      extent = Math.min(extent,raw / (coefficient * node.residence));
    }
    node.rate = extent;
    if (extent <= 0) return;
    for (const [i,coefficient] of inputs) {
      const amount = extent * coefficient;
      stock[i] -= amount;
      node.processedTonnes += amount;
    }
    for (const [i,coefficient] of outputs) {
      const amount = extent * coefficient;
      stock[i] += amount;
      if (node.overlap.includes(i)) node.finished[i] += amount;
    }
    if (distillation) world.distilledTonnes += extent * inputs[0][1];
    world.cash = Math.max(0, world.cash - extent * cost);
    world.operating += extent * cost;
  }
}

function streamMass(cell, materials) {
  let total = 0;
  for (const i of materials) total += cell[i];
  return total;
}

// Upwind finite-volume transport with backpressure; the last cell empties first,
// so fresh material cannot traverse multiple cells during the same tick.
function advancePipe(edge, dest, materials, meter) {
  let receiver = dest.stock;
  let room = dest.drumSlot != null && dest.drumPhase !== 'fill' ? 0 : dest.capacity - sum(receiver);
  const fraction = edge.cells.length / edge.transit;
  for (let j = edge.cells.length - 1; j >= 0; j--) {
    const cell = edge.cells[j];
    const mass = streamMass(cell,materials);
    let part = mass > 0 && room > 0 ? Math.min(fraction, room / mass) : 0;
    if (j === edge.cells.length - 1 && part > 0 && dest.feedLimits) {
      // Multi-inlet vessels reserve a share of feed hold-up for each reagent.
      // An abundant auxiliary stream cannot displace the oil needed to react.
      for (const [i,cap] of dest.feedLimits) {
        if (cell[i] <= 0) continue;
        const free = cap - dest.stock[i] + (dest.finished?.[i] ?? 0);
        part = Math.min(part,Math.max(0,free / cell[i]));
      }
    }
    edge.flow[j] = mass * part;
    edge.travelRate[j] = part;
    edge.travel[j] += part;
    if (part > 0) {
      if (meter && j === edge.cells.length-1)
        for(let k=0;k<materials.length;k++) meter[k]+=cell[materials[k]]*part;
      for (const i of materials) {
        const amount = cell[i] * part;
        cell[i] -= amount;
        receiver[i] += amount;
      }
    }
    receiver = cell;
    room = edge.cellCapacity - streamMass(cell,materials);
  }
  edge.rate = 0;
}

function inletRoom(edge) {
  if (edge.gateClosed) return 0;
  return Math.max(0, Math.min(edge.throughput - edge.rate, edge.cellCapacity - streamMass(edge.cells[0],edge.materials)));
}

function send(node, outlets) {
  node.dischargeRate = 0;
  const retainingCoke = node.drumSlot != null && node.drumPhase !== 'unload';
  let mobile = 0;
  for (const i of node.outputs)
    if (outlets[i].length && !(i === M.coke && retainingCoke)) mobile += node.overlap.includes(i) ? node.finished[i] : node.stock[i];
  if (!mobile) return;
  const fraction = Math.min(1 / node.residence, node.nominalRate * node.setting * node.outputRateFactor / mobile);
  for (const i of node.outputs) {
    if (i === M.coke && retainingCoke) continue;
    const separate = node.overlap.includes(i);
    const available = (separate ? node.finished[i] : node.stock[i]) * fraction;
    if (!available) continue;
    const targets = outlets[i];
    let room = 0;
    for (const edge of targets) room += inletRoom(edge);
    if (!room) continue;
    const allocation = Math.min(1, available / room);
    let sent = 0;
    for (const edge of targets) {
      const amount = inletRoom(edge) * allocation;
      edge.cells[0][i] += amount;
      edge.rate += amount;
      sent += amount;
    }
    node.stock[i] = Math.max(0, node.stock[i] - sent);
    if (separate) node.finished[i] = Math.max(0,node.finished[i] - sent);
    node.dischargeRate += sent;
    if (node.process === 'transfer') node.rate += sent;
  }
}

export function step(world, dtSeconds) {
  if (!Number.isFinite(dtSeconds) || dtSeconds < 0) throw new Error('Некорректный шаг времени.');
  world.remainder += dtSeconds;
  const ticks = Math.floor(world.remainder + 1e-10);
  world.remainder = Math.max(0, world.remainder - ticks);
  const active = graph(world);
  const {stations, pipes, cokerGroups, pendingControls} = active;
  for (let k = 0; k < ticks; k++) {
    for (const [group,drums] of cokerGroups) {
      const tick = group.cycleSeconds ?? 0;
      const fillingSlot = Math.floor(tick / 180) % 2;
      for (const node of drums) node.drumPhase = node.drumSlot === fillingSlot ? 'fill' : tick % 180 < 30 ? 'finish' : 'unload';
      group.cycleSeconds = (tick + 1) % 360;
    }
    for (const {node,target} of pendingControls) {
      const {low,high} = node.control;
      node.controlFactor = target ? Math.max(0,Math.min(1,(high - fillPercent(target)/100)/(high-low))) : 0;
    }
    for (const {node} of stations) process(world, node);
    for (const {edge, source, dest, materials, campaignMeter} of pipes) {
      edge.gateClosed = dest.drumSlot != null && dest.drumPhase !== 'fill'
        || edge.spillAbove != null && fillPercent(source)/100 < edge.spillAbove;
      advancePipe(edge, dest, materials, active.measuring ? campaignMeter : null);
    }
    for (const {node, outlets} of stations) {
      send(node, outlets);
      // A drum can empty with no simultaneous chemical conversion.
      const movingRate = node.drumPhase === 'unload' ? node.dischargeRate : node.rate;
      node.travelRate = movingRate / node.nominalRate;
      node.travel = (node.travel ?? 0) + node.travelRate;
    }
    world.time++;
  }
}

// Calendar-scale simulation retains the one-second solver for transients.
export function advanceTime(world, seconds) {
  return advanceCampaign(world, seconds, graph(world), step, PRICES);
}

export function totals(world) {
  const stored = inventory(world);
  const output = world.sold + world.recovered + world.offsite;
  return {initial: world.initial, input: world.input, stored, output,
    sold: world.sold, offsite: world.offsite, recovered: world.recovered,
    error: world.initial + world.input - stored - output, revenue: world.revenue,
    purchases: world.purchases, operating: world.operating, construction: world.construction,
    expenses: world.purchases + world.operating + world.construction};
}

export function createEmptyWorld() {
  return {groups:[], nodes:[], edges:[], serviceDependencies:[], time:0, remainder:0, cash:15000000, nextId:101,
    input:0, inputByMaterial:empty(), distilledTonnes:0, offsite:0, offsiteByMaterial:empty(), sold:0, soldByMaterial:empty(), recovered:0, initial:0,
    revenue:0, purchases:0, operating:0, construction:0};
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
  step(world, 1500);
  Object.assign(world, {initial:inventory(world), input:0, inputByMaterial:empty(), distilledTonnes:0, offsite:0, offsiteByMaterial:empty(),
    sold:0, soldByMaterial:empty(), recovered:0, cash:5000000, purchases:0, operating:0,
    construction:0, revenue:0, time:0});
  for (const node of world.nodes) { node.soldTonnes = 0; node.processedTonnes = 0; node.boundaryByMaterial?.fill(0); }
  return world;
}

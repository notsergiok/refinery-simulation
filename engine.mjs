import {GROUP_TYPES, INITIAL_GROUPS, INITIAL_LINKS} from './plant.mjs';
import {designGroupSpec, insertBlueprint} from './blueprint.mjs';
export {GROUP_TYPES};
// Fixed one-second balances. Inventories are tonnes, cash flows are roubles.
// Crude is a lumped feed blend. The column resolves its assay into sale fractions.
export const MATERIALS = ['Нефть', 'Топливный газ', 'Нафта', 'Дистилляты', 'Мазут', 'Остаток висбрекинга', 'СУГ'];
export const COLORS = ['#bc8b5a', '#78c8aa', '#e6ba64', '#67a8d1', '#b58abe', '#d28372', '#94bde7'];
const ALL = MATERIALS.map((_, i) => i);

// NPZ_data.json, balances R01 and R11. Published masses in tonnes per
// 100 t feed, grouped here without re-normalizing or discarding any product.
// R01 keeps dry gas separate from LPG. R11 only reports C1–C4 together;
// send this whole mixed gas stream to fuel gas service with no inferred LPG cut.
const assay = [0, 0.1, 14.15 + 1.2, 20.27 + 11.94 + 12.65, 38.79, 0, 0.9];
const visbreaking = [0, 2.5, 5.9, 13.5, 0, 78.1, 0];
const distillationRecipe = {source: 'R01', yields: assay.map(percent => percent / 100)};
const visbreakingRecipe = {source: 'R11', yields: visbreaking.map(percent => percent / 100)};

// NPZ_I_data.json, 6 Mt/y case, 1.02: 8,000 operating h/y, 750 t/h design.
// NPZ_data.json, units[VSB].capacity.quantiles[2] is a fleet median (Mt/y).
// Using the same operating year is a composite scenario assumption.
const secondsPerOperatingYear = 8000 * 3600;
const crudeRate = 6e6 / secondsPerOperatingYear;
const visbreakingRate = 1.20534375e6 / secondsPerOperatingYear;
export const PRICES = [28000, 22000, 53000, 62000, 17000, 19000, 34000];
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
  return kind === 'all' || (kind === 'gas' ? material === 1 : material !== 1);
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
  const node = {
    id:TYPES[type].prefix + '-' + world.nextId++, type, groupId,
    key:spec.key, label:spec.label, equipmentType:spec.equipmentType, process:spec.process,
    capacity:spec.capacity, nominalRate:spec.nominalRate ?? nominalRate, residence:spec.residence ?? 1,
    inputs:[...spec.inputs], outputs:[...spec.outputs], x, y, stock:empty(), rate:0, setting:1,
    travel:0, travelRate:0, soldTonnes:0
  };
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

export function buildGroup(world, type, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Укажите место на схеме.');
  const blueprint = typeof type === 'string' && type.startsWith('card:');
  const spec = blueprint ? designGroupSpec(type.slice(5)) : GROUP_TYPES[type];
  if (!spec || !Number.isFinite(spec.width)) throw new Error('Неизвестный технологический блок.');
  if (world.groups.some(g => Math.abs(g.x - x) * 2 < g.width + spec.width &&
      Math.abs(g.y - y) * 2 < g.height + spec.height))
    throw new Error('Для этого блока нужна свободная площадка.');
  if (blueprint) {
    const group = insertBlueprint(world, type.slice(5), x, y, MATERIALS.length);
    topology.delete(world);
    return group;
  }
  purchase(world, spec.cost);
  const group = {id:'B-' + world.nextId++, type, label:spec.label, x,y,
    width:spec.width, height:spec.height, reference:spec.reference};
  world.groups.push(group);
  const units = new Map();
  for (const stage of spec.units) {
    const node = makeNode(world, type, group.id, stage, x + stage.x, y + stage.y, spec.nominalRate);
    units.set(stage.key, node);
  }
  for (const pipe of spec.links)
    makePipe(world, units.get(pipe.from), units.get(pipe.to), pipe.kind, group.id, pipe);
  topology.delete(world);
  return group;
}

function makePipe(world, a, b, kind, groupId, spec = {}) {
  const length = Math.hypot(a.x - b.x, a.y - b.y);
  const transit = Math.max(4, length / 24);
  const throughput = spec.throughput ?? (kind === 'gas' ? 0.12 : 0.32);
  const edge = {
    id: 'L-' + world.nextId++, from:a.id, to:b.id, kind, groupId, label:spec.label ?? null, rate: 0, throughput, transit,
    cells: Array.from({length: 4}, empty), flow: pipeState(), travelRate: pipeState(), travel: pipeState(),
    cellCapacity: throughput * transit / 4
  };
  world.edges.push(edge);
  return edge;
}

export function connect(world, from, to, kind = 'all') {
  const a = requireNode(world, from);
  const b = requireNode(world, to);
  if (from === to) throw new Error('Выберите другую установку.');
  if (!['all', 'liquid', 'gas'].includes(kind)) throw new Error('Неизвестный тип линии.');
  if (world.edges.some(e => e.from === from && e.to === to && e.kind === kind))
    throw new Error('Эта линия уже существует.');
  const usable = a.outputs.some(i => b.inputs.includes(i) && accepts(kind, i));
  if (!usable) throw new Error('У этих установок нет совместимых потоков для выбранной линии.');
  purchase(world, Math.round(10000 + Math.hypot(a.x-b.x, a.y-b.y) * 90));
  const edge = makePipe(world, a,b,kind,a.groupId === b.groupId ? a.groupId : null);
  topology.delete(world);
  return edge;
}

export function setLoad(world, nodeId, setting) {
  if (!Number.isFinite(setting) || setting < 0 || setting > 1)
    throw new Error('Загрузка должна быть от 0 до 100 %.');
  const node = requireNode(world, nodeId);
  if (node.process === 'design') throw new Error('Справочная схема не имеет численного режима.');
  node.setting = setting;
}

export function removeEdge(world, id) {
  const index = world.edges.findIndex(e => e.id === id);
  if (index < 0) throw new Error('Линия не найдена.');
  const [edge] = world.edges.splice(index, 1);
  world.recovered += edgeMass(edge);
  topology.delete(world);
  return edge;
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
  return world.groups.splice(index, 1)[0];
}

// Cache endpoints and material-compatible outlets until the topology changes.
// The cache is rebuilt automatically after restoring a JSON save.
function graph(world) {
  const cached = topology.get(world);
  if (cached) return cached;
  const nodes = new Map(world.nodes.filter(n => n.process !== 'design').map(node => [node.id, {node, outlets: ALL.map(() => [])}]));
  const pipes = world.edges.filter(e => e.kind !== 'design').map(edge => {
    // Restored scenarios from before motion counters existed initialize lazily.
    edge.flow ??= pipeState();
    edge.travelRate ??= pipeState();
    edge.travel ??= pipeState();
    const source = nodes.get(edge.from);
    const dest = nodes.get(edge.to).node;
    for (const i of source.node.outputs)
      if (dest.inputs.includes(i) && accepts(edge.kind, i))
        source.outlets[i].push(edge);
    return {edge, dest};
  });
  const result = {stations: [...nodes.values()], pipes};
  topology.set(world, result);
  return result;
}

function process(world, node) {
  const limit = node.nominalRate * node.setting;
  const stock = node.stock;
  node.rate = 0;
  if (node.process === 'source') {
    node.rate = Math.min(limit, Math.max(0, node.capacity - sum(stock)), world.cash / PRICES[0]);
    const bill = node.rate * PRICES[0];
    stock[0] += node.rate;
    world.input += node.rate;
    world.purchases += bill;
    world.cash = Math.max(0, world.cash - bill);
  } else if (node.process === 'sale') {
    const available = sum(stock);
    if (!available) return;
    node.rate = Math.min(limit, available / node.residence);
    for (const i of ALL) {
      const amount = stock[i] * (node.rate / available);
      stock[i] -= amount;
      world.sold += amount;
      world.soldByMaterial[i] += amount;
      node.soldTonnes += amount;
      world.cash += amount * PRICES[i];
      world.revenue += amount * PRICES[i];
    }
  } else if (node.process === 'column' || node.process === 'visbreak') {
    const distill = node.process === 'column';
    const feed = distill ? 0 : 4;
    const cost = distill ? 1750 : 3000;
    const yields = distill ? distillationRecipe.yields : visbreakingRecipe.yields;
    node.rate = Math.min(limit, stock[feed] / node.residence, world.cash / cost);
    stock[feed] -= node.rate;
    if (distill) world.distilledTonnes += node.rate;
    for (const i of ALL) stock[i] += node.rate * yields[i];
    world.cash = Math.max(0, world.cash - node.rate * cost);
    world.operating += node.rate * cost;
  }
}

// Upwind finite-volume transport with backpressure; the last cell empties first,
// so fresh material cannot traverse multiple cells during the same tick.
function advancePipe(edge, dest) {
  let receiver = dest.stock;
  let room = dest.capacity - sum(receiver);
  const fraction = edge.cells.length / edge.transit;
  for (let j = edge.cells.length - 1; j >= 0; j--) {
    const cell = edge.cells[j];
    const mass = sum(cell);
    const part = mass > 0 && room > 0 ? Math.min(fraction, room / mass) : 0;
    edge.flow[j] = mass * part;
    edge.travelRate[j] = part;
    edge.travel[j] += part;
    if (part > 0) {
      for (const i of ALL) {
        const amount = cell[i] * part;
        cell[i] -= amount;
        receiver[i] += amount;
      }
    }
    receiver = cell;
    room = edge.cellCapacity - sum(cell);
  }
  edge.rate = 0;
}

function inletRoom(edge) {
  return Math.max(0, Math.min(edge.throughput - edge.rate, edge.cellCapacity - sum(edge.cells[0])));
}

function send(node, outlets) {
  let mobile = 0;
  for (const i of node.outputs)
    if (outlets[i].length) mobile += node.stock[i];
  if (!mobile) return;
  const fraction = Math.min(1 / node.residence, node.nominalRate * node.setting / mobile);
  for (const i of node.outputs) {
    const available = node.stock[i] * fraction;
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
    if (node.process === 'transfer') node.rate += sent;
  }
}

export function step(world, dtSeconds) {
  if (!Number.isFinite(dtSeconds) || dtSeconds < 0) throw new Error('Некорректный шаг времени.');
  world.remainder += dtSeconds;
  const ticks = Math.floor(world.remainder + 1e-10);
  world.remainder = Math.max(0, world.remainder - ticks);
  const {stations, pipes} = graph(world);
  for (let k = 0; k < ticks; k++) {
    for (const {node} of stations) process(world, node);
    for (const {edge, dest} of pipes) advancePipe(edge, dest);
    for (const {node, outlets} of stations) {
      send(node, outlets);
      node.travelRate = node.rate / node.nominalRate;
      node.travel = (node.travel ?? 0) + node.travelRate;
    }
    world.time++;
  }
}

export function totals(world) {
  const stored = inventory(world);
  const output = world.sold + world.recovered;
  return {initial: world.initial, input: world.input, stored, output,
    sold: world.sold, recovered: world.recovered,
    error: world.initial + world.input - stored - output, revenue: world.revenue,
    purchases: world.purchases, operating: world.operating, construction: world.construction,
    expenses: world.purchases + world.operating + world.construction};
}

export function createEmptyWorld() {
  return {groups:[], nodes:[], edges:[], time:0, remainder:0, cash:15000000, nextId:101,
    input:0, distilledTonnes:0, sold:0, soldByMaterial:empty(), recovered:0, initial:0,
    revenue:0, purchases:0, operating:0, construction:0};
}

export function createWorld() {
  const world = createEmptyWorld();
  const byGroup = new Map();
  for (const [type,x,y] of INITIAL_GROUPS) {
    const group = buildGroup(world, type, x, y);
    const units = new Map(world.nodes.filter(n => n.groupId === group.id).map(n => [n.key,n]));
    byGroup.set(type, units);
  }
  setLoad(world, byGroup.get('source').get('inlet').id, 0.9);
  for (const [up,from,down,to,kind] of INITIAL_LINKS)
    connect(world, byGroup.get(up).get(from).id, byGroup.get(down).get(to).id, kind);
  // Fill the longer logistics routes before handing the flowing plant to the
  // player. Historical production and sales are excluded from the new ledger.
  step(world, 850);
  Object.assign(world, {initial:inventory(world), input:0, distilledTonnes:0,
    sold:0, soldByMaterial:empty(), recovered:0, cash:5000000, purchases:0, operating:0,
    construction:0, revenue:0, time:0});
  for (const node of world.nodes) node.soldTonnes = 0;
  return world;
}

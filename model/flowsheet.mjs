import { materials, processes } from './catalog.mjs';
import {hydrotreatingPlan} from './hydrotreating.mjs';
import { makeStream, mixStreams, transform } from './quality.mjs';
import { energyBalance, utilityBoundary } from './energy.mjs';
import { inspectInternals } from './internals.mjs';
import { qualityChecks } from './specifications.mjs';
import { enthalpyKJkg, thermalProperties } from './energy-properties.mjs';

const limits = ['electricityMW', 'fuelMW', 'coolingMW'];
const empty = () => Object.create(null);
const sum = list => list.reduce((s, n) => s + n, 0);
const amount = streams => sum(Object.values(streams).map(s => s.tph));
const sulfur = streams => sum(Object.values(streams).map(s => s.tph * s.sulfurWtPct / 100));
function finite(value, name, min = 0) {
  if (!Number.isFinite(value) || value < min) throw new RangeError(name + ': ' + value);
  return value;
}
function blend(rows) {
  const pools = new Map();
  for (const stream of rows) {
    if (!stream || stream.tph <= 0) continue;
    if (!pools.has(stream.material)) pools.set(stream.material, []);
    pools.get(stream.material).push(stream);
  }
  return Object.fromEntries([...pools].map(([key, portions]) =>
    [key, portions.length === 1 ? portions[0] : mixStreams(portions)]));
}
// Scaling changes only the flow; regenerate derived extensive properties.
function portion(stream, tph) {
  return makeStream(stream.material, tph, stream);
}
function prepare(scheme) {
  const { feeds = {}, units = [], lines = [], utilities = {} } = scheme;
  const sources = empty(), specs = new Map(), ids = new Set();
  for (const [id, input] of Object.entries(feeds)) {
    if (!id || !Object.hasOwn(materials, input.material)) throw new Error('Неизвестный ввод ' + id);
    ids.add(id);
    sources[id] = { [input.material]: makeStream(input.material, finite(input.tph, id), input.quality ?? {}) };
  }
  for (const unit of units) {
    const { id, process: key, mode = 'normal' } = unit;
    if (!id || ids.has(id)) throw new Error('Повтор идентификатора ' + id);
    ids.add(id);
    const process = Object.hasOwn(processes, key) && processes[key];
    if (!process || !Object.hasOwn(process.modes, mode)) throw new Error('Неизвестная установка или режим ' + key + '/' + mode);
    const operating = process.modes[mode];
    const capacity = finite(unit.capacityTph ?? process.nominalTph, id + '.capacityTph', Number.MIN_VALUE);
    const load = finite(unit.load ?? 1, id + '.load');
    if (load > operating.maxLoad || (load > 0 && load < operating.minLoad)) throw new RangeError('Задание вне диапазона загрузки ' + id);
    specs.set(id, { id, process, mode, operating, capacity, load, online: unit.online !== false,
      internalParameters:unit.internalParameters, serviceOptions:scheme.externalServices ?? {}, feedLimits:scheme.qualityLimits?.[key]?.inputs ?? {} });
  }
  const split = new Map();
  for (const { from, to, material, share = 1, limitTph, minPressureBar } of lines) {
    const outputs = sources[from] ?? specs.get(from)?.process.outputs;
    if (!outputs || !Object.hasOwn(outputs, material) || !Object.hasOwn(specs.get(to)?.process.inputs ?? {}, material)) {
      throw new Error('Несовместимая линия ' + [from, material, to].join(' / '));
    }
    finite(share, 'share');
    if (limitTph !== undefined) finite(limitTph, 'limitTph');
    if (minPressureBar !== undefined) finite(minPressureBar, 'minPressureBar');
    const key = JSON.stringify([from, material]);
    const total = (split.get(key) ?? 0) + share;
    if (total > 1 + 1e-12) throw new Error('Распределено больше 100 % ' + key);
    split.set(key, total);
  }
  for (const key of Object.keys(utilities)) {
    if (!limits.includes(key)) throw new Error('Неизвестный лимит ' + key);
    finite(utilities[key], key);
  }
  return { sources, specs, lines, utilities };
}
function route({ sources, specs, lines }, outputs) {
  const all = { ...sources, ...outputs }, sent = empty();
  const receipts = new Map([...specs.keys()].map(id => [id, []]));
  const transfers = lines.map(({ from, to, material, share = 1, limitTph = Infinity, minPressureBar = 0 }) => {
    const stock = all[from]?.[material];
    const lowPressure = stock?.tph > 0 && stock.pressureBar < minPressureBar;
    const tph = stock && !lowPressure ? Math.min(stock.tph * share, limitTph) : 0;
    if (tph > 0) {
      (sent[from] ??= empty())[material] = (sent[from][material] ?? 0) + tph;
      receipts.get(to).push(portion(stock, tph));
    }
    return { from, to, material, tph, status:lowPressure?'low-pressure':tph?'flowing':'dry', minPressureBar, stream: stock && tph ? portion(stock,tph) : null };
  });
  const unassigned = [];
  for (const [id, streams] of Object.entries(all)) {
    for (const [m, stream] of Object.entries(streams)) {
      const tph = stream.tph - (sent[id]?.[m] ?? 0);
      if (tph > 0) unassigned.push({ id, stream: portion(stream, tph) });
    }
  }
  return { transfers, receipts, unassigned };
}
function operate(spec, received, left) {
  const { id, process, mode, operating, capacity, load, online } = spec;
  const supply = blend(received);
  const hydrotreating=supply[process.primary] && hydrotreatingPlan(process,supply,operating);
  const demands = Object.entries(hydrotreating?
    {...process.inputs,hydrogen:hydrotreating.hydrogenKgPerT/1000}:process.inputs);
  const available = Math.min(...demands.map(([m, ratio]) => (supply[m]?.tph ?? 0) / ratio));
  const min = capacity * operating.minLoad, requested = capacity * load;
  const contactLimit=capacity*(hydrotreating?.maxLoadFraction??operating.maxLoad);
  let rate = Math.min(requested, available, contactLimit), limiting = [];
  if(hydrotreating && online){
    if(contactLimit<requested-1e-8)limiting.push('catalyst-contact');
    const otherLimit=Math.min(requested,contactLimit,...demands.filter(([m])=>m!=='hydrogen')
      .map(([m,q])=>(supply[m]?.tph??0)/q));
    if((supply.hydrogen?.tph??0)*1000/hydrotreating.hydrogenKgPerT<otherLimit-1e-8)
      limiting.push('hydrogen');
  }
  function run(tph) {
    const consumed = Object.fromEntries(demands.map(([m, ratio]) => [m, portion(supply[m], ratio * tph)]));
    const calculation = transform(process, consumed, operating);
    const thermal = energyBalance(process, consumed, calculation.outputs, operating, spec.serviceOptions);
    return { consumed, outputs: calculation.outputs, thermal };
  }
  const feedRules = Object.fromEntries(Object.entries(spec.feedLimits).filter(([m])=>supply[m]?.tph>0));
  const qualityIssues = qualityChecks(supply,feedRules,'input');
  let result, status;
  if (!online || !load) status = 'offline';
  else if (qualityIssues.length) status = 'quality-hold';
  else if (!rate || rate < min - 1e-9) status = 'feed-shortage';
  else {
    result = run(rate);
    const factor = Math.min(1, ...limits.filter(k => result.thermal[k] > 0)
      .map(k => left[k] / result.thermal[k]));
    if (factor < 1 - 1e-12) {
      limiting.push(...limits.filter(k => result.thermal[k] > left[k] + 1e-12));
      rate *= factor;
      if (rate < min - 1e-9 || !rate) status = 'utility-shortage';
      else result = run(rate);
    }
  }
  if (status) { rate = 0; result = { consumed: {}, outputs: {}, thermal: null }; }
  else {
    status = rate < requested - 1e-8 ? 'limited' : 'running';
    for (const k of limits) {
      if (result.thermal[k] > left[k] + 1e-8) throw new Error('Превышен лимит ' + k + ' в ' + id);
      left[k] -= result.thermal[k];
    }
  }
  const unused = [];
  for (const s of Object.values(supply)) {
    const excess = s.tph - (result.consumed[s.material]?.tph ?? 0);
    if (excess > 0) unused.push(portion(s, excess));
  }
  const missing = Object.fromEntries(demands.map(([m, ratio]) =>
    [m, Math.max(0, requested * ratio - (supply[m]?.tph ?? 0))]).filter(([,n]) => n > 1e-10));
  return { id, process: process.id, mode, status, actualTph: rate, load: rate / capacity,
    hydrotreating, capacityTph: capacity, requestedTph: requested, minimumTph: min, missing, limiting, qualityIssues, received:supply, unused, ...result };
}
// Compare the transported state, including composition. A stable flow with a
// changing recycle composition must continue iterating.
function distance(a, b) {
  if (typeof a === 'number' || typeof b === 'number') {
    if (a === b) return 0;
    if (typeof a !== 'number' || typeof b !== 'number') return 1;
    return Math.abs(a - b) / Math.max(1, Math.abs(a), Math.abs(b));
  }
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a === b ? 0 : 1;
  let d = 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) d = Math.max(d, distance(a[k], b[k]));
  return d;
}
// A rail contract accepts each physical lot against its own assay. A virtual
// site-wide average cannot make an isolated off-spec tank eligible for sale.
function reserveProducts(scheme, excess, freeAtSource, transfers) {
  const availableAtSource = structuredClone(freeAtSource);
  const lots = excess.map(item => ({ ...item, availableTph:item.stream.tph }));
  const contracts = {};
  for (const [material,targetTph] of Object.entries(scheme.commitments ?? {})) {
    if (!Object.hasOwn(materials,material)) throw new Error('Неизвестный сорт контракта ' + material);
    finite(targetTph,material);
    const rack = Object.hasOwn(scheme.dispatch ?? {},material) ? finite(scheme.dispatch[material],material) : Infinity;
    const contract = { targetTph, deliveredTph:0, qualityIssues:[], shipments:[] };
    for (const lot of lots) {
      if (lot.stream.material !== material) continue;
      const issues = qualityChecks({[material]:lot.stream}, {[material]:scheme.productSpecs?.[material] ?? {}}, 'output');
      if (issues.length) {
        contract.qualityIssues.push(...issues.map(issue => ({...issue, location:lot.id})));
        continue;
      }
      const accepted = Math.min(Math.min(targetTph,rack)-contract.deliveredTph, lot.availableTph);
      if (accepted <= 0) continue;
      contract.deliveredTph += accepted;
      lot.availableTph -= accepted;
      contract.shipments.push({location:lot.id, tph:accepted});
      if (lot.receiver) {
        const incoming = transfers.filter(l => l.to===lot.id && l.material===material && l.tph>l.acceptedTph);
        const total = sum(incoming.map(l=>l.tph-l.acceptedTph));
        for (const l of incoming) {
          availableAtSource[l.from][material] -= accepted*(l.tph-l.acceptedTph)/total;
        }
      } else {
        availableAtSource[lot.id][material] -= accepted;
      }
    }
    contract.shortfallTph = Math.max(0,targetTph-contract.deliveredTph);
    contracts[material] = contract;
  }
  for (const row of Object.values(availableAtSource)) {
    for (const key of Object.keys(row)) row[key]=Math.max(0,row[key]);
  }
  return { contracts, availableAtSource,
    freeLots:lots.filter(l=>l.availableTph>0).map(l=>({id:l.id,stream:portion(l.stream,l.availableTph)})) };
}
/** Solve hourly steady operation with explicit source/receiver lines. */
export function solveFlowsheet(scheme, { tolerance = 1e-10, maxIterations = 300 } = {}) {
  finite(tolerance, 'tolerance', Number.MIN_VALUE);
  if (!Number.isInteger(maxIterations) || maxIterations < 1) throw new RangeError('maxIterations');
  const plant = prepare(scheme);
  let previous = {}, generation = 0, residual = Infinity;
  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const { transfers, receipts, unassigned } = route(plant, previous);
    const left = Object.fromEntries(limits.map(k => [k, plant.utilities[k] ?? Infinity]));
    left.electricityMW += generation;
    const units = [...plant.specs.values()].map(spec => operate(spec, receipts.get(spec.id), left));
    const outputs = Object.fromEntries(units.map(u => [u.id, u.outputs]));
    const nextGeneration = sum(units.map(u => u.thermal?.generatedMW ?? 0));
    residual = Math.max(distance(outputs, previous), distance(generation, nextGeneration));
    if (residual <= tolerance) {
      const excess = [...unassigned, ...units.flatMap(u => u.unused.map(stream => ({ id: u.id, stream, receiver:true })))];
      const boundary = blend(excess.map(item => item.stream));
      const feedStreams = Object.values(plant.sources).flatMap(Object.values);
      const inputTph = sum(feedStreams.map(s => s.tph)), outputTph = amount(boundary);
      const sulfurInputTph = sum(feedStreams.map(s => s.tph * s.sulfurWtPct / 100));
      const sulfurOutputTph = sulfur(boundary);
      const energy = Object.fromEntries(['heatingMW', 'electricityMW', 'fuelMW', 'coolingMW', 'generatedMW', 'residualMW',
        'reactionMW', 'recoveredMW', 'explicitFuelMW', 'ancillaryWorkMW', 'processLossMW', 'furnaceLossMW',
        'exhaustRejectionMW', 'fuelTph', 'coolingWaterM3h']
        .map(k => [k, sum(units.map(u => u.thermal?.[k] ?? 0))]));
      energy.utilityBoundary = utilityBoundary(energy, scheme.externalServices);
      energy.grossElectricityMW = energy.electricityMW;
      energy.localElectricityMW = Math.min(energy.generatedMW, energy.grossElectricityMW);
      energy.electricityMW -= energy.localElectricityMW;
      energy.exportElectricityMW = energy.generatedMW - energy.localElectricityMW;
      const enthalpy = stream => stream.tph * enthalpyKJkg(thermalProperties(stream,
        materials[stream.material].phase), stream.temperatureC) / 3600;
      energy.feedEnthalpyMW = sum(feedStreams.map(enthalpy));
      energy.outputEnthalpyMW = sum(excess.map(item => enthalpy(item.stream)));
      energy.boundaryResidualMW = energy.feedEnthalpyMW + energy.fuelMW + energy.explicitFuelMW + energy.electricityMW
        - energy.outputEnthalpyMW - energy.reactionMW - energy.exportElectricityMW - energy.ancillaryWorkMW
        - energy.coolingMW - energy.processLossMW - energy.furnaceLossMW - energy.exhaustRejectionMW;
      // Preserve source attribution when a receiver accepts only part of a line.
      const receivers = new Map(units.map(u => [u.id, u]));
      const freeAtSource = Object.create(null);
      function addFree(id,m,tph) {
        const byGrade = freeAtSource[id] ??= empty();
        byGrade[m] = (byGrade[m] ?? 0) + tph;
      }
      for (const { id, stream } of unassigned) addFree(id, stream.material, stream.tph);
      for (const line of transfers) {
        const supply = receipts.get(line.to).filter(s => s.material === line.material);
        const inletTph = sum(supply.map(s => s.tph));
        const needed = receivers.get(line.to).consumed[line.material]?.tph ?? 0;
        line.acceptedTph = inletTph ? line.tph * Math.min(1, needed / inletTph) : 0;
        addFree(line.from, line.material, Math.max(0, line.tph - line.acceptedTph));
      }
      const { contracts, availableAtSource, freeLots } = reserveProducts(scheme, excess, freeAtSource, transfers);
      for (const unit of units) {
        const {process,operating,internalParameters} = plant.specs.get(unit.id);
        unit.internals = inspectInternals(process,unit.consumed,unit.outputs,operating,unit.thermal,internalParameters);
      }
      return { freeAtSource, availableAtSource, freeLots, contracts, iterations: iteration, fixedPointResidual: residual, units, transfers, unassigned: excess, boundary, energy,
        balance: { inputTph, outputTph, massResidualTph: inputTph - outputTph, sulfurInputTph, sulfurOutputTph,
          sulfurResidualTph: sulfurInputTph - sulfurOutputTph } };
    }
    previous = outputs;
    generation = nextGeneration;
  }
  throw new Error('Стационарное решение не сошлось за ' + maxIterations + ' итераций, относительное изменение ' + residual);
}

export function planningState(scheme, result) {
  const remainingQuality = blend(result.freeLots.map(l=>l.stream));
  const delivered = m => result.contracts[m]?.deliveredTph ?? 0;
  return {
    commitments: scheme.commitments, importQuality:scheme.importQuality, transfers:result.transfers,
    contractShortfall: Object.fromEntries(Object.entries(result.contracts).map(([m,c])=>[m,c.shortfallTph])),
    productSpecs: scheme.productSpecs, qualityLimits: scheme.qualityLimits, dispatch: scheme.dispatch && Object.fromEntries(Object.entries(scheme.dispatch).map(
      ([m,n])=>[m,Math.max(0,n-delivered(m))])), storage: scheme.storage,
    units: result.units.map(u => ({ id: u.id, process: u.process, capacityTph: u.capacityTph,
      mode: u.mode, load: u.requestedTph / u.capacityTph,
      feedQuality: u.received, outputQuality: u.outputs,
      outputSurplus: result.availableAtSource[u.id] ?? {},
      actualOutputs: Object.fromEntries(Object.entries(u.outputs).map(([m,s]) => [m,s.tph])),
      online: u.status !== 'offline', actualTph: u.actualTph })),
    supply: Object.fromEntries(Object.entries(blend(Object.values(scheme.feeds ?? {}).map(
      s => makeStream(s.material, s.tph, s.quality ?? {})))).map(([m,s]) => [m, s.tph])),
    surplus: Object.fromEntries(Object.entries(result.boundary).map(([m,s]) => [m, Math.max(0,s.tph-delivered(m))])),
    lots:result.freeLots, quality:remainingQuality, utilities: { ...scheme.utilities },
    utilitySurplus: Object.fromEntries(Object.entries(scheme.utilities ?? {}).map(
      ([k, v]) => [k, Math.max(0, v - result.energy[k] + (k === 'electricityMW' ? result.energy.exportElectricityMW : 0))])),
  };
}

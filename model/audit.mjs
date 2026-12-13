// Material connectivity is deliberately independent of dispatch, inventories and
// prices. A grade appearing on both sides of a process is still a required input.
const ordered = values => [...new Set(values)].sort();
const has = (object, key) => Object.hasOwn(object, key);

function positiveCoefficients(spec, side) {
  const values = spec[side];
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    throw new TypeError('Expected a material/coefficient table for ' + side);
  }
  const keys = ordered(Object.keys(values));
  if (!keys.length) throw new Error('Empty process material table for ' + side);
  for (const [grade, amount] of Object.entries(values)) {
    if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('Invalid coefficient for ' + grade);
  }
  return keys;
}

export function buildMaterialIndex(processes, materials) {
  const index = Object.fromEntries(ordered(Object.keys(materials)).map(material =>
    [material, {material, label: materials[material].label, producers: [], consumers: []}]));
  for (const id of ordered(Object.keys(processes))) {
    for (const [side, owners] of [['inputs', 'consumers'], ['outputs', 'producers']]) {
      for (const grade of positiveCoefficients(processes[id], side)) {
        if (!has(index, grade)) throw new Error('Unknown material ' + grade + ' in ' + id);
        index[grade][owners].push(id);
      }
    }
  }
  return index;
}

// A map of supply rates selects only strictly positive supplies. An iterable of
// names means all named grades are present in some positive amount.
function suppliedGrades(external) {
  if (external == null || typeof external === 'string') throw new TypeError('Specify external supplies explicitly');
  if (typeof external[Symbol.iterator] === 'function') return ordered(external);
  if (typeof external !== 'object') throw new TypeError('Expected material keys or a supply-rate table');
  return ordered(Object.entries(external).flatMap(([grade, rate]) => {
    if (!Number.isFinite(rate) || rate < 0) throw new RangeError('Invalid supply for ' + grade);
    return rate > 0 ? [grade] : [];
  }));
}

function processRows(processes) {
  return ordered(Object.keys(processes)).map(id => ({
    id, inputs: positiveCoefficients(processes[id], 'inputs'), outputs: positiveCoefficients(processes[id], 'outputs')
  }));
}

function closure(rows, imports) {
  const reachable = new Set(imports);
  const levels = Object.fromEntries(imports.map(grade => [grade, 0]));
  const unitLevels = {};
  const rounds = [];
  let pending = rows;
  while (pending.length) {
    // All tests in this pass see exactly the materials reachable last pass.
    const ready = pending.filter(row => row.inputs.every(grade => reachable.has(grade)));
    if (!ready.length) break;
    const depth = rounds.length + 1;
    const produced = ordered(ready.flatMap(row => row.outputs.filter(grade => !reachable.has(grade))));
    for (const grade of produced) { reachable.add(grade); levels[grade] = depth; }
    for (const row of ready) unitLevels[row.id] = depth;
    rounds.push({depth, processes: ready.map(row => row.id), materials: produced});
    pending = pending.filter(row => !has(unitLevels, row.id));
  }
  return {
    imports, rounds, processLevels: unitLevels, materialLevels: levels,
    reachableProcesses: ordered(Object.keys(unitLevels)), reachableMaterials: ordered(reachable),
    blocked: pending.map(row => ({id: row.id, missing: row.inputs.filter(grade => !reachable.has(grade))}))
  };
}

// Exact least fixed point for the supplied set of installed process variants.
export function traceReachability(processes, external, installed = Object.keys(processes)) {
  const selected = new Set(installed);
  for (const id of selected) if (!has(processes, id)) throw new Error('Unknown process ' + id);
  return closure(processRows(processes).filter(row => selected.has(row.id)), suppliedGrades(external));
}

function matchingRoutes(processes, rows) {
  const routes = [];
  let matchedPairs = 0;
  for (const source of rows) {
    for (const target of rows) {
      const common = source.outputs.filter(grade => target.inputs.includes(grade));
      if (common.length) matchedPairs++;
      for (const material of common) routes.push({
        from: source.id, to: target.id, material,
        supplyCoefficient: processes[source.id].outputs[material],
        demandCoefficient: processes[target.id].inputs[material]
      });
    }
  }
  return {routes, totalPairs: rows.length ** 2, matchedPairs};
}

// Tarjan's algorithm on the residual bipartite graph. A loop can remain
// unavailable because of several missing starters or an external co-feed.
function residualCycles(rows, baseline) {
  const graph = new Map();
  function link(from, to) {
    if (!graph.has(from)) graph.set(from, []);
    if (!graph.has(to)) graph.set(to, []);
    graph.get(from).push(to);
  }
  for (const row of rows) {
    if (has(baseline.processLevels, row.id)) continue;
    for (const grade of row.inputs) if (!has(baseline.materialLevels, grade)) link('m/' + grade, 'p/' + row.id);
    for (const grade of row.outputs) if (!has(baseline.materialLevels, grade)) link('p/' + row.id, 'm/' + grade);
  }
  let serial = 0;
  const index = new Map(), low = new Map(), stacked = new Set(), stack = [], components = [];
  function visit(key) {
    index.set(key, serial);
    low.set(key, serial++);
    stack.push(key);
    stacked.add(key);
    for (const next of graph.get(key)) {
      if (!index.has(next)) { visit(next); low.set(key, Math.min(low.get(key), low.get(next))); }
      else if (stacked.has(next)) low.set(key, Math.min(low.get(key), index.get(next)));
    }
    if (low.get(key) !== index.get(key)) return;
    const component = [];
    let item;
    do { item = stack.pop(); stacked.delete(item); component.push(item); } while (item !== key);
    if (component.length > 1) components.push(component);
  }
  for (const key of graph.keys()) if (!index.has(key)) visit(key);
  return components.map(component => {
    const grades = ordered(component.filter(x => x.startsWith('m/')).map(x => x.slice(2)));
    const ids = ordered(component.filter(x => x.startsWith('p/')).map(x => x.slice(2)));
    const missingOutside = ordered(baseline.blocked.filter(row => ids.includes(row.id))
      .flatMap(row => row.missing.filter(grade => !grades.includes(grade))));
    const singleStarters = grades.filter(grade => {
      const seeded = closure(rows, [...baseline.imports, grade]);
      return ids.every(id => has(seeded.processLevels, id));
    });
    return {materials: grades, processes: ids, missingOutside, singleStarters};
  });
}

function lostComparedTo(baseline, changed, removedProcess) {
  return {
    processes: baseline.reachableProcesses.filter(id => id !== removedProcess && !has(changed.processLevels, id)),
    materials: baseline.reachableMaterials.filter(grade => !has(changed.materialLevels, grade))
  };
}

export function enumerateConfigurations(processes, candidates, external, target) {
  const ids = ordered(candidates);
  if (ids.length > 12) throw new RangeError('Exhaustive example is limited to 12 selected variants');
  for (const id of ids) if (!has(processes, id)) throw new Error('Unknown process ' + id);
  const imports = suppliedGrades(external);
  const rows = processRows(Object.fromEntries(ids.map(id => [id, processes[id]])));
  const cases = [];
  for (let mask = 0; mask < 2 ** ids.length; mask++) {
    const installed = rows.filter((_, bit) => mask & (1 << bit));
    const result = closure(installed, imports);
    cases.push({mask, installed: installed.map(row => row.id), reachable: has(result.materialLevels, target)});
  }
  const successful = cases.filter(item => item.reachable);
  // Monotonicity means it suffices to check removing each individual member.
  const minimal = successful.filter(item => !ids.some((_, bit) =>
    (item.mask & (1 << bit)) && cases[item.mask ^ (1 << bit)].reachable)).map(item => item.installed);
  return {candidates: ids, imports, target, total: cases.length, successes: successful.length, minimal, cases};
}

function naphthaExperiments(processes, materials) {
  const circuits = ['card:2.01', 'card:1.04', 'card:3.01', 'card:3.02', 'card:3.03', 'card:3.08'];
  if (!circuits.every(id => has(processes, id)) || !['naphtha','air','hydrogen','benzene'].every(m => has(materials, m))) return [];
  return [['naphtha','hydrogen','air'], ['naphtha','hydrogen'], ['naphtha','air']]
    .map(sources => enumerateConfigurations(processes, circuits, sources, 'benzene'));
}

export function auditNetwork(processes, materials, external) {
  const byMaterial = buildMaterialIndex(processes, materials);
  const rows = processRows(processes);
  const imports = suppliedGrades(external);
  for (const grade of imports) if (!has(materials, grade)) throw new Error('Unknown external supply ' + grade);
  const reachability = closure(rows, imports);
  const noImports = closure(rows, []);
  const withoutImports = Object.fromEntries(imports.map(grade =>
    [grade, lostComparedTo(reachability, closure(rows, imports.filter(x => x !== grade)))]));
  const withoutProcesses = Object.fromEntries(rows.map(row =>
    [row.id, lostComparedTo(reachability, closure(rows.filter(other => other !== row), imports), row.id)]));
  const indexRows = Object.values(byMaterial);
  return {
    processes, byMaterial, ...matchingRoutes(processes, rows), reachability,
    sensitivity: {withoutImports, withoutProcesses}, blockedCycles: residualCycles(rows, reachability),
    coldStart: {reachableProcesses: noImports.reachableProcesses, cycles: residualCycles(rows, noImports)},
    terminalMaterials: indexRows.filter(m => m.producers.length && !m.consumers.length).map(m => m.material),
    unsourcedInputs: indexRows.filter(m => m.consumers.length && !m.producers.length && !imports.includes(m.material)).map(m => m.material),
    unusedMaterials: indexRows.filter(m => !m.producers.length && !m.consumers.length).map(m => m.material),
    experiments: naphthaExperiments(processes, materials)
  };
}

const inline = key => '`' + key + '`';
const list = keys => keys.length ? keys.map(inline).join(', ') : '—';
const escapeCell = value => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
const coefficient = number => number.toLocaleString('ru-RU', {maximumSignificantDigits: 9, useGrouping: false});

export function renderRouteReport(audit, alternative = null) {
  const {byMaterial, processes, reachability, sensitivity} = audit;
  const ids = ordered(Object.keys(processes));
  const names = grades => grades.map(g => escapeCell(byMaterial[g].label) + ' ' + inline(g)).join(', ') || '—';
  const lines = [
    '# Установки и материальные связи', '',
    'Сформировано командой `node model/cli.mjs report`. Коэффициенты указаны в тоннах среды на тонну основного сырья. Номер шага означает первое появление всех необходимых сортов. Запасы и расходы в этом отчёте не распределяются.', '',
    '## Охват', '',
    'Автономный расчёт сравнивает точные обозначения сортов. В симуляторе отдельно проверяются [альтернативные назначения на конкретных входах](../../docs/feed-register.md), где исходная партия может поступить под другим обозначением.', '',
    'Число сопоставленных исполнений — ' + ids.length + ', число сортов — ' + Object.keys(byMaterial).length + '. Из ' +
      audit.totalPairs + ' упорядоченных пар вариантов ' + audit.matchedPairs + ' имеют общий сорт между выходом и входом. Всего найдено ' +
      audit.routes.length + ' направленных связей с учётом сорта. Совпадение одного сорта у одной пары учитывается один раз. Совпадение выхода и входа одного типа относится к двум его экземплярам либо к отдельно спроектированному рециклу.', '',
    'Базовые поступления положительного расхода — ' + names(reachability.imports) + '.', '',
    'При этих поступлениях число достижимых установок при пуске с пустыми запасами составляет ' + reachability.reachableProcesses.length + ' из ' +
      ids.length + '. Число доступных сортов с учётом поставок — ' + reachability.reachableMaterials.length + '. Поставленный сорт может быть доступен уже на шаге 0.', ''
  ];
  if (alternative) {
    const other = alternative.reachability;
    const added = other.imports.filter(g => !reachability.imports.includes(g));
    const removed = reachability.imports.filter(g => !other.imports.includes(g));
    lines.push('Альтернативная граница даёт доступ к ' + other.reachableProcesses.length + ' установкам и ' +
      other.reachableMaterials.length + ' сортам.' + (added.length ? ' Дополнительные поступления — ' + names(added) + '.' : '') +
      (removed.length ? ' Убранные поступления — ' + names(removed) + '.' : ''),
      '', 'Дополнительно обеспечены установки ' + list(other.reachableProcesses.filter(id => !has(reachability.processLevels, id))) + '.', '');
  }
  lines.push('### Первые обеспеченные ступени', '', '| Шаг | Впервые готовы все подачи у установок | Новые сорта |',
    '|---:|---|---|');
  for (const stage of reachability.rounds) lines.push('| ' + stage.depth + ' | ' + list(stage.processes) + ' | ' + names(stage.materials) + ' |');
  lines.push('', '### Разрывы и рециклы', '',
    'Выходы без внутреннего потребителя — ' + names(audit.terminalMaterials) + '. Для каждого такого выхода требуется проверить сбыт, хранение или приём на утилизацию.', '',
    'Обязательные входы без каталожного производителя и внешнего поступления — ' + names(audit.unsourcedInputs) + '.', '',
    'Сорта без входов и выходов во всём каталоге — ' + names(audit.unusedMaterials) + '.', '');
  if (!audit.blockedCycles.length) lines.push('В остаточном графе обязательных подач нет циклов, заблокированных по материалам.', '');
  for (const cycle of audit.blockedCycles) lines.push(
    'Заблокированная группа ' + list(cycle.processes) + '. Внутренние сорта — ' + names(cycle.materials) + '.',
    '', 'Недоступные подачи извне этой группы — ' + names(cycle.missingOutside) +
      '. Одиночные дополнительные внутренние сорта, достаточные для запуска всей группы при базовой границе, — ' +
      names(cycle.singleStarters) + '.', '');
  lines.push('При полностью отключённых внешних поставках и пустых запасах число запускаемых установок равно ' +
    audit.coldStart.reachableProcesses.length + '. Число циклически связанных компонент среди незапущенных установок равно ' +
    audit.coldStart.cycles.length + '. Компонента показывает взаимную зависимость сортов. Для проектирования отдельного контура нужно выбрать конкретные трубы и проверить остальные подачи.', '');
  for (const cycle of audit.coldStart.cycles) lines.push('Варианты в такой компоненте — ' + list(cycle.processes) +
    '. Обязательные сорта вне компоненты — ' + names(cycle.missingOutside) + '.', '');
  lines.push('### Зависимость от одной внешней поставки', '',
    'Каждая исходная поставка поочерёдно отключена. В таблице приведены все затронутые установки и сорта, включая отключённый сорт, когда его нельзя получить внутри.', '',
    '| Отключённый сорт | Потерянные установки | Потерянные сорта |', '|---|---|---|');
  for (const [grade, lost] of Object.entries(sensitivity.withoutImports)) {
    lines.push('| ' + names([grade]) + ' | ' + list(lost.processes) + ' | ' + list(lost.materials) + ' |');
  }
  if (audit.experiments.length) {
    lines.push('', '## Все комбинации нафтяной подзадачи', '',
      'Проверен выпуск бензола через гидроочистку нафты, разделение, альтернативные риформинги и выделение ароматики. Изомеризация включена как возможный потребитель побочной лёгкой нафты. Все остальные установки и поступления отключены. Каждая строка ниже соответствует отдельной конфигурации площадки.', '');
    for (const e of audit.experiments) {
      lines.push('Поставки ' + names(e.imports) + ' дают достижимый бензол в ' + e.successes + ' из ' +
        e.total + ' конфигураций. Минимальные по включению составы — ' +
        (e.minimal.map(set => '[' + list(set) + ']').join(' или ') || 'отсутствуют') + '.', '');
    }
    const experiments = audit.experiments;
    lines.push('| Установленные варианты | ' + experiments.map(e => e.imports.map(inline).join(' + ')).join(' | ') + ' |',
      '|---|' + experiments.map(() => '---|').join(''));
    for (const item of experiments[0].cases) {
      lines.push('| ' + list(item.installed) + ' | ' +
        experiments.map(e => e.cases[item.mask].reachable ? 'да' : 'нет').join(' | ') + ' |');
    }
  }
  lines.push('', '## Что подключать к каждой установке', '',
    'В строках входов перечислены все каталожные источники данного сорта, в строках выходов — все потребители. Каждый предложенный получатель требует и остальные свои подачи. Идентификаторы соответствуют отдельным вариантам каталога. Базовая достижимость указана отдельно от совместимости сортов.', '');
  for (const id of ids) {
    const p = processes[id];
    const blocked = reachability.blocked.find(row => row.id === id);
    lines.push('### ' + id + ' · ' + escapeCell(p.label || id), '',
      blocked ? 'Для пуска недоступны сорта ' + names(blocked.missing) + '.' : 'Все сорта доступны на шаге ' + reachability.processLevels[id] + '.',
      '', '| Назначение | Сорт | т/т | Варианты подключения |', '|---|---|---:|---|');
    for (const grade of ordered(Object.keys(p.inputs))) {
      const suppliers = byMaterial[grade].producers;
      const options = suppliers.map(inline);
      if (reachability.imports.includes(grade)) options.unshift('внешняя поставка');
      lines.push('| Подача | ' + names([grade]) + ' | ' + coefficient(p.inputs[grade]) + ' | ' +
        (options.join(', ') || 'Требуется новый источник или внешняя поставка') + ' |');
    }
    for (const grade of ordered(Object.keys(p.outputs))) {
      const consumers = byMaterial[grade].consumers;
      lines.push('| Выпуск | ' + names([grade]) + ' | ' + coefficient(p.outputs[grade]) + ' | ' +
        (consumers.length ? list(consumers) : 'Согласовать внешний отбор, хранение или обращение с отходом') + ' |');
    }
    const lost = sensitivity.withoutProcesses[id];
    const effects = [];
    if (lost.processes.length) effects.push('При отключении варианта потеряют подачу установки ' + list(lost.processes) + '.');
    if (lost.materials.length) effects.push('При отключении перестанут быть достижимыми сорта ' + names(lost.materials) + '.');
    lines.push('', effects.length ? effects.join(' ') :
      'При отключении варианта все остальные ранее обеспеченные установки и сорта сохранят источники.', '');
  }
  lines.push('## Индекс материальных связей', '',
    'Для каждого сорта любая установка слева совместима по идентификатору среды с каждым получателем справа.', '',
    '| Сорт | Все источники внутри | Все потребители внутри |', '|---|---|---|');
  for (const grade of Object.values(byMaterial)) {
    lines.push('| ' + names([grade.material]) + ' | ' + list(grade.producers) + ' | ' + list(grade.consumers) + ' |');
  }
  lines.push('', 'См. [методику аудита](../audit.md), [символический расчёт для всех составов завода](configurations.md) и [численные примеры](experiments.md).', '');
  return lines.join('\n');
}

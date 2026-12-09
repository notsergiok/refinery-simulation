// A reduced ordered binary decision diagram represents a Boolean function of
// the presence of individual process variants. 0 and 1 are constant leaves.
class Diagram {
  constructor(variables) {
    this.variables = variables;
    this.nodes = [null, null];
    this.unique = new Map();
    this.cache = new Map();
  }
  branch(index, absent, present) {
    if (absent === present) return absent;
    const key = [index, absent, present].join('/');
    if (!this.unique.has(key)) {
      this.unique.set(key, this.nodes.length);
      this.nodes.push({ index, absent, present });
    }
    return this.unique.get(key);
  }
  index(id) { return this.nodes[id]?.index ?? this.variables.length; }
  apply(op, a, b) {
    if (a > b) return this.apply(op, b, a);
    if (a === b) return a;
    if (op === 'and' && a < 2) return a ? b : 0;
    if (op === 'or' && a < 2) return a ? 1 : b;
    const key = [op, a, b].join('/');
    if (this.cache.has(key)) return this.cache.get(key);
    const top = Math.min(this.index(a), this.index(b));
    const child = (node, side) => this.index(node) === top ? this.nodes[node][side] : node;
    const result = this.branch(top, this.apply(op, child(a,'absent'), child(b,'absent')),
      this.apply(op, child(a,'present'), child(b,'present')));
    this.cache.set(key, result);
    return result;
  }
  count(root) {
    const memo = new Map([[0,0n],[1,1n]]);
    const pow = n => 1n << BigInt(n);
    const visit = id => {
      if (!memo.has(id)) {
        const { index, absent, present } = this.nodes[id];
        const branch = child => pow(this.index(child) - index - 1) * visit(child);
        memo.set(id, branch(absent) + branch(present));
      }
      return memo.get(id);
    };
    return pow(this.index(root)) * visit(root);
  }
  evaluate(id, installed) {
    while (id > 1) {
      const n = this.nodes[id];
      id = installed.has(this.variables[n.index]) ? n.present : n.absent;
    }
    return id === 1;
  }
}

// Each flag permits one catalogue variant. Multiplicity and capacities are
// applied by the numerical flowsheet. Without an outside seed a cycle stays false.
export function symbolicReachability(processes, materials, external) {
  const ids = Object.keys(processes).sort(), grades = Object.keys(materials).sort();
  const diagram = new Diagram(ids), inputs = new Set( Object.entries(external).filter(([,n])=>n>0).map(([m])=>m) );
  for (const [m, n] of Object.entries(external)) {
    if (!Object.hasOwn(materials,m) || !Number.isFinite(n) || n < 0) throw new RangeError('Недопустимый внешний поток ' + m);
  }
  const rows = ids.map((id,i)=>({id, flag:diagram.branch(i,0,1), ins:Object.keys(processes[id].inputs),
    outs:Object.keys(processes[id].outputs)}));
  let reach = Object.fromEntries(grades.map(m=>[m,Number(inputs.has(m))]));
  let active, passes = 0;
  while (true) {
    const next = { ...reach };
    active = {};
    for (const row of rows) {
      active[row.id] = row.ins.reduce((f,m)=>diagram.apply('and',f,reach[m]),row.flag);
      for (const m of row.outs) next[m] = diagram.apply('or',next[m],active[row.id]);
    }
    passes++;
    if (grades.every(m=>next[m]===reach[m])) break;
    reach = next;
  }
  const counts = roots => Object.fromEntries(Object.entries(roots).map(([key,id])=>[key, diagram.count(id).toString()]));
  return {
    configurations: (1n << BigInt(ids.length)).toString(), passes,
    processCounts: counts(active), materialCounts: counts(reach),
    evaluate(installedIds) {
      const installed = new Set(installedIds);
      for (const id of installed) if (!Object.hasOwn(processes,id)) throw new Error('Неизвестный вариант ' + id);
      return {
        processes: ids.filter(id=>diagram.evaluate(active[id],installed)),
        materials: grades.filter(m=>diagram.evaluate(reach[m],installed)),
      };
    },
  };
}

export function renderSymbolicReport(processes, materials, petroleum, alternative) {
  const rows = (items, a, b) => Object.entries(items).map(([id,item]) =>
    '| '+id+' · '+item.label+' | '+a[id]+' | '+b[id]+' |').join('\n');
  return ['# Достижимость для всех составов завода', '',
    'Каждая строка показывает точное число составов завода, в которых технологически достижим вариант или поток. Всего составов для каждой границы поставок — **'+petroleum.configurations+'**. Установленный вариант считается достижимым, когда доступны все заданные рецептом входы. Прямой импорт считается доступным даже на пустой площадке.', '',
    'Каждый из '+Object.keys(processes).length+' вариантов может присутствовать или отсутствовать. Конфигурация задаёт доступный парк. Для каждого результата достаточно существования совместимой обвязки и положительного расхода. Числа учитывают со-подачи и пуск рециклов от внешнего источника. Производительность, запас, спецификацию продукта и обвязку конкретного завода проверяют отдельным численным расчётом.', '',
    'Для материала строится булева функция «импортирован или произведён хотя бы одним доступным процессом». Функция процесса — пересечение признака его строительства и достижимости всех входов. Итерации от импортов до неподвижной точки исключают самозапуск замкнутых циклов. Редуцированная упорядоченная бинарная диаграмма решений хранит общие подвыражения. Подсчёт путей с весами свободных переменных даёт точные целые числа конфигураций.', '',
    'Границы поставок приведены в [реестре маршрутов](routes.md).', '', '## Варианты установок','',
    '| Вариант | Нефтяная площадка | Расширенный импорт |','| --- | ---: | ---: |',
    rows(processes,petroleum.processCounts,alternative.processCounts),'','## Материалы','',
    '| Поток | Нефтяная площадка | Расширенный импорт |','| --- | ---: | ---: |',
    rows(materials,petroleum.materialCounts,alternative.materialCounts),''].join('\n');
}

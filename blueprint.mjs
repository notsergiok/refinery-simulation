// Named equipment and connections come directly from the source model, including
// separately identified side streams and recycle loops. Coordinates belong to the game.
import { cardById, offsiteById } from './catalog.mjs';

const CELL_X = 192;
const CELL_Y = 142;
const PORT_Y = 87;
const MARGIN_X = 90;
const MARGIN_Y = 84;
const layouts = new Map();

const equipmentLabels = {
  reactor: 'Реактор', separator: 'Сепаратор', column: 'Колонна', mixer: 'Смеситель',
  exchanger: 'Теплообменник', stripper: 'Отпарная колонна', furnace: 'Печь',
  absorber: 'Абсорбер', filter: 'Фильтр', tank: 'Резервуар', compressor: 'Компрессор',
  splitter: 'Узел разделения', drum: 'Барабан', boiler: 'Котёл', extractor: 'Экстрактор',
  regenerator: 'Регенератор', psa: 'Блок адсорбции', turbine: 'Турбина',
  desalter: 'Электродегидратор', electro: 'Электролизёр',
};

function layoutCard(card) {
  const columns = Math.min(4, Math.ceil(card.apparatus.length / 2));
  const rows = Math.ceil(card.apparatus.length / columns);
  const inputCount = card.streams.filter(stream => stream.a === '+').length;
  const outputCount = card.streams.filter(stream => stream.b === '-').length;
  const width = (columns + 1) * CELL_X + 2 * MARGIN_X;
  const height = Math.max((rows - 1) * CELL_Y, (Math.max(inputCount, outputCount) - 1) * PORT_Y) + 2 * MARGIN_Y;

  // Fold the source equipment ordering so consecutive units stay close when
  // wrapping to the next row. Stage relations are exclusively source-defined.
  const nodes = card.apparatus.map((apparatus, i) => {
    const row = Math.floor(i / columns);
    const col = row % 2 === 0 ? i % columns : columns - 1 - i % columns;
    return {
      key: apparatus.id, label: apparatus.name, description: apparatus.info,
      stageName: equipmentLabels[apparatus.type] || 'Аппарат', equipmentType: apparatus.type,
      x: (col - (columns - 1) / 2) * CELL_X, y: (row - (rows - 1) / 2) * CELL_Y,
    };
  });

  // One port per external stream keeps, for example, hydrogen and naphtha
  // distinct even if they both enter through the same mixing apparatus.
  let inputIndex = 0, outputIndex = 0;
  function makePort(stream, inlet) {
    const index = inlet ? inputIndex++ : outputIndex++;
    const count = inlet ? inputCount : outputCount;
    const port = {
      key: (inlet ? 'in:' : 'out:') + index, label: stream.name,
      stageName: inlet ? 'Входной поток' : 'Выходной поток',
      description: (inlet ? 'Поступает в границы установки' : 'Покидает границы установки') + ' · ' + stream.name,
      equipmentType: inlet ? 'inlet' : 'outlet',
      x: (inlet ? -1 : 1) * (width / 2 - MARGIN_X),
      y: (index - (count - 1) / 2) * PORT_Y,
    };
    nodes.push(port);
    return port.key;
  }
  const links = card.streams.map(stream => ({
    from: stream.a === '+' ? makePort(stream, true) : stream.a,
    to: stream.b === '-' ? makePort(stream, false) : stream.b,
    label: stream.name, streamType: stream.k,
  }));
  return { id: card.id, label: card.name, width, height, nodes, links };
}

// Unlike the working offsites in the starter plant, a registry object records
// equipment, its role and a readiness criterion. Only its online flag is simulated.
const offsiteSprites = {
  P01: 'meter', P02: 'crudeTank', P03: 'tank', P04: 'productTank', P05: 'sphere',
  P06: 'productTank', P07: 'productTank', P08: 'heatedTank', P09: 'tank', P10: 'mixer',
  L02: 'pump', L05: 'rack', W01: 'pump', W08: 'cooler', T04: 'boiler',
  T06: 'exchanger', G01: 'compressor', G02: 'compressor', F01: 'tank', F02: 'pump',
};

function layoutOffsite(item) {
  return {
    id: 'offsite:' + item.id, offsiteId: item.id, label: item.name, width: 280, height: 190,
    nodes: [{
      key: item.id, label: item.name, description: item.service, stageName: item.group,
      equipmentType: offsiteSprites[item.id] || 'offsite', x: 0, y: 0,
    }],
    links: [],
  };
}

export function isBlueprintType(type) {
  return typeof type === 'string' && (type.startsWith('card:') || type.startsWith('offsite:'));
}

export function designGroupSpec(type) {
  const key = isBlueprintType(type) ? type : 'card:' + type;
  if (layouts.has(key)) return layouts.get(key);
  let spec;
  if (key.startsWith('offsite:')) {
    const item = offsiteById(key.slice('offsite:'.length));
    if (!item) throw new Error('В инженерном каталоге нет такого объекта ОЗХ.');
    spec = layoutOffsite(item);
  } else {
    const card = cardById(key.slice('card:'.length));
    if (!card) throw new Error('В инженерном каталоге нет такой установки.');
    spec = layoutCard(card);
  }
  layouts.set(key, spec);
  return spec;
}

// Offsite reference objects still use this representation. It also reproduces
// a saved version-4 process drawing for migration. New process cards are
// commissioned through buildGroup with the quantitative specification.
export function insertBlueprint(world, type, x, y, materialCount = 7) {
  const spec = designGroupSpec(type);
  const reference = spec.offsiteId ? {offsiteId: spec.offsiteId, online: true} : {cardId: spec.id};
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Укажите место на схеме.');
  const group = {
    id: 'B-' + world.nextId++, type: 'design', ...reference, qualitative: true,
    label: spec.label, x, y, width: spec.width, height: spec.height,
  };
  const idMap = new Map();
  world.groups.push(group);
  for (const point of spec.nodes) {
    const id = 'A-' + world.nextId++;
    idMap.set(point.key, id);
    world.nodes.push({
      id, groupId: group.id, type: 'design', process: 'design', ...reference,
      apparatusId: point.key, label: point.label, stageName: point.stageName,
      description: point.description, equipmentType: point.equipmentType,
      x: x + point.x, y: y + point.y, stock: Array(materialCount).fill(0),
      inputs: [], outputs: [], capacity: 0, nominalRate: 0, rate: 0, setting: 0,
    });
  }
  for (const link of spec.links) {
    world.edges.push({
      id: 'L-' + world.nextId++, groupId: group.id, kind: 'design', schematic: true,
      from: idMap.get(link.from), to: idMap.get(link.to),
      label: link.label, streamType: link.streamType, cells: [], rate: 0,
    });
  }
  return group;
}

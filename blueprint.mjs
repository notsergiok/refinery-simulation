// Named equipment and connections come directly from the source model, including
// separately identified side streams and recycle loops. Coordinates belong to the game.
import { cardById } from './catalog.mjs';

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

export function designGroupSpec(id) {
  if (layouts.has(id)) return layouts.get(id);
  const card = cardById(id);
  if (!card) throw new Error('В инженерном каталоге нет такой установки.');
  const spec = layoutCard(card);
  layouts.set(id, spec);
  return spec;
}

export function insertBlueprint(world, cardId, x, y, materialCount = 7) {
  const spec = designGroupSpec(cardId);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Укажите место на схеме.');
  const group = {
    id: 'B-' + world.nextId++, type: 'design', cardId, qualitative: true,
    label: spec.label, x, y, width: spec.width, height: spec.height,
  };
  const idMap = new Map();
  world.groups.push(group);
  for (const point of spec.nodes) {
    const id = 'A-' + world.nextId++;
    idMap.set(point.key, id);
    world.nodes.push({
      id, groupId: group.id, type: 'design', process: 'design', cardId,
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

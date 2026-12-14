import engineering from './docs/sources/NPZ_engineering.json' with { type: 'json' };
import drawings from './docs/catalog-diagrams.json' with { type: 'json' };

export const streamLegend = drawings.legend;

// Short names appear in the catalogue, on the map and in process recommendations.
const abbreviations={'2.09':'УПВ','2.12':'УПС'};

export const cards = engineering.iterations.flatMap(iteration =>
  iteration.cards.map(card => ({
    ...card,
    name:abbreviations[card.id]?abbreviations[card.id]+' · '+card.name:card.name,
    group: iteration.title,
    iteration: iteration.id,
    stages: card.stages.map(([name, process, equipment]) => ({ name, process, equipment })),
    sources: card.sources.map(([type, title, url, scope]) => ({ type, title, url, scope })),
    ...drawings.diagrams[card.id],
  }))
);

export const offsites = engineering.offsites.flatMap(group => {
  const sources = group.sources.map(index => {
    const [title, url, scope] = engineering.offsite_sources[index - 1];
    return { title, url, scope };
  });
  return group.items.map(item => ({ ...item, group: group.name, groupId: group.id, sources }));
});

const byId = new Map(cards.map(card => [card.id, card]));
export const cardById = id => byId.get(id);
const offsitesById = new Map(offsites.map(item => [item.id, item]));
export const offsiteById = id => offsitesById.get(id);

function normalize(value) {
  return value.toLocaleLowerCase('ru').replaceAll('ё', 'е');
}

function indexText(item) {
  if (typeof item === 'string') return item;
  if (typeof item !== 'object' || item === null) return String(item);
  return Object.values(item).map(indexText).join(' ');
}

function searchable(items) {
  const records = items.map(item => ({ item, text: normalize(indexText(item)) }));
  return (query = '') => {
    const words = normalize(query).trim().split(/\s+/u).filter(Boolean);
    return records.filter(({ text }) => words.every(word => text.includes(word)))
      .map(({ item }) => item);
  };
}

export const searchCards = searchable(cards);
export const searchOffsites = searchable(offsites);

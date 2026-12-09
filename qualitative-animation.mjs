// Named, illustrative channels in the source catalog are kept separate from
// the stocks and heat state of simulated equipment.
import { cards } from './catalog.mjs';

export const QUALITATIVE_COLORS=Object.freeze({
  oil:'#d3a56e',light:'#b7cd78',heavy:'#bb845f',water:'#78b9e8',gas:'#7bd5b9',h2:'#d4adf2',
  hot:'#ef8b79',solid:'#ecafca',chem:'#e6d87e',steam:'#b8d9df',power:'#f5eda7',
});
export const streamColor=key=>QUALITATIVE_COLORS[key] ?? '#b7c8ce';
const catalog=new Map(cards.map(card=>[card.id,new Map(card.apparatus.map(unit=>[unit.id,unit.visuals]))]));
export const referenceChannels=node=>catalog.get(node.cardId)?.get(node.apparatusId) || [];

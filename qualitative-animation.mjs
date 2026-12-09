// Named, illustrative channels in the source catalog are kept separate from
// the stocks and heat state of simulated equipment.
import { cards } from './catalog.mjs';
import { M, COLORS } from './scenario-data.mjs';

export const QUALITATIVE_COLORS=Object.freeze({
  oil:COLORS[M.crude], light:COLORS[M.naphtha], heavy:COLORS[M.vgo], water:COLORS[M.water],
  gas:COLORS[M.fuelGas], h2:COLORS[M.hydrogen],
  hot:'#ff8b54', solid:COLORS[M.coke], chem:'#d2eb83', steam:'#b8e4ed', power:'#ffdf77',
});
export const streamColor=key=>QUALITATIVE_COLORS[key] ?? '#b1c6df';
const catalog=new Map(cards.map(card=>[card.id,new Map(card.apparatus.map(unit=>[unit.id,unit.visuals]))]));
export const referenceChannels=node=>catalog.get(node.cardId)?.get(node.apparatusId) || [];

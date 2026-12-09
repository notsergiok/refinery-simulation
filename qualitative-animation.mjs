// Explanatory tracers use the source's named stream classes. They are sampled
// directly from model time and never write inventory, conversion or sale data.
import { cards } from './catalog.mjs';

export const QUALITATIVE_COLORS = Object.freeze({
  oil: '#d3a56e', light: '#b7cd78', heavy: '#bb845f', water: '#78b9e8',
  gas: '#7bd5b9', h2: '#d4adf2', hot: '#ef8b79', solid: '#ecafca',
  chem: '#e6d87e', steam: '#b8d9df', power: '#f5eda7',
});
export const streamColor = key => QUALITATIVE_COLORS[key] ?? '#b7c8ce';
const channels = new Map(cards.map(card => [card.id,
  new Map(card.apparatus.map(unit => [unit.id, unit.visuals]))]));

export function drawReferenceStream(ctx, route, edge, time, allowance) {
  if (!route.length || !route.spans.length || allowance < 1) return 0;
  const count = Math.min(allowance, 5, Math.ceil(route.length / 90));
  const spacing = route.length / count;
  const advance = (time * 23) % spacing;
  let index = 0;
  ctx.fillStyle = streamColor(edge.streamType);
  for (let i = 0; i < count; i++) {
    const distance = i * spacing + advance;
    while (index < route.spans.length - 1 && route.spans[index].end < distance) index++;
    const span = route.spans[index];
    const local = distance - span.end + span.length;
    const x = span.x + local * span.ux, y = span.y + local * span.uy;
    const dx = span.ux, dy = span.uy;
    ctx.beginPath();
    ctx.moveTo(x + 4 * dx, y + 4 * dy);
    ctx.lineTo(x - 3 * dx - 2.4 * dy, y - 3 * dy + 2.4 * dx);
    ctx.lineTo(x - 3 * dx + 2.4 * dy, y - 3 * dy - 2.4 * dx);
    ctx.closePath();
    ctx.fill();
  }
  return count;
}

export function drawReferenceApparatus(ctx, node, time, allowance) {
  const traces = channels.get(node.cardId)?.get(node.apparatusId);
  if (!traces?.length || allowance < 1) return 0;
  // A page of three channels fits on a sprite. For units with more channels
  // cycle through their full set at the simulation's clock rate.
  const page = Math.floor(time / 5) % Math.ceil(traces.length / 3);
  const start = page * 3;
  const count = Math.min(allowance, 3, traces.length - start);
  for (let i = 0; i < count; i++) {
    const channel = traces[start + i];
    const phase = (time / 3 + i / count) % 1;
    const rise = channel.style === 'vapour' ? -7 : channel.style === 'settling' ? 7 : 0;
    const y = -25 + i * 5;
    ctx.strokeStyle = '#263036';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-14, y);
    ctx.lineTo(14, y + rise);
    ctx.stroke();
    ctx.fillStyle = streamColor(phase < 0.5 ? channel.k : channel.k2 || channel.k);
    ctx.beginPath();
    ctx.arc(-14 + 28 * phase, y + rise * phase, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  return count;
}

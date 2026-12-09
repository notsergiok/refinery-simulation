// A straightened view of the selected line, from its actual inlet to its outlet.
// The map and the inspector use the same material cells and transport clock.
import { drawPipeParcels } from './cutaway-particles.mjs';

const previews = new WeakMap();

function makePreview(ctx, edge, width, height, density) {
  const panel = ctx.canvas.ownerDocument.createElement('canvas');
  panel.width = Math.max(1, Math.round(width * density));
  panel.height = Math.max(1, Math.round(height * density));
  const pen = panel.getContext('2d');
  pen.scale(density, density);
  const left = 13, right = width - left, length = right - left;
  const mid = Math.round(height * .53);
  const halfWidth = Math.min(20, Math.round(height * .19));
  const top = mid - halfWidth, bottom = mid + halfWidth;
  const conveyor = edge.kind === 'solid';
  const lumen = pen.createLinearGradient(0, top, 0, bottom);
  lumen.addColorStop(0, '#131f26');
  lumen.addColorStop(.42, '#27393b');
  lumen.addColorStop(1, '#17282c');
  pen.fillStyle = lumen;
  pen.fillRect(left, top, length, 2 * halfWidth);
  pen.fillStyle = '#acb9ae';
  pen.fillRect(left, bottom, length, 2);
  if (conveyor) {
    pen.fillStyle = '#5e746e';
    for (let x = left + 6; x <= right - 4; x += 16) {
      pen.beginPath();
      pen.arc(x, bottom + 5, 2.4, 0, Math.PI * 2);
      pen.fill();
    }
  } else {
    pen.fillRect(left, top - 2, length, 2);
    for (const x of [left + 3, right - 8]) {
      pen.fillStyle = '#748582';
      pen.fillRect(x, top - 6, 5, 5);
      pen.fillRect(x, bottom + 1, 5, 5);
    }
  }
  pen.font = '10px ui-monospace, monospace';
  pen.fillStyle = '#bdc8c3';
  const baseline = Math.min(height - 5, bottom + 24);
  pen.fillText('Вход · ' + edge.from, left, baseline, length * .46);
  pen.textAlign = 'right';
  pen.fillText('Выход · ' + edge.to, right, baseline, length * .46);

  const route = {length, spans:[{x:left, y:mid, length, end:length, ux:1, uy:0}]};
  return {edge, width, height, density, panel, route, left, top, halfWidth};
}

export function drawPipePreview(ctx, edge, subtick, width, height, options={}) {
  if (width < 45 || height < 30) return 0;
  const density = ctx.canvas.width / width;
  let view = previews.get(ctx);
  if (!view || view.edge !== edge || view.width !== width || view.height !== height || view.density !== density) {
    view = makePreview(ctx, edge, width, height, density);
    previews.set(ctx, view);
  }
  ctx.drawImage(view.panel, 0, 0, width, height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(view.left, view.top, view.route.length, view.halfWidth * 2);
  ctx.clip();
  const drawn = drawPipeParcels(ctx, view.route, edge, subtick, options.allowance ?? 72, 1.65,
    {detailed:true, halfWidth:view.halfWidth - 2, time:options.time, offline:options.offline});
  ctx.restore();
  return drawn;
}

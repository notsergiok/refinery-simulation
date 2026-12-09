// A straightened view of the selected line, from its actual inlet to its outlet.
// The map and the inspector use the same material cells and transport clock.
import { drawPipeFlow } from './flow-renderer.mjs';

const previews = new WeakMap();

function makePreview(ctx, edge, width, height, density) {
  const panel = ctx.canvas.ownerDocument.createElement('canvas');
  panel.width = Math.max(1, Math.round(width * density));
  panel.height = Math.max(1, Math.round(height * density));
  const pen = panel.getContext('2d');
  pen.scale(density, density);
  const left = 13, right = width - left, length = right - left;
  const mid = Math.round(height * .48);
  const halfWidth = Math.min(20, Math.round(height * .19));
  const top = mid - halfWidth, bottom = mid + halfWidth;
  const conveyor = edge.kind === 'solid';
  const lumen = pen.createLinearGradient(0, top, 0, bottom);
  lumen.addColorStop(0, '#0c182b');
  lumen.addColorStop(.42, '#243651');
  lumen.addColorStop(1, '#101e34');
  pen.fillStyle = lumen;
  pen.fillRect(left, top, length, 2 * halfWidth);
  pen.fillStyle = '#b7cde3';
  pen.fillRect(left, bottom, length, 2);
  if (conveyor) {
    pen.fillStyle = '#7b91af';
    for (let x = left + 6; x <= right - 4; x += 16) {
      pen.beginPath();
      pen.arc(x, bottom + 5, 2.4, 0, Math.PI * 2);
      pen.fill();
    }
  } else {
    pen.fillStyle = '#6f8aa9';
    pen.fillRect(left, top - 3, length, 3);
    pen.fillStyle = '#daecfa';
    pen.fillRect(left, top - 2, length, 1);
    for (const [x,accent] of [[left + 3,'#77cbe3'],[right - 8,'#ac9bd9']]) {
      pen.fillStyle = '#516881';
      pen.fillRect(x, top - 6, 5, 5);
      pen.fillRect(x, bottom + 1, 5, 5);
      pen.fillStyle = accent;
      pen.fillRect(x+1, top - 6, 1.5, 4);
      pen.fillRect(x+1, bottom + 2, 1.5, 4);
    }
  }
  pen.font = '10px ui-monospace, monospace';
  pen.fillStyle = '#bacce1';
  const baseline = Math.min(height - 5, bottom + 24);
  pen.fillText('Вход · ' + edge.from, left, baseline, length * .46);
  pen.textAlign = 'right';
  pen.fillText('Выход · ' + edge.to, right, baseline, length * .46);

  const route = {length, spans:[{x:left, y:mid, length, end:length, ux:1, uy:0}]};
  // A separate rail below the casing leaves the entire channel for its media.
  const thermalRailY = height>=76 ? halfWidth+11 : undefined;
  return {edge, width, height, density, panel, route, left, top, halfWidth,thermalRailY};
}

export function drawPipePreview(ctx, edge, visualTime, width, height, options={}) {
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
  ctx.rect(view.left, view.top, view.route.length, view.halfWidth+(view.thermalRailY ?? view.halfWidth));
  ctx.clip();
  const drawn = drawPipeFlow(ctx,view.route,edge,visualTime,options.detail ?? 2,1.65,
    {halfWidth:view.halfWidth-1,offline:options.offline,thermalRailY:view.thermalRailY});
  ctx.restore();
  return drawn;
}

import {offsiteCandidates} from './offsite-layout.mjs';
import {referencePlan} from './reference-layout.mjs';
import {layoutCandidates} from './auto-layout.mjs';
import {layoutPipes} from './pipe-routing.mjs';
import {measureLayout, scoreLayout} from './layout-quality.mjs';

export function canOptimizeScheme(world) {
  const groups=world.groups || [];
  return world.nodes.length>1 || groups.length>1 ||
    (groups.length===1 && world.nodes.length===1 && world.nodes[0].groupId!==groups[0].id);
}

export function captureSchemeLayout(world) {
  return {
    routing:world.layoutRouting,zones:world.offsiteZones,
    groups:(world.groups || []).map(({id,x,y,width,height})=>({id,x,y,width,height})),
    nodes:world.nodes.map(({id,x,y})=>({id,x,y})),
  };
}

function withLayout(world, layout) {
  const groups=new Map(layout.groups.map(g=>[g.id,g]));
  const nodes=new Map(layout.nodes.map(n=>[n.id,n]));
  return {
    layoutRouting:layout.routing,offsiteZones:layout.zones,
    groups:world.groups.map(g=>({...g,...groups.get(g.id)})),
    nodes:world.nodes.map(n=>({...n,...nodes.get(n.id)})),
    edges:world.edges,
  };
}

// Compare the actual routed drawings. Keeping the original positions is also
// a candidate, since a cleaner set of tracks can suffice on a hand-built map.
export async function searchLayouts(world, {onProgress, isCancelled, yieldControl}={}) {
  if(isCancelled?.() || !canOptimizeScheme(world)) return null;
  const before=measureLayout(world,layoutPipes(world));
  const grouped=world.groupOffsites;
  const prepared=referencePlan(world,grouped);
  const options=prepared?[prepared]:grouped?offsiteCandidates(world):layoutCandidates(world);
  if(!prepared && !grouped && world.layoutRouting!=='optimized' && world.edges.length) options.unshift(captureSchemeLayout(world));
  // Applying the new park constraint can require additional piping. Compare
  // grouped proposals with one another, keeping the baseline for undo.
  let bestScore=grouped?Infinity:scoreLayout(before), best=null;
  for(let i=0;i<options.length;i++) {
    await yieldControl?.();
    if(isCancelled?.()) return null;
    const layout=prepared??{...options[i],routing:'optimized'};
    const candidate=withLayout(world,layout);
    const routes=layoutPipes(candidate);
    const after=measureLayout(candidate,routes);
    const score=scoreLayout(after);
    const clear=after.groupOverlaps<=before.groupOverlaps && after.nodeOverlaps<=before.nodeOverlaps &&
      after.outsideGroups<=before.outsideGroups && after.unroutedEdges<=before.unroutedEdges &&
      after.intrusions<=before.intrusions && after.overlaps<=before.overlaps+1e-6;
    if(clear && (bestScore===Infinity || score < bestScore - Math.max(1,Math.abs(bestScore))*1e-9)) {
      bestScore=score;
      best={layout:captureSchemeLayout(candidate),before,after,routes};
    }
    onProgress?.(i+1,options.length);
  }
  if(grouped && best && JSON.stringify(best.layout)===JSON.stringify(captureSchemeLayout(world)))return null;
  return isCancelled?.() ? null : best;
}

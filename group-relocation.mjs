import {apparatusBounds} from './layout-quality.mjs';
import {applySchemeLayout,captureSchemeLayout} from './scheme-optimizer.mjs';

// Use one footprint test for the hover preview and the final click. Pipes
// crossing the destination are routed again, so they are not obstacles.
export function relocationIssue(world,group,x,y) {
  if(!group)return 'Установка отсутствует на схеме.';
  if(!Number.isFinite(x)||!Number.isFinite(y))return 'Укажите место на карте.';
  const halfW=group.width/2,halfH=group.height/2;
  for(const other of world.groups) {
    if(other.id!==group.id && Math.abs(other.x-x)<halfW+other.width/2 && Math.abs(other.y-y)<halfH+other.height/2)
      return 'Место занято · '+(other.label || other.id);
  }
  for(const node of world.nodes)if(!node.groupId){
    const b=apparatusBounds(node);
    if(x+halfW>b.left && x-halfW<b.right && y+halfH>b.top && y-halfH<b.bottom)
      return 'Место занято · '+(node.label || node.id);
  }
  return '';
}

// Change only the drawing. The layout machinery preserves siteX/siteY for
// pipe transit, later connections and the capital cost of those connections.
export function moveGroup(world,id,x,y) {
  const group=world.groups.find(g=>g.id===id);
  const issue=relocationIssue(world,group,x,y);
  if(issue)throw new Error(issue);
  if(x===group.x && y===group.y)return false;
  const next=captureSchemeLayout(world);
  // Detach from its drawing-only park, so moving one plot cannot extend
  // a contour across half the site. Undo restores membership with geometry.
  if(Array.isArray(next.zones)) {
    next.zones=next.zones.map(z=>({...z,members:z.members.filter(member=>member!==id)})).filter(z=>z.members.length);
    if(!next.zones.length)delete next.zones;
  }
  const dx=x-group.x,dy=y-group.y;
  Object.assign(next.groups.find(g=>g.id===id),{x,y});
  next.nodes.forEach((node,i)=>{
    if(world.nodes[i].groupId===id){node.x+=dx;node.y+=dy;}
  });
  applySchemeLayout(world,next);
  return true;
}

export function syncDrawing(project,display) {
  // Presentation snapshots share the physical site, but hold different
  // inventories and playback clocks. Never copy process data back or forth.
  applySchemeLayout(display,captureSchemeLayout(project));
}

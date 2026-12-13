// Version 6 sent the whole middle cut through the diesel side stripper.
// Preserve those lots in place. Only new distillation batches use the new cut.
import {buildGroup,createEmptyWorld} from './engine.mjs';
import {snapshotProductionControls} from './production-controls.mjs';

// A saved auto-layout can occupy the template's original slot. Reuse a
// free row/column intersection without moving any existing equipment.
function placeSideDraw(group,side,existing){
  const nodes=[...existing.values()];
  const xs=new Set([side.x,...nodes.map(n=>n.x)]);
  const ys=new Set([side.y,...nodes.map(n=>n.y),group.y-group.height/2+106,group.y+group.height/2-50]);
  for(const [dx,dy] of [[144,160],[100,100]]){
    let best;
    for(const x of xs)for(const y of ys){
      if(Math.abs(x-group.x)>group.width/2-48||y<group.y-group.height/2+90||y>group.y+group.height/2-28)continue;
      if(nodes.some(n=>Math.abs(x-n.x)<dx&&Math.abs(y-n.y)<dy))continue;
      const distance=Math.hypot(x-side.x,y-side.y);
      if(!best||distance<best.distance)best={x,y,distance};
    }
    if(best){side.x=best.x;side.y=best.y;return;}
  }
}

export function upgradeKeroseneDraws(world) {
  const added={groups:[],nodes:[],edges:[]};
  for(const group of world.groups){
    if(!['at','elouAt','avt','column'].includes(group.type))continue;
    const existing=new Map(world.nodes.filter(n=>n.groupId===group.id).map(n=>[n.key,n]));
    const tower=existing.get('tower'),strip=existing.get('strip');
    if(!tower||!strip||existing.has('kero'))continue;

    // Build from the current catalogue so parallelism, pipe design and
    // receipt mapping match a newly installed train of the selected size.
    const scratch=Object.assign(createEmptyWorld(),{engineeringMode:true,nextId:world.nextId});
    const template=buildGroup(scratch,group.type,group.x,group.y,{capacityTph:group.sizing?.capacityTph});
    const stages=new Map(scratch.nodes.map(n=>[n.key,n]));
    const main=stages.get('tower'),side=stages.get('kero'),diesel=stages.get('strip');
    tower.outputs=main.outputs;
    tower.recipe=main.recipe;
    tower.description=main.description;
    strip.inputs=diesel.inputs;
    strip.description=diesel.description;
    strip.label=diesel.label;
    if(group.sizing){
      const oldStrip=group.sizing.equipment.find(e=>e.key==='strip');
      if(oldStrip)oldStrip.label=strip.label;
      const entry=template.sizing.equipment.find(e=>e.key==='kero');
      group.sizing.equipment.push(entry);
    }

    // Drawing optimization changes the enclosing rectangle, but the
    // physical site coordinates used to price new links remain fixed.
    const siteX=(tower.siteX??tower.x)+side.x-main.x;
    const siteY=(tower.siteY??tower.y)+side.y-main.y;
    side.x=group.x+(side.x-group.x)*group.width/template.width;
    side.y=group.y+(side.y-group.y)*group.height/template.height;
    if(group.width!==template.width||group.height!==template.height)placeSideDraw(group,side,existing);
    if(side.x!==siteX||side.y!==siteY)Object.assign(side,{siteX,siteY});
    side.groupId=group.id;
    added.nodes.push(side);
    for(const edge of scratch.edges){
      if(edge.from!==side.id && edge.to!==side.id)continue;
      if(edge.from===main.id)edge.from=tower.id;
      if(edge.to===diesel.id)edge.to=strip.id;
      edge.groupId=group.id;
      added.edges.push(edge);
    }
    world.nextId=scratch.nextId;
  }
  if(!added.nodes.length)return;
  world.nodes.push(...added.nodes);
  world.edges.push(...added.edges);
  const undo=world.productionUndo?.controls;
  if(undo){
    // An undo snapshot checks the exact topology. Extend it only with
    // the new equipment, leaving the original plan's settings untouched.
    const extra=snapshotProductionControls(added);
    undo.nodes.push(...extra.nodes);
    undo.edges.push(...extra.edges);
  }
}

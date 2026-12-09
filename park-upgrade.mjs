// Version 5 had one diesel tank and one rail inlet. Reuse its nodes and
// inventories, add the new sections only to parks present in that saved site.
import { buildGroup, connect, createEmptyWorld } from './engine.mjs';
import { M } from './scenario-data.mjs';

export function upgradeProductParks(world) {
  const legacy = [];
  for(const group of world.groups) {
    if(!['tank','market'].includes(group.type))continue;
    const old = world.nodes.filter(n=>n.groupId===group.id);
    const byKey = new Map(old.map(n=>[n.key,n]));
    if(byKey.has(group.type==='tank'?'dieselA':'dieselIndustrialIn'))continue;
    if(!byKey.has(group.type==='tank'?'diesel':'dieselIn'))continue;
    const scratch=createEmptyWorld();
    scratch.cash=1e9;scratch.nextId=world.nextId;
    const template=buildGroup(scratch,group.type,group.x,group.y);
    const newKeys=group.type==='tank'?['dieselA','dieselB','dieselMix','dieselIndustrialOut']:['dieselIndustrialIn','dieselIndustrial'];
    const ids=new Map();
    for(const fresh of scratch.nodes) {
      const current=byKey.get(fresh.key);
      if(!current && !newKeys.includes(fresh.key))continue;
      if(current) {
        ids.set(fresh.id,current.id);
        if(group.type==='tank' && current.key==='diesel') {
          current.label=fresh.label;current.equipmentType=fresh.equipmentType;
          // Old stock is classified on its way out of the original vessel.
          current.capacity=Math.max(current.stock[M.diesel],fresh.capacity);
        }
      } else {
        fresh.groupId=group.id;
        fresh.x=group.x+(fresh.x-group.x)*group.width/template.width;
        fresh.y=group.y+(fresh.y-group.y)*group.height/template.height;
        world.nodes.push(fresh);byKey.set(fresh.key,fresh);ids.set(fresh.id,fresh.id);
      }
    }
    const original=group.type==='tank'&&world.edges.find(e=>e.groupId===group.id &&
      e.from===byKey.get('diesel')?.id && e.to===byKey.get('dieselOut')?.id);
    // Keep in-transit cargo and the selected line ID on the existing outlet.
    // New intake is classified into the two tanks before it reaches this pipe.
    if(original){
      original.from=byKey.get('dieselA').id;
      original.label='Раздельная отгрузка А';
    }
    for(const edge of scratch.edges) {
      const from=ids.get(edge.from),to=ids.get(edge.to);
      if(!from||!to||!newKeys.some(k=>[from,to].includes(byKey.get(k)?.id)))continue;
      if(original && from===original.from && to===original.to)continue;
      edge.from=from;edge.to=to;edge.groupId=group.id;world.edges.push(edge);
    }
    world.nextId=scratch.nextId;legacy.push({group,byKey});
  }
  const owner=new Map(world.nodes.map(n=>[n.id,n]));
  for(const {group,byKey} of legacy) {
    if(group.type!=='tank')continue;
    for(const edge of [...world.edges]) {
      if(edge.groupId || edge.from!==byKey.get('dieselOut')?.id)continue;
      const receiver=owner.get(edge.to);
      if(receiver?.type!=='market'||receiver.key!=='dieselIn')continue;
      const industrial=world.nodes.find(n=>n.groupId===receiver.groupId&&n.key==='dieselIndustrialIn');
      if(!industrial)continue;
      const staged={...world,cash:1e9};
      connect(staged,byKey.get('dieselIndustrialOut').id,industrial.id,'liquid',[M.diesel]);
      world.nextId=staged.nextId;
    }
  }
}

// Apply only to dry offline designs. Keep the site's existing equipment,
// coordinates, IDs, installed rate, external C3–C5 lines and their setpoints.
// Only unused discharge stubs of the bypassed stabilizer may be disconnected.
import {buildGroup,createEmptyWorld,invalidateOperatingPoint,portMaterials} from '../engine.mjs';
import {M} from '../scenario-data.mjs';

const combined='card:1.05',fractionator=combined+':lpg';
const stabilizerProducts=new Set([M.naphtha,M.fuelGas]);
export function useLpgOnly(w,mapping,notes,{lpgOnly=true,groups=[]}={}){
  const changed=[];
  if(!lpgOnly)return changed;
  if(w.time||w.nodes.some(n=>n.stock.some(Boolean)||n.finished?.some(Boolean))||
      w.edges.some(e=>e.cells.some(c=>c.some(Boolean))))throw Error('Для выбора исполнения ГФУ нужна пустая схема.');
  const nodes=new Map(w.nodes.map(n=>[n.id,n]));
  const load=new Map(groups.map(g=>[g.id,g.load]));
  // An import, a tank or an idle upstream process does not prove local supply.
  const producers=new Set(w.nodes.filter(n=>n.recipe&&n.online!==false&&load.get(n.groupId)>0).map(n=>n.groupId));
  const available=n=>n.online!==false&&producers.has(n.groupId)&&portMaterials(n,'outputs').includes(M.lpg);
  if(!w.nodes.some(available))return changed;
  for(const group of w.groups){
    if(group.type!==combined||group.online===false||Array.isArray(lpgOnly)&&!lpgOnly.includes(group.id))continue;
    const unit=mapping.units.find(u=>u.groupId===group.id);
    if(!unit||load.get(group.id)!==0)continue;
    const original=w.nodes.filter(n=>n.groupId===group.id);
    const byKey=new Map(original.map(n=>[n.key,n]));
    const incoming=w.edges.filter(e=>!e.groupId&&nodes.get(e.to).groupId===group.id);
    if(incoming.some(e=>e.to===byKey.get('in:0').id||e.materials.some(m=>m!==M.lpg||e.productionTargets?.[m]>1e-9)))continue;
    if(incoming.length&&!incoming.some(e=>available(nodes.get(e.from))))continue;
    if(!incoming.length&&!Array.isArray(lpgOnly))continue;
    const stubs=w.edges.filter(e=>!e.groupId&&nodes.get(e.from).groupId===group.id&&e.materials.some(m=>stabilizerProducts.has(m)));
    if(stubs.some(e=>!nodes.get(e.to).type.startsWith('dispatch:')||e.materials.some(m=>e.productionTargets?.[m]>1e-9)))continue;
    const design=Object.assign(createEmptyWorld(),{engineeringMode:true});
    const variant=buildGroup(design,fractionator,group.x,group.y,group.sizing?{capacityTph:group.sizing.capacityTph}:{});
    const ids=new Map(design.nodes.map(n=>[n.id,byKey.get(n.key).id]));
    const lines=new Map(w.edges.filter(e=>e.groupId===group.id).map(e=>[e.from+'|'+e.to,e]));
    for(const n of design.nodes){
      const old=byKey.get(n.key);
      Object.assign(n,{id:old.id,groupId:group.id,x:old.x,y:old.y,online:old.online});
      if(old.siteX!=null)Object.assign(n,{siteX:old.siteX,siteY:old.siteY});
      nodes.set(n.id,n);
    }
    for(const e of design.edges){
      const from=ids.get(e.from),to=ids.get(e.to),old=lines.get(from+'|'+to);
      Object.assign(e,{from,to,groupId:group.id,id:old?.id??'L-'+w.nextId++});
    }
    w.nodes=w.nodes.map(n=>nodes.get(n.id));
    w.edges=w.edges.filter(e=>e.groupId!==group.id&&!stubs.includes(e)).concat(design.edges);
    group.type=fractionator;
    group.reference=variant.reference;
    if(variant.sizing)group.sizing=variant.sizing;
    group.label+=' · только СУГ';
    const note='Сценарий по R17. Учтено разделение собственных насыщенных СУГ. Стабилизатор не получает нестабильную нафту, его выпуск нафты и газа исключён. Загрузка ограничена местной подачей. Исполнение требует подтверждения.';
    Object.assign(unit,{type:fractionator,label:group.label,note});
    notes.push(group.label+' · '+note);
    changed.push(group.id);
  }
  if(changed.length)invalidateOperatingPoint(w);
  return changed;
}

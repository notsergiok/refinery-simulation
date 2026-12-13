// Restore recovery of reformer gas only on cold copies that already import
// hydrogen. This scenario never treats tonnes of rich gas as tonnes of H2.
import {buildGroup,connect,connectionOptions,GROUP_TYPES,portMaterials} from '../engine.mjs';
import {terminalPosition} from '../game-outlet-repair.mjs';
import {sizedGroupSpec} from '../game-sizing.mjs';
import {M} from '../scenario-data.mjs';
import {currentPortDuties} from '../process-routing.mjs';

const reformer=new Set(['card:3.01','card:3.02','gasoline']);
const importer=new Set(['import:hydrogen','hydrogenSupply']);

export function recoverHydrogen(data,options={}){
  const {record:{world:w},mapping}=data;
  if(w.time||w.nodes.some(n=>n.stock.some(Boolean)||n.finished?.some(Boolean))||
    w.edges.some(e=>e.cells.some(c=>c.some(Boolean))))throw Error('Для пересчёта водородной сети нужна пустая схема.');
  if(options.enabled===false||w.groups.some(g=>g.type==='psa'))return null;
  const nodes=new Map(w.nodes.map(n=>[n.id,n]));
  const connected=(n,m)=>w.edges.filter(e=>!e.schematic&&!e.groupId&&e.from===n.id&&e.materials.includes(m));
  const imports=w.nodes.filter(n=>importer.has(n.type)&&n.online!==false&&portMaterials(n,'outputs').includes(M.hydrogen));
  const imported=new Set(imports.flatMap(n=>connected(n,M.hydrogen).map(e=>e.to)));
  if(!imported.size)return null;
  const targets=w.nodes.filter(n=>n.online!==false&&portMaterials(n,'inputs').includes(M.hydrogen)&&
    !n.type.startsWith('dispatch:')&&(imported.has(n.id)||n.type==='card:2.01'||n.type==='gasoline'));
  if(!targets.some(n=>imported.has(n.id)))return null;
  const feeds=w.nodes.filter(n=>reformer.has(n.type)&&n.online!==false&&portMaterials(n,'outputs').includes(M.richGas)&&
    connected(n,M.richGas).every(e=>nodes.get(e.to)?.type==='dispatch:richGas'));
  if(!feeds.length)return null;

  // Design basis is rich gas at nameplate operation, independent of cold
  // availability and annual sales. Leave existing spare offtake in place.
  const capacityTph=feeds.reduce((sum,n)=>{
    const group=w.groups.find(g=>g.id===n.groupId);
    const charge=group.sizing?.capacityTph??GROUP_TYPES[group.type].nominalRate*3600;
    const units=GROUP_TYPES[group.type].units;
    const yieldOf=material=>units.flatMap(n=>n.recipe?.outputs??[]).find(([m])=>m===material)[1];
    // The combined train reforms only the heavy fraction of treated naphtha.
    const fraction=yieldOf(M.richGas)*(group.type==='gasoline' ?
      yieldOf(M.sweetNaphtha)*yieldOf(M.heavyNaphtha) : 1);
    return sum+charge*fraction;
  },0);
  const {x,y}=terminalPosition(w,feeds[0],sizedGroupSpec('psa',capacityTph));
  const group=buildGroup(w,'psa',x,y,{capacityTph});
  const node=key=>w.nodes.find(n=>n.groupId===group.id&&n.key===key);
  const psa=node('psa'),header=node('header');
  const added=[];
  function line(a,b,m,priority='branch'){
    if(!connectionOptions(w,a.id,b.id).includes(m))throw Error('Проверьте ветвь КЦА '+a.id+' → '+b.id);
    const e=connect(w,a.id,b.id,'gas',[m],{priority});
    added.push({id:e.id,from:a.id,to:b.id,fromGroupId:a.groupId,toGroupId:b.groupId,
      material:m,acceptedMaterial:m,ref:a.type==='card:2.09'?'УПВ · сценарная ветвь H₂':options.ref??'КЦА · сценарий R18'});
  }
  function relief(source,key){
    const type='dispatch:'+key;
    let target=w.nodes.find(n=>n.type===type&&n.key==='buffer'&&n.online!==false);
    if(!target){
      const {x,y}=terminalPosition(w,source,GROUP_TYPES[type]);
      const rack=buildGroup(w,type,x,y);
      target=w.nodes.find(n=>n.groupId===rack.id&&n.key==='buffer');
    }
    line(source,target,M[key],'surplus');
  }
  for(const from of feeds){
    for(const e of connected(from,M.richGas))e.priority='surplus';
    line(from,psa,M.richGas);
  }
  for(const to of targets)line(header,to,M.hydrogen);
  for(const to of w.nodes.filter(n=>n.type==='card:2.09'&&portMaterials(n,'inputs').includes(M.fuelGas)))
    line(psa,to,M.fuelGas);
  relief(psa,'fuelGas');
  relief(header,'hydrogen');
  const note='Сценарий КЦА по R18. Из 5,84 т ВСГ риформинга выделяется 2,50 т H₂. Остальные 3,34 т направляются в топливный газ. Наличие КЦА и состав ВСГ требуют подтверждения. Избыток ВСГ может идти в прежний отвод. Сохранён резервный ввод H₂ для покрытия дефицита.';
  mapping.units.push({type:group.type,groupId:group.id,label:group.label,rows:[],sourceKty:null,capacityKty:capacityTph*8,inferred:true,note});
  const notes=[note],resized=[];
  if(options.smrBranches===true){
    // Old branches were sized at the *unserved* duty left by the previous
    // supplier. A dedicated line can now address the receiver's full demand.
    const {inlets,outlets}=currentPortDuties(w,null,{includeInventory:false});
    const m=M.hydrogen,start=added.length;
    for(const src of outlets.filter(p=>p.material===m&&p.node.type==='card:2.09'&&p.node.online!==false)){
      for(const inlet of inlets.filter(p=>p.material===m&&imported.has(p.node.id)&&targets.includes(p.node))){
        const e=connected(src.node,m).find(e=>e.to===inlet.node.id);
        if(!e){line(src.node,inlet.node,m);continue;}
        const rate=Math.min(src.capacity,inlet.capacity);
        if(e.materials.length!==1||e.compartmentLimits||rate<=e.throughput+1e-9)continue;
        resized.push({id:e.id,previousTph:e.throughput*3600,capacityTph:rate*3600});
        e.throughput=rate;
        e.cellCapacity=rate*e.transit/e.cells.length;
      }
    }
    if(added.length>start||resized.length)notes.push('Сценарий общей сети водорода. Добавлено линий от УПВ к потребителям привозного H₂ — '+(added.length-start)+'. Расширено существующих линий — '+resized.length+'. Пропускная способность расширенных ветвей ограничена паспортной выработкой УПВ и потребностью приёмника.');
  }
  return {groupId:group.id,capacityTph,added,resized,notes};
}

// On a cold site, allocating every SMR burner to PSA tail gas can starve
// naphtha HDS of hydrogen and thus prevent any PSA feed from appearing.
// Exchange equal fuel-gas nominations on four existing lines. Neither
// producer's total nor either receiver's duty changes.
export function preferCokerFuel(world){
  const m=M.fuelGas,nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const lines=world.edges.filter(e=>!e.groupId&&!e.schematic&&Number.isFinite(e.productionTargets?.[m])&&
    nodes.get(e.from)?.online!==false&&nodes.get(e.to)?.online!==false);
  const target=e=>e.productionTargets[m];
  const spare=e=>e.throughput*3600-target(e);
  let shiftedTph=0;
  for(const tail of lines){
    if(nodes.get(tail.from).type!=='psa'||nodes.get(tail.to).type!=='card:2.09'||!target(tail))continue;
    const surplus=lines.find(e=>e.from===tail.from&&nodes.get(e.to).type==='dispatch:fuelGas');
    if(!surplus)continue;
    for(const burner of lines){
      if(burner.to!==tail.to||nodes.get(burner.from).type!=='card:4.07')continue;
      const spareGas=lines.find(e=>e.from===burner.from&&e.to===surplus.to);
      if(!spareGas)continue;
      const q=Math.min(target(tail),target(spareGas),spare(burner),spare(surplus));
      if(q<=1e-10)continue;
      tail.productionTargets[m]-=q;
      surplus.productionTargets[m]+=q;
      spareGas.productionTargets[m]-=q;
      burner.productionTargets[m]+=q;
      shiftedTph+=q;
    }
  }
  return shiftedTph;
}

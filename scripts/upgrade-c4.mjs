// Second pass over a cold design after connectAlkylation. The C3/C4/C5+
// columns and the two distinct C4 outlets belong to 1.05. Do not fractionate
// its products again or turn saturated LPG into the olefins required by 3.05.
import {buildGroup,connect,connectionOptions,GROUP_TYPES,portMaterials} from '../engine.mjs';
import {terminalPosition} from '../game-outlet-repair.mjs';
import {sizedGroupSpec} from '../game-sizing.mjs';
import {M,MATERIAL_PHASES} from '../scenario-data.mjs';

const gfu='card:1.05',iso='card:3.04',direct='card:3.05',raffinate=direct+':raffinate';
const fractionators=[gfu,gfu+':lpg'];
const rate=g=>g.sizing?.capacityTph??GROUP_TYPES[g.type].nominalRate*3600;
const recovery=GROUP_TYPES[iso].recipe.outputs.find(([id])=>id===M.iButane)[1];

export function upgradeC4(world,mapping,notes,review={}){
  const trains=world.groups.filter(g=>g.type===direct||g.type===raffinate);
  if(!trains.length)return;
  const ports=(type,m,side='outputs')=>world.nodes.filter(n=>n.type===type&&portMaterials(n,side).includes(m));
  const fed=(groupId,m)=>world.nodes.some(n=>n.groupId===groupId&&portMaterials(n,'inputs').includes(m)&&
    world.edges.some(e=>e.to===n.id&&!e.groupId&&e.materials.some(i=>(e.receivedAs?.[i]??i)===m)));
  const ready=trains.filter(g=>fed(g.id,g.type===direct?M.c4OlefinCut:M.c4Raffinate));
  if(!ready.length){
    notes.push('Нет подвода ББФ или рафината МТБЭ. СУГ с ГФУ не заменяют олефиновое сырьё. Перетоки между площадками требуют отдельной сверки.');
    return;
  }
  const cuts=m=>fractionators.flatMap(type=>ports(type,m));
  const fresh=cuts(M.nButane).filter(n=>fed(n.groupId,M.lpg)&&(n.type!==gfu||fed(n.groupId,M.unstableNaphtha)));
  const hydrogen=world.nodes.filter(n=>(n.type.startsWith('card:')||n.type==='import:hydrogen')&&
    portMaterials(n,'outputs').includes(M.hydrogen));
  if(!fresh.length||!hydrogen.length){
    notes.push('Контур н-бутана требует действующей ГФУ и источника водорода. Дополнительные закупки не заложены.');
    return;
  }
  if(!world.groups.some(g=>g.type===iso)){
    if(review.inferIsomerization===false)return;
    // Upper bound at full alkylator load on its i-C4 basis. The feed split
    // between fresh and recycled n-C4 is decided by the physical network.
    const capacityTph=ready.reduce((sum,g)=>sum+rate(g),0)/recovery;
    const {x,y}=terminalPosition(world,fresh[0],sizedGroupSpec(iso,capacityTph));
    const group=buildGroup(world,iso,x,y,{capacityTph});
    group.label='Расчётная изомеризация н-бутана';
    const note='Гипотеза обвязки C₄. Изомеризация н-бутана рассчитана на потребность алкилирования в изобутане. Наличие блока на площадке не подтверждено. Продажа изобутана с этого блока в план не заложена.';
    mapping.units.push({type:iso,groupId:group.id,label:group.label,rows:[],sourceKty:null,capacityKty:capacityTph*8,inferred:true,note});
    notes.push(note);
  }
  const before=world.edges.length;
  function link(sources,targets,m,priority='normal'){
    for(const a of sources)for(const b of targets)
      if(connectionOptions(world,a.id,b.id).includes(m))
        connect(world,a.id,b.id,MATERIAL_PHASES[m],[m],{priority});
  }
  // A cracker with steam and air but no gas-oil line cannot supply the
  // olefins. Keep existing feeds intact. Allow only local vacuum gas oil
  // through the catalogue's explicit 1.03 -> 4.01 substitute feed.
  const idle=ports('card:4.01',M.fccFeed,'inputs').filter(n=>!fed(n.groupId,M.fccFeed));
  if(review.connectVacuumGasOil!==false)link(ports('card:1.03',M.vgo),idle,M.vgo);
  if(world.edges.length>before)
    notes.push('КК без ранее подключённого сырья получил линию собственного прямогонного ВГО с вакуумной колонны. Подача без ГО требует проверки серы и загрязнений.');
  else if(idle.length)
    notes.push('КК без подачи ВГО не производит ББФ. Для пуска требуется подтвердить источник сырья и устойчивость при совместной работе с другими потребителями.');
  const alkylation=(m,side)=>ready.flatMap(g=>ports(g.type,m,side).filter(n=>n.groupId===g.id));
  const nFeed=ports(iso,M.nButane,'inputs'),iFeed=alkylation(M.iButane,'inputs');
  link(fresh,nFeed,M.nButane);
  link(alkylation(M.nButane),nFeed,M.nButane);
  link(hydrogen,ports(iso,M.hydrogen,'inputs'),M.hydrogen);
  link(cuts(M.iButane),iFeed,M.iButane);
  link(ports(iso,M.iButane),iFeed,M.iButane);
  for(const key of ['fuelGas','iButane']){
    const m=M[key],sources=ports(iso,m),type='dispatch:'+key;
    if(!ports(type,m,'inputs').length){
      const {x,y}=terminalPosition(world,sources[0],GROUP_TYPES[type]);
      buildGroup(world,type,x,y);
    }
    link(sources,ports(type,m,'inputs').slice(0,1),m,'surplus');
  }
  if(world.edges.length===before)return;
  notes.push('ГФУ разделяет СУГ на пропан, изобутан, н-бутан и C₅+. Н-бутан с ГФУ и вывода алкилирования поступает на 3.04 с подпиткой водородом. Изобутан возвращается на 3.05. При пуске заложено не менее 2 % прямой подачи изобутана с ГФУ. Для рафината доля не ниже отношения прошлой подачи с ГФУ к номинальной потребности алкилирования. Это расчётное допущение. Избыток можно отгрузить.');
}

// Only retain previously scheduled transfers, never infer a makeup rate
// from gasoline sales or a reported alkylate yield.
export function freshC4Rates(world){
  const nodes=new Map(world.nodes.map(n=>[n.id,n])),rates=new Map();
  for(const e of world.edges){
    const rate=e.productionTargets?.[M.iButane],to=nodes.get(e.to);
    if(rate>0&&!e.groupId&&fractionators.includes(nodes.get(e.from).type)&&to.type===raffinate)
      rates.set(to.groupId,(rates.get(to.groupId)??0)+rate);
  }
  return rates;
}

// Once running, the n-butane in MTBE raffinate can support the loop. An
// empty train cannot start on its own return. Reserve a small *real* fresh
// route per train. Two percent is a scenario allowance, not a measured loss.
export function constrainC4Startup({model,net:{lines,groups}},{previous,inferred}={}){
  const feeds=new Map();
  for(const line of lines){
    const {edge,m,from,to}=line;
    // Inferred isomerization capacity exists to meet a process duty only.
    // The physical overflow to dispatch remains available during operation.
    if(m===M.iButane&&to.type==='dispatch:iButane'&&inferred?.has(from.groupId))
      model.upper[line.index]=0;
    if(edge.groupId||m!==M.iButane||![direct,raffinate].includes(to.type))continue;
    if(!feeds.has(to.groupId))feeds.set(to.groupId,[]);
    feeds.get(to.groupId).push(line);
  }
  for(const group of feeds.values()){
    if(!group.some(l=>l.from.type===iso))continue;
    const id=group[0].to.groupId;
    // Scale the previous fresh duty to the new load. An absolute floor
    // would force production even after a feed change or a shutdown.
    const fraction=Math.min(1,Math.max(.02,(previous?.get(id)??0)/rate(groups.get(id))));
    const terms=group.map(l=>[l.index,(fractionators.includes(l.from.type)?1:0)-fraction]);
    model.constraints.push({terms,op:'>=',rhs:0});
  }
}

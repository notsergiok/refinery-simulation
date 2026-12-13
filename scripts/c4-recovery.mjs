// Calibrate a cold design before solving for operating rates. All C4 feeds
// originate inside this site. Do not substitute LPG for the FCC olefin cut.
import {buildGroup,connect,GROUP_TYPES,portMaterials,removeGroup} from '../engine.mjs';
import {sizedGroupSpec} from '../game-sizing.mjs';
import {terminalPosition} from '../game-outlet-repair.mjs';
import {M,MATERIAL_PHASES} from '../scenario-data.mjs';

const fractionator='card:1.05',alkylator='card:3.05',raffinate=alkylator+':raffinate';
const grades=Object.fromEntries(Object.entries(M).map(([name,id])=>[id,name]));
const distillation=new Set(['avt','elouAt','column','at']);
const rate=g=>g.sizing?.capacityTph??GROUP_TYPES[g.type].nominalRate*3600;

export function connectAlkylation(w,mapping,notes){
  const groups=(...types)=>w.groups.filter(g=>types.includes(g.type));
  const intakes=(g,m)=>w.nodes.filter(n=>n.groupId===g.id&&portMaterials(n,'inputs').includes(m));
  const offered=(m,filter)=>w.nodes.filter(n=>filter(n)&&portMaterials(n,'outputs').includes(m));
  const producers=m=>offered(m,n=>n.type.startsWith('card:')||['gasoline','diesel','coker'].includes(n.type));
  const connected=to=>w.edges.some(e=>!e.groupId&&e.to===to.id);
  const unserved=(g,m)=>intakes(g,m).some(n=>!connected(n));
  const targets=groups(alkylator,raffinate).filter(g=>unserved(g,M.iButane));
  if(!targets.length)return;
  const link=(from,to,m,priority='normal')=>{
    if(!w.edges.some(e=>e.from===from.id&&e.to===to.id&&e.materials?.includes(m)))
      connect(w,from.id,to.id,MATERIAL_PHASES[m],[m],{priority});
  };
  const supply=(g,m,sources=producers(m))=>{
    for(const to of intakes(g,m))for(const from of sources)
      if(from.groupId!==to.groupId)link(from,to,m);
  };
  function terminal(node,m,imported){
    const type=(imported?'import:':'dispatch:')+grades[m],side=imported?'outputs':'inputs';
    const find=()=>w.nodes.find(n=>n.type===type&&portMaterials(n,side).includes(m));
    if(!find()){
      const {x,y}=terminalPosition(w,node,GROUP_TYPES[type],imported?-1:1);
      buildGroup(w,type,x,y);
    }
    return find();
  }
  function services(g,required){
    for(const m of required)for(const n of intakes(g,m))
      if(!connected(n))link(terminal(n,m,true),n,m);
    for(const n of w.nodes.filter(n=>n.groupId===g.id))for(const m of portMaterials(n,'outputs')){
      if(GROUP_TYPES['dispatch:'+grades[m]])link(n,terminal(n,m,false),m,'surplus');
    }
  }
  const lpg=producers(M.lpg),raw=producers(M.unstableNaphtha);
  const overhead=offered(M.naphtha,n=>distillation.has(n.type));
  if(!groups(fractionator).length&&lpg.length&&(raw.length||overhead.length)){
    const recovery=GROUP_TYPES[fractionator].recipe.outputs.find(([m])=>m===M.iButane)[1];
    const capacityTph=targets.reduce((q,g)=>q+rate(g),0)/recovery;
    const {x,y}=terminalPosition(w,lpg[0],sizedGroupSpec(fractionator,capacityTph));
    const g=buildGroup(w,fractionator,x,y,{capacityTph});
    g.label='Расчётная ГФУ для алкилирования';
    const note='ГФУ добавлена расчётно по потребности алкилирования в изобутане. Производство ограничено собственными СУГ.';
    mapping.units.push({type:g.type,label:g.label,capacityKty:capacityTph*8,groupId:g.id,inferred:true,rows:[],note});
    notes.push(note);
  }
  let assumed=false;
  for(const g of groups(fractionator)){
    supply(g,M.lpg,lpg);
    if(unserved(g,M.unstableNaphtha)){
      if(raw.length)supply(g,M.unstableNaphtha,raw);
      else if(overhead.length){
        const [receiver]=intakes(g,M.unstableNaphtha);
        receiver.stabilizerFeed=true;
        for(const from of overhead)link(from,receiver,M.naphtha);
        assumed=true;
      }
    }
    services(g,[]);
  }
  if(assumed)notes.push('Стабилизатор ГФУ получает часть широкой прямогонной нафты с АТ. Содержание лёгких концов принято по карте 1.05. Изобутан выделяется из собственных СУГ.');
  for(const g of groups('card:3.04')){
    supply(g,M.nButane,offered(M.nButane,n=>n.type===fractionator));
    services(g,[M.hydrogen]);
  }
  const cuts=producers(M.c4OlefinCut);
  // Excess FCC C4 must be able to leave when isobutane is limiting.
  for(const n of cuts)link(n,terminal(n,M.c4OlefinCut,false),M.c4OlefinCut,'surplus');
  if(!cuts.length)notes.push('Для алкилирования нет собственной бутан-бутиленовой фракции крекинга. Внешнюю подачу не предполагаем.');
  for(const g of groups('card:3.06')){
    supply(g,M.c4OlefinCut,cuts);
    services(g,[M.methanol,M.deminWater]);
  }
  for(let g of targets){
    // Rebuild only an unserved train before startup. The raffinate variant
    // accounts for isobutylene already consumed in the ether reactor.
    if(g.type===alkylator&&unserved(g,M.c4OlefinCut)&&cuts.length&&groups('card:3.06').length){
      const unit=mapping.units.find(u=>u.groupId===g.id);
      const {x,y,label}=g,capacityTph=rate(g);
      removeGroup(w,g.id);
      g=buildGroup(w,raffinate,x,y,{capacityTph});
      g.label=label+' · рафинат МТБЭ';
      if(unit)Object.assign(unit,{type:g.type,groupId:g.id,label:g.label});
      notes.push('Расчётная схема алкилирования использует рафинат после извлечения изобутилена в производстве МТБЭ.');
    }
    supply(g,M.iButane);
    supply(g,g.type===raffinate?M.c4Raffinate:M.c4OlefinCut);
    services(g,[M.acidMakeup]);
  }
}

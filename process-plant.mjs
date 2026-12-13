// The source contains directed named streams and an overall balance, but no
// measured internal flows. Trace balanced feed/product paths on that graph.
// Unquantified circulation, equipment services and energy connections retain
// their source labels and never move tonnes in the mass solver.
import {cardById} from './catalog.mjs';
import {designGroupSpec} from './blueprint.mjs';
import {M,MATERIAL_PHASES} from './scenario-data.mjs';
import {processes} from './model/catalog.mjs';
import {makeStream,transform,processCharge} from './model/quality.mjs';
import {CARD_LIGHT_PATHS} from './process-light-stages.mjs';
import {CARD_STREAM_PATHS} from './process-heavy-stages.mjs';
const cardPaths={...CARD_LIGHT_PATHS,...CARD_STREAM_PATHS};
const materialKeys=Object.fromEntries(Object.entries(M).map(([k,i])=>[i,k]));

const add=(map,key,quantity)=>map.set(key,(map.get(key)??0)+quantity);
const sumMap=map=>[...map.values()].reduce((sum,value)=>sum+value,0);
const residence={reactor:5,column:5,stripper:4,furnace:3,mixer:2,desalter:4,drum:4,
  separator:3,tank:8,regenerator:5,filter:2,compressor:2,exchanger:2};
function transportPhase(materials) {
  const phases=new Set(materials.map(i=>MATERIAL_PHASES[i]));
  return phases.size===1?[...phases][0]:'all';
}

function resolvePorts(plan,side,mapping,rows) {
  const inlet=side==='in',result=new Map();
  for(const [m] of rows) {
    const port=mapping?.[m];
    if(Number.isInteger(port) && plan.points.has(side+':'+port)) {result.set(m,side+':'+port);continue;}
    if(!port?.at || !plan.points.has(port.at)) throw new Error('В балансе '+plan.id+' не указан поток '+side+' для материала '+m);
    const key=side+':extra:'+m;
    const p={key,label:port.name,description:'Дополнительный материальный поток расчётного баланса. '+port.name,
      stageName:inlet?'Входной поток':'Выходной поток',equipmentType:inlet?'inlet':'outlet',x:0,y:0};
    const siblings=[...plan.points.values()].filter(q=>q.equipmentType===p.equipmentType);
    p.x=siblings[0]?.x ?? (inlet?-1:1)*(plan.width/2-90);
    // Keep the original plot footprint, including when a drawing beside an
    // existing plant is upgraded. Choose the widest free interval on its rail.
    const marks=[-plan.height/2+12,...siblings.map(q=>q.y),plan.height/2-12].sort((a,b)=>a-b);
    let gap=-1;
    for(let i=1;i<marks.length;i++) if(marks[i]-marks[i-1]>gap) {
      gap=marks[i]-marks[i-1];p.y=(marks[i]+marks[i-1])/2;
    }
    plan.points.set(key,p);
    plan.links.push({from:inlet?key:port.at,to:inlet?port.at:key,label:port.name,streamType:'balance'});
    result.set(m,key);
  }
  return result;
}

export function physicalCardSpec(card,model,processType='card:'+model.id+(model.variantId?':'+model.variantId:'')) {
  // Size the new hardware for both the reported balance and the reference
  // feed at normal conditions. Richer sulfur feeds can subsequently exceed
  // the installed off-gas capacity; the transport layer retains that limit.
  const outletDesign=new Map(model.outputs);
  const passport=processes[processType];
  if(passport){
    const charge=Object.fromEntries(Object.entries(passport.inputs).map(([m,q])=>[m,makeStream(m,q)]));
    function cover(feeds){
      const predicted=transform(passport,feeds).outputs;
      for(const [m] of model.outputs)outletDesign.set(m,Math.max(outletDesign.get(m),predicted[materialKeys[m]].tph));
    }
    cover(charge);
    if(passport.inputs.kerosene){
      // The local Urals side draw has more sulfur than the reference
      // purchased grade. Size the acid-gas path for either design feed.
      const at=processes['card:1.02'];
      const cuts=transform(at,processCharge(at,{},at.modes.normal)).outputs;
      cover(processCharge(passport,cuts,passport.modes.normal));
    }
  }
  const drawing=designGroupSpec(card.id);
  const plan={id:card.id,width:drawing.width,height:drawing.height,points:new Map(drawing.nodes.map(p=>[p.key,{...p}])),
    links:drawing.links.map(link=>({...link})),out:new Map()};
  const inputs=resolvePorts(plan,'in',model.inputPorts,model.inputs);
  const outputs=resolvePorts(plan,'out',model.outputPorts,model.outputs);
  for(const l of plan.links) {
    l.flows??=new Map();
    if(!plan.out.has(l.from))plan.out.set(l.from,[]);
    plan.out.get(l.from).push(l);
  }
  const paths=model.paths ?? cardPaths[card.id],local=new Map();
  function site(key) {
    if(!local.has(key))local.set(key,{inputs:new Map(),outputs:new Map()});
    return local.get(key);
  }
  function trace(side,modelRows,ports) {
    const incoming=side==='inputs';
    for(const [m,q] of modelRows) {
      const port=ports.get(m);
      const boundary=plan.links.find(l=>incoming?l.from===port:l.to===port);
      const entry=incoming?boundary.to:boundary.from;
      const path=paths[side]?.[materialKeys[m]] ?? [entry];
      if(!path.length || (incoming?path[0]:path.at(-1))!==entry)
        throw new Error('Путь не соответствует граничному потоку '+card.id+' '+materialKeys[m]);
      const keys=incoming?[port,...path]:[...path,port];
      for(let i=1;i<keys.length;i++){
        const edge=plan.out.get(keys[i-1])?.find(l=>l.to===keys[i]);
        if(!edge)throw new Error('Нет связи '+card.id+': '+keys[i-1]+' → '+keys[i]);
        add(edge.flows,m,incoming?q:outletDesign.get(m));
      }
      add(site(incoming?path.at(-1):path[0])[side],m,q);
    }
  }
  trace('inputs',model.inputs,inputs);trace('outputs',model.outputs,outputs);
  // One common extent couples all boundary balances. Unspecified intermediate
  // compositions do not create a product or move through a guessed recycle.
  const central=model.equipmentKey;
  if(!plan.points.has(central)) throw new Error('Неизвестный основной аппарат '+card.id);
  site(central);
  const baseRate=model.nominalRate/3600, links=[];
  const received=new Map(),offered=new Map();
  for(const key of plan.points.keys()){
    received.set(key,new Map());
    offered.set(key,new Map());
  }
  for(const [m,q] of model.inputs)add(received.get(inputs.get(m)),m,q);
  for(const [m,q] of outletDesign)add(offered.get(outputs.get(m)),m,q);
  for(const l of plan.links) {
    if(!l.flows.size) {
      links.push({from:l.from,to:l.to,label:l.label,streamType:l.streamType,schematic:true,kind:'design'});
      continue;
    }
    const buckets=new Map();
    for(const [m,q] of l.flows) {
      // A multiphase pipe can carry gases and liquids. A solids conveyance
      // is a separate physical line with its own hold-up and transfer clock.
      const k=MATERIAL_PHASES[m]==='solid'?'solid':'fluid';
      if(!buckets.has(k))buckets.set(k,new Map());
      buckets.get(k).set(m,q);
      add(received.get(l.to),m,q);
      add(offered.get(l.from),m,q);
    }
    for(const flows of buckets.values()) {
      const materials=[...flows.keys()];
      links.push({from:l.from,to:l.to,label:l.label,streamType:l.streamType,materials,kind:transportPhase(materials),
        weights:[...flows],throughput:Math.max(1e-8,baseRate*sumMap(flows)*1.5)});
    }
  }
  const units=[...plan.points.values()].map(point=>{
    const reaction=local.get(point.key), inlet=received.get(point.key),outlet=offered.get(point.key);
    const duration=residence[point.equipmentType] ?? 2;
    const feedDuty=reaction?sumMap(reaction.inputs):0;
    const flowDuty=Math.max(sumMap(inlet),sumMap(outlet),feedDuty);
    const recipe=reaction ? {...model.recipe,inputs:[...reaction.inputs],outputs:[...reaction.outputs],
      source:model.source ?? model.recipe?.source,cost:point.key===central ? model.cost ?? model.recipe?.cost ?? 0 : 0,
      distillation:point.key===central && Boolean(model.distillation ?? model.recipe?.distillation),
      coupled:true,primaryBasis:point.key===central?1:0,
      ...(processType==='card:6.07'&&point.key===central?{meteredElectricity:true}:{}),
      energyKWhPerT:point.key===central?model.energyKWhPerT:0} : null;
    const duty=new Map();
    for(const m of new Set([...inlet.keys(),...outlet.keys()])) {
      duty.set(m,Math.max(inlet.get(m)??0,outlet.get(m)??0));
    }
    const totalDuty=sumMap(duty), active=totalDuty>0 || Boolean(recipe);
    const capacity=active?Math.max(.05,baseRate*totalDuty*duration*24):0;
    return {...point,cardId:card.id,apparatusId:point.key,inputs:[...inlet.keys()],outputs:[...outlet.keys()],recipe,
      process:recipe?(model.section==='blending'?'blend':'reaction'):active?'transfer':'design',
      nominalRate:recipe?baseRate:active?baseRate*flowDuty*1.35:0,capacity,
      limits:[...duty].map(([m,q])=>[m,capacity*q/totalDuty]),
      outputRateFactor:recipe?Math.max(totalDuty,feedDuty):1,residence:duration};
  });
  return {cardId:card.id,label:model.label,width:plan.width,height:plan.height,nominalRate:baseRate,
    cost:model.buildCost ?? 850000+75000*card.apparatus.length,section:model.section,reference:model.source ?? model.recipe?.source,
    modelNote:'Суммарный баланс синхронизирован по границам установки. Для промежуточных связей без нормированного состава расход не задан.',
    recipe:model.recipe,ports:{inputs:[...new Set(inputs.values())],outputs:[...new Set(outputs.values())]},units,links};
}

export function physicalCardGroups(models) {
  return Object.fromEntries(Object.entries(models).map(([type,model])=>[type,physicalCardSpec(cardById(model.id),model,type)]));
}

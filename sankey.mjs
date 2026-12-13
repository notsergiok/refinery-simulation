// A cut through the annual transaction journal. The two meters on a line
// belong to ONE ribbon. In-transit stock is the difference between them.
import {M,MATERIALS} from './scenario-data.mjs';
import {BUILTIN_BUILD_CLASSES,PROCESS_TYPES} from './process-catalog.mjs';
import {periodReport,YEAR_SECONDS} from './game-ledger.mjs';
import {calendarSlice} from './game-history-archive.mjs';

// These are masses of refinery streams (including mixtures), not an
// elemental analysis. Keep petroleum coke visible with the saleable products.
export const families={
  crude:{label:'Сырьё',color:'#f6ad58',keys:'crude desalted syncrude pyroOil treatedPyroOil polyolefinWaste'},
  light:{label:'Бензин и нафта',color:'#b2e970',keys:'naphtha sweetNaphtha lightNaphtha heavyNaphtha isomerate reformate gasoline fccNaphtha sweetFccNaphtha alkylate unstableNaphtha naturalGasoline oligomerGasoline heavyOligomers benzene toluene xylenes aromaticRaffinate heavyAromatics'},
  middle:{label:'ДТ и керосин',color:'#51dbfb',keys:'distillate sweetDiesel diesel kerosene sweetKerosene hydroDiesel lightGasOil sweetGasOil finishedDiesel paraffinicDiesel hefaJet atjJet ftKerosene syntheticGasOil'},
  oil:{label:'Газойли и масла',color:'#b298ff',keys:'vgo cokerHeavy fccFeed fccHeavyOil deasphaltedOil oilDistillate baseOil aromaticExtract slackWax heavyWax'},
  residue:{label:'Остатки',color:'#ff7fae',keys:'atmosphericResidue visResidue vacuumResidue deSulfurResidue bunkerFuel fccSlurry sdaPitch bitumen polymerPitch'},
  gas:{label:'Газы и СУГ',color:'#40e3bd',keys:'fuelGas lpg richGas c3OlefinCut c4OlefinCut sourGas methane nButane iButane propane c4Raffinate'},
  coke:{label:'Кокс',color:'#b6cadf',keys:'coke wetCoke polymerChar'},
  other:{label:'Прочие среды',color:'#7b9abe',keys:''}
};
const familyMap=new Map();
for(const [name,f] of Object.entries(families))for(const key of f.keys.split(' ').filter(Boolean))familyMap.set(M[key],name);
export const materialFamily=m=>familyMap.get(m)??'other';
export const gradeNames={
  crude:'Нефть',desalted:'Обессол. нефть',distillate:'Дистилляты',naphtha:'Нафта',vgo:'ВГО',
  gasoline:'Бензин',coke:'Кокс',diesel:'Дизельное топливо',cokerHeavy:'Газойль УЗК',finishedDiesel:'Смесевое ДТ',
  fuelGas:'Топливный газ',richGas:'Газ риформинга',water:'Вода',brine:'Дренаж ЭЛОУ',acidGas:'Кислый газ',
  loss:'Потери',deminWater:'Демин. вода',steam:'Пар',methane:'Природный газ',air:'Воздух'
};
const keyAt=Object.keys(M);
const storageLabels={
  gasoline:'Резервуар бензина',diesel:'Резервуары ДТ',lpg:'Сфера СУГ',coke:'Склад кокса',
  vgo:'Резервуар ВГО',cokerHeavy:'Газойль УЗК · РВС'
};
export const gradeName=m=>gradeNames[keyAt[m]]??MATERIALS[m];
const nodeGrade=m=>m===M.sweetKerosene?'Керосин после ГО':gradeName(m);
const units={coker:'УЗК',gasoline:'Бензиновый блок',diesel:'ГО и ДП ДТ',blend:'Смешение',utility:'Очистка газа'};
const stores=new Set(['intermediate','primaryStorage','tank','finishedDieselPark']);
const vessels=new Set(['productTank','crudeTank','heatedTank','sphere','cokeSilo','tank']);
const endTypes=new Set(['market','primaryRail','offsites','wastewater']);
const inTypes=new Set(['source','waterSupply','hydrogenSupply']);
const flowTotals=['opening','closing','received','produced','consumed','reclassifiedIn','reclassifiedOut','sold','offsite','removed','residual'];
export const stageNames=['Приём','Первичная','Буфер','Переработка','Смешение','Хранение','Отгрузка и отвод'];
function stage(g,n){
  if(inTypes.has(g.type)||g.type?.startsWith('import:')||n.process==='source')return 0;
  if(endTypes.has(g.type)||g.type?.startsWith('dispatch:')||['sale','sink'].includes(n.process))return 6;
  if(stores.has(g.type))return ['tank','finishedDieselPark'].includes(g.type)?5:2;
  const section=(BUILTIN_BUILD_CLASSES[g.type]??PROCESS_TYPES[g.type])?.section;
  if(section==='primary')return 1;
  if(section==='blending'||g.type==='utility')return 4;
  return 3;
}
function shortUnit(g){
  if(units[g.type])return units[g.type];
  if(g.type?.startsWith('card:'))return g.type.split(':')[1]+' · '+g.label;
  return g.label;
}

// If several rail racks in one group sell the same grade, follow their
// own metering trains. A road and an industrial rack must remain distinct.
function terminalChains(world){
  const chain=new Map(),sales=new Map(),out=new Map();
  for(const n of world.nodes)if(n.process==='sale'&&n.groupId){
    for(const m of n.inputs){
      const k=n.groupId+'|'+m;
      if(!sales.has(k))sales.set(k,[]);
      sales.get(k).push(n);
    }
  }
  const inside=new Map(world.nodes.map(n=>[n.id,n.groupId]));
  for(const e of world.edges){
    if(e.schematic||inside.get(e.from)!==inside.get(e.to))continue;
    if(!out.has(e.to))out.set(e.to,[]);
    out.get(e.to).push(e);
  }
  for(const [k,terminals] of sales){
    if(terminals.length<2)continue;
    const material=Number(k.split('|').pop());
    for(const n of terminals){
      const seen=new Set(),queue=[n.id];
      while(queue.length){
        const id=queue.pop();
        if(seen.has(id))continue;
        seen.add(id);
        const key=id+'|'+material;
        chain.set(key,chain.has(key)?null:n.id);
        for(const e of out.get(id)??[])if(e.materials.includes(material))queue.push(e.from);
      }
    }
  }
  return chain;
}

function addStocks(forecast,resolve){
  const {calendar,scopes}=forecast.periodLedger;
  const interval=calendarSlice(calendar,'year',0,forecast.time);
  for(const [field,snap] of [['opening',interval.opening],['closing',interval.closing]]){
    for(const [key,sample] of Object.entries(snap.scope.stock)){
      const [kind,owner,m]=scopes.keys[key];
      let node;
      if(kind==='lineStock'){
        const [from,to]=scopes.edges[owner];
        node=resolve(from,m,false);
        if(!node||node!==resolve(to,m,false))continue;
      }else node=resolve(owner,m,false);
      if(node){
        node[field]+=sample[0];
        const tank=node.tanks.find(t=>t.id===owner&&t.material===m);
        if(tank)tank[field]+=sample[0];
      }
    }
  }
}
export function sankeyGraph(world,report,{all=false,forecast}={}){
  if(report?.kind!=='year'||!report.closed||report.partial||report.index!==0||report.scope?.id!=='plant'||
    report.end-report.start!==YEAR_SECONDS)throw new Error('Требуется полный расчёт НПЗ за 360 суток.');
  const selected=m=>all||materialFamily(m)!=='other';
  const totals=Object.fromEntries(flowTotals.map(k=>[k,0]));
  for(const m of report.materials)if(selected(m.material)){
    for(const k of flowTotals)totals[k]+=m[k]??0;
  }
  totals.conversion=totals.produced-totals.consumed+totals.reclassifiedIn-totals.reclassifiedOut;
  totals.change=totals.closing-totals.opening;
  const unitsById=new Map(world.groups.map(g=>[g.id,g]));
  const parts=new Map(world.nodes.map(n=>[n.id,n]));
  const byId=new Map(),lines=new Map(),channels=terminalChains(world);
  function resolve(id,m,create=true){
    const n=parts.get(id);
    if(!n||!selected(m))return null;
    const g=unitsById.get(n.groupId)??n;
    const level=stage(g,n),split=[0,2,5,6].includes(level)||g.type?.startsWith('header:');
    const terminal=level===6?channels.get(id+'|'+m):null;
    const key=split?g.id+'|'+m+(terminal?'|'+terminal:''):g.id;
    if(!byId.has(key)&&create){
      const name=split?nodeGrade(m):shortUnit(g);
      const short=terminal?name.replace('Дизельное топливо','ДТ')+' · '+terminal:name;
      byId.set(key,{id:key,group:g.id,level,short,label:g.label??g.id,terminal,
        material:split?m:null,type:g.type,received:0,sold:0,offsite:0,removed:0,
        opening:0,closing:0,incoming:0,outgoing:0,boundary:[],tanks:[],links:[]});
    }
    return byId.get(key);
  }
  for(const s of report.streams){
    if(!(s.tonnes>1e-9))continue; // Numerical dust below one milligram.
    if(s.direction==='incoming'||s.direction==='outgoing'){
      const material=s.carriedMaterial??s.material,accepted=s.acceptedMaterial??material;
      if(!selected(material))continue;
      const sender=resolve(s.from,material),receiver=resolve(s.to,accepted);
      if(!sender||!receiver||sender===receiver)continue;
      const id=s.edgeId+'|'+material;
      let link=lines.get(id);
      if(!link){
        link={id,edgeId:s.edgeId,source:sender.id,target:receiver.id,fromLabel:s.fromLabel,toLabel:s.toLabel,
          from:s.from,to:s.to,material,accepted,family:materialFamily(material),sent:0,delivered:0};
        lines.set(id,link);
        sender.links.push(link);receiver.links.push(link);
      }
      if(s.direction==='outgoing'){link.sent+=s.tonnes;sender.outgoing+=s.tonnes;}
      else{link.delivered+=s.tonnes;receiver.incoming+=s.tonnes;}
    }else if(['received','sold','offsite','removed'].includes(s.direction)){
      const n=resolve(s.nodeId,s.material);
      if(n){n[s.direction]+=s.tonnes;n.boundary.push(s);}
    }
  }
  for(const t of world.nodes)if(vessels.has(t.equipmentType)){
    for(const m of new Set([...t.inputs,...t.outputs])){
      resolve(t.id,m,false)?.tanks.push({id:t.id,label:t.label,capacityT:t.capacity,material:m,opening:0,closing:0});
    }
  }
  if(forecast)addStocks(forecast,resolve);
  const nodes=Array.from(byId.values()).filter(n=>n.links.length||n.boundary.length);
  for(const n of nodes){
    if(n.level===5&&n.links.some(l=>l.source===n.id&&byId.get(l.target).level<5))n.level=2;
    if(n.type==='tank'&&n.tanks.length)n.short=storageLabels[keyAt[n.material]]??n.short;
    if(n.type==='primaryStorage'&&!n.links.some(l=>l.source===n.id&&byId.get(l.target).level<6))n.level=5;
    n.tonnes=n.level===6?n.sold+n.offsite+n.removed:
      n.level===0?n.received:n.incoming+n.received||n.outgoing+n.sold+n.offsite;
  }
  for(const n of nodes)if(n.terminal&&!nodes.some(p=>p!==n&&p.terminal&&p.group===n.group&&p.material===n.material))
    n.short=nodeGrade(n.material);
  const links=Array.from(lines.values());
  const grades=new Set(links.map(l=>l.material));
  for(const n of nodes)for(const b of n.boundary)grades.add(b.material);
  return {nodes,links,totals,grades:Array.from(grades),all};
}

export function annualSankey(world,forecast,all=false){
  if(!forecast?.periodLedger||forecast.time<YEAR_SECONDS)throw new Error('Ожидаем результаты за 360 суток.');
  return sankeyGraph(world,periodReport(forecast,'year',0),{all,forecast});
}

// A recipe may have several feeds. Trace the connected routes in each
// direction separately without implying that each source entirely became
// the selected product or that co-products are interchangeable.
export function traceChain(graph,selected){
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]));
  const links=new Set(selected.link?[selected.link.id]:[]);
  for(const [side,next] of [['target','source'],['source','target']]){
    const seen=new Set(),queue=[selected.node?.id??selected.link[next]];
    while(queue.length){
      const id=queue.pop();
      if(seen.has(id))continue;
      seen.add(id);
      for(const l of nodes.get(id)?.links??[]){
        if(l[side]!==id)continue;
        links.add(l.id);queue.push(l[next]);
      }
    }
  }
  return links;
}

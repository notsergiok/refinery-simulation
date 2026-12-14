// A cut through the annual transaction journal. The two meters on a line
// belong to ONE ribbon. In-transit stock is the difference between them.
import {M,MATERIALS} from './scenario-data.mjs';
import {crudeCatalog} from './model/assays.mjs';
import {BUILTIN_BUILD_CLASSES,PROCESS_TYPES} from './process-catalog.mjs';
import {periodReport,YEAR_SECONDS} from './game-ledger.mjs';
import {calendarSlice} from './game-history-archive.mjs';
import {isMotorFuel,shipmentBreakdown} from './sankey-fuel.mjs';

// These are masses of refinery streams (including mixtures), not an
// elemental analysis. Keep petroleum coke visible with the saleable products.
export const families={
  crude:{label:'Сырьё',color:'#f6ad58',keys:'crude desalted syncrude pyroOil treatedPyroOil polyolefinWaste'},
  light:{label:'Бензин и нафта',color:'#b2e970',keys:'naphtha sweetNaphtha lightNaphtha heavyNaphtha isomerate reformate gasoline fccNaphtha sweetFccNaphtha alkylate unstableNaphtha naturalGasoline oligomerGasoline heavyOligomers benzene toluene xylenes aromaticRaffinate heavyAromatics'},
  middle:{label:'ДТ и керосин',color:'#51dbfb',keys:'distillate sweetDiesel diesel kerosene sweetKerosene hydroDiesel lightGasOil sweetGasOil finishedDiesel paraffinicDiesel hefaJet atjJet ftKerosene syntheticGasOil'},
  aviation:{label:'Авиакеросин',color:'#6bcaff',keys:'ts1 jetA1'},
  oil:{label:'Газойли и масла',color:'#b298ff',keys:'vgo cokerHeavy fccFeed fccHeavyOil deasphaltedOil oilDistillate baseOil lubeOil oilAdditive aromaticExtract slackWax heavyWax'},
  residue:{label:'Остатки',color:'#ff7fae',keys:'atmosphericResidue visResidue vacuumResidue deSulfurResidue bunkerFuel fccSlurry sdaPitch bitumen polymerPitch electrodePitch'},
  gas:{label:'Газы и СУГ',color:'#40e3bd',keys:'fuelGas lpg richGas c3OlefinCut c4OlefinCut sourGas methane nButane iButane propane c4Raffinate'},
  coke:{label:'Кокс и электроды',color:'#b6cadf',keys:'coke wetCoke polymerChar needleCoke calcinedCoke electrode'},
  polymers:{label:'Олефины и полимеры',color:'#74e3e6',keys:'ethylene propylene polyethylene polypropylene'},
  other:{label:'Прочие среды',color:'#7b9abe',keys:''}
};
const familyMap=new Map();
for(const [name,f] of Object.entries(families))for(const key of f.keys.split(' ').filter(Boolean))familyMap.set(M[key],name);
export const materialFamily=m=>familyMap.get(m)??'other';
export const gradeNames={
  ts1:'ТС-1',jetA1:'Jet A-1',
  lubeOil:'Масло',calcinedCoke:'Прокал. кокс',electrode:'Электроды',oilAdditive:'Присадки к маслам',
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
export const stageNames=['Приём','Первичная','Буфер','Переработка','Смешение','Хранение','Распределение','Товар и топливо','Отвод'];
const gateNames={'site-gate-energy':'Топливо и энергия','site-gate-diesel':'Смешение ДТ','site-gate-fuelOil':'Смесь остатков'};
const isGate=id=>typeof id==='string'&&id.startsWith('site-gate-');
function stage(g,n){
  if(inTypes.has(g.type)||g.type?.startsWith('import:')||n.process==='source')return 0;
  // Keep the dedicated tank of a commercial grade separate from the
  // custody meter. Otherwise different grades would share one label.
  if(n.key==='buffer'&&g.type?.startsWith('dispatch:')&&
      (g.productLabel||materialFamily(n.inputs?.[0])==='aviation'))return 5;
  if(endTypes.has(g.type)||g.type?.startsWith('dispatch:')||['sale','sink'].includes(n.process))return 6;
  if(/^train:(wash|atm|vac)[0-9]+$/.test(g.type))return 1;
  if(g.type?.startsWith('train:blend-')||g.type==='train:lubricants')return 4;
  if(stores.has(g.type))return ['tank','finishedDieselPark'].includes(g.type)?5:2;
  const section=(BUILTIN_BUILD_CLASSES[g.type]??PROCESS_TYPES[g.type])?.section;
  if(section==='primary')return 1;
  if(section==='blending'||g.type==='utility')return 4;
  return 3;
}
function shortUnit(g){
  if(units[g.type])return units[g.type];
  if(g.type?.startsWith('train:blend-'))return g.label.replace(/^(?:Смешение|Подготовка) · /,'');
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
  const crudeLines=new Map(world.nodes.filter(n=>n.process==='source'&&n.outputs?.includes(M.crude))
    .map(n=>[n.groupId??n.id,crudeCatalog[n.assayName??'urals']?.label??n.label]));
  const byId=new Map(),lines=new Map(),channels=terminalChains(world);
  function addNode(node){
    byId.set(node.id,{material:null,received:0,sold:0,offsite:0,removed:0,consumed:0,produced:0,
      opening:0,closing:0,incoming:0,outgoing:0,boundary:[],tanks:[],links:[],...node});
  }
  // Battery-limit allocations are metered in the journal only. Keep a pool
  // together across its feed grades, even if one is also the sold product.
  function resolve(id,m,create=true,label,group){
    if(!selected(m))return null;
    if(isGate(id)){
      if(!byId.has(id)&&create)addNode({id,group:group??id,level:7,short:gateNames[group]??label??id,label:label??id,gate:true});
      return byId.get(id);
    }
    const n=parts.get(id);
    if(!n)return null;
    const g=unitsById.get(n.groupId)??n;
    const level=stage(g,n),split=[0,2,5,6].includes(level)||g.type?.startsWith('header:');
    const terminal=level===6?channels.get(id+'|'+m):null;
    const park=level===5&&g.type?.startsWith('dispatch:');
    const key=split?g.id+'|'+m+(park?'|buffer':terminal?'|'+terminal:''):g.id;
    if(!byId.has(key)&&create){
      const crude=level===0&&m===M.crude&&crudeLines.size>1?crudeLines.get(g.id):null;
      const name=split?(g.productLabel??crude??nodeGrade(m)):shortUnit(g);
      const short=terminal?name.replace('Дизельное топливо','ДТ')+' · '+terminal:name;
      const title=park?n.label:g.label;
      addNode({id:key,group:g.id,level,short,label:title??g.id,terminal,material:split?m:null,type:g.type});
    }
    return byId.get(key);
  }
  function meter(sender,receiver,s,material,accepted,sent,delivered){
    const id=s.edgeId+'|'+material;
    let link=lines.get(id);
    if(!link){
      link={id,edgeId:s.edgeId,source:sender.id,target:receiver.id,fromLabel:s.fromLabel,toLabel:s.toLabel,
        from:s.from,to:s.to,material,accepted,family:materialFamily(material),sent:0,delivered:0};
      if(sender.gate||receiver.gate)link.allocation=s.purpose??(sender.gate?'Пар в сеть':
        receiver.group==='site-gate-energy'?'На топливо':'На смешение');
      lines.set(id,link);
      sender.links.push(link);receiver.links.push(link);
    }
    link.sent+=sent;sender.outgoing+=sent;
    link.delivered+=delivered;receiver.incoming+=delivered;
  }
  // External utility purchases and emissions are single boundary postings.
  // Draw each as a zero-hold-up ribbon, crediting its boundary exactly once.
  function utilityBoundary(gate,s){
    const supply=s.direction==='received',m=s.material,id=gate.id+'|'+s.direction+'|'+m;
    const label=supply?'Внешняя поставка':'Отвод с НПЗ';
    if(!byId.has(id))addNode({id,group:gate.group,label,short:nodeGrade(m),level:supply?0:8,material:m});
    const port=byId.get(id);
    const [from,to]=supply?[port,gate]:[gate,port];
    meter(from,to,{edgeId:id,purpose:label,from:from.id,to:to.id,fromLabel:from.label,toLabel:to.label},
      m,m,s.tonnes,s.tonnes);
    return port;
  }
  for(const s of report.streams){
    if(!(s.tonnes>1e-9))continue; // Numerical dust below one milligram.
    if(s.direction==='incoming'||s.direction==='outgoing'){
      const material=s.carriedMaterial??s.material,accepted=s.acceptedMaterial??material;
      if(!selected(material))continue;
      const sender=resolve(s.from,material,true,s.fromLabel,s.fromGroupId);
      const receiver=resolve(s.to,accepted,true,s.toLabel,s.toGroupId);
      if(!sender||!receiver||sender===receiver)continue;
      meter(sender,receiver,s,material,accepted,s.direction==='outgoing'?s.tonnes:0,s.direction==='incoming'?s.tonnes:0);
    }else if(isGate(s.nodeId)&&['consumed','produced'].includes(s.direction)){
      const n=resolve(s.nodeId,s.material,true,s.nodeLabel,s.groupId);
      if(n)n[s.direction]+=s.tonnes;
    }else if(['received','sold','offsite','removed'].includes(s.direction)){
      let n=resolve(s.nodeId,s.material,true,s.nodeLabel,s.groupId);
      if(!n)continue;
      if(n.gate&&['received','offsite'].includes(s.direction))n=utilityBoundary(n,s);
      n[s.direction]+=s.tonnes;n.boundary.push(s);
      if(n.gate&&s.direction==='sold')n.material=s.material;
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
    if(n.level===6){
      n.allocated=n.links.reduce((t,l)=>t+(l.source===n.id&&l.allocation?l.sent:0),0);
      n.tonnes=n.sold+n.offsite+n.removed+n.allocated;
    }else if(n.gate)n.tonnes=n.sold||n.consumed||n.incoming;
    else if(n.level===0)n.tonnes=n.incoming+n.received;
    else n.tonnes=n.incoming+n.received||n.outgoing+n.sold+n.offsite;
  }
  for(const n of nodes)if(n.terminal&&!nodes.some(p=>p!==n&&p.terminal&&p.group===n.group&&p.material===n.material))
    n.short=nodeGrade(n.material);
  // A grade is a property of a sale, not of a pipe. Keep a single band
  // per physical meter, and list the net grades on the terminal itself.
  const sales=(report.sales??[]).filter(s=>s.tonnes>0&&selected(s.material));
  const shipments=shipmentBreakdown(sales),byTerminal=new Map();
  for(const s of sales){
    if(!isMotorFuel(s.material))continue;
    const terminal=resolve(s.terminalId,s.material,false);
    if(!terminal?.sold)continue;
    if(!byTerminal.has(terminal))byTerminal.set(terminal,[]);
    byTerminal.get(terminal).push(s);
  }
  for(const [n,lots] of byTerminal){
    // Partial archives must not silently spread the known grades over
    // unclassified tonnage or over the balance sent to another pool.
    const delta=n.sold-lots.reduce((t,s)=>t+s.tonnes,0);
    if(delta < -1e-8*n.sold)continue;
    if(delta>1e-8*n.sold)lots.push({material:n.material,tonnes:delta});
    n.fuelSales=shipmentBreakdown(lots);
    n.short=n.fuelSales.map(s=>s.label).join(' / ');
    n.displayRows=n.fuelSales.map(({label,tonnes})=>({label,tonnes}));
    if(n.allocated)n.displayRows.push({label:'На нужды НПЗ',tonnes:n.allocated});
    if(n.offsite+n.removed)n.displayRows.push({label:'Отвод',tonnes:n.offsite+n.removed});
  }
  const links=Array.from(lines.values());
  const grades=new Set(links.map(l=>l.material));
  for(const n of nodes)for(const b of n.boundary)grades.add(b.material);
  return {nodes,links,totals,grades:Array.from(grades),all,shipments,
    fuelSales:shipments.filter(s=>isMotorFuel(s.material))};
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

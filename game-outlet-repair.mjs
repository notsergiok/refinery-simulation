// Recover stranded product using physical boundary tanks and handling stations.
// All internal duties are t/s. The preview and application use the same building
// and connection operations, including grade segregation and site-based prices.
import {constructionCost} from './construction.mjs';
import {permitsSale} from './routing-policy.mjs';
import {GROUP_TYPES,buildGroup,connect,connectionOptions,createEmptyWorld,
  effectiveGroupOnline,lineCost,portMaterials} from './engine.mjs';
import {M,MATERIALS,MATERIAL_PHASES} from './scenario-data.mjs';
import {currentPortDuties} from './process-routing.mjs';
import {receivedMaterial} from './feed-services.mjs';

const names=Object.fromEntries(Object.entries(M).map(([name,id])=>[id,name]));
const EPS=1e-9;
const key=(id,m)=>id+'|'+m;
const isEnd=n=>n.process==='sink'||n.process==='sale';
const isVessel=n=>['productTank','crudeTank','tank','vessel','heatedTank','cokeSilo','sphere'].includes(n.equipmentType);
function push(map,k,v){if(!map.has(k))map.set(k,[]);map.get(k).push(v);}

function siteGraph(world){
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const pipes=new Map(),upstream=new Map();
  const online=new Set(world.groups.filter(g=>effectiveGroupOnline(world,g)).map(g=>g.id));
  const running=n=>(!n.groupId||online.has(n.groupId))&&n.online!==false&&n.setting>0;
  for(const e of world.edges)if(!e.schematic)
    for(const m of e.materials??[]){
      const intake=receivedMaterial(e,m);
      push(pipes,key(e.from,m),{edge:e,to:nodes.get(e.to),m:intake});
      push(upstream,key(e.to,intake),{from:nodes.get(e.from),m});
    }
  // Follow only movements of the same physical stream. A technological
  // consumer terminates this search, including an admissible feed substitute.
  function trace(start,m,internal=false){
    const seen=new Set(),ends=[],stopped=[],stores=[];
    const stack=[[start,m,true]];
    while(stack.length){
      const [n,grade,first]=stack.pop(),k=key(n.id,grade);
      if(seen.has(k))continue;
      seen.add(k);
      if(!running(n)){stopped.push(n);continue;}
      if(isEnd(n)){ends.push(n);continue;}
      if(!first&&n.recipe?.inputs.some(([i])=>i===grade))continue;
      if(isVessel(n)&&n.process==='transfer')stores.push(n);
      for(const next of pipes.get(k)??[])
        if(next.to&&(!internal||start.groupId&&next.to.groupId===start.groupId))
          stack.push([next.to,next.m,false]);
    }
    return {seen,ends,stopped,stores};
  }
  function origins(start,material){
    const seen=new Set(),stores=[];
    const purchases=[];
    let produced=false;
    const stack=[[start,material]];
    while(stack.length){
      const [n,m]=stack.pop(),k=key(n.id,m);
      if(seen.has(k))continue;
      seen.add(k);
      if(n.recipe?.outputs.some(([i])=>i===m)){produced=true;continue;}
      if(n.process==='source'){purchases.push(n);continue;}
      if(n.process==='transfer'&&isVessel(n))stores.push(n);
      for(const previous of upstream.get(k)??[])if(previous.from)stack.push([previous.from,previous.m]);
    }
    return {purchases,stores,produced};
  }
  return {groups,nodes,pipes,running,trace,origins};
}

// Single equipment nodes from older/custom flowsheets have no group. Give
// each its own analysis boundary, leaving its actual endpoints unchanged.
function installedDuties(world,options){
  const single=world.nodes.filter(n=>!n.groupId);
  if(!single.length)return currentPortDuties(world,null,options);
  const actual=new Map(single.map(n=>[n.id,n]));
  const units=single.map(n=>({id:'@'+n.id,type:'single',online:n.online!==false}));
  const scenario={...world,groups:[...world.groups,...units],
    nodes:world.nodes.map(n=>n.groupId?n:{...n,groupId:'@'+n.id,type:'single'})};
  const result=currentPortDuties(scenario,null,options);
  for(const records of [result.inlets,result.outlets])for(const r of records)r.node=actual.get(r.node.id)??r.node;
  return result;
}

function constructionSite(world){
  // No inventories or receipts are changed during construction. Large
  // period archives need not be cloned for a quote. Mutable lane and money
  // records on this disposable site are independent of the user's study.
  return {...createEmptyWorld(),nextId:world.nextId,engineeringMode:world.engineeringMode,capitalFx:world.capitalFx,cash:1e16,
    groups:world.groups.map(g=>({...g})),nodes:world.nodes.map(n=>({...n})),edges:[...world.edges],
    serviceDependencies:[...(world.serviceDependencies??[])]};
}

// Search in mirrored coordinates for new feed modules on the upstream side.
export function terminalPosition(site,from,spec,direction=1){
  const gap=54,blocks=[...site.groups,...site.nodes.filter(n=>!n.groupId).map(n=>({...n,width:100,height:96}))];
  const clear=(x,y)=>blocks.every(b=>Math.abs(direction*b.x-x)*2>=b.width+spec.width+2*gap||
    Math.abs(b.y-y)*2>=b.height+spec.height+2*gap);
  const g=site.groups.find(g=>g.id===from.groupId)??from;
  const dx=spec.width+gap,dy=spec.height+gap;
  const x0=direction*g.x+(g.width??100)/2+dx/2+gap/2,y0=from.y;
  // Prefer the downstream side, then expand in rings. A finite site always
  // has a free position beyond its eastern boundary.
  const last=Math.max(x0,...blocks.map(b=>direction*b.x+b.width/2+spec.width/2+gap));
  for(let r=0;x0+r*dx<=last+dx;r++){
    const points=[];
    for(let j=-r;j<=r;j++)for(const i of (Math.abs(j)===r?Array.from({length:r+1},(_,k)=>k):[r]))
      points.push([x0+i*dx,y0+j*dy]);
    points.sort((a,b)=>Math.hypot(direction*a[0]-from.x,a[1]-from.y)-Math.hypot(direction*b[0]-from.x,b[1]-from.y)||a[1]-b[1]);
    for(const [x,y] of points)if(clear(x,y))return {x:direction*x,y};
  }
  return {x:direction*last,y:y0};
}

function report(){
  return {status:'none',cost:0,issues:[],other:[],actions:[],builds:[],routes:[],addedGroups:[],addedEdges:[]};
}

function inspect(world,selected,study){
  const result=report(),graph=siteGraph(world),scope=typeof selected==='string'?selected:selected?.id;
  const seenNotes=new Set();
  function note(groupId,code,detail,nodeId=null,material=null){
    const k=[groupId,nodeId,code,material].join('|');
    if(!seenNotes.has(k)){seenNotes.add(k);result.other.push({groupId,nodeId,material,code,detail});}
  }
  if(scope&&!graph.groups.has(scope)&&!graph.nodes.has(scope)){note(scope,'missing','Блок отсутствует на площадке.');return result;}
  const {inlets,outlets}=installedDuties(world,study);
  const scopePaths=new Set();
  // A co-treater can leave one of the two side draws without sufficient
  // offtake. Check those feeds too, even for a single-unit commission.
  if(graph.groups.get(scope)?.type==='card:2.05'){
    for(const edge of world.edges)if(!edge.groupId && graph.nodes.get(edge.to)?.groupId===scope)
      for(const m of edge.materials)if(m===M.kerosene||m===M.distillate)scopePaths.add(key(edge.from,m));
  }
  if(scope)for(const p of outlets.filter(p=>p.node.groupId===scope||p.node.id===scope)){
    for(const k of graph.trace(p.node,p.material).seen)scopePaths.add(k);
  }
  for(const g of world.groups.filter(g=>!scope||g.id===scope)){
    if(!effectiveGroupOnline(world,g)){note(g.id,'offline','Блок или связанный обеспечивающий объект отключён.');continue;}
    if(g.qualitative)continue;
    const members=world.nodes.filter(n=>n.groupId===g.id);
    for(const n of members)if(!graph.running(n))
      note(g.id,'offline','Аппарат отключён или нагрузка установлена в ноль.',n.id);
    const production=outlets.filter(p=>p.node.groupId===g.id&&p.role==='process');
    if(production.length && production.every(p=>p.rate<=EPS))
      note(g.id,'no-feed','При действующей подаче и настройках расчётный выпуск равен нулю. Проверьте сырьё, реагенты и состояние аппаратов.');
  }
  const receivers=new Map(),inbound=new Map();
  for(const p of inlets){
    const {node,material,capacity,free}=p;
    const path=graph.trace(node,material,true);
    if(path.ends.length){
      const limit=Math.min(capacity,path.ends.reduce((q,n)=>q+n.nominalRate*n.setting,0));
      push(receivers,material,{node,free:Math.max(0,limit-(capacity-free)),capacity:limit});
    }
    const k=key(node.groupId??node.id,material);
    inbound.set(k,(inbound.get(k)??0)+Math.max(0,capacity-free));
  }
  const site=constructionSite(world),byId=new Map(site.nodes.map(n=>[n.id,n]));
  const passive=new Map();
  for(const p of outlets)if(p.role==='header'||p.role==='buffer')push(passive,key(p.node.groupId??p.node.id,p.material),p);
  const drains=new Map(),headerDuty=new Map(),unsubsidized=new Map();
  const headerOut=new Map(outlets.filter(p=>GROUP_TYPES[p.node.type]?.header).map(p=>[key(p.node.groupId??p.node.id,p.material),p]));
  function drain(node,m,rate,spillAbove){
    if(rate<=EPS)return;
    const k=key(node.id,m),prior=drains.get(k);
    if(prior)prior.rate+=rate;
    else drains.set(k,{node,m,rate,spillAbove});
  }

  function addRoute(from,r,m,rate,spillAbove){
    const kind=MATERIAL_PHASES[m],to=r.node;
    // Spare capacity on this protected sale branch can drain a temporary tank
    // backlog; other process consumers retain priority over it.
    const throughput=Math.min(r.capacity,Math.max(rate,r.free));
    const edge=connect(site,from.id,to.id,kind,[m],{throughput,priority:'surplus',spillAbove});
    const a={kind:'connect',from:from.id,to:to.id,transport:kind,material:m,rateTph:rate*3600,
      throughput,priority:'surplus',spillAbove,edgeId:edge.id,cost:lineCost(from,to,site),label:MATERIALS[m]+' → '+to.label};
    result.actions.push(a);result.routes.push(a);result.cost+=a.cost;r.free-=rate;
  }
  function addTerminal(from,m){
    const type='dispatch:'+names[m],spec=GROUP_TYPES[type];
    const {x,y}=terminalPosition(site,from,spec),g=buildGroup(site,type,x,y);
    const units=site.nodes.slice(-spec.units.length),node=units.find(n=>portMaterials(n,'inputs').includes(m));
    const a={kind:'build',type,x,y,groupId:g.id,material:m,cost:constructionCost(site,type),label:spec.label,service:spec.reference,
      bufferTonnes:node.capacity,capacityTph:spec.nominalRate*3600};
    result.actions.push(a);result.builds.push(a);result.cost+=a.cost;
    const r={node,free:spec.nominalRate,capacity:spec.nominalRate};
    push(receivers,m,r);return r;
  }
  for(const p of outlets){
    const {node,material:m}=p;
    if(scope&&scope!==node.groupId&&!scopePaths.has(key(node.id,m)))continue;
    if(p.free<=EPS||p.role==='import'||p.internalReturn)continue;
    const origins=graph.origins(node,m);
    if(p.role!=='process'&&!p.commercial&&!origins.produced)continue;
    const path=graph.trace(node,m),local=graph.trace(node,m,true);
    let gap=p.free,spillAbove;
    if(origins.purchases.length){
      // Some utility receivers combine recovered H₂ with pressure-controlled
      // purchased makeup. Test the SAME flowsheet with those purchases closed.
      // Only drain genuine net production, above the makeup controller's band.
      const suppliers=origins.purchases.map(n=>n.id).sort(),signature=suppliers.join('|');
      if(!unsubsidized.has(signature)){
        const scenario={...world,nodes:world.nodes.map(n=>suppliers.includes(n.id)?{...n,online:false}:n)};
        unsubsidized.set(signature,new Map(installedDuties(scenario,study).outlets.map(o=>[key(o.node.id,o.material),o.free])));
      }
      gap=Math.min(gap,unsubsidized.get(signature).get(key(node.id,m))??0);
      if(gap<=EPS)continue;
      if(!origins.purchases.every(n=>n.control?.targetId===node.id&&n.control.high<.95)){
        note(node.groupId,'mixed-import','В общем потоке есть внешняя покупная подпитка без отдельного порога отбора.',node.id,m);continue;
      }
      spillAbove=Math.min(.99,Math.max(...origins.purchases.map(n=>n.control.high))+.15);
    }
    // Respect an isolated train, deliberately closed product path or parked sale.
    if(path.stopped.length){
      note(node.groupId,'outlet-offline','Существующий путь отвода содержит отключённый аппарат.',path.stopped[0].id,m);continue;
    }
    // The external-port solver does not allocate internal sales. Debit the
    // installed metering/loadout capacity before considering an extra branch.
    if(local.ends.length)gap-=local.ends.reduce((q,n)=>q+n.nominalRate*n.setting,0);
    if(gap<=EPS)continue;
    const pool=key(node.groupId??node.id,m);
    const siblings=passive.get(pool);
    if(siblings?.length>1){
      // Parallel outlets share a single incoming material balance. A diesel
      // sorter keeps road and industrial lots apart, so use the physical
      // discharge on each branch (or its accumulated inventory while blocked).
      const received=inbound.get(pool)??0;
      if(received>EPS){
        const dispatched=o=>Math.max(0,o.node.dischargeRate??0);
        const held=o=>{
          const tankKey=o.node.key==='dieselOut'?'dieselA':o.node.key==='dieselIndustrialOut'?'dieselB':null;
          const tank=tankKey&&world.nodes.find(n=>n.groupId===node.groupId&&n.key===tankKey);
          return (o.node.stock[m]??0)+(tank?.stock[m]??0);
        };
        const weight=[dispatched,held,o=>o.capacity].find(measure=>siblings.some(o=>measure(o)>EPS));
        const total=siblings.reduce((v,o)=>v+weight(o),0);
        const share=weight(p)/total;
        const localSales=local.ends.reduce((q,n)=>q+n.nominalRate*n.setting,0);
        gap=Math.min(gap,Math.max(0,received*share-p.committed-localSales));
      }
    }
    if(gap<=EPS)continue;
    if(!permitsSale(world,m)){
      note(node.groupId,'internal-hydrogen','Экспорт водорода исключён. Проверьте подачу на внутренние процессы и загрузку производства водорода.',node.id,m);
      continue;
    }
    const options=(receivers.get(m)??[]).filter(r=>r.node.id!==node.id&&(!node.groupId||r.node.groupId!==node.groupId));
    const reachableSpare=options.filter(r=>path.seen.has(key(r.node.id,m))).reduce((q,r)=>q+r.free,0);
    if(reachableSpare>EPS){
      note(node.groupId,'pipe-capacity','У действующей отгрузки есть свободная мощность. Расход ограничивает уже проложенный путь.',node.id,m);
      gap-=Math.min(gap,reachableSpare);
      if(gap<=EPS)continue;
    }
    const nearFull=[...path.stores,...origins.stores].find(n=>(n.stock[m]??0)>=.85*(n.compartmentLimits?.[m]??n.capacity));
    const code=nearFull?'storage-full':path.ends.length?'dispatch-capacity':'no-dispatch';
    const issue={groupId:node.groupId,nodeId:node.id,material:m,code,rateTph:gap*3600,
      reason:code==='storage-full'?'Заполняется ёмкость':code==='dispatch-capacity'?'Недостаточна мощность отгрузки':'Нет пути отгрузки',
      detail:nearFull?'Запас занял не менее 85% доступной ёмкости.':path.ends.length?'Свободный выпуск превышает мощность действующей отгрузки.':'Для свободного выпуска отсутствует действующий путь сдачи.',
      bufferNodeId:nearFull?.id??null};
    result.issues.push(issue);
    // A dead-ended header has no inlet duty in the process routing solver.
    // Put its first commercial line on the discharge side of the installed
    // manifold, respecting the actual inlet pipe and shared manifold duty.
    for(const next of graph.pipes.get(key(node.id,m))??[]){
      if(next.edge.groupId||next.m!==m)continue;
      const header=headerOut.get(key(next.to.groupId,m));
      if(!header||header.rate>EPS||!graph.running(header.node)||graph.origins(header.node,m).purchases.length)continue;
      if((graph.pipes.get(key(header.node.id,m))??[]).some(p=>!p.edge.groupId))continue;
      const reserved=headerDuty.get(header.node.id)??0;
      const q=Math.min(gap,next.edge.throughput/next.edge.materials.length,header.capacity-reserved);
      if(q>EPS){drain(header.node,m,q);headerDuty.set(header.node.id,reserved+q);gap-=q;}
    }
    drain(node,m,gap,spillAbove);
  }
  for(const {node,m,rate,spillAbove} of drains.values()){
    const from=byId.get(node.id);
    let gap=rate;
    const options=(receivers.get(m)??[]).filter(r=>r.node.id!==node.id&&(!node.groupId||r.node.groupId!==node.groupId));
    options.sort((a,b)=>lineCost(from,a.node,site)-lineCost(from,b.node,site)||a.node.id.localeCompare(b.node.id));
    for(const r of options){
      if(r.free<=EPS||!connectionOptions(site,from.id,r.node.id,MATERIAL_PHASES[m]).includes(m))continue;
      const q=Math.min(gap,r.free);addRoute(from,r,m,q,spillAbove);gap-=q;
      if(gap<=EPS)break;
    }
    while(gap>EPS){
      const r=addTerminal(from,m),q=Math.min(gap,r.free);
      addRoute(from,r,m,q,spillAbove);gap-=q;
    }
  }
  if(result.actions.length)result.status=world.engineeringMode||world.cash>=result.cost?'ready':'budget';
  return result;
}

export function planOutletRepair(world,groupOrId=null,options){return inspect(world,groupOrId,options);}
export function applyOutletRepair(world,groupOrId=null){
  const plan=inspect(world,groupOrId);
  if(plan.status!=='ready')return plan;
  // Nothing can interleave this synchronous replay. The dry run used the
  // same engine, IDs, segregation, occupied footprints and all-in budget.
  for(const a of plan.actions){
    if(a.kind==='build')plan.addedGroups.push(buildGroup(world,a.type,a.x,a.y).id);
    else plan.addedEdges.push(connect(world,a.from,a.to,a.transport,[a.material],{throughput:a.throughput,priority:a.priority,spillAbove:a.spillAbove}).id);
  }
  return plan;
}

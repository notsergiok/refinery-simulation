// Commissioning is an engineering study on a disposable flowsheet. The user
// approves concrete line IDs, source grades, duties, endpoints and buildings.
// No tank stock is counted as a permanent source in this study.
import {constructionCost} from './construction.mjs';
import {permitsSupply} from './routing-policy.mjs';
import {buildGroup,connect,connectionOptions,createEmptyWorld,effectiveGroupOnline,getOperatingCase,lineCost,
  GROUP_TYPES,portMaterials,serviceBlockers} from './engine.mjs';
import {M,MATERIALS,MATERIAL_PHASES} from './scenario-data.mjs';
import {gameMaterialKey,gameProcessSpec} from './game-process.mjs';
import {availableFunds} from './game-money.mjs';
import {quoteProcessSize} from './game-sizing.mjs';
import {feedServiceReason,intakeMaterial,receivedMaterial} from './feed-services.mjs';
import {constructionDuties,newProcesses} from './game-advisor-design.mjs';
import {feedRegister} from './feed-register.mjs';
import {currentPortDuties,applyProcessRoutes,planProcessRoutes} from './process-routing.mjs';
import {planOutletRepair,terminalPosition} from './game-outlet-repair.mjs';

const EPS=1e-9,HOUR=3600;
const steady={includeInventory:false};
// Start a boiler / CO₂ capture loop on condensate make-up. Buying steam
// first still leaves the boiler without feedwater and the absorber without gas.
const utilities=[M.hydrogen,M.steamCondensate,M.steam,M.water,M.deminWater,M.fuelGas,M.leanAmine];
// A convertor may accept another convertor's heavy cut, but both cannot
// operate on secondary products alone. A virgin primary charge breaks the loop.
const startupPriority=[...utilities,M.atmosphericResidue,M.vacuumResidue,M.vgo,M.naphtha];
const key=(id,m)=>id+'|'+m;
const process=(n)=>Boolean(n.recipe);
const live=n=>n.online!==false&&n.setting>0;
const optional=p=>p.node.type==='utility'&&p.node.key==='psa'&&p.material===M.richGas;
const inScope=(scope,id)=>!scope||scope===id;
const note=(groupId,code,detail,nodeId=null,material=null)=>({groupId,nodeId,material,code,detail});

function studyCopy(world){
  // Application and engine caches are keyed by object identity. Ports, edge
  // priorities, diesel lane reservations, costs and IDs must all be private.
  // Operation sizing only reads existing inventory and assay arrays.
  const site=Object.assign(createEmptyWorld(),{nextId:world.nextId,engineeringMode:world.engineeringMode,capitalFx:world.capitalFx,cash:1e16,reference:world.reference,
    groups:world.groups.map(g=>({...g})),
    // Rebuilding the scratch graph reserves reactor holdup by adjusting
    // individual inlet limits. A shallow node copy still shares those pairs.
    nodes:world.nodes.map(n=>({...n,feedLimits:n.feedLimits?.map(pair=>[...pair])})),
    edges:world.edges.map(e=>({...e})),serviceDependencies:[...(world.serviceDependencies??[])]});
  getOperatingCase(site,null);
  return site;
}

function equipment(site,plan){
  const members=new Map(site.groups.map(g=>[g.id,[]]));
  for(const n of site.nodes)members.get(n.groupId)?.push(n);
  for(const g of site.groups){
    const selected=inScope(plan.groupId,g.id);
    const active=members.get(g.id);
    if(g.qualitative){
      if(g.id===plan.groupId)plan.issues.push(note(g.id,'service','Этот объект участвует в схеме через зависимости обслуживания. Материальных портов у него нет.'));
      continue;
    }
    const hasProcess=active.some(process);
    if(hasProcess&&selected)plan.processCount++;
    const failures=[];
    if(g.online===false)failures.push(note(g.id,'offline',g.label+' отключена. Проверьте готовность к включению.'));
    for(const s of serviceBlockers(site,g)){
      failures.push(note(g.id,'service-offline','Остановлен связанный объект '+s.label+' ('+s.id+').'));
    }
    if(!failures.length){
      // A unit under maintenance is not a demand for a duplicate supply.
      for(const n of active){
        // The PSA and header keep working when either optional import meter
        // in the combined utility block is shut. Its own port stays closed.
        if(n.process==='design'||(n.type==='utility'&&n.process==='source'))continue;
        if(!live(n)){
          failures.push(note(g.id,'equipment-offline',n.label+(n.online===false?' отключён.':' работает с нулевой нагрузкой.'),n.id));
        }else if(n.recipe&&(!n.recipe.coupled||n.recipe.primaryBasis>0)){
          const error=getOperatingCase(site,n)?.error;
          if(error)failures.push(note(g.id,'assay',error,n.id));
        }
      }
    }
    if(selected)plan.issues.push(...failures);
    if(failures.length&&hasProcess)g.online=false;
  }
}

// One record per physical inlet, not per material. Hydrogen at the HDS
// reactor and at dewaxing is two separate duties on a common supply.
function demand(site,scope){
  const ports=currentPortDuties(site,null,steady),links=new Map();
  for(const e of site.edges)if(!e.groupId)for(const m of e.materials??[]){
    const k=key(e.to,receivedMaterial(e,m));
    if(!links.has(k))links.set(k,[]);
    links.get(k).push(e.id);
  }
  const inputs=[];
  for(const p of ports.inlets){
    const {node,material:m,role,capacity}=p;
    if(role!=='process'||!inScope(scope,node.groupId)||optional(p))continue;
    const existing=links.get(key(node.id,m))??[];
    const missing=p.free>=capacity-EPS;
    const code=missing?(existing.length?'stalled':'missing'):p.free>EPS?'partial':'supplied';
    const detail=MATERIALS[m]+' · '+({
      missing:'нет питающей линии',
      stalled:'линия есть, но постоянная подача отсутствует',
      partial:'подача ниже проектной потребности',
      supplied:'вход обеспечен'
    })[code]+'.';
    const diagnostic={...note(node.groupId,code,detail,node.id,m),existing,requiredTph:capacity*HOUR,
      suppliedTph:Math.max(0,capacity-p.free)*HOUR};
    inputs.push({...p,diagnostic});
  }
  return {inputs,outlets:ports.outlets,cofeedRates:ports.cofeedRates};
}

function blockedSupplier(site,target){
  const inputs=portMaterials(target.node,'inputs');
  return site.nodes.find(n=>n.groupId&&n.groupId!==target.node.groupId&&
    portMaterials(n,'outputs').some(m=>intakeMaterial(target.node,m,inputs)===target.material)&&
    (!effectiveGroupOnline(site,n.groupId)||!live(n)||site.nodes.some(s=>s.groupId===n.groupId&&
      s.process==='source'&&!live(s)&&s.outputs.some(m=>intakeMaterial(target.node,m,inputs)===target.material))));
}

// A cold steam / fuel-gas or water / sour-water loop cannot start on its
// own recovered product. Identify the cycle before proposing an external
// start-up service. A stopped upstream unit or missing process feed is not
// sufficient justification for buying the downstream intermediate.
function requests(site,plan,state){
  const purchases=new Map(),dependencies=new Map(),waiting=[];
  if(!plan.options.imports)return purchases;
  for(const p of state.inputs){
    const {node,material:m,diagnostic}=p;
    if(diagnostic.code!=='missing')continue;
    const ports=portMaterials(node,'inputs');
    const suppliers=state.outlets.filter(o=>o.role==='process'&&o.node.groupId!==node.groupId&&o.rate<=EPS&&
      intakeMaterial(node,o.material,ports)===m);
    if(!dependencies.has(node.groupId))dependencies.set(node.groupId,new Set());
    for(const o of suppliers)dependencies.get(node.groupId).add(o.node.groupId);
    if(!permitsSupply(site,m)||!GROUP_TYPES['import:'+gameMaterialKey(m)]||blockedSupplier(site,p))continue;
    if(plan.options.allowedImports&&!plan.options.allowedImports.includes(m))continue;
    if(suppliers.length){waiting.push({p,suppliers});continue;}
    if(!purchases.has(m))purchases.set(m,{node,rate:0,targets:new Set()});
    const request=purchases.get(m);
    request.rate+=p.capacity*HOUR;
    request.targets.add(node.groupId);
  }
  if(purchases.size)return purchases;
  function cyclic({p,suppliers}){
    const id=p.node.groupId;
    const unvisited=suppliers.map(s=>s.node.groupId),seen=new Set();
    while(unvisited.length){
      const g=unvisited.pop();
      if(g===id)return true;
      if(seen.has(g))continue;
      seen.add(g);
      for(const supplier of dependencies.get(g)??[])unvisited.push(supplier);
    }
    return false;
  }
  for(const m of startupPriority){
    const p=waiting.find(v=>v.p.material===m&&cyclic(v))?.p;
    if(!p)continue;
    purchases.set(m,{node:p.node,rate:p.capacity*HOUR,targets:new Set([p.node.groupId]),startup:true});
    break;
  }
  return purchases;
}

function registerBuild(site,plan,type,material,point,reason,size){
  const g=buildGroup(site,type,point.x,point.y,size?{capacityTph:size.capacityTph}:{});
  const spec=GROUP_TYPES[type];
  const item={type,material,groupId:g.id,label:g.label,...point,reason,
    capacityTph:size?.capacityTph??spec.nominalRate*HOUR,cost:size?.cost??constructionCost(site,type)};
  plan.cost+=item.cost;
  plan.steps.push({build:plan.builds.length});
  plan.builds.push(item);
  return item;
}

function registerRoute(site,plan,item){
  const from=site.nodes.find(n=>n.id===item.from),to=site.nodes.find(n=>n.id===item.to);
  const inputMaterial=item.inputMaterial??item.material;
  const r={...item,inputMaterial,fromGroup:from.groupId,toGroup:to.groupId,fromLabel:from.label,toLabel:to.label};
  const explanation=feedServiceReason(to,r.material,inputMaterial);
  if(explanation)r.reason=explanation;
  if(r.material===M.kerosene&&from.key==='kero')
    r.reason='Отбор 180–240 °C с атмосферной колонны. Неиспользованный керосин остаётся в дизельном потоке.';
  plan.cost+=r.cost;
  plan.steps.push({route:plan.routes.length});
  plan.routes.push(r);
}

function wire(site,plan){
  const target=plan.groupId&&site.nodes.some(n=>n.groupId===plan.groupId&&['sale','sink'].includes(n.process));
  const result=applyProcessRoutes(site,plan.groupId,{...steady,dispatch:target&&plan.options.dispatch});
  for(const id of result.diversions)if(!plan.diversions.includes(id))plan.diversions.push(id);
  for(const [i,r] of result.routes.entries()){
    registerRoute(site,plan,{from:r.from.id,to:r.to.id,edgeId:result.added[i].id,material:r.material,
      inputMaterial:r.inputMaterial,transport:r.kind,rateTph:r.rate*HOUR,throughput:r.throughput,
      priority:r.priority,cost:r.cost,label:result.added[i].label,
      reason:r.fromRole==='import'?'Подача от узла приёма.':r.toRole==='process'?'Внутризаводская подача на переработку.':'Подача в установленный коллектор или парк.'});
  }
}

// On an established refinery the diesel line may already take the entire
// intermediate pool. Only propose a metered split in the explicit wizard
// preview, leaving the existing diesel unit its minimum design feed.
function offerCoTreatment(site,plan,state){
  const byId=new Map(site.nodes.map(n=>[n.id,n]));
  for(const inlet of state.inputs){
    const to=inlet.node;
    if(to.type!=='card:2.05'||inlet.material!==M.distillate||inlet.diagnostic.code!=='missing')continue;
    const kero=state.inputs.find(p=>p.node.groupId===to.groupId&&p.material===M.kerosene);
    const available=kero?.diagnostic.suppliedTph/HOUR;
    if(!(available>EPS))continue;
    const ratio=GROUP_TYPES[to.type].recipe.inputs.find(([m])=>m===M.kerosene)[1];
    for(const pool of state.outlets){
      if(pool.role!=='buffer'||!pool.commercial||pool.material!==M.distillate||pool.rate<=EPS)continue;
      const from=pool.node;
      const lines=site.edges.filter(e=>e.from===from.id&&!e.groupId&&e.materials.includes(M.distillate));
      if(lines.length!==1||lines[0].materials.length!==1||lines[0].priority||lines[0].productionTargets)continue;
      const old=byId.get(lines[0].to);
      if(!['diesel','card:2.04'].includes(old?.type))continue;
      const unit=site.nodes.find(n=>n.groupId===old.groupId&&n.recipe?.inputs.some(([m])=>m===M.distillate));
      if(!unit||!live(unit)||!effectiveGroupOnline(site,old.groupId))continue;
      const reserve=unit.nominalRate*gameProcessSpec(unit.type,unit.key).modes.normal.minLoad;
      // The pool may shrink as kerosene leaves the ordinary diesel cut.
      // Use sustained receipts and any measured pre-change duty as bounds.
      const headroom=from.dischargeRate>EPS?(from.dischargeRate-reserve)/(1+ratio):Infinity;
      const rate=Math.min(inlet.capacity,available/ratio,pool.rate-reserve,headroom);
      if(rate<=EPS)continue;
      const e=connect(site,from.id,to.id,'liquid',[M.distillate],{priority:'metered',throughput:rate});
      e.label=MATERIALS[M.distillate];
      const reason='Часть сырья из промежуточного парка пойдёт на совместную гидроочистку 2.05. Подача на '+old.groupId+' снизится. Проверьте загрузку обеих установок в балансе.';
      registerRoute(site,plan,{from:from.id,to:to.id,edgeId:e.id,material:M.distillate,transport:e.kind,rateTph:rate*HOUR,
        throughput:rate,priority:e.priority,cost:lineCost(from,to,site),label:e.label,reason});
      plan.warnings.push(note(to.groupId,'split-feed',reason,to.id,M.distillate));
      return true;
    }
  }
  return false;
}

function feed(site,plan){
  wire(site,plan);
  // Only one additional supply at a time. Recompute the allocation after
  // every change. One methane meter, for instance, can now satisfy both
  // feedstock and furnace gas duties without a second redundant purchase.
  for(;;){
    const state=demand(site,plan.groupId);
    if(offerCoTreatment(site,plan,state)){
      wire(site,plan);
      continue;
    }
    const next=requests(site,plan,state).entries().next();
    if(next.done)return state;
    const [m,r]=next.value,type='import:'+gameMaterialKey(m),spec=GROUP_TYPES[type];
    const size=quoteProcessSize(type,Math.min(1e6,Math.max(.001,r.rate)),site);
    const point=terminalPosition(site,r.node,spec,-1);
    const reason=r.startup?'Пусковая подпитка замкнутого контура для ':'Отсутствует подача в ';
    const item=registerBuild(site,plan,type,m,point,reason+[...r.targets].join(', ')+'.',size);
    const count=plan.routes.length;
    wire(site,plan);
    if(!plan.routes.slice(count).some(line=>line.fromGroup===item.groupId))
      throw new Error('Для нового источника «'+item.label+'» не найден исполнимый маршрут.');
  }
}

function line(site,r){
  const edge=connect(site,r.from,r.to,r.transport,[r.material],
    {throughput:r.throughput,priority:r.priority,spillAbove:r.spillAbove,receiptPriority:r.receiptPriority});
  if(r.label)edge.label=r.label;
  return edge;
}

// As soon as both ends of a new recycle are fed, prefer the plant's own
// output over the new makeup branch. Never demote a pre-existing feed.
function reclaim(site,plan,state){
  const bought=new Set(plan.builds.map(b=>b.groupId));
  for(const r of plan.routes){
    if(!bought.has(r.fromGroup)||!utilities.includes(r.inputMaterial))continue;
    const dest=site.nodes.find(n=>n.id===r.to);
    const p=state.inputs.find(p=>p.node===dest&&p.material===r.inputMaterial);
    if(!p||p.diagnostic.existing.length!==1)continue;
    const candidate=state.outlets.find(o=>o.role==='process'&&o.node.groupId!==r.toGroup&&o.free>EPS&&
      o.material===r.inputMaterial&&connectionOptions(site,o.node.id,r.to,MATERIAL_PHASES[o.material]).includes(o.material));
    if(!candidate)continue;
    const from=candidate.node,m=candidate.material,throughput=Math.min(candidate.free,p.capacity);
    const branch={from:from.id,to:dest.id,transport:MATERIAL_PHASES[m],material:m,rateTph:throughput*HOUR,
      throughput,priority:'branch',reason:'Приоритет возврата собственного потока перед новой внешней подпиткой.'};
    const before=site.construction;
    const edge=line(site,branch);
    registerRoute(site,plan,{...branch,edgeId:edge.id,cost:site.construction-before});
    site.edges.find(e=>e.id===r.edgeId).headerInletPriority='surplus';
    r.receiptPriority='surplus';
    r.reason+=' Резерв при пуске и дефиците внутреннего потока.';
    state=demand(site,plan.groupId);
  }
  return state;
}

function discharge(site,plan,repair){
  const issues=repair.issues.map(i=>note(i.groupId,i.code,i.reason+'. '+i.detail,i.nodeId,i.material));
  plan.diagnostics.push(...issues);
  if(!plan.options.dispatch)plan.issues.push(...issues);
  else for(const a of repair.actions){
    if(a.kind==='build'){
      registerBuild(site,plan,a.type,a.material,{x:a.x,y:a.y},a.service??'Буферная ёмкость и отвод продукции.');
    }else{
      line(site,a);
      registerRoute(site,plan,{...a,reason:'Отвод свободного выпуска с сохранением приоритета переработки.'});
    }
  }
  for(const issue of repair.other){
    if(issue.code==='offline'||issue.code==='no-feed')continue;
    (issue.code==='outlet-offline'||issue.code==='internal-hydrogen'?plan.issues:plan.warnings).push(issue);
  }
}

function evaluate(plan,after,site){
  // A new refinery feed can change the dose after the first routing
  // pass. Display its allocated rate, retaining the installed pipe size.
  for(const r of plan.routes){
    const rate=after.cofeedRates.get(key(r.edgeId,r.material));
    if(rate!=null)r.rateTph=rate*HOUR;
  }
  const forecast=new Map();
  for(const p of after.inputs){
    const d=p.diagnostic;
    forecast.set(key(d.nodeId,d.material),d.suppliedTph);
    if(d.code==='partial'){
      // Spare nameplate capacity alone is not a failed startup.
      if(d.suppliedTph<d.requiredTph*.6)plan.warnings.push(d);
    }else if(d.code!=='supplied'){
      const paused=blockedSupplier(site,p);
      const detail=paused?' Проверьте отключённый источник '+paused.groupId+'.':
        d.code==='stalled'?' Проверьте источники и участки до этого входа.':
        !permitsSupply(site,d.material)?' Для автономной схемы требуется собственный источник.':
        !plan.options.imports||plan.options.allowedImports&&!plan.options.allowedImports.includes(d.material)?
          ' Новая внешняя поставка не разрешена.':' Проверьте пусковую подачу и недостающие входы предыдущих процессов.';
      plan.issues.push({...d,detail:d.detail+detail});
    }
  }
  for(const d of plan.diagnostics)if(d.existing)d.plannedTph=forecast.get(key(d.nodeId,d.material))??0;
}

export function planHookup(world,groupId=null,{imports=true,dispatch=true,allowedImports=null,producer=null}={}){
  groupId=typeof groupId==='string'?groupId:groupId?.id??null;
  const options={imports:!!imports,dispatch:!!dispatch,allowedImports:allowedImports==null?null:[...new Set(allowedImports)]};
  const plan={groupId,options,status:'empty',cost:0,processCount:0,diagnostics:[],issues:[],warnings:[],
    builds:[],routes:[],steps:[],diversions:[]};
  if(groupId&&!world.groups.some(g=>g.id===groupId)){
    plan.issues.push(note(groupId,'missing-group','Установка отсутствует на площадке.'));
    plan.status='blocked';
    return plan;
  }
  if(!world.groups.length)return plan;
  const site=studyCopy(world);
  if(producer){
    const {type,capacityTph,nodeId,material}=producer;
    const target=site.nodes.find(n=>n.id===nodeId);
    if(groupId||!target||site.groups.some(g=>g.type===type)||!type.startsWith('card:')||
      !feedRegister[material]?.producers.some(p=>p.type===type))throw new Error('Обновите варианты производства.');
    const size=quoteProcessSize(type,capacityTph,site);
    const point=terminalPosition(site,target,size,-1);
    options.producer={type,capacityTph,nodeId,material};
    registerBuild(site,plan,type,material,point,'Производство на НПЗ · '+MATERIALS[material]+'. Мощность по сырью · '+size.basisLabel+'.',size);
  }
  equipment(site,plan);
  plan.diagnostics.push(...plan.issues);
  const initial=demand(site,groupId);
  plan.diagnostics.push(...initial.inputs.map(p=>p.diagnostic));
  const after=reclaim(site,plan,feed(site,plan));
  evaluate(plan,after,site);
  const repair=planOutletRepair(site,groupId,steady);
  discharge(site,plan,repair);
  const linked=groupId&&site.edges.some(e=>!e.groupId&&site.nodes.some(n=>n.groupId===groupId&&(n.id===e.from||n.id===e.to)));
  if(!plan.processCount&&!plan.steps.length&&!plan.issues.length&&!linked){
    plan.issues.push(note(groupId,'no-process','Нет установленного процесса с потребностью в этом потоке.'));
  }
  plan.status=plan.steps.length?(plan.cost<=availableFunds(world)?'ready':'budget'):plan.issues.length?'blocked':'complete';
  return plan;
}

export function applyHookup(world,approved){
  if(!approved)throw new Error('Сначала откройте план обвязки.');
  const plan=planHookup(world,approved.groupId,approved.options);
  if(JSON.stringify(approved)!==JSON.stringify(plan))
    throw new Error('Схема или условия изменились. Обновите план обвязки.');
  const addedGroups=[],addedEdges=[];
  if(plan.status==='ready'){
    // Replaying the validated operations is synchronous. Use regular engine
    // entry points so compatibility, capital, history and graph invalidation
    // behave exactly as with manual placement.
    for(const step of plan.steps){
      if(step.build!==undefined){
        const b=plan.builds[step.build],size=b.type==='import:crude'||b.type.startsWith('card:')?{capacityTph:b.capacityTph}:{};
        addedGroups.push(buildGroup(world,b.type,b.x,b.y,size).id);
      }else addedEdges.push(line(world,plan.routes[step.route]).id);
    }
    for(const e of world.edges)if(plan.diversions.includes(e.id))e.priority='surplus';
  }
  return {...plan,addedGroups,addedEdges};
}

// Only show a greenfield supply alternative after a second study actually
// connects the new unit to one of the deficits in the approved search scope.
// Planning the whole plant is essential here: both upstream feed and new
// downstream coproducts sit outside the original consumer's boundary.
export function productionAlternatives(world,base){
  if(base.options.producer)return [];
  const sources=new Set(base.builds.filter(b=>b.type.startsWith('import:')).map(b=>b.groupId));
  const deficits=base.diagnostics.filter(d=>d.code==='missing'&&(d.plannedTph<=EPS||
    base.routes.some(r=>r.to===d.nodeId&&r.inputMaterial===d.material&&sources.has(r.fromGroup))));
  const targets=new Map(),nodes=new Map(world.nodes.map(n=>[n.id,n]));
  for(const d of deficits){
    const node=nodes.get(d.nodeId);
    if(!node)continue;
    const ports=portMaterials(node,'inputs');
    for(const row of feedRegister){
      if(intakeMaterial(node,row.material,ports)!==d.material)continue;
      for(const p of row.producers){
        if(!p.type.startsWith('card:'))continue;
        if(!targets.has(p.type))targets.set(p.type,[]);
        targets.get(p.type).push({nodeId:node.id,material:row.material,requiredTph:d.requiredTph});
      }
    }
  }
  if(!targets.size)return [];
  const duties=constructionDuties(world,planProcessRoutes(world,null,steady));
  const choices=newProcesses(world,null,duties,targets);
  const proposals=[];
  for(const c of choices){
    const {type,capacityTph}=c.action;
    const {nodeId,material}=targets.get(type)[0];
    const producer={type,capacityTph,nodeId,material};
    const plan=planHookup(world,null,{...base.options,producer});
    const unit=plan.builds[0];
    if(plan.status!=='ready'||plan.issues.some(d=>d.groupId===unit.groupId))continue;
    const supply=plan.routes.filter(r=>r.fromGroup===unit.groupId&&targets.get(type).some(t=>t.nodeId===r.to&&t.material===r.material));
    if(!supply.length||!supply.some(r=>r.to===producer.nodeId&&r.material===producer.material))continue;
    const imports=new Set(plan.builds.filter(b=>b.type.startsWith('import:')).map(b=>b.groupId));
    // Exclude loops and schemes that have to purchase the new primary feed.
    if(plan.routes.some(r=>r.toGroup===unit.groupId&&imports.has(r.fromGroup)&&
      (r.inputMaterial===M[c.material]||supply.some(s=>s.material===r.material))))continue;
    if(!plan.diagnostics.some(d=>d.groupId===unit.groupId&&d.material===M[c.material]&&d.plannedTph>EPS))continue;
    proposals.push({title:c.title,reason:c.reason,plan,supply});
  }
  return proposals;
}

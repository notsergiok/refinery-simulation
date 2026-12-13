import {constructionCost} from './construction.mjs';
import {createEmptyWorld,buildGroup,connect,setSourceQuality,installTrain} from './engine.mjs';
import {M,MATERIALS,MATERIAL_PHASES,OPERATING_HOURS} from './scenario-data.mjs';
import {crudeAssays} from './model/assays.mjs';
import {refineryPlan} from './reference-design.mjs';
import {resetLedger} from './game-ledger.mjs';
import {initialReferenceLayout} from './reference-layout.mjs';
import {referenceLabel} from './reference-labels.mjs';
import {applySchemeLayout} from './scheme-optimizer.mjs';

const year=8640*3600,rate=kt=>kt*1000/year,EPS=1e-7;

// Indicative transfer temperatures (°C) at the delivery port after product
// cooling or stabilization. These are not reaction or furnace temperatures.
const deliveryC={
  desalted:125,brine:55,atmosphericResidue:335,vacuumResidue:150,vgo:110,
  naphtha:40,kerosene:60,distillate:75,cokerHeavy:150,oilDistillate:95,
  bitumen:165,baseOil:70,lubeOil:45,electrodePitch:155,slackWax:68,
  deSulfurResidue:110,bunkerFuel:70,steam:184,flueGas:155,deminWater:35,
  acidGas:48,hydrogen:35,fuelGas:38,lpg:35,richGas:38,sulfur:45,
  gasoline:30,finishedDiesel:35,sweetKerosene:34,ts1:28,jetA1:28
};
const zones={smr:'gas',utilities:'energy',demin:'water',water:'effluent',claus:'recovery'};
const stages={
  reactor:['Подогрев шихты','Реактор','Сепарация и стабилизация'],
  desalter:['Смеситель промывной воды','Электродегидратор','Отстойник нефти'],
  column:['Питающая секция','Ректификационная колонна','Конденсация и отбор'],
  drum:['Печь коксования','Коксовые камеры','Фракционирование'],
  filter:['Подготовка питания','Секция очистки','Сбор очищенной фракции'],
  furnace:['Подготовка сырья','Высокотемпературная печь','Охлаждение продуктов'],
  mixer:['Узел дозирования','Поточный смеситель','Контроль качества']
};
const jetPolishing=['Фильтрация и осушка','Фильтр-водоотделитель','Контроль качества авиатоплива'];
const jetTreating=['Отбор керосинового погона','Реактор гидроочистки','Стабилизация керосина'];
const apparatus={
  'blend-ts1':jetPolishing,'blend-jetA1':jetPolishing,
  utilities:['Топливная рампа','Печи и парогенераторы','Паровой коллектор'],
  smr:['Предриформинг','Трубчатая печь и конверсия CO','КЦА водорода'],
  electrodes:['Приготовление массы и пресс','Обжиг и графитация','Контроль и упаковка'],
  claus:['Печь Клауса','Каталитические ступени','Конденсатор серы'],
  fcc:['Подготовка вакуумного газойля','Лифт-реактор и регенератор','Главный фракционатор'],
  steamCracker:['Испарение сырья','Печи пиролиза','Газоразделение и очистка'],
  asphalt:['Подготовка остатка','Колонна окисления','Охлаждение битума'],
  hydrocrack:['Компримирование и смешение','Каскад гидрокрекинга','Газосепарация и ректификация'],
  water:['Отстойник','Флотация и фильтрация','Возврат в оборотную сеть']
};
function specFor(s,world){
  const inputs=Object.entries(s.inputs).sort((a,b)=>s.grade?b[1]-a[1]:0);
  const basis=inputs[0][1],nominalRate=rate(basis)*1.08;
  const pairs=rows=>rows.map(([key,value])=>[M[key],value/basis]);
  const recipe={source:s.label,inputs:pairs(inputs),outputs:pairs(Object.entries(s.outputs)),primaryBasis:1,
    distillation:s.id.startsWith('atm'),cost:(s.shape==='mixer'?155:s.shape==='column'?490:890)*s.basis/basis,
    train:{id:s.id,deliveryC:Object.fromEntries(Object.keys(s.outputs).map(m=>[M[m],deliveryC[m]??35])),
      gridPower:s.gridPower,assay:s.assay,grade:s.grade,
      ...(s.lightJetShare?{lightJetShare:s.lightJetShare}:{}),
      ...(s.aviationCut?{aviationCut:s.aviationCut,crudeLine:s.crudeLine,removal:s.removal}:{}),
      ...(s.aviation?{aviation:true}:{}),
      electric:s.power*s.basis/basis,heat:s.heat*s.basis/basis,
      ...(s.generator?{generator:Object.fromEntries(Object.entries(s.generator).filter(([k])=>k!=='fuel').map(([k,v])=>[k,v/basis]))}:{})}};
  const [i]=recipe.inputs[0],[o,q]=recipe.outputs[0];
  const labels=s.aviationCut?jetTreating:apparatus[s.id]??stages[s.shape];
  const first=s.shape==='mixer'?'meter':s.shape==='desalter'?'mixer':s.shape==='drum'?'furnace':'exchanger';
  const last=MATERIAL_PHASES[o]==='solid'?'conveyor':s.shape==='mixer'?'meter':s.shape==='drum'?'column':'separator';
  function stage(key,label,equipmentType,x,ins,outs,flow,process='transfer'){
    return {key,label,equipmentType,x,y:0,inputs:ins,outputs:outs,process,nominalRate:flow,
      capacity:Math.max(10,flow*125),residence:6,description:s.label+' · '+label};
  }
  const inlet=stage('feed',labels[0],first,-205,[i],[i],nominalRate);
  const rx=stage('unit',labels[1],s.shape,0,recipe.inputs.map(r=>r[0]),recipe.outputs.map(r=>r[0]),nominalRate,'reaction');
  rx.recipe=recipe;
  rx.capacity=Math.max(rx.capacity,nominalRate*125*recipe.inputs.reduce((s,r)=>s+r[1],0));
  const outlet=stage('out',labels[2],last,205,[o],[o],nominalRate*q);
  const link=(from,to,m,k)=>({from,to,kind:MATERIAL_PHASES[m],materials:[m],throughput:k*nominalRate*1.2});
  const units=[inlet,rx,outlet],capacityTph=nominalRate*3600;
  const trainCount=Math.max(1,Math.ceil(capacityTph/(s.shape==='mixer'?230:520)));
  const cost=constructionCost(world,'train:'+s.id,capacityTph,undefined,recipe);
  const equipment=units.map(n=>({key:n.key,label:n.label,type:n.equipmentType,count:trainCount,parallel:trainCount,
    serial:1,sectionFeed:inputs[0][0],capacityPerUnitTph:n.nominalRate*3600/trainCount,
    source:'Сценарное число параллельных ниток по загрузке секции',method:'parallel'}));
  return {label:s.label,reference:'Проектные показатели · непрерывный режим',cost,width:610,height:236,
    nominalRate,units,links:[link('feed','unit',i,1),link('unit','out',o,q)],
    sizing:{capacityTph,designTph:rate(basis)*3600,installedTph:capacityTph,trainCount,equipment,cost,primary:inputs[0][0],basisLabel:MATERIALS[i]},
    externalMedia:{feed:{inputs:[i],outputs:[]},unit:{inputs:rx.inputs.slice(1),outputs:rx.outputs.slice(1)},out:{inputs:[],outputs:[o]}}};
}

// Every allocation terminates at a real physical port. Spot trades are the
// residue after internal demand and dedicated grade sales, never gross yield.
export function createReferenceWorld(mode,{layout=true}={}){
  const plan=refineryPlan(mode),world=createEmptyWorld();
  world.engineeringMode=true;
  world.reference={mode,version:2};
  world.studyBasis='continuous';
  world.sitePolicy={mode:'legacy',pools:false};
  const sellers=[],demands=[];
  const supply=(node,name,kt,service)=>sellers.push({node,name,kt,service,total:kt});
  const need=(node,name,kt,service,draw)=>demands.push({node,name,kt,service,draw});
  const nodes=g=>Object.fromEntries(world.nodes.filter(n=>n.groupId===g.id).map(n=>[n.key,n]));
  const point=(c,r)=>[c*845-5000,r*472-2650];
  let feeds=0,exits=0;
  function terminal(name,kt,product,gradeRow){
    const incoming=product===undefined;
    const pos=incoming?point(0,6+feeds++*.72):gradeRow!=null?point(11,gradeRow):
      point(12+Math.floor(exits/14)*.65,(exits++%14)*.75);
    const type=(incoming?'import:':'dispatch:')+name;
    const g=buildGroup(world,type,...pos),n=nodes(g);
    const load=rate(kt);
    g.label=product?'Отгрузка · '+product:g.label;
    if(product){g.productLabel=product;n.account.label=product+' · '+n.account.label;n.buffer.label='Парк · '+product;}
    for(const stage of Object.values(n)){
      stage.nominalRate=load;
      stage.capacity=Math.max(stage.capacity,load*(stage===n.buffer?7200:100));
    }
    for(const e of world.edges)if(e.groupId===g.id){
      e.throughput=load*1.25;e.cellCapacity=e.throughput*e.transit/4;
    }
    if(incoming)supply(n.buffer,name,kt);
    else need(n.buffer,name,kt);
  }
  for(const [j,key] of ['urals','eagleFordCondensate'].entries()){
    const g=buildGroup(world,'source',...point(0,j?4:1),{capacityTph:15e6/OPERATING_HOURS});
    const {inlet,out}=nodes(g);
    // Parallel crude tanks share the on-stream duty. With one tank isolated
    // the other remains available, up to its own hydraulic limit.
    inlet.equalBranches=true;
    g.label=j?'Приём II · Eagle Ford Condensate':'Приём I · нефть западносибирская';
    inlet.assayName=key;
    inlet.label=j?'Линия II · Eagle Ford Condensate':'Линия I · Urals';
    inlet.setting=OPERATING_HOURS/8640;
    setSourceQuality(world,inlet.id,crudeAssays[key]);
    supply(out,'crude',15000);
  }
  for(const step of plan.steps){
    const spec=specFor(step,world),g=installTrain(world,'train:'+step.id,...point(step.col,step.row),spec);
    const {feed,unit,out}=nodes(g);
    if(zones[step.id])g.offsiteZone=zones[step.id];
    for(const [m,kt] of Object.entries(step.inputs)){
      // Keep both atmospheric sources and both fuel qualities segregated.
      const service=step.aviationCut&&m!=='hydrogen'?'atm'+step.crudeLine:step.aviation?step.grade:undefined;
      const draw=step.aviationCut&&({heavyNaphtha:'150–180',distillate:'240–290',
        kerosene:step.aviationCut==='ts1'?'180–230':'180–240'})[m];
      need(M[m]===feed.inputs[0]?feed:unit,m,kt,service,draw);
    }
    for(const [m,kt] of Object.entries(step.outputs)){
      const service=m==='sweetKerosene'?step.aviationCut:step.id;
      supply(M[m]===out.outputs[0]?out:unit,m,kt,service);
    }
    if(step.grade)terminal(Object.keys(step.outputs)[0],Object.values(step.outputs)[0],step.product,step.row);
  }
  const dedicated=new Set(plan.steps.filter(s=>s.grade).flatMap(s=>Object.keys(s.outputs)));
  for(const [m,t] of Object.entries(plan.balance)){
    if(t<-EPS&&m!=='crude')terminal(m,-t);
    if(t>EPS&&!dedicated.has(m)){
      if(m==='hydrogen')throw Error('Водород не направляется на отгрузку');
      terminal(m,t,'');
    }
  }
  for(const target of demands){
    for(const source of sellers){
      if(target.kt<EPS)break;
      if(source.kt<EPS||source.name!==target.name||source.node.groupId===target.node.groupId)continue;
      if(target.service&&source.service!==target.service)continue;
      const m=M[source.name],kt=Math.min(source.kt,target.kt);
      const edge=connect(world,source.node.id,target.node.id,MATERIAL_PHASES[m],[m],{throughput:rate(kt)});
      // The 240–290 °C side draw is a fixed part of the atmospheric
      // distillate cut. Both outlets scale together at reduced throughput.
      if(target.draw&&m===M.distillate)edge.drawFraction=kt/source.total;
      edge.label=target.draw?'Погон '+target.draw+' °C':(m===M.sweetKerosene?MATERIALS[m]+' · '+(target.service==='ts1'?'ТС-1':'Jet A-1'):MATERIALS[m]);
      source.kt-=kt;target.kt-=kt;
    }
    if(target.kt>EPS)throw Error('Не подано на '+target.node.id+' · '+target.name+' '+target.kt);
  }
  if(sellers.some(x=>x.kt>EPS))throw Error('Не распределены потоки');
  world.cash=1e9;
  world.construction=0;delete world.moneyRounding;
  resetLedger(world);
  for(const g of world.groups)g.shortLabel=referenceLabel(g,mode);
  const drawing=layout&&initialReferenceLayout(world);
  if(drawing)applySchemeLayout(world,drawing);
  return world;
}

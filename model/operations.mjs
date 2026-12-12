// Dynamic operating model. Inventory and the cumulative ledgers use tonnes,
// working rates use tonnes of primary feed per hour, and durations use hours.
import {processes,sizeEquipment as catalogueSize} from './catalog.mjs';
import {makeStream,mixStreams,transform,processCharge} from './quality.mjs';
import {energyBalance} from './energy.mjs';

const EPS=1e-10;
const resources=['electricityMW','fuelMW','coolingMW'];
const own=(o,k)=>Object.hasOwn(o,k);
const sum=list=>list.reduce((a,b)=>a+b,0);
const add=(o,k,n)=>{o[k]=(o[k]??0)+n;};

function number(x,label,positive=false){
  if(!Number.isFinite(x)||x<0||(positive&&x===0))throw new RangeError('Недопустимое значение '+label);
  return x;
}
function count(x,label){
  if(!Number.isSafeInteger(x)||x<1)throw new RangeError('Требуется целое положительное число '+label);
  return x;
}
function processSpec(value){
  const spec=typeof value==='string'&&own(processes,value)?processes[value]:value;
  if(!spec?.equipment?.length||!spec.modes?.normal||!spec.maintenance)throw new RangeError('Неизвестный технологический паспорт');
  return spec;
}
function maintenance(base,patch={}){
  const spec={...base,...patch};
  return {runHours:number(spec.runHours,'межремонтный пробег',true),plannedHours:number(spec.plannedHours,'длительность ремонта',true),
    restartHours:number(spec.restartHours,'пуск'),shutdownHours:number(spec.shutdownHours??Math.min(4,spec.restartHours/2),'останов')};
}

// Bring the catalogue's installed train, vessel and skid sizes into the
// dynamic unit unchanged. Optional project auxiliaries are specified as
// parallel machines of a chosen catalogue/vendor size, e.g. 50 t/h pumps.
export function sizeEquipment(value,targetTph,options={}){
  const spec=processSpec(value),target=number(targetTph??spec.nominalTph,'проектная производительность',true);
  const design=catalogueSize(spec.id,target,options),terms=new Map();
  for(const item of design.equipment){
    const group=item.parallelGroup??item.id;
    if(!terms.has(group))terms.set(group,[]);
    terms.get(group).push(item);
  }
  const banks=[...terms].map(([group,items])=>{
    const first=items[0],required=count(first.groupRequiredPerTrain??first.requiredPerTrain,group);
    const slots=items.flatMap(item=>Array(count(item.installedPerTrain,item.id)).fill(item));
    return {group,label:first.label,type:first.type,items:slots.map(i=>i.id),required,installed:slots.length,
      minAvailable:first.requiredForContinuousServicePerTrain??1,alternating:first.groupMode==='alternating',
      unitCapacityTph:first.unitCapacityTph};
  });
  const aux=options.auxiliaries??[];
  for(const a of aux){
    if(typeof a.id!=='string'||!a.id||banks.some(b=>b.group===a.id))throw new RangeError('Повтор группы оборудования');
    const each=number(a.unitCapacityTph,'типоразмер насоса',true);
    const required=Math.ceil(design.installedTph/design.trainCount/each-EPS);
    const spare=a.standbyPerTrain??0;
    if(!Number.isSafeInteger(spare)||spare<0)throw new RangeError('Некорректный резерв аппаратов');
    banks.push({group:a.id,label:a.label??a.id,type:a.type??'pump',items:[a.id],required,installed:required+spare,
      minAvailable:1,alternating:false,unitCapacityTph:each});
  }
  return {process:spec.id,targetTph:target,installedTph:design.installedTph,trainCount:design.trainCount,banks,
    sizingMethod:design.method,mechanicalCapacityTph:design.trainCount*Math.min(...banks.map(b=>b.required*b.unitCapacityTph))};
}

function machine(id,label,spec,extra={}){
  return {id,label,...extra,status:'available',remainingHours:0,runHours:0,totalRunHours:0,
    repairs:0,statusHours:{},manualHold:false,repairPending:false,maintenance:spec};
}
function transition(machine,status,hours){
  machine.status=status;machine.remainingHours=hours;
}
function settleMachine(m){
  for(let i=0;i<5;i++){
    if(m.status==='available' && (m.repairPending||m.manualHold||m.runHours>=m.maintenance.runHours-EPS)){
      if(m.runHours>=m.maintenance.runHours-EPS)m.repairPending=true;
      transition(m,'shutdown',m.maintenance.shutdownHours);
    }else if(m.status==='shutdown'&&m.remainingHours<=EPS){
      if(m.repairPending)transition(m,'repair',m.maintenance.plannedHours);
      else if(m.manualHold)transition(m,'offline',0);
      else transition(m,'startup',m.maintenance.restartHours);
    }else if(m.status==='repair'&&m.remainingHours<=EPS){
      m.repairs++;m.runHours=0;m.repairPending=false;
      transition(m,m.manualHold?'offline':'startup',m.manualHold?0:m.maintenance.restartHours);
    }else if(m.status==='offline'&&m.repairPending)transition(m,'repair',m.maintenance.plannedHours);
    else if(m.status==='offline'&&!m.manualHold)transition(m,'startup',m.maintenance.restartHours);
    else if(m.status==='startup'&&m.remainingHours<=EPS)transition(m,'available',0);
    else break;
  }
}
function ageMachine(m,hours,onDuty){
  add(m.statusHours,m.status==='available'?(onDuty?'duty':'standby'):m.status,hours);
  if(m.status==='available'&&onDuty){m.runHours+=hours;m.totalRunHours+=hours;}
  else if(m.remainingHours>0)m.remainingHours=Math.max(0,m.remainingHours-hours);
  settleMachine(m);
}
function getUnit(state,id){
  const unit=state.units.find(u=>u.id===id);
  if(!unit)throw new RangeError('Неизвестная установка '+id);
  return unit;
}
function getMachine(state,owner,id){
  const u=[...state.units,...state.services].find(u=>u.id===owner);
  const m=u?.equipment.find(m=>m.id===id);
  if(!m)throw new RangeError('Неизвестный аппарат '+owner+' / '+id);
  return m;
}
export function scheduleMaintenance(state,owner,id){
  getMachine(state,owner,id);flushPending(state);
  const m=getMachine(state,owner,id);m.repairPending=true;settleMachine(m);
}
export function setEquipmentOnline(state,owner,id,online){
  if(typeof online!=='boolean')throw new TypeError('Укажите состояние аппарата');
  getMachine(state,owner,id);flushPending(state);
  const m=getMachine(state,owner,id);m.manualHold=!online;settleMachine(m);
}
export function scheduleTurnaround(state,id){getUnit(state,id);flushPending(state);getUnit(state,id).turnaroundPending=true;}
export function setUnitOnline(state,id,online){
  if(typeof online!=='boolean')throw new TypeError('Укажите состояние установки');
  getUnit(state,id);flushPending(state);getUnit(state,id).online=online;
}
function modeLoad(process,mode,load){
  if(!own(process.modes,mode))throw new RangeError('Неизвестный режим '+mode);
  const operating=process.modes[mode];
  number(load,'загрузка');
  if(load>operating.maxLoad||load<operating.minLoad)throw new RangeError('Задание вне рабочего диапазона режима');
}
export function setOperatingMode(state,id,mode,load){
  const unit=getUnit(state,id),target=load??Math.min(1,processes[unit.process].modes[mode]?.maxLoad??1);
  modeLoad(processes[unit.process],mode,target);flushPending(state);
  Object.assign(getUnit(state,id),{mode,load:target});
}
function ports(tanks,streams,provided={},side){
  for(const m of Object.keys(provided))if(!own(streams,m))throw new RangeError('Лишняя среда '+m+' / '+side);
  return Object.fromEntries(Object.keys(streams).map(m=>{
    const id=provided[m]??m;
    if(!own(tanks,id)||tanks[id].material!==m)throw new RangeError('Нужна ёмкость для потока '+side+' / '+m);
    return [m,id];
  }));
}
function createUnit(input,tanks){
  const p=processSpec(input.process),mode=input.mode??'normal';
  const size=sizeEquipment(p,input.capacityTph,input.sizing);
  const load=input.load??Math.max(p.modes[mode]?.minLoad??0,Math.min(size.targetTph/size.installedTph,p.modes[mode]?.maxLoad??1));
  modeLoad(p,mode,load);
  const byId=new Map([...p.equipment,...(input.sizing?.auxiliaries??[])].map(e=>[e.id,e])),equipment=[];
  for(let t=0;t<size.trainCount;t++)for(const bank of size.banks)for(let i=0;i<bank.installed;i++){
    const e=byId.get(bank.items[i%bank.items.length]);
    equipment.push(machine((t+1)+'/'+bank.group+'/'+(i+1),e.label??e.id,
      maintenance({...p.maintenance,...e.maintenance},input.equipmentMaintenance?.[e.id]),
      {train:t,group:bank.group,sourceId:e.id,capacityTph:bank.unitCapacityTph}));
  }
  for(const id of Object.keys(input.equipmentMaintenance??{}))if(!byId.has(id))throw new RangeError('Неизвестный аппарат '+id);
  const cycle=maintenance(p.maintenance,input.maintenance);
  const initial=input.initialPhase??'stopped';
  if(!['stopped','running'].includes(initial))throw new RangeError('Неизвестная начальная фаза');
  return {id:input.id,process:p.id,mode,load,online:input.online!==false,phase:initial,remainingHours:0,
    ...size,equipment,maintenance:cycle,inputs:ports(tanks,p.inputs,input.inputs,'вход'),
    outputs:ports(tanks,p.outputs,input.outputs,'выход'),campaignHours:number(input.campaignHours??0,'кампания'),
    rampHours:number(input.rampHours??cycle.restartHours/2,'набор нагрузки'),phaseHours:{},
    drumCycleHours:number(input.drumCycleHours??12,'цикл камер',true),reason:null,starts:0,runHours:0,hoursSinceMaintenance:0,shutdownCount:0,turnarounds:0,turnaroundPending:false,
    processedT:0,actualTph:0,availableTph:0,lastDuty:[],consumedT:{},producedT:{}};
}
function createService(s){
  if(!resources.includes(s.resource))throw new RangeError('Неизвестная сеть ОЗХ '+s.resource);
  const installed=count(s.count,'количество ОЗХ'),duty=count(s.requiredCount??installed,'рабочие агрегаты ОЗХ');
  if(duty>installed)throw new RangeError('Рабочих агрегатов больше, чем установлено');
  const mw=number(s.unitCapacityMW,'мощность ОЗХ',true),cycle=maintenance(s.maintenance);
  return {id:s.id,resource:s.resource,requiredCount:duty,unitCapacityMW:mw,
    equipment:Array.from({length:installed},(_,i)=>machine(String(i+1),s.label??s.id,cycle)),
    suppliedMWh:0,availableMW:0};
}
function boundary(list,tanks){
  return (list??[]).map(b=>{
    if(!own(tanks,b.tank))throw new RangeError('Неизвестный резервуар '+b.tank);
    const start=number(b.startHour??0,'начало окна'),end=b.endHour==null?null:number(b.endHour,'конец окна');
    if(end!=null&&end<=start)throw new RangeError('Пустое окно поставки');
    return {tank:b.tank,tph:number(b.tph,'расход'),startHour:start,endHour:end,
      quality:makeStream(tanks[b.tank].material,1,b.quality??{})};
  });
}
export function createOperations(config){
  const tanks=Object.fromEntries(Object.entries(config.tanks??{}).map(([id,t])=>{
    const capacityT=number(t.capacityT,id+' вместимость',true),stockT=number(t.stockT??0,id+' запас');
    if(!id||stockT>capacityT)throw new RangeError('Некорректная ёмкость '+id);
    const quality=makeStream(t.material,1,t.quality??{});
    return [id,{material:t.material,capacityT,stockT,quality}];
  }));
  const units=(config.units??[]).map(u=>createUnit(u,tanks)),services=(config.services??[]).map(createService);
  const ids=[...units,...services].map(o=>o.id);
  if(ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length)throw new RangeError('Нужны уникальные обозначения установок и ОЗХ');
  const utilities={...(config.utilities??{})};
  for(const [r,mw] of Object.entries(utilities)){if(!resources.includes(r))throw new RangeError('Неизвестная сеть '+r);number(mw,r);}
  const initialT=sum(Object.values(tanks).map(t=>t.stockT));
  const initialSulfurT=sum(Object.values(tanks).map(t=>t.stockT*t.quality.sulfurWtPct/100));
  return {version:1,stepHours:number(config.stepHours??.25,'шаг времени',true),elapsedHours:0,pendingHours:0,
    tanks,units,services,utilities,deliveries:boundary(config.deliveries,tanks),shipments:boundary(config.shipments,tanks),
    ledger:{initialT,initialSulfurT,receivedT:{},shippedT:{},refusedT:{},unfilledT:{},receivedSulfurT:0,shippedSulfurT:0,energyMWh:{}},ticks:0};
}
function put(tank,mass,quality){
  if(mass<=0)return;
  if(tank.stockT>EPS)tank.quality=mixStreams([{...tank.quality,tph:tank.stockT},{...quality,tph:mass}]);
  else tank.quality=quality;
  tank.quality={...tank.quality,tph:1};tank.stockT+=mass;
}
function moveBoundary(state,type,h){
  const incoming=type==='deliveries',L=state.ledger;
  for(const b of state[type]){
    const duration=Math.max(0,Math.min(state.elapsedHours+h,b.endHour??Infinity)-Math.max(state.elapsedHours,b.startHour));
    const requested=b.tph*duration,t=state.tanks[b.tank];
    const actual=Math.min(requested,Math.max(0,incoming?t.capacityT-t.stockT:t.stockT));
    add(incoming?L.receivedT:L.shippedT,t.material,actual);
    add(incoming?L.refusedT:L.unfilledT,t.material,requested-actual);
    if(incoming){L.receivedSulfurT+=actual*b.quality.sulfurWtPct/100;put(t,actual,b.quality);}
    else{L.shippedSulfurT+=actual*t.quality.sulfurWtPct/100;t.stockT-=actual;}
  }
}

// A train cannot borrow the reactor from a separate train. Ready spare
// machines are selected only after the required duty positions are lost.
function trainDuties(unit,mode){
  const trains=[];
  for(let train=0;train<unit.trainCount;train++){
    const groups=unit.banks.map(b=>{
      let available=unit.equipment.filter(m=>m.train===train&&m.group===b.group&&m.status==='available');
      if(available.length<b.minAvailable)available=[];
      if(b.alternating&&available.length>1){
        const turn=Math.floor(unit.runHours/unit.drumCycleHours)%available.length;
        available=[...available.slice(turn),...available.slice(0,turn)];
      }
      const ready=available.slice(0,b.required);
      return {ready,capacity:sum(ready.map(m=>m.capacityTph))*mode.maxLoad};
    });
    trains.push({groups,capacity:Math.min(...groups.map(g=>g.capacity))});
  }
  return trains.sort((a,b)=>b.capacity-a.capacity);
}
function dispatchTrains(trains,wanted,minimum,overload){
  const ready=trains.filter(t=>t.capacity>=minimum-EPS);
  let cap=0,rate=0,take=0;
  for(let i=0;i<ready.length&&(i+1)*minimum<=wanted+EPS;i++){
    cap+=ready[i].capacity;
    const achievable=Math.min(wanted,cap);
    if(achievable>rate){rate=achievable;take=i+1;}
  }
  const active=new Set();let left=rate;
  for(let i=0;i<take;i++){
    const train=ready[i],duty=Math.min(train.capacity,left-minimum*(take-i-1));
    for(const g of train.groups){
      let share=duty;
      for(const m of g.ready)if(share>EPS){active.add(m.id);share-=m.capacityTph*overload;}
    }
    left-=duty;
  }
  return {rate,active};
}
function stopUnit(u,why){
  if(u.phase!=='shutdown'){u.phase='shutdown';u.remainingHours=u.maintenance.shutdownHours;u.shutdownCount++;}
  u.reason=why;
}
function stage(u,name,hours){u.phase=name;u.remainingHours=hours;}
function operatingRate(state,u,available,h,left){
  const p=processes[u.process],mode=p.modes[u.mode],requested=u.installedTph*u.load,min=u.installedTph/u.trainCount*mode.minLoad;
  const assays=Object.fromEntries(Object.keys(p.inputs).map(m=>[m,state.tanks[u.inputs[m]].quality]));
  const charge=processCharge(p,assays,mode);
  const feedLimit=Math.min(...Object.entries(charge).map(([m,s])=>state.tanks[u.inputs[m]].stockT/(s.tph*h)));
  const feedHours=feedLimit*h/requested;
  if(available<min-EPS||feedLimit<min-EPS)
    return {rate:0,min,requested,feedHours,reason:available<min-EPS?'equipment':'feed'};
  const {outputs:yields,hydrotreating}=transform(p,charge,mode),thermal=energyBalance(p,charge,yields,mode);
  const contactLimit=u.installedTph*(hydrotreating?.maxLoadFraction??mode.maxLoad);
  const deltas={};
  for(const [m,s] of Object.entries(yields))add(deltas,u.outputs[m],s.tph);
  for(const [m,s] of Object.entries(charge))add(deltas,u.inputs[m],-s.tph);
  let room=Infinity;
  for(const [id,q] of Object.entries(deltas))if(q>EPS){
    const t=state.tanks[id];room=Math.min(room,Math.max(0,t.capacityT-t.stockT)/(h*q));
  }
  const demand={electricityMW:Math.max(0,thermal.electricityMW-thermal.generatedMW),fuelMW:thermal.fuelMW,coolingMW:thermal.coolingMW};
  const utility=Math.min(Infinity,...resources.filter(r=>demand[r]>0).map(r=>left[r]/demand[r]));
  let rate=Math.min(available,requested,feedLimit,room,utility,contactLimit);
  const reason=room<min-EPS?'storage':utility<min-EPS?'utilities':null;
  if(reason)rate=0;
  return {rate,min,requested,feedHours,reason,yields,thermal,charge};
}
function unitTick(state,u,h,left,power){
  for(const m of u.equipment)settleMachine(m);
  const p=processes[u.process],trains=trainDuties(u,p.modes[u.mode]);
  const trainMinimum=u.installedTph/u.trainCount*p.modes[u.mode].minLoad;
  u.availableTph=sum(trains.filter(t=>t.capacity>=trainMinimum-EPS).map(t=>t.capacity));
  u.actualTph=0;let active=new Set();
  if(u.hoursSinceMaintenance>=u.maintenance.runHours-EPS)u.turnaroundPending=true;
  if((!u.online||u.turnaroundPending)&&!['repair','shutdown','stopped'].includes(u.phase))
    stopUnit(u,u.turnaroundPending?'turnaround':'operator');
  // Zero-duration transitions may complete at the current clock boundary.
  for(let n=0;n<6;n++){
    if(u.phase==='shutdown'&&u.remainingHours<=EPS)stage(u,'stopped',0);
    else if(u.phase==='repair'&&u.remainingHours<=EPS){u.turnarounds++;u.hoursSinceMaintenance=0;u.turnaroundPending=false;stage(u,'stopped',0);}
    else if(u.phase==='stopped'&&u.turnaroundPending)stage(u,'repair',u.maintenance.plannedHours);
    else if(u.phase==='startup'&&u.remainingHours<=EPS)stage(u,'ramp',u.rampHours);
    else if(u.phase==='ramp'&&u.remainingHours<=EPS)stage(u,'running',0);
    else break;
  }
  if(!['shutdown','repair'].includes(u.phase)&&u.online){
    const op=operatingRate(state,u,u.availableTph,h,left);
    if(u.phase==='stopped'){
      if(!op.reason && op.feedHours+EPS>=u.campaignHours){
        stage(u,'startup',u.maintenance.restartHours);u.starts++;u.reason=null;
        if(!u.remainingHours)stage(u,u.rampHours?'ramp':'running',u.rampHours);
      }else u.reason=op.reason??'accumulating';
    }
    if(['running','ramp'].includes(u.phase)){
      if(op.reason){stopUnit(u,op.reason);}
      else{
        let rate=op.rate;
        if(u.phase==='ramp'&&u.rampHours>0){
          const progress=Math.min(1,1-Math.max(0,u.remainingHours-h/2)/u.rampHours);
          rate=Math.min(rate,op.min+(op.requested-op.min)*progress);
        }
        const dispatched=dispatchTrains(trains,rate,op.min,p.modes[u.mode].maxLoad);
        rate=dispatched.rate;active=dispatched.active;
        const mass=rate*h;
        for(const [m,s] of Object.entries(op.charge)){
          const q=s.tph,t=state.tanks[u.inputs[m]];
          t.stockT=Math.max(0,t.stockT-mass*q);add(u.consumedT,m,mass*q);
        }
        for(const [m,s] of Object.entries(op.yields)){
          put(state.tanks[u.outputs[m]],mass*s.tph,s);add(u.producedT,m,mass*s.tph);
        }
        for(const r of resources)left[r]-=rate*op.thermal[r];
        left.electricityMW+=rate*op.thermal.generatedMW;
        power.gross+=rate*op.thermal.electricityMW;power.generated+=rate*op.thermal.generatedMW;
        for(const field of ['fuelMW','coolingMW','heatingMW','generatedMW','residualMW'])
          add(state.ledger.energyMWh,field.replace(/MW$/,'MWh'),rate*op.thermal[field]*h);
        u.actualTph=rate;u.processedT+=mass;u.runHours+=h;u.hoursSinceMaintenance+=h;u.reason=null;
      }
    }
  }else if(u.phase==='stopped'&&!u.online)u.reason='operator';
  u.lastDuty=[...active];add(u.phaseHours,u.phase,h);
  if(u.remainingHours>0)u.remainingHours=Math.max(0,u.remainingHours-h);
  for(const m of u.equipment)ageMachine(m,h,active.has(m.id));
}
function runInterval(s,h){
  moveBoundary(s,'deliveries',h);
  const left=Object.fromEntries(resources.map(r=>[r,s.utilities[r]??Infinity])),provided={};
  for(const service of s.services){
    for(const m of service.equipment)settleMachine(m);
    service.availableMW=Math.min(service.requiredCount,service.equipment.filter(m=>m.status==='available').length)*service.unitCapacityMW;
    add(provided,service.resource,service.availableMW);
  }
  for(const r of Object.keys(provided))left[r]=Math.min(left[r],provided[r]);
  const start={...left},power={gross:0,generated:0};
  // Dispatch available on-site generation before allocating grid imports.
  // Fuel received from a later process enters its tank for the next interval.
  const generator=u=>processes[u.process].utilities.generatedKWhPerT>0;
  for(const unit of [...s.units.filter(generator),...s.units.filter(u=>!generator(u))])unitTick(s,unit,h,left,power);
  const local=Math.min(power.gross,power.generated),purchased=power.gross-local;
  add(s.ledger.energyMWh,'grossElectricityMWh',power.gross*h);
  add(s.ledger.energyMWh,'localElectricityMWh',local*h);
  add(s.ledger.energyMWh,'electricityMWh',purchased*h);
  add(s.ledger.energyMWh,'exportElectricityMWh',(power.generated-local)*h);
  const used=Object.fromEntries(Object.keys(provided).map(r=>[r,r==='electricityMW'?purchased:Math.max(0,start[r]-left[r])]));
  for(const service of s.services){
    const q=Math.min(used[service.resource],service.availableMW);used[service.resource]-=q;service.suppliedMWh+=q*h;
    let needed=Math.ceil(q/service.unitCapacityMW-EPS);
    for(const m of service.equipment){const duty=m.status==='available'&&needed>0;if(duty)needed--;ageMachine(m,h,duty);}
  }
  moveBoundary(s,'shipments',h);
}
// Contracts are half-open in physical time. No material arriving after a
// dispatch contract closes can satisfy it, even within one reporting tick.
function runUntil(s,end){
  const windows=[...s.deliveries,...s.shipments];
  while(s.elapsedHours<end){
    let h=end-s.elapsedHours;
    const before=value=>{if(value>EPS&&value<h-EPS)h=value;};
    for(const contract of windows){
      before(contract.startHour-s.elapsedHours);
      if(contract.endHour!==null)before(contract.endHour-s.elapsedHours);
    }
    for(const u of s.units){
      before(u.remainingHours);
      if(['running','ramp'].includes(u.phase)){
        before(u.maintenance.runHours-u.hoursSinceMaintenance);
        before(u.maintenance.shutdownHours);
      }
      if(u.phase==='stopped'||u.remainingHours<=EPS&&['repair','shutdown'].includes(u.phase)){
        if(u.turnaroundPending&&u.phase!=='repair')before(u.maintenance.plannedHours);
        else if(u.online){before(u.maintenance.restartHours||u.rampHours);}
      }
      if(u.phase==='startup'&&u.remainingHours<=EPS)before(u.rampHours);
    }
    for(const owner of [...s.units,...s.services])for(const m of owner.equipment){
      before(m.remainingHours);
      if(m.status==='available'&&(!owner.lastDuty||owner.lastDuty.includes(m.id)))
        before(m.maintenance.runHours-m.runHours);
    }
    runInterval(s,h);
    s.elapsedHours=h>=end-s.elapsedHours-EPS?end:s.elapsedHours+h;
  }
}
// Apply the already elapsed fraction before a switch changes state. Otherwise
// a stop at 00:06 would retroactively cancel production from midnight.
function flushPending(state){
  if(!(state.pendingHours>0))return;
  const next=structuredClone(state);
  runUntil(next,next.elapsedHours+next.pendingHours);
  next.pendingHours=0;Object.assign(state,next);
}
export function advanceOperations(state,hours){
  number(hours,'время');
  const end=state.elapsedHours+state.pendingHours+hours;
  const fullTicks=Math.floor(end/state.stepHours+1e-10);
  if(fullTicks<=state.ticks){state.pendingHours=end-state.elapsedHours;return state;}
  // A bad assay may make a particular conversion infeasible. Commit the
  // requested advance only after all unit, storage and boundary ledgers agree.
  const next=structuredClone(state);
  while(next.ticks<fullTicks){
    runUntil(next,(next.ticks+1)*next.stepHours);next.ticks++;
  }
  next.pendingHours=Math.max(0,end-next.elapsedHours);Object.assign(state,next);return state;
}
export function operationsReport(s){
  const storedT=sum(Object.values(s.tanks).map(t=>t.stockT)),L=s.ledger;
  const status=m=>({id:m.id,label:m.label,train:m.train??null,group:m.group??null,state:m.status,
    activeHours:m.totalRunHours,hoursToMaintenance:Math.max(0,m.maintenance.runHours-m.runHours),
    remainingHours:m.remainingHours,repairs:m.repairs,statusHours:{...m.statusHours}});
  const storedSulfurT=sum(Object.values(s.tanks).map(t=>t.stockT*t.quality.sulfurWtPct/100));
  return {elapsedHours:s.elapsedHours,pendingHours:s.pendingHours,
    tanks:Object.fromEntries(Object.entries(s.tanks).map(([id,t])=>[id,{material:t.material,stockT:t.stockT,capacityT:t.capacityT}])),
    units:s.units.map(u=>({id:u.id,process:u.process,mode:u.mode,phase:u.phase,reason:u.reason,actualTph:u.actualTph,
      mechanicalTph:u.availableTph,processedT:u.processedT,runHours:u.runHours,starts:u.starts,
      repairs:u.turnarounds,equipmentRepairs:sum(u.equipment.map(m=>m.repairs)),phaseHours:{...u.phaseHours},lastDuty:[...u.lastDuty],equipment:u.equipment.map(status)})),
    services:s.services.map(s=>({id:s.id,resource:s.resource,availableMW:s.availableMW,suppliedMWh:s.suppliedMWh,equipment:s.equipment.map(status)})),
    ledger:structuredClone(L),balance:{storedT,storedSulfurT,
      massResidualT:L.initialT+sum(Object.values(L.receivedT))-sum(Object.values(L.shippedT))-storedT,
      sulfurResidualT:L.initialSulfurT+L.receivedSulfurT-L.shippedSulfurT-storedSulfurT}};
}

export function operationExample(){
  const p=processSpec('card:1.04'),capacityTph=p.nominalTph;
  const tanks=Object.fromEntries([...new Set([...Object.keys(p.inputs),...Object.keys(p.outputs)])]
    .map(material=>[material,{material,capacityT:capacityTph*12}]));
  const input={id:'splitter',process:p.id,campaignHours:3,maintenance:{runHours:14,plannedHours:5,restartHours:2,shutdownHours:1}};
  const s=createOperations({stepHours:.25,tanks,units:[input],deliveries:[{tank:p.primary,tph:capacityTph*.3}],
    shipments:Object.keys(p.outputs).map(m=>({tank:m,tph:capacityTph}))});
  advanceOperations(s,168);return operationsReport(s);
}

import {displayNumber} from '../display-number.mjs';
import {materials, processes, offsites} from './catalog.mjs';
import {ALTERNATIVE_IMPORTS} from './boundaries.mjs';
import {makeStream, mixStreams, processCharge, transform} from './quality.mjs';
import {energyBalance} from './energy.mjs';
import {qualityChecks} from './specifications.mjs';

const EPS = 1e-8;
const powerServices = {electricityMW:'E01', heatingMW:'T04', coolingMW:'W06', fuelMW:'T01'};
const powerNames = {electricityMW:'электроснабжение', heatingMW:'подвод тепла', coolingMW:'отвод тепла', fuelMW:'подача топлива'};
const number = displayNumber({maximumSignificantDigits:5});
const entries = Object.entries;
const value = (pool, key) => pool[key] ?? 0;
const label = key => materials[key]?.label ?? powerNames[key] ?? key;
const format = (n,unit='т/ч') => `${number.format(n)} ${unit}`;
const sortedKeys = obj => Object.keys(obj).sort();
const compare = (a,b) => a<b?-1:a>b?1:0;

function nonnegative(n,name){
  if(!Number.isFinite(n) || n<0)throw new RangeError(`Некорректное значение ${name}: ${n}`);
  return n;
}
function quantities(rows, dictionary, name){
  const result=Object.create(null);
  for(const [key,n] of entries(rows ?? {})){
    if(!Object.hasOwn(dictionary,key))throw new Error(`Неизвестный ключ ${name}: ${key}`);
    result[key]=nonnegative(n,`${name}.${key}`);
  }
  return result;
}
function add(pool,key,amount){pool[key]=Math.max(0,value(pool,key)+amount);}

// Specific duties and yields must correspond to the same feed quality and mode.
function processBasis(process,mode,qualities){
  const inputs=processCharge(process,qualities,mode);
  let outputs,hydrotreating;
  try{({outputs,hydrotreating}=transform(process,inputs,mode));}
  catch(error){
    if(!(error instanceof RangeError) || !error.message.includes('баланс физически несовместим'))throw error;
    return {inputs,outputs:{},duty:{},issues:[{side:'input',material:process.primary,property:'sulfurWtPct',
      value:inputs[process.primary].sulfurWtPct,reason:error.message}]};
  }
  const duty=energyBalance(process,inputs,outputs,mode);
  return {inputs,outputs,duty,maxLoadFraction:hydrotreating?.maxLoadFraction};
}

function shortage(key,required,available,unit){
  return {key,required,available,shortfall:Math.max(0,required-available),unit};
}
function assess(unit,wanted,pool,utilities,already=0){
  let rate=wanted;
  const missing=[];
  function limit(key,coefficient,available,dimension){
    if(coefficient<=0)return;
    const requirement=coefficient*wanted;
    if(requirement>available+EPS)missing.push(shortage(key,requirement,available,dimension));
    rate=Math.min(rate,available/coefficient);
  }
  for(const [m,c] of entries(unit.charge))limit(m,c,value(pool,m),'т/ч');
  for(const [name,capacity] of entries(utilities))limit(name,unit.basis.duty[name] ?? 0,capacity,'МВт');
  const continuousPotential=rate;
  const belowMinimum=rate+already+EPS<unit.minimum;
  if(belowMinimum || unit.issues.length)rate=0;
  return {rate,continuousPotential,status:rate+EPS>=wanted?'ready':rate>EPS?'limited':'conditional',missing,issues:unit.issues,belowMinimum};
}

function makeContext(state,options){
  const supply=quantities(state.supply,materials,'supply');
  const commitments=quantities(state.commitments,materials,'commitments');
  const powers=quantities(state.utilities,powerServices,'utilities');
  const permitted=quantities(options.imports ?? ALTERNATIVE_IMPORTS,materials,'imports');
  const quality={...state.quality}, specCache=new Map();
  function makeUnit(raw,overrideQuality){
    const key=raw.process, modeName=raw.mode ?? 'normal';
    const registry=options.installedProcesses && Object.hasOwn(options.installedProcesses,key)?options.installedProcesses:processes;
    const process=Object.hasOwn(registry,key)?registry[key]:null;
    if(!process || !Object.hasOwn(process.modes,modeName))throw new Error(`Неизвестный процесс или режим: ${key}/${modeName}`);
    const mode=process.modes[modeName], capacity=nonnegative(raw.capacityTph ?? process.nominalTph, 'capacityTph');
    const load=nonnegative(raw.load ?? Math.min(1,mode.maxLoad),'load');
    if(load>mode.maxLoad+EPS || load>EPS && load+EPS<mode.minLoad)throw new RangeError(`Недопустимая нагрузка ${key}/${modeName}: ${load}`);
    const token=key+'/'+modeName+'/'+(raw.feedQuality?raw.id:'');
    let basis=overrideQuality?null:specCache.get(token);
    if(!basis){
      const qualities={...quality,...raw.feedQuality,...overrideQuality};
      basis=options.installedBasis?.(raw,modeName,qualities) ?? processBasis(process,mode,qualities);
      if(!overrideQuality)specCache.set(token,basis);
    }
    const rules=state.qualityLimits?.[key] ?? {};
    const outputQuality=overrideQuality?basis.outputs:{...basis.outputs,...raw.outputQuality};
    const issues=[...(basis.issues ?? []),...qualityChecks(basis.inputs,rules.inputs,'input'),...qualityChecks(outputQuality,rules.outputs,'output')];
    for(const m of Object.keys(basis.outputs))if(state.productSpecs?.[m])issues.push(...qualityChecks(outputQuality,{[m]:state.productSpecs[m]},'output'));
    // Feed quality and operating severity affect both reagent requirements
    // and the permissible charge at the required catalyst contact time.
    const charge=Object.fromEntries(entries(basis.inputs).map(([key,stream])=>[key,stream.tph]));
    // A past meter reading may precede a change of assay. Do not invalidate
    // that observation or use it to justify additional throughput.
    const measured=Math.min(raw.actualTph??0,capacity*load);
    const desired=Math.max(measured,capacity*Math.min(load,basis.maxLoadFraction??load));
    return {id:raw.id ?? null,key,process,capacity,desired,modeName,minimum:capacity*mode.minLoad,charge,
      online:raw.online!==false,basis,issues,rate:0,produced:{},raw};
  }
  const units=(state.units ?? []).map(raw=>makeUnit(raw));
  if(units.some(u=>typeof u.id!=='string' || !u.id) || new Set(units.map(u=>u.id)).size!==units.length)throw new Error('Для каждой установки нужен уникальный идентификатор');
  let pool={...supply};
  const reserved={...commitments};
  function reserveContracts(){
    for(const [m,demand] of entries(reserved)){
      const standard=state.productSpecs?.[m];
      if(standard && qualityChecks({[m]:quality[m] ?? makeStream(m,1)},{[m]:standard},'output').length)continue;
      const delivered=Math.min(demand,value(pool,m));add(pool,m,-delivered);reserved[m]-=delivered;
    }
  }
  function consumePower(u,rate){
    for(const k of Object.keys(powers))add(powers,k,-Math.max(0,u.basis.duty[k] ?? 0)*rate);
    if(Object.hasOwn(powers,'electricityMW'))add(powers,'electricityMW',(u.basis.duty.generatedMW ?? 0)*rate);
  }
  if(state.surplus!==undefined){
    pool=quantities(state.surplus,materials,'surplus');
    for(const u of units){
      u.rate=nonnegative(u.raw.actualTph ?? 0,'actualTph');
      if(u.rate>u.desired+EPS || !u.online && u.rate>EPS)throw new RangeError(`Фактическая нагрузка несовместима с заданием ${u.id}`);
      consumePower(u,u.rate);
    }
    // The reported surplus is already net of the current flowsheet and current contracts.
    for(const m of Object.keys(reserved))reserved[m]=0;
    Object.assign(reserved,quantities(state.contractShortfall,materials,'contractShortfall'));
  }else{
    // Revisit downstream and upstream units as feeds become available. Every
    // increment consumes physical inputs before its products enter the pool.
    for(let pass=0;pass<500;pass++){
      reserveContracts();
      let gain=0;
      for(const u of units){
        if(!u.online)continue;
        const fresh=makeUnit(u.raw);
        u.basis=fresh.basis;u.issues=fresh.issues;
        const cap=u.raw.actualTph===undefined?u.desired:Math.min(u.desired,nonnegative(u.raw.actualTph,'actualTph'));
        const {rate}=assess(u,Math.max(0,cap-u.rate),pool,powers,u.rate);
        if(rate<=EPS)continue;
        for(const [m,c] of entries(u.charge))add(pool,m,-c*rate);
        for(const [m,stream] of entries(u.basis.outputs)){
          if(stream.tph<=0)continue;
          const output=makeStream(m,stream.tph*rate,stream),prior=value(pool,m);
          quality[m]=prior>EPS?mixStreams([makeStream(m,prior,quality[m] ?? {}),output]):output;
          add(pool,m,output.tph);add(u.produced,m,output.tph);
        }
        specCache.clear();
        u.rate+=rate;gain+=rate;consumePower(u,rate);reserveContracts();
      }
      if(gain<=EPS)break;
      if(pass===499)throw new Error('Оценка загрузки с рециклами не сошлась. Передайте рассчитанные surplus и actualTph.');
    }
  }
  Object.assign(powers,quantities(state.utilitySurplus,powerServices,'utilitySurplus'));
  for(const u of units){const fresh=makeUnit(u.raw);u.basis=fresh.basis;u.issues=fresh.issues;}
  return {state,options,units,makeUnit,pool,powers,supply,reserved,permitted,quality};
}

function assessReason(result,unit){
  const detail=result.missing.map(s=>`${label(s.key)} — дополнительно ${format(s.shortfall,s.unit)}`);
  if(result.belowMinimum)detail.push(`минимум в режиме ${unit.modeName} — ${format(unit.minimum)}`);
  for(const issue of result.issues)detail.push(issue.reason);
  return detail.length?' Ограничения — '+detail.join('. ').replace(/[.]$/,'')+'.':'';
}
function action(kind,status,fields){
  return {kind,status,targetUnitId:null,processId:null,material:null,rateTph:null,required:0,available:0,shortfall:0,
    unit:'т/ч',missing:[],qualityIssues:[],...fields};
}
function processAction(unit,result,wanted,kind,fields={}){
  const verb=kind==='connect'?'Догрузить':kind==='supply'?'Организовать выпуск для потребителя':'Построить';
  const streams = Object.fromEntries(entries(unit.basis.outputs).filter(([,s])=>s.tph>EPS).map(([m,s])=>[m,s.tph*result.rate]));
  const powerMW=Object.fromEntries(Object.keys(powerServices).map(k=>[k,(unit.basis.duty[k] ?? 0)*result.rate]));
  return action(kind,result.status,{targetUnitId:unit.id,processId:unit.key,mode:unit.modeName,material:unit.process.primary,
    required:wanted,available:result.rate,shortfall:Math.max(0,wanted-result.rate),rateTph:result.rate,
    missing:result.missing,qualityIssues:result.issues,outputs:streams,powerMW,
    inputs:Object.fromEntries(entries(unit.charge).map(([m,c])=>[m,c*result.rate])),
    reason:`${verb} «${unit.process.label}». Достижимая дополнительная подача ${format(result.rate)} из ${format(wanted)}.${assessReason(result,unit)}`,
    ...fields});
}
function procurement(ctx,rows,need,target){
  const m=need.key;
  if(need.unit==='МВт'){
    rows.push(action('utility','conditional',{targetUnitId:target,resource:m,offsiteId:powerServices[m],...need,
      reason:`Увеличить ${label(m)} на ${format(need.shortfall,'МВт')}. Для целевой нагрузки требуется ${format(need.required,'МВт')}, свободно ${format(need.available,'МВт')}.` }));
    return;
  }
  if(!Object.hasOwn(ctx.permitted,m))return;
  const headroom=Math.max(0,ctx.permitted[m]-value(ctx.supply,m));
  const source=makeStream(m,1,ctx.state.importQuality?.[m] ?? {});
  const issues=deliveryIssues(ctx,target,m,source,Math.min(headroom,need.shortfall));
  const rate=issues.length?0:Math.min(headroom,need.shortfall);
  rows.push(action('import',rate+EPS>=need.shortfall?'ready':rate>EPS?'limited':'conditional',{
    targetUnitId:target,material:m,rateTph:rate,required:need.shortfall,available:headroom,shortfall:need.shortfall-rate,
    qualityIssues:issues,reason:`Закупить «${label(m)}»: требуется дополнительно ${format(need.shortfall)}, резерв поставки ${format(headroom)}. ${issues.map(i=>i.reason).join(' ')}`.trim()}));
}
function deliveryIssues(ctx,target,m,source,tph){
  const receiver=ctx.units.find(u=>u.id===target);
  const limits=receiver?ctx.state.qualityLimits?.[receiver.key]?.inputs?.[m]:ctx.state.productSpecs?.[m];
  if(!limits || tph<=EPS)return [];
  const incoming=makeStream(m,tph,source);
  const free=receiver?value(ctx.pool,m):0;
  const mixture=free>EPS?mixStreams([makeStream(m,free,ctx.quality[m] ?? {}),incoming]):incoming;
  return qualityChecks({[m]:mixture},{[m]:limits},'input');
}
function addSuppliers(ctx,rows,units,request,target){
  for(const supplier of units){
    const yieldPerT=(supplier.basis.outputs[request.key]?.tph ?? 0)-value(supplier.charge,request.key);
    if(yieldPerT<=EPS || supplier.id===target && supplier.id!==null || !supplier.online)continue;
    const spare=supplier.desired-supplier.rate;
    if(spare<=EPS)continue;
    const forNeed=request.shortfall/yieldPerT;
    const wanted=Math.min(spare,Math.max(forNeed,supplier.minimum-supplier.rate));
    const result=assess(supplier,wanted,ctx.pool,ctx.powers,supplier.rate);
    const offered=Math.min(request.shortfall,result.rate*yieldPerT);
    const issues=deliveryIssues(ctx,target,request.key,supplier.raw.outputQuality?.[request.key] ?? supplier.basis.outputs[request.key],offered);
    const deliverable=issues.length?0:offered;
    const status=deliverable+EPS>=request.shortfall?'ready':deliverable>EPS?'limited':'conditional';
    rows.push(processAction(supplier,result,wanted,'supply',{status,targetUnitId:target,supplierUnitId:supplier.id,
      material:request.key,required:request.shortfall,available:deliverable,shortfall:request.shortfall-deliverable,
      rateTph:deliverable,primaryTph:result.rate,qualityIssues:[...result.issues,...issues],reason:`${supplier.id?'Догрузить':'Построить'} «${supplier.process.label}» для подачи «${label(request.key)}». Достижимо ${format(deliverable)} из недостающих ${format(request.shortfall)}.${assessReason(result,supplier)} ${issues.map(i=>i.reason).join(' ')}`.trim()}));
  }
}
const wasteServices={brine:'D02',sourWater:'D03',saltConcentrate:'D02',chlorideWastewater:'D02',sludge:'D10',
  spentCatalyst:'S10',spentAcid:'S10',spentAmine:'S10',spentElectrolyte:'S10',filterDust:'S10',sortingReject:'S10',ashSlag:'S10',
  flueGas:'S09',stripperAcidGas:'S02',acidGas:'S02',capturedCO2:'S09',offGas:'S06',sootSlurry:'S10'};
const gasServices={hydrogen:'G07',air:'G01',oxygen:'G04',nitrogen:'G03',fuelGas:'T02',methane:'T01',steam:'T07',hpSteam:'T07',steamCondensate:'T08'};
const pressureStorage=new Set(['lpg','propane','iButane','nButane','c3OlefinCut','c4OlefinCut','c4Raffinate']);
function offtake(ctx,rows,m,rate,focus){
  if(rate<=EPS || m==='loss' || m==='airBallast')return;
  const phase=materials[m].phase;
  const service=wasteServices[m] ?? gasServices[m];
  const q=focus?.raw.outputQuality?.[m] ?? focus?.basis.outputs[m] ?? ctx.quality[m] ?? makeStream(m,rate);
  const lots=ctx.state.lots?.filter(l=>l.stream.material===m && (!focus || l.id===focus.id)) ??
    [{id:focus?.id ?? null,stream:{...q,tph:rate}}];
  const examined=lots.map(lot=>({source:lot.id,tph:lot.stream.tph,
    issues:qualityChecks({[m]:lot.stream},{[m]:ctx.state.productSpecs?.[m] ?? {}},'output')}));
  const acceptable=Math.min(rate,examined.reduce((s,l)=>s+(l.issues.length?0:l.tph),0));
  const issues=examined.flatMap(l=>l.issues.map(i=>({...i,source:l.source})));
  const base={targetUnitId:focus?.id ?? null,material:m,required:rate,available:rate,shortfall:0,rateTph:rate,freeMaterialTph:rate};
  if(service){
    const capacity=ctx.state.offsiteCapacityTph?.[service];
    const handled=capacity===undefined?0:Math.min(rate,nonnegative(capacity,service));
    rows.push(action('offsite',handled+EPS>=rate?'ready':handled>EPS?'limited':'conditional',{...base,offsiteId:service,
      rateTph:handled,available:handled,shortfall:rate-handled,
      reason:`Подключить поток «${label(m)}» (${format(rate)}) к объекту «${offsites[service].label}». ${capacity===undefined?'Подтвердить его приёмную мощность.':`Свободная приёмная мощность ${format(capacity)}.`}`}));
    return;
  }
  const gas=phase==='gas',solid=phase==='solid',pressure=pressureStorage.has(m);
  const tank=solid?'L09':pressure?'P05':phase==='heavy'?'P08':m==='crude'?'P02':'P03';
  const hours=ctx.options.storageHours ?? 8;
  if(!gas){
    const configured=ctx.state.storage?.[m], places=configured===undefined?null:nonnegative(configured.freeTonnes,'freeTonnes');
    const possible=places===null?rate:Math.min(rate,places/hours,nonnegative(configured.intakeTph ?? rate,'intakeTph'));
    const status=places===null?'conditional':possible+EPS>=rate?'ready':possible>EPS?'limited':'conditional';
    const offsiteId=issues.length && !solid && !pressure?'P09':tank;
    rows.push(action('storage',status,{...base,available:places===null?0:possible,shortfall:places===null?rate:rate-possible,rateTph:places===null?0:possible,
      offsiteId,capacityTonnes:rate*hours,hours,qualityIssues:issues,
      reason:`Предусмотреть «${offsites[offsiteId].label}» для потока «${label(m)}». На ${format(hours,'ч')} при ${format(rate)} нужно ${format(rate*hours,'т')} свободной вместимости. ${places===null?'Вместимость парка пока неизвестна.':`Свободно ${format(places,'т')}.`}${issues.length?' Хранить отдельно. '+issues.map(i=>i.reason).join(' '):''}`}));
  }
  const limit=ctx.state.dispatch?.[m];
  const out=limit===undefined?0:Math.min(acceptable,nonnegative(limit,'dispatch'));
  const offsiteId=solid?'L09':pressure?'L07':gas?'L03':'L05';
  rows.push(action('dispatch',out+EPS>=rate?'ready':out>EPS?'limited':'conditional',{...base,
    available:out,rateTph:out,shortfall:rate-out,offsiteId,qualityIssues:issues,eligibleTph:acceptable,lots:examined,
    reason:`Для отвода ${format(rate)} «${label(m)}» подходит «${offsites[offsiteId].label}». ${issues.length?`По качеству проходит ${format(acceptable)}. `+issues.map(i=>i.reason).join(' ')+' ':''}${limit===undefined?'Подтвердить покупателя и мощность отгрузки.':`Свободная пропускная способность отгрузки ${format(limit)}.`}`}));
}
function recommendations(state,options,added){
  const ctx=makeContext(state,options),rows=[];
  const limit=options.limit ?? Infinity;
  if(limit!==Infinity && (!Number.isInteger(limit) || limit<0))throw new RangeError('limit');
  if(nonnegative(options.storageHours ?? 8,'storageHours')===0)throw new RangeError('storageHours');
  const focus=added===null?null:ctx.units.find(u=>u.id===(typeof added==='string'?added:added?.id));
  if(added!==null && !focus)throw new Error('Построенная установка отсутствует в state.units');
  if(focus && !focus.online)return [action('commission','conditional',{targetUnitId:focus.id,processId:focus.key,rateTph:0,
    reason:`«${focus.process.label}» выведена из работы. Ввести установку в эксплуатацию и пересчитать доступные потоки.`})].slice(0,limit);
  const installed=focus?[focus]:ctx.units;
  const spare=new Set(ctx.units.filter(u=>!u.online||u.rate+EPS<u.desired).map(u=>u.key));
  const choices=options.operatingOnly?[]:sortedKeys(processes).filter(key=>!spare.has(key))
    .map(key=>ctx.makeUnit({process:key,mode:options.modes?.[key] ?? 'normal'}));
  const suppliers=[...ctx.units,...choices];
  if(focus)for(const flow of state.transfers ?? []){
    const accepted=flow.acceptedTph ?? flow.tph;
    if(flow.from!==focus.id || accepted<=EPS)continue;
    const destination=ctx.units.find(u=>u.id===flow.to);
    if(!destination)continue;
    rows.push(action('retain','ready',{material:flow.material,rateTph:accepted,sourceUnitId:focus.id,targetUnitId:destination.id,
      processId:destination.key,existing:true,additionalTph:0,required:accepted,available:accepted,
      reason:`Сохранить действующую подачу «${label(flow.material)}» от ${focus.id} в ${destination.id} — ${format(accepted)}. Этот расход уже занят действующей установкой.`}));
  }
  for(const u of installed){
    if(!u.online || u.desired<=EPS)continue;
    const wanted=Math.max(0,u.desired-u.rate);
    if(wanted<=EPS && !u.issues.length)continue;
    const r=assess(u,wanted,ctx.pool,ctx.powers,u.rate);
    if(wanted>EPS)rows.push(processAction(u,r,wanted,'connect'));
    if(!options.operatingOnly)for(const shortage of r.missing){
      procurement(ctx,rows,shortage,u.id);
      if(shortage.unit==='т/ч')addSuppliers(ctx,rows,suppliers,shortage,u.id);
    }
    for(const material of new Set(r.issues.map(i=>i.material))){
      const issues=r.issues.filter(i=>i.material===material);
      rows.push(action('quality','conditional',{targetUnitId:u.id,material,offsiteId:'Q03',qualityIssues:issues,
        rateTph:0,required:u.desired,shortfall:u.desired,reason:`Проверить качество на установке «${u.process.label}». ${issues.map(i=>i.reason).join(' ')}`}));
    }
    if(r.belowMinimum || r.issues.length || r.missing.some(s=>s.unit==='МВт')){
      for(const name of sortedKeys(u.process.modes)){
        if(name===u.modeName)continue;
        const alternativeMode=u.process.modes[name];
        const load=Math.min(u.desired/u.capacity,alternativeMode.maxLoad);
        if(load+EPS<alternativeMode.minLoad)continue;
        const alternate=ctx.makeUnit({...u.raw,mode:name,load,outputQuality:undefined});
        const freed={...ctx.pool},power={...ctx.powers};
        for(const [m,c] of entries(u.charge))add(freed,m,u.rate*c);
        for(const k of Object.keys(power))add(power,k,u.rate*(u.basis.duty[k] ?? 0));
        const proposal=assess(alternate,alternate.desired,freed,power);
        const qualifiedNow=u.issues.length?0:u.rate+r.rate;
        if(proposal.rate<=qualifiedNow+EPS)continue;
        rows.push(processAction(alternate,proposal,alternate.desired,'mode',{additionalTph:proposal.rate-u.rate,
          reason:`Переключить «${u.process.label}» на режим ${name}. При имеющемся питании мощность, проходящая проверку качества и ресурсов, составит ${format(proposal.rate)}. В текущем режиме доступно ${format(qualifiedNow)}.`}));
      }
    }
  }
  // In-game construction and connection decisions are solved separately
  // against the physical site's ports, shared lines and available equipment.
  if(options.operatingOnly)return rows.filter(r=>r.kind==='quality'||r.kind==='mode').slice(0,limit);
  if(!focus)for(const [m,shortfall] of entries(ctx.reserved))if(shortfall>EPS){
    const shortage={key:m,unit:'т/ч',shortfall};
    procurement(ctx,rows,shortage,null);addSuppliers(ctx,rows,suppliers,shortage,null);
  }
  const flowing={};
  for(const [m,rate] of entries(ctx.pool)){
    let free=rate;
    if(focus){
      const actual=state.surplus===undefined?value(focus.produced,m):(focus.basis.outputs[m]?.tph ?? 0)*focus.rate;
      const output=focus.raw.outputSurplus!==undefined?value(focus.raw.outputSurplus,m):
        focus.raw.actualOutputs!==undefined?value(focus.raw.actualOutputs,m):actual;
      free=Math.min(rate,output);
    }
    if(free>EPS)flowing[m]=free;
    if(free>EPS)offtake(ctx,rows,m,free,focus);
  }
  const downstreamPool={...ctx.pool,...flowing};
  const sourceQuality=focus?Object.fromEntries(Object.keys(flowing).map(m=>[m,focus.raw.outputQuality?.[m] ?? focus.basis.outputs[m] ?? ctx.quality[m]])):null;
  if(focus)for(const receiver of ctx.units){
    if(receiver===focus || !receiver.online || receiver.rate+EPS>=receiver.desired)continue;
    const material=Object.keys(receiver.charge).find(m=>flowing[m]>EPS);
    if(!material)continue;
    const wanted=receiver.desired-receiver.rate;
    const coupled=ctx.makeUnit(receiver.raw,sourceQuality);
    const result=assess(coupled,wanted,downstreamPool,ctx.powers,receiver.rate);
    rows.push(processAction(coupled,result,wanted,'connect',{sourceUnitId:focus.id,material,
      sourceContributionTph:Math.min(flowing[material],coupled.charge[material]*result.rate)}));
  }
  for(const choice of choices){
    const u=focus?ctx.makeUnit(choice.raw,sourceQuality):choice;
    const supplied=Object.keys(u.charge).filter(m=>flowing[m]>EPS);
    if(!supplied.length || focus?.key===u.key)continue;
    const r=assess(u,u.desired,downstreamPool,ctx.powers);
    const chosen=supplied.includes(u.process.primary)?u.process.primary:supplied[0];
    const candidate=processAction(u,r,u.desired,'process',{material:chosen,sourceUnitId:focus?.id ?? null,
      freeMaterialTph:flowing[chosen],sourceContributionTph:focus?Math.min(flowing[chosen],u.charge[chosen]*r.rate):null});
    if(r.belowMinimum){
      const start=assess(u,u.minimum,downstreamPool,ctx.powers);
      candidate.startupMissing=start.missing;
      candidate.startupCoverage=start.continuousPotential/u.minimum;
      candidate.reason=`Для «${u.process.label}» есть ${format(flowing[chosen])} потока «${label(chosen)}». Минимальная подача основного сырья ${format(u.minimum)}. `+
        start.missing.map(s=>`Добавить ${format(s.shortfall,s.unit)}: ${label(s.key)}.`).join(' ')+(r.issues.length?' '+r.issues.map(i=>i.reason).join(' '):'');
    }
    rows.push(candidate);
  }
  if(!ctx.units.length && !Object.keys(flowing).length && !rows.length){
    const seed=ctx.makeUnit({process:'card:1.01'}),r=assess(seed,seed.desired,ctx.pool,ctx.powers);
    rows.push(processAction(seed,r,seed.desired,'process'));
    for(const need of r.missing)procurement(ctx,rows,need,null);
  }
  const weight={connect:0,supply:1,import:2,utility:3,quality:4,mode:5,process:6,retain:7,offsite:8,storage:9,dispatch:10};
  const statusWeight={ready:0,limited:1,conditional:2};
  // Rows are alternatives. Report collisions using the same residual pool,
  // including competition for co-feeds, not just for the principal feed.
  function competing(field){
    const contenders=new Map();
    for(const row of rows)for(const [key,rate] of entries(row[field] ?? {})){
      if(rate<=EPS)continue;
      if(!contenders.has(key))contenders.set(key,new Set());
      contenders.get(key).add(row.supplierUnitId ?? (row.kind==='connect'?row.targetUnitId:null) ?? row.processId);
    }
    return contenders;
  }
  const consumers=competing('inputs'),powerUsers=competing('powerMW');
  for(const row of rows)if(row.inputs){
    row.sharedInputs=Object.keys(row.inputs).filter(m=>row.inputs[m]>EPS && consumers.get(m)?.size>1)
      .map(m=>({material:m,availableTph:value(ctx.pool,m),alternatives:consumers.get(m).size}));
    row.sharedUtilities=Object.keys(ctx.powers).filter(k=>row.powerMW[k]>EPS && powerUsers.get(k)?.size>1)
      .map(k=>({resource:k,availableMW:ctx.powers[k],alternatives:powerUsers.get(k).size}));
  }
  function priority(row){
    if(row.kind==='retain')return 3;
    if(row.status!=='conditional' && row.rateTph>EPS)return 0;
    if(row.kind==='quality' || row.kind==='utility')return 1;
    if(row.freeMaterialTph>EPS){
      if(row.kind==='storage' || row.kind==='offsite' || row.kind==='dispatch' && !row.qualityIssues.length)return 2;
      if(row.kind==='process' && !row.qualityIssues.length && row.startupMissing?.length===1)return 3;
    }
    return 4;
  }
  rows.sort((a,b)=>{
    return priority(a)-priority(b) || statusWeight[a.status]-statusWeight[b.status] ||
      (b.rateTph || b.freeMaterialTph || 0)-(a.rateTph || a.freeMaterialTph || 0) || weight[a.kind]-weight[b.kind] ||
      compare(a.targetUnitId??'',b.targetUnitId??'') || compare(a.processId??'',b.processId??'') || compare(a.material??'',b.material??'') ||
      compare(a.supplierUnitId??'',b.supplierUnitId??'') || compare(a.mode??'',b.mode??'');
  });
  // Show one outlet for each free grade before a second alternative for
  // the same stock. Keep every alternative available to unfiltered callers.
  const grades=new Set(),followups=[],first=[];
  for(const row of rows){
    if(priority(row)===2 && grades.has(row.material))followups.push(row);
    else first.push(row);
    if(priority(row)===2)grades.add(row.material);
  }
  // When the source can supply part of a process charge, show its best
  // single missing prerequisite alongside disposal and buffering options.
  const processOption=first.filter(r=>priority(r)===3 && r.startupCoverage>0)
    .sort((a,b)=>b.startupCoverage-a.startupCoverage || b.freeMaterialTph-a.freeMaterialTph)[0];
  if(processOption){
    const index=first.findIndex(r=>priority(r)===2);
    if(index>=0){first.splice(first.indexOf(processOption),1);first.splice(index+1,0,processOption);}
  }
  const next=first.findIndex(row=>priority(row)>3);
  first.splice(next<0?first.length:next,0,...followups);
  return first.slice(0,limit);
}
export function recommendNext(state,options={}){return recommendations(state,options,null);}
export function recommendAfter(state,added,options={}){
  if(added==null)throw new Error('Укажите построенную установку');
  return recommendations(state,options,added);
}

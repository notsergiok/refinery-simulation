// Offline calibration. Inputs are reviewed stream rows, never product totals.
// Only the physical design and its control setpoints survive into the study.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {buildGroup,connect,portMaterials,removeGroup,GROUP_TYPES,connectionOptions,setSourceQuality} from '../engine.mjs';
import {M,MATERIALS,MATERIAL_PHASES} from '../scenario-data.mjs';
import {applyProductionControls,clearProductionTargets} from '../production-controls.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {calibrateNetwork} from '../production-network.mjs';
import {terminalPosition} from '../game-outlet-repair.mjs';
import {reserveOfftake} from './reconstruct-sites.mjs';
import {readSavedWorld} from '../saved-world.mjs';
import {applySchemeLayout} from '../scheme-optimizer.mjs';
import {layoutCandidates} from '../auto-layout.mjs';
import {connectAlkylation} from './c4-recovery.mjs';
import {constrainC4Startup} from './upgrade-c4.mjs';

const hours=360*24,ktHour=1000/hours;
const sum=rows=>rows.reduce((s,r)=>s+r.tonnes,0)/1000;
const massKt=(rows,m)=>sum(rows.filter(x=>x.material===m));
const recordFlows=rows=>[...new Set(rows.map(r=>r.material))].map(material=>({
  label:MATERIALS[material],value:massKt(rows,material)
})).sort((a,b)=>b.value-a.value);
const keyOf=m=>Object.keys(M).find(k=>M[k]===m);
const add=(map,m,q)=>map.set(m,(map.get(m)??0)+q);
const main=[M.reformate,M.isomerate,M.alkylate,M.sweetFccNaphtha,M.oligomerGasoline];
const extra=[M.fccNaphtha,M.naturalGasoline,M.lightNaphtha,M.sweetNaphtha,M.aromaticRaffinate,M.toluene];
const importable=new Set([M.alkylate,M.mtbe,M.fccNaphtha,M.toluene]);
export function componentMasses(components,imports){
  const local=new Map(),external=new Map();
  for(const x of components){
    const m=M[x.material];
    if([...main,...extra,M.mtbe].includes(m)&&Number.isFinite(x.kt)&&x.kt>0)add(local,m,x.kt);
  }
  for(const x of imports){
    const m=M[x.material];
    if(x.confidence==='confirmed'&&importable.has(m)&&Number.isFinite(x.kt)&&x.kt>0)add(external,m,x.kt);
  }
  return {local,external};
}

export function configurePool(w,mapping,rows,imports,notes,review={}){
  if(w.time||w.nodes.some(n=>n.stock.some(Boolean))||w.edges.some(e=>e.cells.some(c=>c.some(Boolean))))
    throw Error('Для калибровки нужна схема без начальных запасов.');
  const {local,external}=componentMasses(rows,imports);
  if(Number.isFinite(review.etherLimitKt)&&local.has(M.mtbe))
    local.set(M.mtbe,Math.min(local.get(M.mtbe),review.etherLimitKt));
  const ports=(m,side='outputs')=>w.nodes.filter(n=>portMaterials(n,side).includes(m));
  const available=m=>ports(m).some(n=>n.type.startsWith('card:'));
  const fccOnly=!available(M.reformate)&&!available(M.isomerate)&&available(M.sweetFccNaphtha)&&local.has(M.sweetFccNaphtha);
  if(fccOnly&&external.delete(M.toluene))notes.push('Для отдельной подачи толуола на дозатор нет входа. Он остаётся только в исходной таблице.');
  const old=mapping.units.find(u=>u.type==='blend');
  if(!old&&!fccOnly&&!(local.has(M.reformate)&&available(M.lightNaphtha))){
    if(imports.length)notes.push('Для смешения не установлена достаточная технологическая цепочка. Закупки в расчёт не включены.');
    return null;
  }
  if(review.naphthaSplit){
    const {lightKt,heavyKt,note}=review.naphthaSplit;
    if(!(lightKt>0&&heavyKt>0&&Number.isFinite(lightKt+heavyKt)))throw Error('Неверная разбивка нафты.');
    const inlet=w.nodes.find(n=>n.process==='source'&&n.outputs.includes(M.crude));
    const assay=inlet.sourceQuality??setSourceQuality(w,inlet.id,{});
    const fractions=assay.tbpFractions.slice(),pool=fractions[0]+fractions[1];
    fractions[0]=pool*lightKt/(lightKt+heavyKt);
    fractions[1]=pool-fractions[0];
    setSourceQuality(w,inlet.id,{...assay,tbpFractions:fractions,tbpSulfurWtPct:null,tbpDensityKgM3:null});
    inlet.assayName='Расчётная разбивка нафты';
    notes.push(note);
    mapping.notes.push(note);
  }
  // Clear a previous economic optimum, including zero load on auxiliary feeds.
  clearProductionTargets(w);
  for(const n of w.nodes)if(n.process==='source'&&n.outputs[0]!==M.crude)n.setting=1;

  const capacity=type=>mapping.units.filter(u=>u.type===type).reduce((s,u)=>s+u.capacityKty,0);
  const nominal=capacity('card:3.01')+capacity('card:3.02')+capacity('card:3.03')+
    .45*capacity('card:4.01')+2*capacity('card:3.05');
  const total=map=>[...map.values()].reduce((s,v)=>s+v,0);
  const observed=total(local)+total(external);
  const design=Math.max(observed,nominal,old?.capacityKty??0);
  const build=(type,from,options={},direction=1)=>{
    const {x,y}=terminalPosition(w,from,GROUP_TYPES[type],direction);
    return buildGroup(w,type,x,y,options);
  };
  const unit=(group,key)=>w.nodes.find(n=>n.groupId===group.id&&n.key===key);
  const infer=(type,from,capacityTph,note)=>{
    const group=build(type,from,{capacityTph});
    mapping.units.push({type,label:group.label,groupId:group.id,rows:[],sourceKty:null,capacityKty:capacityTph*8,note,inferred:true});
    return group;
  };
  const link=(a,b,m,priority='normal')=>{
    if(!connectionOptions(w,a.id,b.id).includes(m))return;
    return connect(w,a.id,b.id,MATERIAL_PHASES[m],[m],{priority});
  };
  const feed=(sourceType,m,targetType)=>{
    for(const a of ports(m).filter(n=>sourceType.includes(n.type)))
      for(const b of ports(m,'inputs').filter(n=>targetType.includes(n.type)))link(a,b,m);
  };
  function service(receiver,m){
    const type='import:'+keyOf(m);
    let suppliers=ports(m).filter(n=>n.type===type||n.type.startsWith('card:'));
    if(!suppliers.length){
      const g=build(type,receiver,{},-1);
      suppliers=[unit(g,'buffer')];
    }
    for(const n of suppliers)link(n,receiver,m);
  }
  // Modifications below require explicit support from the equipment register
  // or feed sheet. Do not infer missing reactors just from a product deficit.
  for(const change of review.equipment??[]){
    const {type,note,capacityKty}=change;
    const original=change.replaceRow&&mapping.units.find(u=>u.rows.includes(change.replaceRow));
    if(original){
      removeGroup(w,original.groupId);
      mapping.units.splice(mapping.units.indexOf(original),1);
    }
    const g=infer(type,ports(M.naphtha)[0],capacityKty/8,note);
    notes.push(note);
    const groupNodes=w.nodes.filter(n=>n.groupId===g.id);
    for(const n of groupNodes){
      for(const m of portMaterials(n,'inputs')){
        if(m===M.hydrogen||m===M.acidMakeup)service(n,m);
        if(m===M.naphtha)for(const a of ports(m).filter(a=>['avt','elouAt','at'].includes(a.type)))link(a,n,m);
      }
      for(const m of portMaterials(n,'outputs')){
        const sale='dispatch:'+keyOf(m);
        if(!GROUP_TYPES[sale])continue;
        const [dest]=ports(m,'inputs').filter(t=>t.type===sale);
        link(n,dest??unit(build(sale,n),'buffer'),m,'surplus');
      }
    }
  }
  connectAlkylation(w,mapping,notes);
  // Parallel trains need independent routes. Avoid inventing a connection
  // from every splitter to every other grade in the refinery.
  feed(['card:4.01'],M.fccNaphtha,['card:2.02']);
  feed(['card:4.01'],M.c4OlefinCut,['card:3.05','card:3.06']);
  feed(['card:2.07'],M.fccFeed,['card:4.01']);
  feed(['card:1.04'],M.heavyNaphtha,['card:3.01','card:3.02']);
  feed(['card:1.04'],M.lightNaphtha,['card:3.03']);
  feed(['card:2.01'],M.sweetNaphtha,['card:1.04']);
  if(local.has(M.fccNaphtha)){
    for(const n of w.nodes.filter(n=>n.type==='card:4.01')){
      for(const m of portMaterials(n,'inputs')){
        if(w.edges.some(e=>e.to===n.id&&!e.groupId))continue;
        if(m===M.steam)service(n,m);
        if(m===M.fccFeed){
          const gasOils=ports(M.vgo).filter(n=>['avt','card:1.03'].includes(n.type));
          for(const a of gasOils)link(a,n,M.vgo);
          if(gasOils.length)notes.push('Вместо отсутствующего в расчётной карте остатка гидрокрекинга использован собственный ВГО. Глубина конверсии и сера бензина КК требуют проверки.');
        }
      }
    }
  }
  if(old){
    removeGroup(w,old.groupId);
    mapping.units.splice(mapping.units.indexOf(old),1);
  }
  const basis=ports(fccOnly?M.sweetFccNaphtha:M.reformate)[0];
  const requested=new Set([...local.keys(),...external.keys()]);
  if(!available(M.isomerate)&&!fccOnly){
    // Absent C5 separation: use the measured light stream as a proxy only
    // where that stream is in the source and the splitter really exists.
    if(local.has(M.naturalGasoline)&&!w.edges.some(e=>e.materials?.includes(M.unstableNaphtha)&&!e.groupId)){
      local.set(M.lightNaphtha,local.get(M.naturalGasoline));
      requested.add(M.lightNaphtha);
      local.delete(M.naturalGasoline);
      notes.push('Изопентановая фракция приближена лёгкой нафтой после разделения. Октановое число берётся по фактической подаче.');
    }
  }
  let mixer=null;
  if(!fccOnly){
    mixer=infer('blend',basis,design/8,'Расчётный смеситель с общим выходным узлом на суммарную подачу компонентов.');
    const iso=unit(mixer,'iso'),ref=unit(mixer,'ref');
    iso.label='Лёгкие компоненты и алкилат';
    ref.label='Риформат и бензины крекинга';
    iso.poolFeeds=ref.poolFeeds=extra.filter(m=>requested.has(m));
    if(requested.has(M.fccNaphtha))notes.push('Для бензина КК без отдельной очистки сохранена расчётная сера. Такая смесь может уйти промышленным потребителям.');
  }
  // Keep the cracking pool separate. Its sulfur can disqualify an entire
  // year's worth of cleaner reformate. Each grade gets its own tank and rack.
  let cracking=null;
  const crackingCuts=[M.fccNaphtha,M.sweetFccNaphtha].filter(m=>requested.has(m)||(!rows.length&&available(m)));
  const crackedKt=crackingCuts.reduce((s,m)=>s+(local.get(m)??0)+(external.get(m)??0),0);
  if(mixer&&crackingCuts.length&&available(M.isomerate)){
    const laneKty=Math.max(crackedKt,.45*capacity('card:4.01'))*1.05;
    cracking=infer('blend',basis,laneKty/8,'Отдельный контур бензина КК с минимальным расходом лёгкого компонента.');
    cracking.label='Отдельное смешение бензина КК';
    mapping.units.at(-1).label=cracking.label;
    unit(cracking,'ref').label='Бензины крекинга';
    unit(cracking,'ref').poolFeeds=crackingCuts;
    unit(cracking,'mixer').blendRatio=.05;
    const outlet=unit(cracking,'meter');
    const type='dispatch:gasoline';
    for(let i=0;i<Math.ceil(laneKty*ktHour/(GROUP_TYPES[type].nominalRate*3600));i++){
      const rack=build(type,outlet);
      rack.label='Отгрузка смеси с бензином КК';
      link(outlet,unit(rack,'buffer'),M.gasoline);
    }
    notes.push('Для контроля серы бензин КК направлен в отдельный смеситель и резервуар. Дозировка изомеризата принята по нижней границе смесителя, 5 т на 100 т бензина КК. Это расчётная схема разделения партий.');
  }
  const ethers=(external.get(M.mtbe)??0)+(local.get(M.mtbe)??0);
  const dose=ethers>0||(!rows.length&&available(M.mtbe));
  let skid=null;
  if(dose){
    skid=infer('etherDosing',mixer?unit(mixer,'meter'):basis,design/8,'Доля эфиров рассчитана по доступным компонентам с ограничением 10 % массы смеси.');
    const mix=unit(skid,'mixer');
    mix.etherShare=ethers?Math.min(.10,ethers/observed):.05;
    if(!ethers)notes.push('В отсутствие рецептуры принята пробная дозировка МТБЭ 5 % из собственного производства.');
    if(fccOnly){
      unit(skid,'base').fccBase=true;
      for(const node of ports(M.sweetFccNaphtha))link(node,unit(skid,'base'),M.sweetFccNaphtha);
    }else link(unit(mixer,'meter'),unit(skid,'base'),M.gasoline,'metered');
  }
  const goals=[];
  for(const [m,kt] of external){
    const g=build('import:'+keyOf(m),unit(m===M.mtbe?skid:mixer,'mixer'),{},-1);
    const node=w.nodes.find(n=>n.groupId===g.id&&n.process==='source');
    node.setting=Math.min(1,kt*ktHour/(node.nominalRate*3600));
    goals.push({material:m,external:true,tonnes:kt*1000});
    g.label='Привоз · '+MATERIALS[m];
  }
  const materials=new Set([...main,...requested,...(skid?[M.mtbe]:[])]);
  for(const m of materials){
    if(cracking&&m===M.isomerate)for(const a of ports(m))link(a,unit(cracking,'iso'),m);
    const targets=cracking&&crackingCuts.includes(m)?[unit(cracking,'ref')]:m===M.mtbe&&skid?[unit(skid,'ether')]:mixer?[unit(mixer,'iso'),unit(mixer,'ref')]:[];
    for(const a of ports(m))for(const b of targets)link(a,b,m);
    if(local.has(m))goals.push({material:m,external:false,tonnes:local.get(m)*1000});
    else if(!rows.length&&available(m)){
      // A scenario without component meters is a capacity case. No direct
      // fit to its reported gasoline output, no external octane make-up.
      goals.push({material:m,external:false,tonnes:design*1000});
    }
  }
  const terminal='dispatch:gasoline';
  const racks=ports(M.gasoline,'inputs').filter(n=>n.type===terminal&&
    !w.edges.some(e=>e.to===n.id&&!e.groupId));
  const outlet=unit(skid??mixer,'meter');
  while(racks.length<Math.ceil(design*ktHour/(GROUP_TYPES[terminal].nominalRate*3600)))
    racks.push(unit(build(terminal,outlet),'buffer'));
  for(const rack of racks){
    if(skid)link(outlet,rack,M.gasoline);
    if(mixer)link(unit(mixer,'meter'),rack,M.gasoline,skid?'surplus':'normal');
  }
  applySchemeLayout(w,layoutCandidates(w)[1]);
  return goals;
}

// Measured tonnage is a soft operating target. No order or fictitious
// receipt is introduced when an installation has no feasible feed.
export function operatingTargets({groups,meters,model},loads){
  const duty=[];
  for(const {id,kt} of loads){
    if(!Number.isFinite(kt)||kt<0||!groups.has(id))throw Error('Проверьте задание установки '+id);
    const {terms}=groups.get(id);
    const matched=model.upper.length;
    model.objective.push(0);
    model.upper.push(kt*1000/hours);
    model.constraints.push({terms:[...terms,[matched,-1]],op:'>=',rhs:0});
    duty.push(...terms,[matched,-2]);
  }
  // No evidence of a merchant hydrogen contract. Retain the physical
  // outlet for excess reformer H2 but no incentive to run a steam reformer
  // solely for export. Leave purchase costs, mass balances and limits intact.
  for(const {n,entries} of meters)if(n.process==='sale'){
    for(const {j,m} of entries)if(m===M.hydrogen)model.objective[j]=0;
  }
  return duty;
}

function fitMeters(problem,goals,startup,loads){
  if(startup)constrainC4Startup(problem,startup);
  const {model,net:{lines},volume}=problem;
  // Calibration meters belong to the *incoming* lines. A transfer across a
  // common header retains its original material and its source. Never insert
  // a virtual supply or turn a target into a forced product sale.
  const deviations=[];
  for(const {material,external,tonnes} of goals){
    const terms=lines.filter(l=>!l.edge.groupId&&l.m===material&&
      (l.to.type==='blend'||l.to.type==='etherDosing')&&l.from.type.startsWith('import:')===external)
      .map(l=>[l.index,1]);
    if(!terms.length)continue;
    // For actual delivery x and target t, |x-t| = x+t-2 min(x,t).
    // This form keeps a feasible zero-flow starting basis.
    const matched=model.upper.length;
    model.objective.push(0);model.upper.push(tonnes/hours);
    model.constraints.push({terms:[...terms,[matched,-1]],op:'>=',rhs:0});
    deviations.push(...terms,[matched,-2]);
  }
  const duties=loads?operatingTargets(problem,loads):[];
  const task=spawnSync('python3',[fileURLToPath(new URL('./calibration-lp.py',import.meta.url))],{
    input:JSON.stringify({model,volume,deviations,duties}),encoding:'utf8',env:{...process.env,OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1'}});
  if(task.status!==0)throw Error(task.stderr||task.error);
  const result=JSON.parse(task.stdout);
  if(result.status==='numerical')throw Error(result.message);
  return result;
}

export function calibrate(input,recipe,imports){
  const {record,mapping,simulation:s,summary}=input,w=record.world;
  w.calibrationVersion=1;
  const notes=[];
  const goals=configurePool(w,mapping,recipe.components,imports,notes,recipe.review);
  s.calibrationNotes=notes;
  if(!goals)return input;
  return refitPool(input,recipe,goals);
}

export function refitPool(input,recipe,goals,previous,loads){
  const {record,mapping,simulation:s,summary}=input,w=record.world;
  const startup=w.calibrationVersion>=2?{previous,inferred:new Set(mapping.units
    .filter(u=>u.inferred&&u.type==='card:3.04').map(u=>u.groupId))}:null;
  const lp=calibrateNetwork(w,{hours,maxCrudeT:s.targetCrude*1000,objective:'throughput'},p=>fitMeters(p,goals,startup,loads));
  if(lp.status!=='optimal'||!sum(lp.purchases))throw Error(lp.reason??'Пустой план');
  applyProductionControls(w,lp.controls,{applyBlends:true});
  if(recipe.review?.reserveOfftake)mapping.reserveOfftake=true;
  if(mapping.reserveOfftake){
    const share=recipe.review?.reserveShare??mapping.reserveShare??.02;
    if(!Number.isFinite(share)||share<=0||share>1)throw Error('Проверьте долю резервного отбора.');
    if(share!==.02||mapping.reserveShare!=null)mapping.reserveShare=share;
    reserveOfftake(w,share);
  }
  const primary=massKt(lp.purchases,M.crude);
  Object.assign(s,{primary,inputs:recordFlows(lp.purchases),outputs:recordFlows(lp.sales),offsite:sum(lp.offsite),
    discharges:recordFlows(lp.offsite),inventory:0,converged:lp.converged,
    issues:[...new Set([...lp.warnings,...lp.groups.filter(g=>g.load<=1e-9).map(g=>g.label+' · нет загрузки в стационарном плане.')])],
    groups:lp.groups.map(({id,label,throughputT,load})=>({id,label,throughputT,load}))});
  if(!s.note.includes('минимизированы абсолютные отклонения подачи'))s.note+=' При калибровке после максимизации приёма нефти минимизированы абсолютные отклонения подачи компонентов. Итоговая отгрузка бензина не задана.';
  Object.assign(summary,{primary,modelFeed:sum(lp.purchases),modelProducts:sum(lp.sales)+sum(lp.offsite),modelGap:lp.residualT/1000,
    status:!lp.converged?'Проверить свойства':primary<s.targetCrude*.999?'Ограничена подача':'Сырьё принято'});
  delete w.periodLedger;
  if(!readSavedWorld(structuredClone(record),record.scenario))throw Error('Схема не прошла проверку');
  return input;
}

if(import.meta.main){
  const [source,study,...ids]=process.argv.slice(2);
  const json=(...args)=>JSON.parse(readFileSync(join(...args)));
  const imports=json(study,'evidence/imports.json'),recipes=json(study,'recipes/internal.json');
  for(const id of ids.length?ids:Object.keys(recipes)){
    if(!/^[-A-Za-z0-9]+$/.test(id))throw Error('Код площадки');
    try{
      const data=calibrate(json(source,'final',id+'.json'),recipes[id],imports[id]);
      writeFileSync(join(study,'final',id+'.json'),JSON.stringify(data),{mode:0o600});
      const s=data.simulation;
      console.log(id,Math.round(s.primary),Math.round(s.outputs.find(r=>r.label===MATERIALS[M.gasoline])?.value??0),s.converged);
    }catch(e){process.exitCode=1;console.error(id,e.stack);}
  }
}

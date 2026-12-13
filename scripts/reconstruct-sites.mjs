// Build editable designs from a reviewed capacity register. The register,
// the feed targets and every run result are private inputs outside the repo.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createEmptyWorld,buildGroup,connect,setSourceQuality,portMaterials,GROUP_TYPES,step,totals} from '../engine.mjs';
import {planHookup,applyHookup} from '../hookup-plan.mjs';
import {terminalPosition} from '../game-outlet-repair.mjs';
import {optimizeNetwork} from '../production-network.mjs';
import {applyProductionControls} from '../production-controls.mjs';
import {M,MATERIALS,MATERIAL_PHASES} from '../scenario-data.mjs';
import {applySchemeLayout} from '../scheme-optimizer.mjs';
import {layoutCandidates} from '../auto-layout.mjs';
import {readSavedWorld,SAVE_VERSION} from '../saved-world.mjs';

const services=[M.water,M.hydrogen,M.fuelGas,M.deminWater,M.steam,M.oxygen,M.air,M.methane,
  M.leanAmine,M.methanol,M.catalystMakeup,M.acidMakeup,M.caustic,M.demulsifier,M.dieselAdditive];
const year=360*24;
const kty=rows=>rows.reduce((s,r)=>s+r.tonnes,0)/1000;
function combine(rows){
  const map=new Map();
  for(const {material,tonnes} of rows)if(tonnes>.0001)map.set(material,(map.get(material)??0)+tonnes/1000);
  return [...map].map(([m,value])=>({label:MATERIALS[m],value})).sort((a,b)=>b.value-a.value);
}
// An assigned downstream consumer may be idle because one of its other
// feeds is absent. Add a physical outlet, shared by grade, for the surplus.
// Never connect an import meter directly to a sale.
function surplusOutlets(w,units){
  const types=new Map(Object.entries(M).map(([key,m])=>[m,'dispatch:'+key]));
  const ids=new Set(units.map(u=>u.groupId));
  const terminals=new Map();
  for(const n of w.nodes)if(n.type.startsWith('dispatch:'))
    for(const m of portMaterials(n,'inputs'))terminals.set(m,n);
  for(const n of w.nodes.filter(n=>ids.has(n.groupId))){
    for(const m of portMaterials(n,'outputs')){
      const type=types.get(m),spec=GROUP_TYPES[type];
      if(!spec||n.key==='kero'||m===M.crude)continue;
      const outgoing=w.edges.filter(e=>!e.groupId&&e.from===n.id&&e.materials.includes(m));
      if(outgoing.some(e=>w.nodes.find(node=>node.id===e.to)?.type===type))continue;
      if(!terminals.has(m)){
        const {x,y}=terminalPosition(w,n,spec);
        const g=buildGroup(w,type,x,y);
        terminals.set(m,w.nodes.find(t=>t.groupId===g.id&&portMaterials(t,'inputs').includes(m)));
      }
      const dest=terminals.get(m);
      connect(w,n.id,dest.id,MATERIAL_PHASES[m],[m],{priority:'surplus',throughput:spec.nominalRate});
    }
  }
}
// On a cold start a zero setpoint at every relief outlet can prevent
// observing any sustainable flow for the next campaign. Keep a small
// proportional outlet on the affected designs, within physical capacity.
export function reserveOfftake(world,share=.02){
  const terminals=new Set(world.nodes.filter(n=>n.type.startsWith('dispatch:')).map(n=>n.id));
  let changes=0;
  for(const e of world.edges){
    if(!e.productionTargets||!terminals.has(e.to)||e.materials.length!==1)continue;
    const m=e.materials[0];
    const total=world.edges.reduce((s,f)=>s+(f.from===e.from?(f.productionTargets?.[m]??0):0),0);
    const minimum=Math.min(total*share,e.throughput*3600);
    if(minimum>(e.productionTargets[m]??0)){
      e.productionTargets[m]=minimum;
      changes++;
    }
  }
  return changes;
}

export function reconstruct(mapping,crudeKty,cuts){
  if(!(crudeKty>0))throw new Error('Требуется годовой объём первичного сырья.');
  const w=Object.assign(createEmptyWorld(),{engineeringMode:true});
  const issues=[];
  // Rate the crude meter against the site's operating horizon, independently
  // of the 8,000 nameplate hours used for installed process equipment.
  const feed=crudeKty*1000/year;
  buildGroup(w,'import:crude',-2200,0,{capacityTph:feed});
  if(cuts){
    const inlet=w.nodes.find(n=>n.process==='source');
    setSourceQuality(w,inlet.id,{tbpFractions:cuts.tbpFractions,tbpSulfurWtPct:null,tbpDensityKgM3:null});
    inlet.assayName='Расчётные выходы колонн';
    mapping.notes.push(cuts.note);
  }
  let x=0,y=0,width=0;
  for(const u of mapping.units){
    const spec=GROUP_TYPES[u.type];
    if(!spec||!(u.capacityKty>0))throw new Error('Проверьте тип и мощность '+u.label);
    if(y>5000){x+=width+250;width=0;y=0;}
    const g=buildGroup(w,u.type,x+spec.width/2,y+spec.height/2,{capacityTph:u.capacityKty/8});
    g.label=u.label;u.groupId=g.id;
    width=Math.max(width,g.width);y+=g.height+150;
  }
  let plan,allowedImports=services;
  while(!plan){
    try{plan=planHookup(w,null,{allowedImports});}
    catch(error){
      const skipped=allowedImports.find(m=>error.message.includes('«Поставка · '+MATERIALS[m]+'»'));
      if(skipped==null)throw error;
      issues.push(error.message);
      allowedImports=allowedImports.filter(m=>m!==skipped);
    }
  }
  applyHookup(w,plan);
  const byId=new Map(w.groups.map(g=>[g.id,g]));
  for(const i of plan.issues)issues.push([byId.get(i.groupId)?.label,i.detail].filter(Boolean).join(' · '));
  surplusOutlets(w,mapping.units);
  // Parallel rack modules at a saturated sale meter. Keep the tank, the
  // outgoing line and the loadout explicit instead of lifting a capacity cap.
  for(const [grade,count] of Object.entries(mapping.extraDispatch??{})){
    const type='dispatch:'+grade,spec=GROUP_TYPES[type],m=M[grade];
    const receivers=new Set(w.nodes.filter(n=>n.type===type).map(n=>n.id));
    const sources=new Set(w.edges.filter(e=>!e.groupId&&receivers.has(e.to)).map(e=>e.from));
    const nodes=w.nodes.filter(n=>sources.has(n.id));
    if(!nodes.length)throw Error('Не найден исходный отвод '+grade);
    for(let i=0;i<count;i++){
      const {x,y}=terminalPosition(w,nodes[0],spec);
      const g=buildGroup(w,type,x,y);
      const dest=w.nodes.find(n=>n.groupId===g.id&&portMaterials(n,'inputs').includes(m));
      for(const n of nodes)connect(w,n.id,dest.id,MATERIAL_PHASES[m],[m],{priority:'surplus',throughput:spec.nominalRate});
    }
    mapping.notes.push(MATERIALS[m]+' · добавлено параллельных узлов отгрузки по ограничению пропускной способности — '+count+'.');
  }
  // Keep the engineering graph intact when improving the drawing.
  applySchemeLayout(w,layoutCandidates(w)[1]);
  const options={hours:year,maxCrudeT:crudeKty*1000};
  let lp=optimizeNetwork(w,options);
  if(lp.status!=='optimal'||kty(lp.purchases.filter(r=>r.material===M.crude))<crudeKty*.999){
    const full=optimizeNetwork(w,{...options,objective:'throughput'});
    if(full.status==='optimal')lp=full;
  }
  const ok=lp.status==='optimal'&&kty(lp.purchases)>.0001;
  let primary=null;
  if(ok){
    primary=kty(lp.purchases.filter(r=>r.material===M.crude));
    issues.push(...lp.warnings);
    for(const g of lp.groups)if(g.load<=1e-9)issues.push(g.label+' · нет загрузки в стационарном плане.');
    applyProductionControls(w,lp.controls,{applyBlends:true});
    if(mapping.reserveOfftake)reserveOfftake(w);
  }else issues.push(lp.reason??'Не найден план с положительной переработкой.');
  const simulation={
    note:'Стационарный расчёт при создании проекта. Максимум первичной переработки за 8 640 ч с ограничением по сырью. Мощности установок приведены к 8 000 паспортных часов. '+(cuts?'Разгонка оценена по выходам колонн. Плотность и сера условно приняты по Urals.':'В отсутствие надёжной разбивки фракций для сырья условно принят Urals.')+' Учтены закупки вспомогательных сред, отгрузка и отводы. Обвязка и узлы ОЗХ подобраны мастером. Динамический пересчёт после пуска доступен в разделе «Баланс».',
    inputs:ok?combine(lp.purchases):[],outputs:ok?combine(lp.sales):[],issues:[...new Set(issues)],
    inventory:ok?0:null,offsite:ok?kty(lp.offsite):null,discharges:ok?combine(lp.offsite):[],
    targetCrude:crudeKty,primary,converged:ok&&lp.converged,
    groups:ok?lp.groups.map(({id,label,throughputT,load})=>({id,label,throughputT,load})):[]};
  const summary={primary,targetCrude:crudeKty,modelFeed:ok?kty(lp.purchases):null,modelProducts:ok?kty(lp.sales)+kty(lp.offsite):null,
    modelGap:ok?lp.residualT/1000:null,mapped:mapping.units.filter(u=>!u.inferred).length,unmapped:mapping.unmapped.length,
    status:!ok?'Нет расчёта':!lp.converged?'Проверить свойства':!primary?'Нет перегонки':primary<crudeKty*.999?'Ограничена подача':'Сырьё принято'};
  const record={version:SAVE_VERSION,scenario:'site-validation',paused:true,inspectorOpen:false,world:w};
  if(!readSavedWorld(JSON.parse(JSON.stringify(record)),record.scenario))throw new Error('Схема не прошла проверку сохранения.');
  return {record,mapping,simulation,summary};
}
if(import.meta.main){
  const [source,targets,assays,output,...ids]=process.argv.slice(2);
  const maps=JSON.parse(readFileSync(source)),feeds=JSON.parse(readFileSync(targets)),cuts=JSON.parse(readFileSync(assays));
  for(const id of ids.length?ids:Object.keys(maps)){
    if(!/^[a-zA-Z0-9-]+$/.test(id))throw Error('Некорректный идентификатор');
    const start=Date.now();
    try{
      const data=reconstruct(maps[id],feeds[id],cuts[id]),{record,simulation:s,summary}=data;
      writeFileSync(join(output,id+'.json'),JSON.stringify(data),{mode:0o600});
      console.log(id,record.world.nodes.length,summary.status,s.primary?.toFixed(2),'/',s.targetCrude,'поток',summary.modelFeed?.toFixed(2),'невязка',summary.modelGap?.toExponential(1),s.issues.length,'зам.',Date.now()-start,'мс');
      if(process.env.CHECK_START){
        const w=record.world;step(w,900);
        console.log(id,'начальная загрузка',w.inputByMaterial[0]*year*4/1000,w.sold,totals(w).error);
      }
    }catch(e){console.error(id,e.stack);process.exitCode=1;}
  }
}

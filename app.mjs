import {displayNumber} from './display-number.mjs';
import {syncCapitalRate} from './capital-view.mjs';
import {constructionCost,formatConstruction,constructionRate} from './construction.mjs';
import './browser-compat.mjs';
import {clearProductionTargets,setEtherShare} from './production-controls.mjs';
import {createProductionPage} from './production-view.mjs';
import {renderSankey} from './sankey-view.mjs';
import {renderPrices} from './prices-view.mjs';
import {setProjectPrices} from './project-prices.mjs';
import {openStreams} from './stream-explorer.mjs';
import {createPrView} from './pr-view.mjs';
import {runCommission} from './production-runner.mjs';
import {dutyReport,measuredLoads} from './pr-performance.mjs';
import {activeProcesses} from './pr-commission.mjs';
import {periodReport} from './game-ledger.mjs';
import {openHookup} from './hookup-view.mjs';
import {openInvestment} from './investment-view.mjs';
import {openBlendPlanner} from './blend-planner-view.mjs';
import {setBlendRatio} from './blend-planner.mjs';
import { TYPES, GROUP_TYPES, MATERIALS, COLORS, createEmptyWorld, createWorld, buildGroup, removeGroup, removeNode, removeEdge, setLoad, setGroupOnline, setNodeOnline, isNodeOnline, effectiveGroupOnline, serviceBlockers, setServiceDependency, fillPercent, setProcessMode, setSourceQuality, inventoryQuality } from './engine.mjs';
import { apparatusDescription } from './plant.mjs';
import { scenarioOperation } from './scenario-operations.mjs';
import { designGroupSpec, isBlueprintType } from './blueprint.mjs';
import { appendTechnicalNotes, escapeText } from './inspector-notes.mjs';
import { createBuildMenu } from './build-menu.mjs';
import { renderProcessUses } from './process-uses.mjs';
import { PROCESS_TYPES } from './process-catalog.mjs';
import { planProcessRoutes, applyProcessRoutes } from './process-routing.mjs';
import { offsiteById, streamLegend } from './catalog.mjs';
import { createScene } from './canvas.mjs';
import { createLayoutControls } from './layout-controls.mjs';
import {availableFunds} from './game-money.mjs';
import {createStudyView} from './study-view.mjs';
import {bindSitePolicy,withSitePolicy} from './site-policy-view.mjs';
import {prepareDesign,crudeSources,intakeForm,bindIntake} from './crude-intake.mjs';
import {planOutletRepair,applyOutletRepair} from './game-outlet-repair.mjs';
import { createInspectorPreview } from './inspector-preview.mjs';
import { renderConnections, autoRouteMessage } from './connections-view.mjs';
import { updateThermalState, thermalReadout, thermalLegendHTML } from './thermal.mjs';
import { M } from './scenario-data.mjs';
import {formatCapacity,formatDaily,formatAnnual} from './capacity-units.mjs';
import {ratedProduct,plantCapacityMarkup,formatPlantCapacity} from './gas-capacity.mjs';
import {syncDrawing} from './group-relocation.mjs';

import { operatingControls, operatingReadout, sourceControl, bindSourceControl, qualityPanel, qualityReadout } from './game-inspection.mjs';
import { mountGameAdvisor } from './game-advisor-view.mjs';
import { renderLedger } from './game-ledger-view.mjs';
import { parkControls, parkReadout, changeParkStrategy } from './game-park-view.mjs';
import {SAVE_VERSION, readSavedWorld} from './saved-world.mjs';

import { sizingOptions,quoteProcessSize } from './game-sizing.mjs';
import { equipmentPassport,configureSizeDialog } from './build-sizing-view.mjs';
import { headerReadout,bindHeader,headerPanel } from './header-inspection.mjs';
import { setHeaderPriority,resizeGasPlant,resizePrimaryPlant,isPrimaryPlant } from './engine.mjs';
import { DIRECTORY_KEY, ACTIVE_SITE_KEY, loadDirectory, newSite, withoutSite, siteSaveKey, referenceSites, referenceFor, withReference, isArchivedReference, latestReference, withUpgrade } from './site-directory.mjs';
import {copyDesign} from './annual-study.mjs';
import {openTour} from './tour-view.mjs';
import {mountDiesel} from './diesel-view.mjs';
import {installSeasonalReserve} from './reference-season.mjs';
import {createReferenceWorld} from './reference-refinery.mjs';
import {copyReferenceSettings} from './reference-upgrade.mjs';
import {enter,exitProfile} from './account-access.mjs';
import { siteStore } from './site-save-store.mjs';

async function startGame(){
const $ = id => document.getElementById(id);
const priorKeys = ['fraktsiya.world.equipment-cdu-r01-visbreaking-r11-v1','fraktsiya.world.cdu-r01-visbreaking-r11-v1'];
let browserStorage,largeStorage;
try{browserStorage=window.localStorage;}catch{}
try{largeStorage=window.indexedDB;}catch{}
const repository=await enter(browserStorage,largeStorage);
const storage=repository.storage;
const projectKey=repository.siteKey;
const savedMessage=repository.server?'Сохранено на сервере':'Сохранено в этом браузере';
let sites=loadDirectory(storage);
const siteById=id=>sites.find(s=>s.id===id);
const sessionSaves=new Map();
let activeSite=sites[0].id;
try{
  const previous=storage?.getItem(ACTIVE_SITE_KEY);
  if(siteById(previous))activeSite=previous;
}catch{}
let switching=false, saveSequence=0;
const fmt = displayNumber({maximumFractionDigits: 2});
const hourlyRate = displayNumber({maximumFractionDigits: 1});
const money = displayNumber({maximumFractionDigits: 0});
const sum = numbers => numbers.reduce((a,b) => a+b, 0);
const amount = (n, unit) => (unit === '₽' ? money : fmt).format(n) + ' ' + unit;
const pipeNames = {all:'Универсальная линия',gas:'Газопровод',liquid:'Жидкостная линия',heavy:'Линия тяжёлого продукта',solid:'Транспорт твёрдого продукта'};
const iconPaths = {
  sankey:'M3 4v16M21 3v7M21 14v7M3 6C13 6 11 5 21 5M3 10C13 10 11 8 21 8M3 13C12 13 12 16 21 16M3 17C12 17 12 19 21 19',
  optimize:'M3 18l5-7 5 3 8-10M16 4h5v5M4 21h16',
  trend:'M3 3v18h18 M6 15l5-6 4 3 6-8 M16 4h5v5',
  streams:'M3 6h16 M15 2l4 4-4 4 M21 18H5 M9 14l-4 4 4 4',
  sample:'M8 3h8 M10 3v7L4 19q-.5 2 2 2h12q2.5 0 2-2l-6-9V3 M7 15h10',
  zones:'M3 3h7v8H3z M14 3h7v4h-7z M14 11h7v10h-7z M3 15h7v6H3z',
  person:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2c0-7 16-7 16 0v2',
  outward:'M6 18 18 6M6 6h12v12',
  settings:'M3 7h5m4 0h9M3 17h9m4 0h5 M8 4h4v6H8z M12 14h4v6h-4z',
  branch:'M4 19v-7q0-3 3-3h10 M12 4l5 5-5 5 M4 17h15',
  map:'M3 4h6v5H3z M15 15h6v5h-6z M6 9v8h9 M9 6h9v9',
  chart:'M3 4v16h18 M7 15l4-5 3 2 6-7',
  arrange:'M2 4h6v5H2z M16 4h6v5h-6z M9 15h6v5H9z M5 9v3h14V9 M12 12v3',
  undo:'M9 5L3 10l6 5 M4 10h10a6 6 0 0 1 0 12',
  clock:'M12 3a9 9 0 1 1-.01 0 M12 6v6l4 2',
  build:'M3 20l5-5 M7 13l4 4 M7 6l4-3 9 8-3 3-5-5-3 3-3-3z',
  pause:'M8 5v14 M16 5v14',play:'M7 4l12 8-12 8z',
  input:'M4 13v6h16v-6 M12 3v11m-4-4 4 4 4-4',
  output:'M4 13v6h16v-6 M12 15V4m-4 4 4-4 4 4',
  tank:'M4 7c0-4 16-4 16 0s-16 4-16 0v10c0 4 16 4 16 0V7',
  finance:'M3 6h17v13H3z M3 9h17 M14 13h3',cursor:'M5 3l14 9-7 1-3 7z',
  move:'M12 2v20 M2 12h20 M9 5l3-3 3 3 M9 19l3 3 3-3 M5 9l-3 3 3 3 M19 9l3 3-3 3',
  fit:'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
  inspect:'M3 7V3h4 M17 3h4v4 M21 17v4h-4 M7 21H3v-4 M8 8h8v8H8z',
  source:'M3 20h18 M5 19v-7l5-5 6 2 4-5 M8 5l3 2-1 4 M15 10v9',
  column:'M8 20V6l2-3h4l2 3v14z M8 9h8 M8 14h8 M4 20h16 M4 15h4',
  cracker:'M3 20h18 M5 19V9l3-3 3 3v10 M14 19V5l2-3 3 3v14 M8 5V3 M11 13h3',
  market:'M3 20h18 M4 18V9h12v9 M3 9l7-5 7 5 M8 18v-6h5v6 M19 6v11',
  pipe:'M2 5h8v10h12 M2 8h5v10h15',trash:'M3 6h18 M8 6V3h8v3 M6 6l1 14h10l1-14 M10 10v6 M14 10v6'
};
function icon(name){return '<i data-icon="'+name+'" aria-hidden="true"></i>';}
function paintIcons(root=document){
  for(const holder of root.querySelectorAll('i[data-icon]:empty')){
    const path=iconPaths[holder.dataset.icon] || iconPaths.map;
    holder.innerHTML='<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="'+path+'"></path></svg>';
  }
}
async function restore(site){
  if(sessionSaves.has(site.id))return sessionSaves.get(site.id);
  const record=await repository.read(projectKey(site));
  if(!record)return null;
  const decoded=readSavedWorld(record,site.scenario);
  if(!decoded)throw new Error('Сохранение площадки «'+site.label+'» не удалось прочитать.');
  return decoded;
}
function initialWorld(site){
  if(referenceFor(site.template)){
    const reference=createReferenceWorld(site.template);
    if(installSeasonalReserve(reference))reference.dieselPlan={winterT:2400000,arcticT:1100000,months:[1,2,3,10,11,12]};
    return reference;
  }
  if(site.template==='empty'){
    const empty=createEmptyWorld();
    empty.cash=1e9;
    return empty;
  }
  // The standalone build includes a fresh snapshot made by this same engine.
  return typeof __REFINERY_START_JSON__==='string'?JSON.parse(__REFINERY_START_JSON__):createWorld();
}
function browserDesign(world){
  return prepareDesign(withSitePolicy(world));
}
function unmodifiedExample(site,record){
  if(site.template!=='demo' || typeof __REFINERY_START_JSON__!=='string')return false;
  if(!record)return true;
  if(record.world.time!==0)return false;
  // Only an exact match can reuse the embedded report on reload. The archive
  // doesn't affect a new run, which always starts with a fresh ledger.
  const expected=browserDesign(initialWorld(site));
  updateThermalState(expected);
  const signature=({periodLedger,investment,programSettings,capitalFx,...design})=>JSON.stringify(design);
  return signature(expected)===signature(record.world);
}
async function loadSite(id){
  if(!siteById(id))await editDirectory(rows=>withReference(rows,id));
  const requested=siteById(id);
  if(isArchivedReference(requested))await editDirectory(rows=>withUpgrade(rows,requested));
  const site=siteById(latestReference(requested).id);
  const record=await restore(site);
  // No pre-upgrade save may ever be written back by the new simulator.
  if(record?.world?.reference?.version===1)throw Error('Для этого проекта сохранена предыдущая версия схемы.');
  const design=record?.world??initialWorld(site);
  let notice='';
  // The same upgrade is offered from the public launcher and the archive.
  const archive=!record&&site.referenceVersion===2&&sites.find(s=>isArchivedReference(s)&&latestReference(s).id===site.id);
  if(archive){
    notice='Открыта новая схема. Исходный проект доступен в архиве площадок.';
    try{
      const previous=await repository.read(projectKey(archive));
      copyReferenceSettings(design,previous?.world);
    }catch{
      notice='Часть настроек не перенесена. Исходный проект доступен в архиве площадок.';
    }
  }
  return {site,record,design,notice};
}
const first=await loadSite(activeSite);
const saved=first.record;
if(activeSite!==first.site.id){
  activeSite=first.site.id;
  try{storage?.setItem(ACTIVE_SITE_KEY,activeSite);}catch{}
}
let world=browserDesign(first.design);
let construction=false, tool='select', pipeKind='all', origin=null, buildCapacity;
function selectionFor(record){
  if(record && (record.selected===null || objectById(record.selected)))return record.selected;
  return world.groups.find(g=>g.type==='avt')?.id || world.groups[0]?.id || world.nodes[0]?.id || null;
}
let selected=selectionFor(saved);
let view='scheme', removeId=null, toastTimer;
let initialized=false, frameId=null;
let needsSave=false, autosaveTimer=null, idleSave=null;
let lastClock=0, animationClock=0;
updateThermalState(world);
const demoDescription=$('scenario-description').textContent;
const preview=createInspectorPreview(requestFrame);
const markupCache=new WeakMap();
function setText(element,value){if(element.textContent!==value)element.textContent=value;}
function setMarkup(element,value){
  if(markupCache.get(element)===value)return;
  element.innerHTML=value;
  markupCache.set(element,value);
}
function requestFrame(){
  if(!initialized || document.hidden)return;
  if(frameId===null)frameId=requestAnimationFrame(frame);
}
function invalidateMap(){requestFrame();}
let programPage, disposeSankey, drawnAnnual, visiblePrices;
let wizard=null, inspectorOpen=false, periodView=null;
const study=createStudyView({
  report:publish=>{
    publish(periodView);
    if(initialized)updatePlanning();
    $('diesel-program')?.dispatchEvent(new Event('studyupdated'));
  },save,icon,paintIcons,
  changed(){
    if(!initialized)return;
    preview.invalidate();invalidateMap();updateReadouts();
  }
});
study.restart(world,saved?.timing,unmodifiedExample(siteById(activeSite),saved));
function invalidateProgram(){
  programPage?.destroy();
  programPage=undefined;
  $('production').replaceChildren();
  disposeSankey?.();
  drawnAnnual=disposeSankey=visiblePrices=undefined;
}
function changedScene(keepUndo=false,verified=null){
  resetCommission();
  if(!keepUndo){
    delete world.productionUndo;
    const before=study.view;
    if(before.nodes.length!==world.nodes.length||before.edges.length!==world.edges.length||
      world.edges.some((edge,i)=>edge.id!==before.edges[i].id))clearProductionTargets(world);
  }
  invalidateProgram();
  arrangement.topologyChanged();
  updateThermalState(world);
  study.restart(world,undefined,false,verified);
  scene.replaceSnapshot(study.view);
  outletPlan=planOutletRepair(world);
  updateDesignControls();
  if($('specimen'))bindSpecimen();
  preview.invalidate();invalidateMap();
}
const buildMenu=createBuildMenu();
const smallScreen=matchMedia('(max-width:740px)');
function showInspector(show){
  const opening=show&&!inspectorOpen;
  inspectorOpen=show;
  $('workspace').classList.toggle('inspector-hidden',!show);
  // A hidden mobile sheet ignores the scroll reset performed by pick().
  if(opening)$('inspector').scrollTop=0;
  $('inspect-toggle').setAttribute('aria-expanded',String(show));
  preview.invalidate();invalidateMap();
  if(show && initialized)updateReadouts();
}
showInspector(saved?.inspectorOpen===true);
const scene=createScene($('plant'),study.view,{onNode:clickNode,onGroup:clickGroup,onEdge:clickEdge,onGround:clickGround,
  onInvalidate:invalidateMap,onMoveError:toast,
  onMove(id,x,y){
    try{
      arrangement.relocate(id,x,y);
      setTool('select');pick(id);toast('Установка перемещена');
    }catch(error){toast(error.message);}
  },
  onZoom(scale){setText($('zoom-value'),Math.round(scale*100)+'%');}
});
scene.select(selected);
const utilityButton=$('utility-toggle');
utilityButton.onclick=()=>{
  const visible=utilityButton.getAttribute('aria-pressed')!=='true';
  utilityButton.setAttribute('aria-pressed',String(visible));
  utilityButton.title=visible?'Скрыть вспомогательные потоки':'Показать вспомогательные потоки';
  scene.setUtilitiesVisible(visible);
  if(!scene.isObjectVisible(selected))pick(null);
  invalidateMap();
  toast(visible?'Показаны все потоки':'Вспомогательные потоки скрыты');
};
const arrangement=createLayoutControls(()=>world,(routes,keepCamera=false)=>{
  resetCommission();
  syncDrawing(world,study.view);
  if(keepCamera)scene.geometryChanged();else scene.fit(routes);
  invalidateMap();save();
});
function isPlacement(mode){return Object.prototype.hasOwnProperty.call(GROUP_TYPES,mode)||isBlueprintType(mode);}
function focusObject(id){pick(id);scene.focus(id);}
function startConnections(group,direct=null,reveal=true){
  construction=false;tool='select';origin=null;scene.setMode(tool);
  $('move-tool').classList.remove('selected');
  $('build-toggle').classList.remove('on');$('build-toggle').setAttribute('aria-pressed','false');
  $('build-toggle').setAttribute('aria-label','Добавить объект');
  $('build-toggle').querySelector('span').textContent='Добавить';$('map-hint').hidden=true;
  selected=group.id;scene.select(selected);wizard={groupId:group.id,direction:'in',direct,firstOpen:true};showInspector(reveal);renderAside();
}
function finishConnections(){wizard=null;renderAside();$('inspector').scrollTop=0;}
function inspectPicked(id){pick(id);showInspector(true);}
function clickGroup(id){
  if(tool==='delete')requestRemoval(id);
  else if(isPlacement(tool))toast('Выберите свободное место вне контура');
  else if(tool==='connect')toast('Выберите аппарат, к которому нужно подключить линию');
  else {if(construction)build(false);inspectPicked(id);}
}
function save(){
  if(autosaveTimer!==null){clearTimeout(autosaveTimer);autosaveTimer=null;}
  if(idleSave!==null){window.cancelIdleCallback(idleSave);idleSave=null;}
  const site=siteById(activeSite);
  if(!site)return;
  const record={version:SAVE_VERSION,scenario:site.scenario,world,timing:study.timing,paused:true,selected,inspectorOpen,fpsEnabled};
  sessionSaves.set(site.id,record);
  const sequence=++saveSequence;
  needsSave=false;
  setText($('save-status'),'Сохраняем изменения…');
  return repository.write(projectKey(site),record).then(()=>{
    if(activeSite!==site.id && sessionSaves.get(site.id)===record)sessionSaves.delete(site.id);
    if(sequence===saveSequence)setText($('save-status'),savedMessage);
    return true;
  }).catch(error=>{
    if(sequence===saveSequence){
      needsSave=true;
      const warning=error.status===401?'Сеанс истёк. Проект остаётся в памяти вкладки.':'Хранилище недоступно. Изменения остаются в памяти вкладки.';
      setText($('save-status'),warning);toast(warning);
    }
    return false;
  });
}
function saveIfNeeded(){if(needsSave)save();}
function markForSave(){
  needsSave=true;
  if(autosaveTimer!==null || idleSave!==null || document.hidden)return;
  autosaveTimer=setTimeout(()=>{
    autosaveTimer=null;
    if(window.requestIdleCallback){
      idleSave=window.requestIdleCallback(()=>{idleSave=null;saveIfNeeded();},{timeout:2000});
    }else saveIfNeeded();
  },10000);
}
function toast(message){
  $('toast').textContent=message;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').hidden=true;},3100);
}
function pick(id){wizard=null;selected=id;markForSave();scene.select(id);renderAside();$('inspector').scrollTop=0;}
function setTool(next,moveId=null,requestedCapacity){
  if(commissioning)cancelCommission();
  if(next!==tool||requestedCapacity!=null)buildCapacity=requestedCapacity;
  if(next==='move')arrangement.cancel();
  wizard=null;tool=next;origin=null;scene.setMode(next,moveId);
  $('move-tool').classList.toggle('selected',next==='move');
  $('select-tool').classList.toggle('selected',next==='select');
  const hint=$('map-hint');
  $('place-nearby').hidden=!isPlacement(next);
  const design=sizingOptions(next);
  $('place-config').hidden=!design;
  if(design){
    const tph=buildCapacity??design.defaultTph;
    $('place-config').innerHTML=(ratedProduct(next)?'Выпуск · ':'Мощность · ')+plantCapacityMarkup(next,tph);
    $('place-config').title=formatPlantCapacity(next,tph);
  }
  const text=$('hint-text');
  text.textContent=isPlacement(next)?'Разместите '+(GROUP_TYPES[next]?.label || designGroupSpec(next).label):next==='connect'?'Выберите аппарат-отправитель':next==='delete'?'Выберите объект для демонтажа':
    next==='move'?(moveId?'Укажите новое место':'Перетащите установку или выберите её и укажите место')+' · Esc — отмена':'';
  hint.hidden=!text.textContent;
  if(smallScreen.matches && (isPlacement(next)||['delete','connect','move'].includes(next)))showInspector(false);
  renderAside();
}
function build(on){
  construction=on;$('build-toggle').classList.toggle('on',on);
  $('build-toggle').setAttribute('aria-pressed',String(on));
  $('build-toggle').querySelector('span').textContent=on?'Готово':'Добавить';
  $('build-toggle').setAttribute('aria-label',on?'Завершить добавление':'Добавить объект');
  if(on){buildMenu.clearSearch();setView('scheme');showInspector(true);$('inspector').scrollTop=0;}
  setTool('select');
}
function setView(next){
  if(next!=='scheme'){arrangement.cancel();if(commissioning)cancelCommission();}
  view=next;
  if(next!=='scheme'&&study.playing)study.toggle();
  if(next==='balance'&&tool==='move')setTool('select');
  for(const name of ['scheme','balance','sankey','production','prices']){
    $(name==='scheme'?'workspace':name).hidden=name!==next;
    const tab=$(name+'-tab');
    tab.classList.toggle('active',name===next);
    if(name===next)tab.setAttribute('aria-current','page');
    else tab.removeAttribute('aria-current');
  }
  if(next!=='scheme'&&construction)build(false);
  invalidateMap();preview.invalidate();resetSamples();resetFps();
  updateReadouts();
}
function guard(fn){
  try{settleClock();fn();changedScene();save();updateReadouts();}catch(e){toast(e.message);}
}
function clickNode(id){
  if(tool==='delete'){requestRemoval(id);return;}
  if(tool==='connect'){
    if(!origin){origin=id;scene.select(id);$('hint-text').textContent='От '+id+' → выберите аппарат-получатель';return;}
    const from=objectById(origin), to=objectById(id);
    if(from.id===to.id){toast('Выберите другой аппарат');return;}
    const group=world.groups.find(g=>g.id===from.groupId);
    if(group)startConnections(group,{from,to,kind:pipeKind});
  }else if(isPlacement(tool)){toast('Для установки нужно свободное место');}
  else {if(construction)build(false);inspectPicked(id);}
}
function clickEdge(id){
  if(tool==='delete')requestRemoval(id);
  else if(tool==='connect')toast('Выберите аппарат на конце линии');
  else {if(construction)build(false);inspectPicked(id);}
}
function clickGround(x,y){
  if(isPlacement(tool)){
    guard(()=>{
      const design=sizingOptions(tool);
      const g=buildGroup(world,tool,x,y,design?{capacityTph:buildCapacity??design.defaultTph}:undefined);
      build(false);focusObject(g.id);
      // The phone inspector is a sheet covering the map controls. Prepare
      // manual connections there, but leave P.R. reachable after placement.
      if(g.qualitative)showInspector(!smallScreen.matches);
      else startConnections(g,null,!smallScreen.matches);
      toast('Размещено: '+g.label);
    });
  }else if(tool==='select'&&!construction)pick(null);
}
// Safari before 15.4 exposes <dialog> as a regular element.
function openDialog(dialog) {
  if(commissioning)cancelCommission();
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
    return;
  }
  const trigger = document.activeElement;
  const form = dialog.querySelector('form[method="dialog"]');
  const controls = () => Array.from(dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')).filter(button => button.offsetWidth > 0);
  function close(value) {
    dialog.returnValue = value;
    dialog.removeAttribute('open');
    document.body.classList.remove('dialog-fallback');
    form.removeEventListener('click', choose);
    form.removeEventListener('submit', submit);
    dialog.removeEventListener('keydown', keyboard);
    if (trigger && trigger.isConnected) trigger.focus();
    dialog.dispatchEvent(new Event('close'));
  }
  function choose(event) {
    const button = event.target.closest('button');
    if (!button || button.type==='button') return;
    event.preventDefault();
    if(!button.formNoValidate && form.reportValidity && !form.reportValidity())return;
    close(button.value);
  }
  function submit(event) {
    event.preventDefault();
    close(event.submitter?.value??form.querySelector('button:not([formnovalidate])')?.value??'cancel');
  }
  function keyboard(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close('cancel');
    } else if (event.key === 'Tab') {
      const buttons = controls();
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === buttons[0]) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); buttons[0].focus();
      }
    }
  }
  form.addEventListener('click', choose);
  form.addEventListener('submit', submit);
  dialog.addEventListener('keydown', keyboard);
  dialog.setAttribute('open', '');
  document.body.classList.add('dialog-fallback');
  controls()[0].focus();
}
function requestRemoval(id){
  const group=world.groups.find(g=>g.id===id);
  const node=world.nodes.find(n=>n.id===id);
  removeId=id;
  const scope=group?'Все аппараты в границах установки и соединённые с ними линии будут сняты. ':node?'Подключённые линии тоже будут сняты. ':'';
  $('remove-info').textContent='Демонтировать объект «'+(group?.label||node?.label||'Линия')+' '+id+'»? '+scope+'Материальные остатки поступят на внешнее хранение.';
  $('remove-dialog').returnValue='cancel';openDialog($('remove-dialog'));
}
$('remove-dialog').addEventListener('close',()=>{
  if($('remove-dialog').returnValue==='remove'&&removeId){
    guard(()=>{
      if(world.groups.some(g=>g.id===removeId))removeGroup(world,removeId);
      else if(world.nodes.some(n=>n.id===removeId))removeNode(world,removeId);else removeEdge(world,removeId);
      pick(null);toast('Демонтаж завершён');
    });
  }
  removeId=null;
});
const kv=(label,value,color)=>'<div class="kv"><span>'+(color?'<i class="dot" style="background:'+color+'" aria-hidden="true"></i>':'')+escapeText(label)+'</span><strong>'+escapeText(value)+'</strong></div>';
const heading=(label,unit='')=>'<div class="subhead"><h3>'+label+'</h3><small>'+unit+'</small></div>';
function recipeDetails(type){
  const recipe=TYPES[type].recipe;
  if(!recipe)return '';
  const rows=recipe.yields.map((fraction,i)=>fraction>0?kv(MATERIALS[i],amount(fraction*100,'т')):'').join('');
  return '<details class="recipe"><summary>Выходы на 100 т сырья · '+recipe.source+'</summary>'+rows+'</details>';
}
function primaryShare(model){
  return model?.feedMix?.find(part=>part.material===model.primaryMaterial)?.fraction ?? 1;
}
function chargePassport(model,group){
  if(!model?.feedMix)return '';
  const capacity=(group?.sizing?.capacityTph??model.nominalRate)/primaryShare(model);
  return '<div class="group">'+heading('Паспортная подача шихты',formatCapacity(capacity))+
    model.feedMix.map(({material,fraction})=>kv(MATERIALS[material],amount(fraction*100,'%')+' · '+formatCapacity(fraction*capacity))).join('')+'</div>';
}
function stageRecipe(recipe,title='Материальный расчёт',model) {
  const basis=model?.feedMix?'углеводородной шихты':'основного сырья';
  const tonnes=100*primaryShare(model);
  const formatSide=entries=>(entries || []).map(([i,v])=>kv(MATERIALS[i],amount(v*tonnes,'т'))).join('');
  return '<details class="recipe"><summary>'+title+' на 100 т '+basis+'</summary><p class="quiet">'+escapeText(recipe.source || '')+'</p>'+
    (recipe.inputs?.length?heading('Вход')+formatSide(recipe.inputs):'')+
    (recipe.outputs?.length?heading('Выход')+formatSide(recipe.outputs):'')+'</details>';
}
function objectById(id) {
  return world.nodes.find(n=>n.id===id) || world.edges.find(e=>e.id===id) || world.groups.find(g=>g.id===id);
}
function choice(item, text) {
  return '<button data-object="'+escapeText(item.id)+'"><span>'+escapeText(text || (item.label??item.id)+(item.equipmentCount>1?' ×'+item.equipmentCount:''))+'</span><small>'+escapeText(item.id)+'</small></button>';
}
function processName(node) {
  if(node.process==='design')return node.stageName || (node.offsiteId?'Объект обслуживания':'Аппарат технологической схемы');
  return ({source:'Приём сырья', column:'Физическое разделение', visbreak:'Термический крекинг', reaction:'Преобразование потока', blend:'Смешение', sink:'Вывод с модельной границы', sale:'Отгрузка продукта'})[node.process] || 'Перемещение и накопление';
}
function localOperation(n) {
  const operation=scenarioOperation(n);
  if(operation)return operation;
  if(n.description)return n.description;
  const description=apparatusDescription(n);
  if(description)return description;
  if(n.process==='column')return 'Испарение и ректификация. Фракции разделяются по интервалам кипения.';
  if(n.process==='visbreak')return 'Термическое расщепление тяжёлых углеводородов мазута с образованием более лёгких продуктов.';
  if(n.process==='source')return 'На границе завода учитываются масса приобретённой нефти и её стоимость.';
  if(n.process==='sale')return 'Принятый продукт выводится с завода, а стоимость отгруженной партии зачисляется на счёт.';
  return 'Аппарат принимает и передаёт поток с учётом вместимости и пропускной способности.';
}
function stockPanel() {
  return '<div class="group">'+heading('Состав запаса','т')+'<div id="component-strip" class="stock-strip"></div><div id="component-list"></div></div>';
}
function boundariesNav() {
  $('empty-site').hidden=construction || world.nodes.length>0 || world.groups.length>0;
  const selector=$('installation-select');
  const current=world.groups.find(g=>g.id===selected)?.id || objectById(selected)?.groupId || '';
  const token=world.groups.map(g=>g.id).join(',');
  if(selector.dataset.revision!==token){
    selector.replaceChildren(new Option('Весь завод',''),...world.groups.map(g=>new Option(g.label+' · '+g.id,g.id)));
    selector.dataset.revision=token;
  }
  selector.value=current;
}
function connectionControls(group){
  if(!group || group.qualitative)return '';
  return '<button class="action" data-auto-connect>Автоподключение</button><button data-connections>Настроить линии</button>';
}
function offsiteDetails(item) {
  return item?'<div class="group">'+heading('Назначение')+'<p class="quiet">'+escapeText(item.service)+'</p>'+heading('Оборудование')+'<p class="quiet">'+escapeText(item.equipment)+'</p>'+heading('Контроль')+'<p class="quiet">'+escapeText(item.metric)+'</p></div>':'';
}
function serviceControl(object,group=null){
  const online=object.online!==false;
  const owner=group || object;
  const blockers=group || world.groups.includes(object)?serviceBlockers(world,owner):[];
  const active=online && (group?effectiveGroupOnline(world,group):!world.groups.includes(object) || effectiveGroupOnline(world,object));
  const status=blockers.length?'Остановлено обслуживанием':group?.online===false?'Установка остановлена':online?'Включено':'Выведено из работы';
  const reason=blockers.length?'<p class="quiet service-reason">Недоступно обслуживание · '+escapeText(blockers.map(g=>g.label+' ('+g.id+')').join(', '))+'</p>':'';
  return '<div class="service-state '+(active?'':'off')+'"><span>'+status+'</span><button data-service aria-pressed="'+(!online)+'">'+(online?'Вывести из работы':'Ввести в работу')+'</button></div>'+reason;
}
function serviceLinks(group) {
  if(!group.qualitative)return '';
  const links=(world.serviceDependencies || []).filter(d=>d.serviceId===group.id);
  const checks=world.groups.filter(g=>!g.qualitative).map(g=>{
    const checked=links.some(d=>d.dependentId===g.id);
    return '<label><input type="checkbox" data-dependency="'+escapeText(g.id)+'" '+(checked?'checked':'')+'><span>'+escapeText(g.label)+' · '+escapeText(g.id)+'</span></label>';
  });
  return '<details class="recipe service-links"><summary>Обслуживаемые установки · '+links.length+'</summary><p class="quiet">Остановка этого объекта приостановит все отмеченные установки целиком.</p>'+checks.join('')+'</details>';
}

function productRating(group){
  // Old sites may already contain a service symbol (G06 or S03). Leave
  // its outage dependencies intact and offer the physical process here.
  const service={G05:'card:2.09',G06:'card:2.09',G07:'card:2.09',S03:'card:2.12'}[group.offsiteId];
  if(service){
    const name=service==='card:2.09'?'УПВ · Водород':'УПС · Сера';
    return '<p class="quiet">Объект обслуживания без выпуска. Мощность задаётся на производственной установке.</p>'+
      '<button class="product-rating" data-add-gas="'+service+'" aria-haspopup="dialog">Добавить '+name+'</button>';
  }
  if(isPrimaryPlant(group.type)){
    const basis=group.type==='card:1.03'?'Мощность по мазуту':'Мощность по нефти';
    const feed=group.sizing?.capacityTph??GROUP_TYPES[group.type].nominalRate*3600;
    return '<button class="product-rating" data-resize-primary aria-haspopup="dialog"><span>'+basis+'<br>'+
      plantCapacityMarkup(group.type,feed)+'</span><b>Изменить</b></button>';
  }
  if(!ratedProduct(group.type))return '';
  const feed=group.sizing?.capacityTph??GROUP_TYPES[group.type].nominalRate*3600;
  return '<button class="product-rating" data-resize-gas aria-haspopup="dialog"><span>Проектный выпуск<br>'+
    plantCapacityMarkup(group.type,feed)+'</span><b>Изменить</b></button>';
}
function renderGroup(group) {
  const members=world.nodes.filter(n=>n.groupId===group.id);
  const offsite=group.offsiteId && offsiteById(group.offsiteId);
  const links=world.edges.filter(e=>e.groupId===group.id);
  const label=group.offsiteId?'Объект обслуживания':'Расчётная установка';
  const specification=GROUP_TYPES[group.type];
  const model=PROCESS_TYPES[group.type];
  return '<div class="identity"><div class="object-icon">'+icon('map')+'</div><div><h3>'+escapeText(group.label)+'</h3><div class="item-code">'+escapeText(group.id)+' · '+label+'</div></div></div>'+
    (['diesel','train:winter','train:blend-summer','train:blend-winter','train:blend-arctic'].includes(group.type)?
      '<div class="group-actions"><button data-diesel-program>Программа ДТ · сезон и выпуск</button></div>':'')+
    productRating(group)+'<p class="quiet" id="annual-duty" hidden></p>'+intakeForm(group,members)+sourceControl(members)+serviceControl(group)+outletStatus(group)+operatingControls(group,members)+parkControls(world,group)+equipmentPassport(group,members)+headerPanel(group)+'<div class="group-actions"><button data-focus>Приблизить</button><button data-move>Переместить</button>'+connectionControls(group)+
    (group.qualitative?'':'<button data-period-report>Баланс установки</button>')+
    '<button data-remove-installation>Демонтировать установку</button></div>'+
    (!group.qualitative?renderProcessUses(group,members,world):'')+offsiteDetails(offsite)+serviceLinks(group)+
    chargePassport(model,group)+(group.cardId && specification?.recipe?stageRecipe(specification.recipe,'Баланс установки',model):'')+
    (specification?.modelNote?'<p class="quiet">'+escapeText(specification.modelNote)+'</p>':'')+
    (group.qualitative?'':'<div class="group">'+heading('В границах установки')+'<div id="group-stats"></div></div>')+
    '<div class="group">'+heading('Оборудование и порты',members.length)+'<div class="apparatus-list">'+members.map(n=>choice(n)).join('')+'</div></div>'+
    (links.length?'<details class="recipe"><summary>Внутренние связи · '+links.length+'</summary><div class="apparatus-list">'+links.map(e=>choice(e,e.label||e.from+' → '+e.to)).join('')+'</div></details>':'');
}
function renderObject(node,edge,group) {
  const obj=node || edge;
  const members=group?world.nodes.filter(n=>n.groupId===group.id):[];
  const idx=members.findIndex(n=>n.id===obj.id);
  const back=group?'<button class="crumb" data-object="'+escapeText(group.id)+'">← '+escapeText(group.label)+'</button>':'';
  const schematic=group?.qualitative || edge?.schematic || node?.process==='design';
  const label=node?(node.label??node.id)+(node.equipmentCount>1?' ×'+node.equipmentCount:''):(edge?.label || pipeNames[edge?.kind] || 'Линия');
  const kind=node?processName(node):schematic?(streamLegend[edge.streamType] || 'Связь по инженерной схеме'):pipeNames[edge.kind];
  const title='<div class="identity"><div class="object-icon">'+icon(node?'inspect':'pipe')+'</div><div><h3>'+escapeText(label)+'</h3><div class="item-code">'+escapeText(obj.id)+' · '+escapeText(kind)+'</div></div></div>'+
    (edge?.schematic?'<p class="quiet">Технологическая связь · расход не задан</p>':node?.process==='design' && !node.offsiteId?
      '<p class="quiet">Расход внутри аппарата в модели не задан.</p>':'');
  const links=node?world.edges.filter(e=>e.from===obj.id||e.to===obj.id):[];
  const lineList=node?links.map(e=>choice(e,(e.to===obj.id?'↘ ':'↗ ')+(e.label || objectById(e.to===obj.id?e.from:e.to)?.label || e.id))).join(''):
    [edge.from,edge.to].map((id,i)=>choice(objectById(id),(i?'Приём · ':'Подача · ')+objectById(id).label)).join('');
  const nav=idx<0?'':'<div class="group-actions">'+
    (idx>0?'<button data-object="'+escapeText(members[idx-1].id)+'" aria-label="Предыдущий аппарат">← Назад</button>':'')+
    (idx+1<members.length?'<button data-object="'+escapeText(members[idx+1].id)+'" aria-label="Следующий аппарат">Далее →</button>':'')+'</div>';
  const split=edge?.productionTargets?Object.entries(edge.productionTargets).map(([m,q])=>'<p class="quiet">Плановое распределение · '+escapeText(MATERIALS[m])+' · '+fmt.format(q*24)+' т/сут</p>').join(''):'';
  const stats=schematic?'':'<div class="group">'+heading('Параметры')+'<div id="object-stats"></div></div>';
  const load=node&&!schematic&&!(node.process==='source' && node.outputs[0]===M.crude)?'<div class="group">'+heading('Задание нагрузки','<span id="load-value"></span>')+'<input type="range" id="load" min="0" max="100" step="1" value="'+Math.round(node.setting*100)+'" aria-label="Задание нагрузки аппарата в процентах"></div>':'';
  const products=node&&!schematic?'<details class="recipe"><summary>Допустимые потоки</summary><p class="quiet">Вход · '+escapeText(node.inputs.map(i=>MATERIALS[i]).join(', ') || 'Поставка извне')+'</p><p class="quiet">Выход · '+escapeText(node.outputs.map(i=>MATERIALS[i]).join(', ') || 'Отгрузка за границы завода')+'</p></details>':'';
  const recipe=node?.recipe ? stageRecipe(node.recipe,node.recipe.coupled?'Вклад аппарата':undefined,PROCESS_TYPES[node.type]) :
    node&&['column','visbreak'].includes(node.process)?recipeDetails(node.type):'';
  const caption=node?.offsiteId?'Внешний вид объекта ОЗХ':node?'Разрез аппарата':'Продольный разрез линии';
  const cutaway=node||!edge.schematic?'<figure class="cutaway-panel"><canvas id="specimen" width="420" height="320" aria-label="'+caption+'"></canvas><figcaption>'+caption+'</figcaption></figure>':'';
  const offsite=node?.offsiteId && offsiteById(node.offsiteId);
  const calculation=schematic?'':(node&&group?'<button class="model-report-button" data-period-report>Баланс процесса</button>'+operatingControls(group,[node])+sourceControl([node]):'')+qualityPanel();
  return back+title+split+(node&&group?productRating(group):'')+intakeForm(group,node?[node]:[])+nav+cutaway+calculation+(node && group && !schematic?'<div class="group-actions">'+connectionControls(group)+'</div>':'')+(offsite?serviceControl(group)+serviceLinks(group):node?serviceControl(node,group):'')+offsiteDetails(offsite)+(node&&!offsite?'<div class="group">'+heading('Процесс')+'<p class="quiet">'+escapeText(localOperation(node))+'</p></div>':'')+stats+load+(schematic?'':stockPanel())+recipe+products+
    (lineList?'<details class="recipe" '+(schematic?'open':'')+'><summary>'+(node?'Подключённые потоки':'Концы линии')+'</summary><div class="apparatus-list">'+lineList+'</div></details>':'');
}
function sizeNewPlant(type,onPlace){
  openCapacity(type,tool===type?buildCapacity:undefined,availableFunds(world),GROUP_TYPES[type].label,world,
    onPlace,'К размещению');
}
function chooseBuild(type,capacityTph) {
  const spec=GROUP_TYPES[type] || (isBlueprintType(type)?designGroupSpec(type):null);
  if(!spec)return;
  const design=sizingOptions(type);
  const minimum=design?quoteProcessSize(type,design.minTph,world).cost:GROUP_TYPES[type]?constructionCost(world,type):0;
  if(availableFunds(world)<minimum){toast('Недостаточно средств на строительство');return;}
  buildMenu.selectProcess(type);build(true);setTool(type,null,capacityTph);
}
function changeMode(groupId,mode) {
  guard(()=>{
    setProcessMode(world,groupId,mode);
    renderAside();
    toast('Технологический режим изменён');
  });
}
function attachAdvisor(panel,group=null) {
  const host=document.createElement('section');
  host.className='advisor-section';host.id='game-advisor';
  const anchor=panel.querySelector('#connection-title,.build-global,[data-feed-node]')??panel.querySelector('.group-actions,.identity');
  if(anchor)anchor.after(host);else panel.prepend(host);
  if(group && !group.qualitative){
    const check=document.createElement('button');
    check.className='check-hookup';check.dataset.hookup=group.id;
    check.setAttribute('aria-haspopup','dialog');
    check.textContent='Проверить обвязку и пуск';
    check.onclick=()=>hookup(group.id);
    host.before(check);
  }
  mountGameAdvisor(host,world,{
    onDiesel:()=>openBlends('diesel'),
    groupId:group?.id??null,
    measurements:()=>study.view,
    onBuild:chooseBuild,onHookup:hookup,onRepair:id=>repairOutlets(id),
    onInspect(id){if(construction)build(false);showInspector(true);focusObject(id);},
    onMode:changeMode,
    onConnect({groupId,from,to,kind,material,receiptPriority,planned}) {
      const sender=objectById(from),receiver=objectById(to),group=objectById(groupId);
      if(!sender||!receiver||!group)return;
      startConnections(group,{from:sender,to:receiver,kind,material,receiptPriority,planned});
    },
  });
}
function bindSpecimen(){
  const node=study.view.nodes.find(n=>n.id===selected),edge=study.view.edges.find(e=>e.id===selected);
  if(!node&&!edge)return;
  const group=world.groups.find(g=>g.id===(node||edge).groupId);
  const offline=node?!isNodeOnline(world,node):!isNodeOnline(world,edge.from)||!isNodeOnline(world,edge.to);
  preview.set($('specimen'),node||edge,!node,offline,Boolean(group?.qualitative&&group.showProcess));
}

let outletPlan=planOutletRepair(world);
function updateDesignControls(){
  const sources=crudeSources(world);
  const target=sum(sources.map(n=>n.nominalRate*n.setting*3600));
  $('intake-limit').textContent=formatAnnual(target);
  $('open-intake').title='Настроить приём нефти · '+formatCapacity(target);
  $('open-intake').hidden=!sources.length;
  const repair=$('repair-outlets');
  repair.hidden=outletPlan.status!=='ready';
  repair.title='Подключить свободные терминалы и достроить недостающие · '+formatConstruction(outletPlan.cost,constructionRate(world));
  repair.querySelector('span').textContent='Добавить отгрузку · '+outletPlan.issues.length;
}
function outletStatus(group){
  if(group.qualitative)return '';
  const plan=planOutletRepair(world,group);
  if(!plan.issues.length){
    const reason=plan.other.find(note=>['no-feed','outlet-offline','pipe-capacity'].includes(note.code));
    return reason?'<p class="outlet-reason">'+escapeText(reason.detail)+'</p>':'';
  }
  return '<div class="outlet-reason"><strong>Ограничения отгрузки</strong>'+
    plan.issues.map(i=>'<div>'+escapeText(MATERIALS[i.material])+' · '+escapeText(i.reason)+' · '+formatDaily(i.rateTph)+'</div>').join('')+
    '<button data-repair>Добавить отгрузку · '+formatConstruction(plan.cost,constructionRate(world))+'</button></div>';
}
function repairOutlets(group=null){
  guard(()=>{
    const repaired=applyOutletRepair(world,group);
    if(!repaired.routes.length){toast('Недостающих путей отгрузки нет');return;}
    wizard=null;
    renderAside();toast('Добавлено терминалов · '+repaired.addedGroups.length+'  /  Линий · '+repaired.addedEdges.length);
  });
  scene.fit();
}
$('repair-outlets').onclick=()=>repairOutlets();
$('open-intake').onclick=()=>{
  const sources=crudeSources(world);
  const intake=sources.find(n=>n.groupId===selected||n.id===selected)??sources[0];
  if(!intake)return;
  if(construction)build(false);
  inspectPicked(intake.groupId??intake.id);
  $('intake-year')?.focus();
};
function renderAside(){
  boundariesNav();
  const panel=$('inspector');
  $('aside-title').textContent=construction?'Каталог объектов':'Инспектор';
  const n=world.nodes.find(o=>o.id===selected),e=world.edges.find(o=>o.id===selected);
  const g=world.groups.find(o=>o.id===selected);
  preview.clear();
  componentUI=null;
  if(wizard){
    const group=world.groups.find(g=>g.id===wizard.groupId);
    if(group){
      $('aside-title').textContent='Подключение потоков';$('aside-tag').textContent='ЛИНИИ';
      renderConnections(panel,world,group,wizard,finishConnections,(edge,verb='Подключено')=>{
        changedScene();save();toast(verb+' · '+edge.label);updateReadouts();
      },toast,settleClock,attachAdvisor);
      return;
    }
    wizard=null;
  }
  if(construction){
    $('aside-tag').textContent='КАТАЛОГ';
    buildMenu.render(panel,world,tool,{
      setTool,pipeNames,pipeKind,buildCapacity,onSize:()=>$('place-config').click(),
      selectBuild(type){
        if(type!=='card:2.09'&&type!=='card:2.12'){setTool(type);return;}
        sizeNewPlant(type,(key,q)=>setTool(key,null,q));
      },
      setLine(kind){pipeKind=kind;setTool('connect');},
      connectSite(){guard(()=>{const result=applyProcessRoutes(world,null);toast(autoRouteMessage(result,world));});},
      removeId:selected && objectById(selected)?selected:null,onRemove:requestRemoval
    });
  }else if(g){
    $('aside-tag').textContent=g.offsiteId?'ОЗХ':'УСТАНОВКА';panel.innerHTML=renderGroup(g);
    const programme=panel.querySelector('[data-diesel-program]');
    if(programme)programme.onclick=()=>openBlends('diesel');
    panel.querySelector('[data-focus]').onclick=()=>scene.focus(g.id);
    panel.querySelector('[data-move]').onclick=()=>{
      scene.fit();setTool('move',g.id);
    };
  }else if(n||e){
    const group=world.groups.find(o=>o.id===(n||e).groupId);
    $('aside-tag').textContent=n?'АППАРАТ':'ЛИНИЯ';panel.innerHTML=renderObject(n,e,group);
    if(n || !e.schematic)bindSpecimen();
    if($('component-list'))installComponents(n,e);
    if(n){
      if($('load')){
        $('load').oninput=()=>{settleClock();if(world.programLimits)delete world.programLimits[n.id];setLoad(world,n.id,Number($('load').value)/100);changedScene();markForSave();updateReadouts();};
        $('load').onchange=save;
      }
    }
  }else{
    $('aside-tag').textContent='';panel.innerHTML='<p class="quiet">Выберите контур, аппарат или линию на карте.</p>';
  }
  const service=panel.querySelector('[data-service]');
  const ownerGroup=g || (n?.offsiteId && world.groups.find(site=>site.id===n.groupId));
  if(service){
    const obj=ownerGroup||n;
    service.onclick=()=>guard(()=>{
      const online=obj.online===false;
      if(ownerGroup)setGroupOnline(world,ownerGroup.id,online);else setNodeOnline(world,n.id,online);
      renderAside();
    });
  }
  for(const checkbox of panel.querySelectorAll('[data-dependency]'))checkbox.onchange=()=>guard(()=>{
    const target=world.groups.find(item=>item.id===checkbox.dataset.dependency);
    setServiceDependency(world,ownerGroup.id,target.id,checkbox.checked);
    renderAside();
    panel.querySelector('.service-links').open=true;
  });
  const selectedGroup=g || world.groups.find(site=>site.id===(n||e)?.groupId);
  const addGas=panel.querySelector('[data-add-gas]');
  if(addGas)addGas.onclick=()=>sizeNewPlant(addGas.dataset.addGas,chooseBuild);
  const resizePrimary=panel.querySelector('[data-resize-primary]');
  if(resizePrimary&&selectedGroup)resizePrimary.onclick=()=>{
    const {type,id,sizing}=selectedGroup;
    openCapacity(type,sizing?.capacityTph,Infinity,selectedGroup.label,world,(_,feed)=>guard(()=>{
      resizePrimaryPlant(world,id,feed);
      renderAside();toast('Мощность изменена. Нажмите «П.Р.» для проверки подачи и отвода фракций.');
    }));
  };
  const resizeGas=panel.querySelector('[data-resize-gas]');
  if(resizeGas&&selectedGroup)resizeGas.onclick=()=>{
    const {type,id,sizing}=selectedGroup;
    openCapacity(type,sizing?.capacityTph,Infinity,selectedGroup.label,world,(_,feed)=>guard(()=>{
      resizeGasPlant(world,id,feed);
      renderAside();toast('Проектный выпуск · '+formatPlantCapacity(type,feed));
    }));
  };
  const repair=panel.querySelector('[data-repair]');
  if(repair)repair.onclick=()=>repairOutlets(selectedGroup);
  bindIntake(panel,world,selectedGroup,execute=>guard(()=>{
    execute();renderAside();toast('Мощность приёма изменена · идёт перерасчёт');
  }),inspectPicked);
  const report=panel.querySelector('[data-period-report]');
  if(report&&selectedGroup)report.onclick=()=>{
    setView('balance');
    periodView?.selectHorizon(study.horizon);
    periodView?.selectScope({groupId:selectedGroup.id,nodeId:n?.id});
    $('period-ledger').scrollIntoView({block:'start'});
  };
  const remove=panel.querySelector('[data-remove-installation]');
  if(remove&&g)remove.onclick=()=>requestRemoval(g.id);
  if(g)bindHeader(panel,world,g,(edgeId,priority)=>guard(()=>{
    setHeaderPriority(world,g.id,edgeId,priority);renderAside();
  }));
  const route=panel.querySelector('[data-connections]');
  if(route)route.onclick=()=>startConnections(selectedGroup);
  const auto=panel.querySelector('[data-auto-connect]');
  if(auto){
    const plan=planProcessRoutes(world,selectedGroup);
    const note=document.createElement('p');note.className='quiet connection-estimate';
    note.textContent=autoRouteMessage(plan,world);
    auto.parentElement.after(note);
    auto.onclick=()=>guard(()=>{
      const result=applyProcessRoutes(world,selectedGroup);
      renderAside();toast(autoRouteMessage(result,world));
    });
  }
  for(const button of panel.querySelectorAll('[data-object]'))button.onclick=()=>focusObject(button.dataset.object);
  for(const button of panel.querySelectorAll('[data-build-process]'))button.onclick=()=>{
    const key=button.dataset.buildProcess;chooseBuild(GROUP_TYPES[key]?key:'card:'+key,Number(button.dataset.capacityTph)||undefined);
  };
  if(construction || g || !n&&!e)attachAdvisor(panel,construction?null:g);
  const selector=$('process-mode');
  if(selector && selectedGroup)selector.onchange=()=>changeMode(selectedGroup.id,selector.value);
  const dose=$('ether-dose');
  if(dose&&selectedGroup)dose.onsubmit=event=>{
    event.preventDefault();
    guard(()=>{
      const percent=Number($('ether-percent').value.trim().replace(',','.'));
      setEtherShare(world,selectedGroup.id,percent/100);
      renderAside();toast('Дозировка МТБЭ изменена');
    });
  };
  bindSourceControl(panel,world,(node,assay,props)=>guard(()=>{
    setSourceQuality(world,node.id,props);node.assayName=assay;
    renderAside();toast('Новый паспорт применяется к следующим поставкам');
  }),openDialog);
  const park=$('park-strategy');
  if(park && g)park.onchange=()=>guard(()=>{changeParkStrategy(world,g,park.value);renderAside();});
  if(!construction && (g || n))appendTechnicalNotes(panel,selectedGroup);
  paintIcons(panel);updateReadouts();
}
function installComponents(node,edge){
  const strip=$('component-strip'), list=$('component-list');
  const relevant=new Set(node ? [...node.inputs,...node.outputs] : edge.materials);
  componentUI=MATERIALS.map((name,i)=>{
    const segment=document.createElement('i');
    segment.style.background=COLORS[i];strip.append(segment);
    const row=document.createElement('div');row.className='stock-row';
    const dot=document.createElement('i');dot.className='dot';dot.style.background=COLORS[i];
    const label=document.createElement('span');label.textContent=name;
    const value=document.createElement('b');
    row.append(dot,label,value);list.append(row);
    return {segment,row,value,relevant:relevant.has(i),width:null};
  });
}
let componentUI=null;
function updateMapRates(){
  const sample=study.sample;
  if(sample?.day){
    const hours=sample.day*24;
    setText($('map-feed-rate'),hourlyRate.format(sample.crude/hours)+' т/ч');
    setText($('map-sale-rate'),hourlyRate.format(sample.shipped/hours)+' т/ч');
    return;
  }
  let feed=0, shipped=0;
  for(const node of study.view.nodes){
    if(node.process==='source' && node.outputs[0]===M.crude)feed+=node.rate;
    else if(node.process==='sale')shipped+=node.rate;
  }
  setText($('map-feed-rate'),hourlyRate.format(feed*3600)+' т/ч');
  setText($('map-sale-rate'),hourlyRate.format(shipped*3600)+' т/ч');
}
const annualLoads=new WeakMap();
function updateReadouts(){
  setText($('map-count'),world.groups.length+' уст.  /  '+world.nodes.length+' апп.');
  if(view==='balance'){
    if(!periodView)periodView=renderLedger($('period-ledger'),world);
    study.updateLedger(periodView);
    return;
  }
  if(view!=='scheme'){updatePlanning();return;}
  updateMapRates();
  if(!inspectorOpen || wizard || construction)return;
  const current=study.view;
  const group=current.groups.find(g=>g.id===selected);
  if(group){
    const annual=$('annual-duty'),forecast=study.annual;
    if(annual){
      if(forecast&&!annualLoads.has(forecast))annualLoads.set(forecast,measuredLoads(world,periodReport(forecast,'year',0)));
      const load=annualLoads.get(forecast)?.get(group.id);
      annual.hidden=!load;
      if(load)setText(annual,'Прогноз · '+load.detail+(load.fraction<.97?'. Ограничения — в отчёте «П.Р.».':''));
    }
    if($('header-meters'))setMarkup($('header-meters'),headerReadout(current,group));
    if(!$('group-stats'))return;
    const members=current.nodes.filter(n=>n.groupId===group.id);
    const ids=new Set(members.map(n=>n.id));
    const internal=current.edges.filter(e=>e.groupId===group.id);
    if($('operating-readout'))setMarkup($('operating-readout'),operatingReadout(current,group,members));
    if($('park-readout'))setMarkup($('park-readout'),parkReadout(current,group,inventoryQuality));
    const nodeMass=members.reduce((total,n)=>total+sum(n.stock),0);
    const pipeMass=internal.reduce((total,e)=>total+e.cells.reduce((m,cell)=>m+sum(cell),0),0);
    const outbound=current.edges.filter(e=>ids.has(e.from)&&!ids.has(e.to));
    const inbound=current.edges.filter(e=>ids.has(e.to)&&!ids.has(e.from));
    const flow=edges=>amount(edges.reduce((total,e)=>total+e.rate*3600,0),'т/ч');
    setMarkup($('group-stats'),kv('Запас в аппаратах и линиях',amount(nodeMass+pipeMass,'т'))+
      kv('Подача во входные линии',flow(inbound))+kv('Подача в выходные линии',flow(outbound)));
    return;
  }
  const n=current.nodes.find(o=>o.id===selected),e=current.edges.find(o=>o.id===selected);
  if(!n&&!e || !$('object-stats'))return;
  const stock=n?n.stock:MATERIALS.map((_,i)=>e.cells.reduce((acc,c)=>acc+c[i],0));
  const stockMass=sum(stock);
  setMarkup($('object-stats'),kv(n?'Фактическая нагрузка':'Расход на входе',amount((n||e).rate*3600,'т/ч'))+
    (n?kv('Номинальная нагрузка',formatCapacity(n.nominalRate*3600))+kv('Вместимость',amount(n.capacity,'т')):kv('Направление',e.from+' → '+e.to))+
    (n?.drumPhase?kv('Фаза камеры',{fill:'Подача сырья',finish:'Завершение партии',unload:'Выгрузка кокса'}[n.drumPhase]):'')+
    kv('Температура · оценка',thermalReadout(n||e))+kv('Масса внутри',amount(stockMass,'т'))+
    (n?kv('Заполнение',amount(fillPercent(n),'%'))+'<div class="fill-gauge"><i style="width:'+fillPercent(n)+'%"></i></div>':'')+(n?.process==='sale'?kv('Отгружено всего',amount(n.soldTonnes,'т')):''));
  if($('stream-quality'))setMarkup($('stream-quality'),qualityReadout(n,e));
  if(n && $('operating-readout')){
    const train=current.groups.find(g=>g.id===n.groupId);
    if(train)setMarkup($('operating-readout'),operatingReadout(current,train,[n]));
  }
  if(n && $('load-value'))setText($('load-value'),Math.round(n.setting*100)+' %');
  if(componentUI)componentUI.forEach((entry,i)=>{
    const width=stockMass ? (stock[i]*100/stockMass).toFixed(2) : '0';
    if(width!==entry.width){entry.segment.style.width=width+'%';entry.width=width;}
    const hidden=stock[i]===0 && !entry.relevant;
    if(entry.row.hidden!==hidden)entry.row.hidden=hidden;
    if(!hidden)setText(entry.value,fmt.format(stock[i]));
  });
}
$('legend').innerHTML='<details><summary>Обозначения сред · '+MATERIALS.length+'</summary><div>'+MATERIALS.map((m,i)=>'<span><i class="dot" style="background:'+COLORS[i]+'"></i>'+escapeText(m)+'</span>').join('')+'</div></details>'+thermalLegendHTML();
const openCapacity=configureSizeDialog($('capacity-dialog'),openDialog,(type,capacity)=>{
  if(type!==tool)return;
  buildCapacity=capacity;setTool(type);
});
$('place-config').onclick=()=>openCapacity(tool,buildCapacity,availableFunds(world),GROUP_TYPES[tool].label,world);
$('place-nearby').onclick=()=>{
  if(!isPlacement(tool))return;
  const spec=GROUP_TYPES[tool] || designGroupSpec(tool);
  if(!world.groups.length){clickGround(0,0);return;}
  const right=world.groups.reduce((bound,g)=>Math.max(bound,g.x+g.width/2),0);
  const object=objectById(selected);
  const site=world.groups.find(g=>g.id===(object?.groupId || selected));
  clickGround(right+spec.width/2+140,site?.y || 0);
};
$('installation-select').onchange=e=>{
  const id=e.target.value;
  if(construction)build(false);
  if(id){focusObject(id);showInspector(true);}
  else {pick(null);scene.fit();}
};
try {
  const previous=priorKeys.map(key=>storage.getItem(key)).find(Boolean);
  if(previous){
    $('prior-save').hidden=false;
    $('download-prior').onclick=()=>{
      const link=document.createElement('a'), url=URL.createObjectURL(new Blob([previous],{type:'application/json'}));
      link.href=url;link.download='fraktsiya-previous.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    };
  }
}catch { /* Browser storage can be disabled. */ }
const showPolicy=bindSitePolicy(openDialog,policy=>{
  world.sitePolicy=policy;
  showPolicy(policy);
  changedScene(true);
  periodView.showForecast();
  renderAside();
  save();
});
const templateSummary={
  island:'Своё топливо, водород, тепло и электричество',
  grid:'Внешний метан и покупная электроэнергия',
  demo:'Стартовая схема · 5 000 тыс. т/год',
  empty:'Собственная схема НПЗ'
};
for(const ref of referenceSites){
  $('site-template').add(new Option(ref.label,ref.template));
}
function updateSiteControls(){
  showPolicy(world.sitePolicy);
  populateSites();
  const site=siteById(activeSite);
  $('workspace-menu').textContent=(site.id==='demo'?'Площадки':site.label)+' ▾';
  $('workspace-menu').title='Выбрать площадку · '+site.label;
  $('scenario-description').textContent=referenceFor(site.template)?
    'Две линии по 15 млн т/год на Urals и аналоге конденсата Eagle Ford. План авиакеросина — 1,5 млн т ТС-1 и 0,5 млн т Jet A-1. Бензины К5 — АИ-92, АИ-95 и АИ-100. '+templateSummary[site.template]+'. Правки сохраняются в вашей учётной записи.':
    site.template==='demo'?demoDescription:'Собственная схема НПЗ. Задайте параметры оборудования и соедините совместимые потоки.';
}
async function openSite(id,{preserveCurrent=true}={}){
  if(switching||id===activeSite)return;
  switching=true;
  try{
  if(!siteById(id)&&!referenceSites.some(s=>s.id===id))return;
  const {site,record,design,notice}=await loadSite(id);
  id=site.id;
  if(!siteById(id)||id===activeSite)return;
  const nextWorld=browserDesign(design);
  resetCommission();arrangement.reset();settleClock();
  if(preserveCurrent)save();
  stopScheduling();
  activeSite=id;
  try{storage?.setItem(ACTIVE_SITE_KEY,id);}catch{}
  invalidateProgram();
  periodView?.destroy();periodView=null;
  world=nextWorld;
  syncCapitalRate(world,commitCapital,true);
  study.restart(world,record?.timing??null,unmodifiedExample(site,record));
  outletPlan=planOutletRepair(world);
  updateDesignControls();
  selected=selectionFor(record);
  construction=false;tool='select';buildCapacity=undefined;origin=wizard=removeId=null;
  buildMenu.selectCategory('process');animationClock=0;
  $('build-toggle').classList.remove('on');$('build-toggle').setAttribute('aria-pressed','false');
  $('build-toggle').setAttribute('aria-label','Добавить объект');
  $('build-toggle').querySelector('span').textContent='Добавить';
  $('move-tool').classList.remove('selected');
  $('map-hint').hidden=true;$('select-tool').classList.add('selected');
  delete $('installation-select').dataset.revision;
  updateThermalState(world);
  scene.setWorld(study.view);scene.select(selected);arrangement.topologyChanged();
  updateSiteControls();showInspector(record?.inspectorOpen===true);
  setView('scheme');renderAside();
  lastClock=performance.now();
  save();invalidateMap();
  if(notice)toast(notice);
  }finally{switching=false;}
}
async function editDirectory(edit){
  async function apply(){
    // Another tab may have created or removed sites since this dialog opened.
    await repository.refreshDirectory?.();
    const current=storage?.getItem(DIRECTORY_KEY)?loadDirectory(storage):sites;
    const rows=await edit(current);
    await repository.updateDirectory?.(rows);
    if(storage)storage.setItem(DIRECTORY_KEY,JSON.stringify(rows));
    sites=rows;
    return rows;
  }
  if(navigator.locks?.request)return navigator.locks.request(repository.directoryKey,apply);
  return apply();
}
function populateSites(){
  const list=$('site-list'),examples=$('reference-list'),archive=$('archive-list');
  list.replaceChildren();examples.replaceChildren();archive.replaceChildren();
  function addChoice(site,parent,canRemove){
    const row=document.createElement('div');row.className='site-row';
    const archived=parent===archive;
    const button=document.createElement('button');button.value=site.id;
    button.id=archived?'upgrade-'+site.id:parent===examples?'open-site-reference-'+site.template:'open-'+site.id;
    button.className='site-choice';button.disabled=latestReference(site).id===activeSite;
    button.setAttribute('aria-current',String(button.disabled));
    const label=document.createElement('strong');label.textContent=site.label;
    const note=document.createElement('small');
    const layout=button.disabled?world:sessionSaves.get(site.id)?.world;
    note.textContent=layout?(button.disabled?'Открыта':'Продолжить')+' · Установок '+layout.groups.length+' · Аппаратов '+layout.nodes.length:
      templateSummary[site.template];
    if(archived)note.textContent=button.disabled?'Новая версия открыта':'Открыть новую версию';
    button.append(label,note);
    row.append(button);parent.append(row);
    if(archived){
      const download=document.createElement('button');
      download.type='button';download.textContent='Скачать JSON';download.dataset.archive=site.id;
      download.setAttribute('aria-label','Скачать исходную схему «'+site.label+'»');
      download.onclick=async()=>{
        download.disabled=true;
        try{
          const previous=await repository.read(projectKey(site));
          if(!previous)throw Error('Архив схемы не найден.');
          const url=URL.createObjectURL(new Blob([JSON.stringify(previous)],{type:'application/json'}));
          const link=document.createElement('a');
          link.href=url;link.download='fraktsiya-'+site.id+'.json';link.click();
          setTimeout(()=>URL.revokeObjectURL(url),2000);
        }catch(error){note.textContent=error.message;}
        finally{download.disabled=false;}
      };
      row.append(download);
    }
    if(!canRemove)return;
    const remove=document.createElement('button');remove.value='delete:'+site.id;remove.textContent='Удалить';
    remove.className='site-remove';remove.setAttribute('aria-label','Удалить площадку «'+site.label+'»');
    row.append(remove);
  }
  for(const source of referenceSites){
    const saved=siteById(source.id);
    addChoice(saved??source,examples,!!saved);
  }
  for(const site of sites)if(!referenceSites.some(s=>s.id===site.id))addChoice(site,isArchivedReference(site)?archive:list,true);
  $('site-list-title').hidden=!list.childElementCount;
  $('site-archive').hidden=!archive.childElementCount;
}
function showSites(){
  populateSites();$('workspace-dialog').returnValue='cancel';openDialog($('workspace-dialog'));
}
$('workspace-menu').onclick=showSites;
let deletingSite;
$('workspace-dialog').addEventListener('close',()=>{
  const action=$('workspace-dialog').returnValue;
  if(action==='new'){
    $('site-name').value='';$('site-template').value='empty';
    $('site-create-dialog').returnValue='cancel';openDialog($('site-create-dialog'));$('site-name').focus();
  }else if(action?.startsWith('delete:')){
    deletingSite=siteById(action.slice(7));
    if(!deletingSite)return;
    $('site-delete-info').textContent='Удалить «'+deletingSite.label+'» вместе с её установками и историей?'+
      (referenceSites.some(s=>s.id===deletingSite.id)?' Исходный пример останется доступен.':'');
    $('site-delete-dialog').returnValue='cancel';openDialog($('site-delete-dialog'));
  }else if(action!=='cancel')openSite(action).catch(e=>toast(e.message));
});
$('site-create-dialog').addEventListener('close',async()=>{
  if($('site-create-dialog').returnValue!=='create'){showSites();return;}
  try{
    const site=newSite($('site-name').value,$('site-template').value);
    await editDirectory(rows=>[...rows,site]);await openSite(site.id);
  }catch(e){toast(e.message);showSites();}
});
$('site-delete-dialog').addEventListener('close',async()=>{
  const site=deletingSite;deletingSite=null;
  if($('site-delete-dialog').returnValue!=='remove'||!site){showSites();return;}
  try{
    const fallback=sites.find(s=>s.id!==site.id&&!isArchivedReference(s));
    if(site.id===activeSite&&fallback){
      const record=await restore(fallback);
      if(record)sessionSaves.set(fallback.id,record);
    }
    const rows=await editDirectory(current=>withoutSite(current,site.id));
    if(activeSite===site.id)await openSite(rows.find(s=>!isArchivedReference(s)).id,{preserveCurrent:false});
    sessionSaves.delete(site.id);await repository.remove(projectKey(site));
    toast('Площадка удалена');showSites();
  }catch(e){toast(e.message);}
});
window.addEventListener('storage',async event=>{
  if(event.key===repository.directoryKey){
    sites=loadDirectory(storage);
    if(!siteById(activeSite)){
      sessionSaves.delete(activeSite);
      try{await openSite((sites.find(s=>!isArchivedReference(s))??sites[0]).id,{preserveCurrent:false});}catch(e){toast(e.message);}
    }
    if($('workspace-dialog').hasAttribute('open'))populateSites();
  }else for(const site of sites)if(site.id!==activeSite && event.key===projectKey(site))sessionSaves.delete(site.id);
});
$('empty-build').onclick=()=>{buildMenu.selectCategory('process');build(true);};
$('inspect-toggle').onclick=()=>{showInspector($('workspace').classList.contains('inspector-hidden'));save();};
$('close-inspector').onclick=()=>{showInspector(false);save();};
function selectedUnit(){
  return world.groups.find(g=>g.id===selected)?.id??objectById(selected)?.groupId??null;
}
function pauseStudy(){
  if(study.playing)study.toggle();
}
// A candidate belongs to one revision of one site. No worker ever edits the
// live design. On success keep its previous object for a single-step undo.
let commissioning=null,prUndo=null;
const prView=createPrView({run:commission,cancel:cancelCommission,undo:undoCommission,focus:focusObject});
function resetCommission(){
  commissioning?.stop?.();
  commissioning=prUndo=null;
  prView.reset();
}
function cancelCommission(){
  commissioning?.stop?.();
  commissioning=null;
  prView.result({state:'info',title:'Расчёт прерван',summary:'Схема не изменена.',canUndo:!!prUndo});
}
function replaceDesign(design,selection,verified){
  arrangement.reset();
  periodView?.destroy();periodView=null;
  world=browserDesign(design);
  selected=selection;
  wizard=removeId=null;
  delete $('installation-select').dataset.revision;
  changedScene(true,verified);
  scene.setWorld(study.view);scene.select(selected);
  renderAside();updateSiteControls();updateReadouts();scene.fit();
}
function commission(){
  if(commissioning||switching)return;
  pauseStudy();arrangement.cancel();build(false);
  if(smallScreen.matches)showInspector(false);
  const job={original:world};
  commissioning=job;
  prView.busy('Проверяю схему…');
  const failed=error=>{
    commissioning=null;
    prView.result({state:'error',title:'Схема не изменена',summary:error,canUndo:!!prUndo});
  };
  try{
    const year=study.annual?periodReport(study.annual,'year',0):null;
    const activeIds=year?activeProcesses(periodReport(study.annual,'month',11)??year):undefined;
    const performance=year?dutyReport(world,year):undefined;
    job.stop=runCommission(world,{activeIds,performance},message=>{
      if(commissioning!==job||world!==job.original)return;
      if(message.error)return failed(message.error);
      if(!message.done)return prView.busy(message.value.message);
      commissioning=null;
      const {design,verified,report}=message.value;
      if(design){
        const previous={world,selected};
        try{replaceDesign(design,selected,verified);}
        catch(error){
          replaceDesign(previous.world,previous.selected);
          return failed(error.message);
        }
        prUndo=previous;
        save();
      }
      prView.result({...report,canUndo:!!prUndo});
    });
  }catch(error){failed(error.message);}
}
function undoCommission(){
  if(!prUndo||commissioning)return;
  const previous=prUndo;
  // Economic preferences can be saved from other views without a map edit.
  for(const key of ['investment','programSettings','capitalFx']) {
    if(key in world)previous.world[key]=world[key];
    else delete previous.world[key];
  }
  build(false);
  replaceDesign(previous.world,previous.selected);
  save();toast('Восстановлена схема до нажатия «П.Р.»');
}
function hookup(id){
  pauseStudy();arrangement.cancel();
  openHookup($('hookup-dialog'),world,id,{
    openDialog,
    onBuild:()=>build(true),
    onManual:group=>{setView('scheme');startConnections(group);},
    onApplied(result){
      setView('scheme');
      if(construction)build(false);
      setTool('select');pick(result.groupId??null);
      changedScene();save();updateReadouts();scene.fit();
      if(result.groupId)showInspector(true);
      toast('Объектов добавлено · '+result.addedGroups.length+'  /  Линий · '+result.addedEdges.length+
        (result.issues.length?'  /  Осталось ограничений · '+result.issues.length:''));
    }
  });
}
$('open-hookup').onclick=()=>hookup(null);
$('open-streams').onclick=()=>{
  pauseStudy();
  const object=objectById(selected);
  const m=object?.materials?.[0]??object?.outputs?.[0]??object?.inputs?.[0];
  openStreams($('streams-dialog'),world,{
    openDialog,material:m,onBuild:chooseBuild,
    onInspect:id=>{
      setView('scheme');if(construction)build(false);
      setTool('select');showInspector(true);focusObject(id);
    },
    onConnect:line=>{
      setView('scheme');
      startConnections(objectById(line.to.groupId),{from:line.from,to:line.to,kind:line.kind,material:line.material,planned:'site'});
    }
  });
};
$('open-blends').onclick=()=>openBlends();
$('production').addEventListener('click',e=>{if(e.target.closest('[data-diesel-program]'))openBlends('diesel');});
function openBlends(tab){
  pauseStudy();
  openBlendPlanner($('blend-dialog'),study.view,{
    openDialog,groupId:selectedUnit(),annual:study.annual,diesel:tab==='diesel',
    onDiesel:host=>mountDiesel(host,world,{
      annual:()=>study.annual,
      progress:()=>study.error||Math.floor(study.progress*100),
      onBuild(){
        $('blend-dialog').close();
        setView('scheme');
        chooseBuild('diesel');
      },
      onApply(plan,reserve){
        const design=reserve?copyDesign(world):world;
        if(reserve){
          if(!installSeasonalReserve(design))throw Error('Проверьте состав схемы для расширения мощностей.');
          delete design.productionUndo;
          clearProductionTargets(design);
        }
        if(plan)design.dieselPlan=plan;
        else delete design.dieselPlan;
        if(reserve)replaceDesign(design,selected);
        else {changedScene();renderAside();updateReadouts();}
        save();
      }
    }),
    onStrategy:(id,strategy)=>guard(()=>{
      changeParkStrategy(world,objectById(id),strategy);
      renderAside();toast('Стратегия отгрузки ДТ изменена');
    }),
    onRatio:(id,ratio)=>guard(()=>{
      setBlendRatio(world,id,ratio);renderAside();
      toast(ratio==null?'Автоматическое дозирование бензина':'Дозирование бензина изменено');
    })
  });
}
$('open-investment').onclick=()=>{
  pauseStudy();
  openInvestment(study,openDialog,{world,settings:world.investment,onSave:settings=>{world.investment=settings;return save();}});
};
$('open-advisor').onclick=()=>{
  build(true);
  const details=$('game-advisor')?.querySelector('details');
  if(details){details.open=true;details.scrollIntoView({block:'nearest'});}
};
for(const name of ['production','prices','sankey'])$(name+'-tab').onclick=()=>setView(name);
function commitCapital(site,quote){
  if(site!==world||commissioning||switching)return;
  const changed=constructionRate(site)!==quote.rate;
  if(quote.automatic)site.capitalFx=quote;
  else delete site.capitalFx;
  if(changed){
    $('investment-dialog').dispatchEvent(new Event('capitalrate'));
    outletPlan=planOutletRepair(world);
    updateDesignControls();
    renderAside();
  }
  save();
}
function updatePlanning(){
  if(!['production','prices','sankey'].includes(view))return;
  const forecast=study.annual,host=$(view);
  if(view==='prices'){
    if(visiblePrices===forecast)return;
    visiblePrices=forecast;
    renderPrices(host,world,forecast,{
      onApply:prices=>{
        setProjectPrices(world,prices);
        changedScene();renderAside();return save();
      },
      onCapital:commitCapital,
      onInvestment:()=>$('open-investment').click()
    });
    return;
  }
  if(view==='production'){
    programPage??=createProductionPage(host,world,{
      navigate:setView,
      save,
      changed(verified){
        changedScene(true,verified);
        renderAside();
        return save();
      },
    });
    programPage.update(forecast,study.progress,study.error);
    return;
  }
  if(!forecast){
    host.textContent=study.error||'Рассчитываем потоки за год · '+Math.floor(study.progress*100)+' %';
    host.classList.add('plan-wait');return;
  }
  if(drawnAnnual!==forecast){
    disposeSankey?.();
    host.classList.remove('plan-wait');
    host.replaceChildren();
    disposeSankey=renderSankey(host,world,forecast);
    drawnAnnual=forecast;
  }
}
$('scheme-tab').onclick=()=>setView('scheme');
$('balance-tab').onclick=()=>{setView('balance');periodView.selectHorizon(study.horizon);};
$('pause').onclick=()=>{
  if(view!=='scheme')setView('scheme');
  settleClock();study.toggle();resetSamples();resetFps();
};
$('help').onclick=()=>openDialog($('help-dialog'));
const profileStatus=$('profile-status');
const legacyFlag='fraktsiya.legacy-linked';
$('account').onclick=()=>{
  profileStatus.textContent=(siteById(activeSite)?.label??'')+' · '+($('save-status').textContent||'Автосохранение');
  $('import-legacy').hidden=true;
  try{
    if(!repository.server && browserStorage && !browserStorage.getItem(legacyFlag)){
      const old=loadDirectory(browserStorage);
      $('import-legacy').hidden=!old.some(site=>browserStorage.getItem(siteSaveKey(site)));
    }
  }catch{}
  openDialog($('profile-dialog'));
};
async function profileAction(operation){
  const controls=Array.from($('profile-dialog').querySelectorAll('button'));
  for(const button of controls)button.disabled=true;
  profileStatus.textContent='Сохраняем изменения…';
  try{
    if(!await save()){profileStatus.textContent=$('save-status').textContent;return;}
    await repository.flush();
    await operation();
  }catch(error){
    profileStatus.textContent=error.message;
  }finally{
    for(const button of controls)button.disabled=false;
  }
}
$('save-now').onclick=()=>profileAction(()=>{
  profileStatus.textContent=savedMessage+' · '+siteById(activeSite).label;
});
$('logout').onclick=()=>profileAction(()=>exitProfile(repository));
$('import-legacy').onclick=()=>profileAction(async()=>{
  // An anonymous project never silently becomes the first visitor's data.
  const original=siteStore(browserStorage,largeStorage);
  if(browserStorage.getItem(legacyFlag))return;
  const copies=[];
  let skipped=0;
  try{
    for(const site of loadDirectory(browserStorage)){
      const key=siteSaveKey(site);
      if(!browserStorage.getItem(key))continue;
      let record;
      try{record=readSavedWorld(await original.read(key),site.scenario);}
      catch{skipped++;continue;}
      if(!record){skipped++;continue;}
      const copy=newSite(site.label,site.template);
      if(record.world.reference?.version===1&&referenceFor(site.template))copy.referenceVersion=1;
      copies.push(copy);
      await repository.write(projectKey(copy),{...record,scenario:copy.scenario});
    }
    if(copies.length)await editDirectory(rows=>[...rows,...copies]);
  }catch(error){
    await Promise.allSettled(copies.map(site=>repository.remove(projectKey(site))));
    throw error;
  }
  if(copies.length){
    browserStorage.setItem(legacyFlag,repository.user);
    $('import-legacy').hidden=true;
  }
  profileStatus.textContent='Проектов скопировано · '+copies.length+(skipped?' · Не удалось прочитать '+skipped+'. Оригиналы сохранены.':'');
});
$('select-tool').onclick=()=>setTool('select');
$('move-tool').onclick=()=>{
  if(construction)build(false);
  setTool(tool==='move'?'select':'move');
};
$('build-toggle').onclick=()=>build(!construction);
const tourDialog=$('tour-dialog');
$('open-tour').onclick=()=>{
  if(commissioning){toast('Дождитесь окончания обвязки П.Р.');return;}
  arrangement.cancel();
  pauseStudy();
  openTour(tourDialog,study.view,scene.pipeRoutes(),{
    openDialog,initial:selectedUnit(),title:siteById(activeSite).label,
    utilities:utilityButton.getAttribute('aria-pressed')==='true',
    onClose(id){
      lastClock=performance.now();resetSamples();resetFps();
      if(id&&objectById(id)){
        if(construction)build(false);
        setTool('select');
        if(!scene.isObjectVisible(id))utilityButton.click();
        showInspector(true);focusObject(id);
      }
      invalidateMap();
    }
  });
};
$('zoom-in').onclick=()=>scene.zoomBy(1.25);
$('zoom-out').onclick=()=>scene.zoomBy(1/1.25);
$('fit').onclick=()=>scene.fit();
window.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey||e.target.matches('input,select,textarea'))return;
  if(e.code==='Space'&&!e.repeat&&!e.target.closest('button')){e.preventDefault();$('pause').click();}
  if(e.key==='Escape'){build(false);}
});
const qualityLevels=[
  {flowDetail:2,maxPixelRatio:2},
  {flowDetail:1,maxPixelRatio:1.5},
  {flowDetail:0,maxPixelRatio:1}
];
let quality=0, baselineMs=1000/60, lastSample=0;
let samples=0, sampleMs=0, workMs=0, fastFrames=0, rapidFrames=0;
let slowWindows=0, fastWindows=0;
// Infer high refresh only after a run of fast frames. A browser limiting rAF
// to 30 Hz can still have ample time to draw; cadence alone is not overload.
function samplePerformance(now,cost){
  const gap=now-lastSample;
  const first=lastSample===0;
  lastSample=now;
  if(first || gap<3)return;
  samples++; sampleMs+=Math.min(250,gap); workMs+=Math.min(250,cost);
  if(gap<14)fastFrames++;
  if(gap<10)rapidFrames++;
  if(sampleMs<1100 || samples<5)return;
  if(rapidFrames>samples*.6)baselineMs=Math.min(baselineMs,1000/120);
  else if(fastFrames>samples*.6)baselineMs=Math.min(baselineMs,1000/90);
  const interval=sampleMs/samples, work=workMs/samples;
  // Long compositing stalls are visible in cadence even when WebKit's
  // Canvas calls return promptly after queuing work for the GPU.
  const late=interval>50 || (interval>baselineMs*1.3 && work>baselineMs*.6);
  slowWindows=late?slowWindows+1:0;
  fastWindows=interval<36 && work<baselineMs*.45 ? fastWindows+1:0;
  const next=slowWindows>=2?Math.min(qualityLevels.length-1,quality+1):fastWindows>=10?Math.max(0,quality-1):quality;
  samples=0;sampleMs=0;workMs=0;fastFrames=0;rapidFrames=0;
  if(next!==quality){
    quality=next;
    scene.setRenderBudget(qualityLevels[quality]);
    preview.invalidate();
    slowWindows=fastWindows=0;
  }
}
let fpsEnabled=saved?.fpsEnabled===true, fpsFrames=0, fpsSince=0;
function resetFps(){
  fpsFrames=0;fpsSince=performance.now();
  $('fps-readout').hidden=!fpsEnabled;
  setText($('fps-readout'),'… FPS');
}
function sampleFps(now,painted){
  if(!fpsEnabled)return;
  if(painted)fpsFrames++;
  if(now-fpsSince>=1000){
    setText($('fps-readout'),Math.round(1000*fpsFrames/(now-fpsSince))+' FPS');
    fpsSince=now;fpsFrames=0;
  }
}
$('show-fps').checked=fpsEnabled;
$('show-fps').onchange=()=>{
  fpsEnabled=$('show-fps').checked;resetFps();markForSave();
};

let suspended=document.hidden;
function settleClock(now=performance.now()){
  const elapsed=Math.max(0,now-lastClock)/1000;
  lastClock=Math.max(lastClock,now);
  if(suspended||view!=='scheme')return;
  animationClock+=elapsed;
  study.tick(elapsed);
}
function resetSamples(){
  lastSample=samples=sampleMs=workMs=slowWindows=fastWindows=fastFrames=rapidFrames=0;
  baselineMs=1000/60;
}
function stopScheduling(){
  if(frameId!==null){cancelAnimationFrame(frameId);frameId=null;}
}
function suspendClock(){
  settleClock();
  suspended=true;stopScheduling();saveIfNeeded();
}
function resumeClock(){
  if(document.hidden)return;
  suspended=false;lastClock=performance.now();
  resetSamples();resetFps();preview.invalidate();invalidateMap();
}
window.addEventListener('pagehide',()=>{if(commissioning)cancelCommission();arrangement.cancel();suspendClock();});
window.addEventListener('pageshow',event=>{if(event.persisted && suspended)resumeClock();});
document.addEventListener('visibilitychange',()=>document.hidden?suspendClock():resumeClock());
function frame(now){
  frameId=null;
  if(suspended || document.hidden || tourDialog.hasAttribute('open'))return;
  const begin=performance.now();
  settleClock(now);
  if(view!=='scheme')return;
  const painted=scene.draw(0,animationClock);
  sampleFps(now,painted);
  if(inspectorOpen)preview.draw(study.view,true,qualityLevels[quality],animationClock);
  if(painted)samplePerformance(now,performance.now()-begin);
  requestFrame();
}
renderAside();updateDesignControls();updateSiteControls();paintIcons();scene.fit();resetFps();
initialized=true;lastClock=performance.now();
syncCapitalRate(world,commitCapital,true);
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)syncCapitalRate(world,commitCapital);
});
if(first.notice){toast(first.notice);save();}
else if(!saved)markForSave();
requestFrame();

}
startGame().catch(error=>{
  const message=document.getElementById('toast');
  message.hidden=false;message.textContent='Не удалось открыть площадку. '+error.message;
  if(document.body.classList.contains('locked'))document.getElementById('login-error').textContent=message.textContent;
});

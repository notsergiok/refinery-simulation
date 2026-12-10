import './browser-compat.mjs';
import { TYPES, GROUP_TYPES, MATERIALS, COLORS, createEmptyWorld, createWorld, buildGroup, connect, removeGroup, removeNode, removeEdge, setLoad, setGroupOnline, setNodeOnline, isNodeOnline, effectiveGroupOnline, serviceBlockers, setServiceDependency, fillPercent, advancePlaybackSlice, totals, setProcessMode, setSourceQuality, inventoryQuality } from './engine.mjs';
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
import { utilityDemand } from './utility.mjs';
import { createInspectorPreview } from './inspector-preview.mjs';
import { renderConnections, autoRouteMessage } from './connections-view.mjs';
import { beginProductionComparison, renderProductionComparison } from './production-monitor.mjs';
import { PERIODS, modelRate, elapsedTime, timeMode } from './time-control.mjs';
import { updateThermalState, thermalReadout, thermalLegendHTML } from './thermal.mjs';
import { M } from './scenario-data.mjs';
import { URALS_ASSAY, URALS_CUTS, URALS_QUALITY_REFERENCE } from './urals-assay.mjs';

import { operatingControls, operatingReadout, sourceControl, bindSourceControl, qualityPanel, qualityReadout } from './game-inspection.mjs';
import { mountGameAdvisor } from './game-advisor-view.mjs';
import { renderLedger } from './game-ledger-view.mjs';
import { parkControls, parkReadout, changeParkStrategy } from './game-park-view.mjs';
import {SAVE_VERSION, readSavedWorld} from './saved-world.mjs';

import { sizingOptions,quoteProcessSize } from './game-sizing.mjs';
import { equipmentPassport,configureSizeDialog } from './build-sizing-view.mjs';
import { headerReadout,bindHeader,headerPanel } from './header-inspection.mjs';
import { setHeaderPriority } from './engine.mjs';
import { DIRECTORY_KEY, ACTIVE_SITE_KEY, loadDirectory, newSite, withoutSite, siteSaveKey } from './site-directory.mjs';
import { siteStore } from './site-save-store.mjs';

async function startGame(){
const $ = id => document.getElementById(id);
const priorKeys = ['fraktsiya.world.equipment-cdu-r01-visbreaking-r11-v1','fraktsiya.world.cdu-r01-visbreaking-r11-v1'];
let storage,largeStorage;
try{storage=window.localStorage;}catch{}
try{largeStorage=window.indexedDB;}catch{}
const repository=siteStore(storage,largeStorage);
let sites=loadDirectory(storage);
const siteById=id=>sites.find(s=>s.id===id);
const sessionSaves=new Map();
let activeSite=sites[0].id;
try{
  const previous=storage?.getItem(ACTIVE_SITE_KEY);
  if(siteById(previous))activeSite=previous;
}catch{}
let switching=false, saveSequence=0;
const fmt = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2});
const hourlyRate = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1});
const money = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 0});
const sum = numbers => numbers.reduce((a,b) => a+b, 0);
const amount = (n, unit) => (unit === '₽' ? money : fmt).format(n) + ' ' + unit;
const pipeNames = {all:'Универсальная линия',gas:'Газопровод',liquid:'Жидкостная линия',heavy:'Линия тяжёлого продукта',solid:'Транспорт твёрдого продукта'};
const iconPaths = {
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
  pan:'M12 2v20 M2 12h20 M9 5l3-3 3 3 M9 19l3 3 3-3 M5 9l-3 3 3 3 M19 9l3 3-3 3',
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
  const record=await repository.read(siteSaveKey(site));
  if(!record)return null;
  const decoded=readSavedWorld(record,site.scenario);
  if(!decoded)throw new Error('Сохранение площадки «'+site.label+'» не удалось прочитать.');
  return decoded;
}
function initialWorld(site){
  if(site.template==='empty'){
    const empty=createEmptyWorld();
    empty.cash=1e9;
    return empty;
  }
  // The standalone build includes a fresh snapshot made by this same engine.
  return typeof __REFINERY_START_JSON__==='string'?JSON.parse(__REFINERY_START_JSON__):createWorld();
}
const saved=await restore(siteById(activeSite));
let world=saved?.world || initialWorld(siteById(activeSite));
let timing=timeMode(saved?.timing);
let paused=saved?saved.paused===true:siteById(activeSite).template==='empty';
let construction=false, tool='select', pipeKind='all', origin=null, buildCapacity;
function selectionFor(record){
  if(record && (record.selected===null || objectById(record.selected)))return record.selected;
  return world.groups.find(g=>g.type==='avt')?.id || world.groups[0]?.id || world.nodes[0]?.id || null;
}
let selected=selectionFor(saved);
let view='scheme', removeId=null, toastTimer;
let initialized=false, frameId=null, backgroundTimer=null, mapDirty=true;
let needsSave=false, autosaveTimer=null, idleSave=null;
let lastReadoutTick=-1, lastHUD=0, lastClock=0, lastThermal=0, animationClock=0;
let modelDebt=Number.isFinite(saved?.modelDebt) && saved.modelDebt>0 ? saved.modelDebt : 0;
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
  if(backgroundTimer!==null){clearTimeout(backgroundTimer);backgroundTimer=null;}
  if(frameId===null)frameId=requestAnimationFrame(frame);
}
function invalidateMap(){mapDirty=true;requestFrame();}
function changedScene(){arrangement.topologyChanged();updateThermalState(world);scene.invalidate?.();mapDirty=true;preview.invalidate();requestFrame();}
let wizard=null, inspectorOpen=false, periodView=null, periodRenderedAt=0;
const buildMenu=createBuildMenu();
const smallScreen=matchMedia('(max-width:740px)');
function showInspector(show){
  inspectorOpen=show;
  $('workspace').classList.toggle('inspector-hidden',!show);
  $('inspect-toggle').setAttribute('aria-expanded',String(show));
  preview.invalidate();invalidateMap();
  if(show && initialized)updateReadouts();
}
showInspector(saved?.inspectorOpen===true);
const scene=createScene($('plant'),world,{onNode:clickNode,onGroup:clickGroup,onEdge:clickEdge,onGround:clickGround,
  onInvalidate:invalidateMap,
  onZoom(scale){setText($('zoom-value'),Math.round(scale*100)+'%');}
});
scene.select(selected);
const arrangement=createLayoutControls(()=>world,routes=>{scene.fit(routes);invalidateMap();save();});
function isPlacement(mode){return Object.prototype.hasOwnProperty.call(GROUP_TYPES,mode)||isBlueprintType(mode);}
function focusObject(id){pick(id);scene.focus(id);}
function startConnections(group,direct=null){
  construction=false;tool='select';origin=null;scene.setMode(tool);
  $('build-toggle').classList.remove('on');$('build-toggle').setAttribute('aria-pressed','false');
  $('build-toggle').querySelector('span').textContent='Строительство';$('map-hint').hidden=true;
  selected=group.id;scene.select(selected);wizard={groupId:group.id,direction:'in',direct,firstOpen:true};showInspector(true);renderAside();
}
function finishConnections(){wizard=null;renderAside();}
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
  const record={version:SAVE_VERSION,scenario:site.scenario,world,timing,paused,selected,inspectorOpen,modelDebt,fpsEnabled};
  sessionSaves.set(site.id,record);
  const sequence=++saveSequence;
  needsSave=false;
  repository.write(siteSaveKey(site),record).then(()=>{
    if(activeSite!==site.id && sessionSaves.get(site.id)===record)sessionSaves.delete(site.id);
    if(sequence===saveSequence)setText($('save-status'),'Сохранено в этом браузере');
  }).catch(()=>{
    if(sequence===saveSequence){needsSave=true;setText($('save-status'),'Хранилище недоступно · изменения пока в памяти');}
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
function setTool(next){
  if(next!==tool)buildCapacity=undefined;
  wizard=null;tool=next;origin=null;scene.setMode(next);
  $('select-tool').classList.toggle('selected',next==='select');
  $('pan-tool').classList.toggle('selected',next==='pan');
  const hint=$('map-hint');
  $('place-nearby').hidden=!isPlacement(next);
  const design=sizingOptions(next);
  $('place-config').hidden=!design;
  if(design)$('place-config').textContent='Мощность · '+fmt.format(buildCapacity??design.defaultTph)+' т/ч';
  const text=$('hint-text');
  text.textContent=isPlacement(next)?'Разместите '+(GROUP_TYPES[next]?.label || designGroupSpec(next).label):next==='connect'?'Выберите аппарат-отправитель':next==='delete'?'Выберите объект для демонтажа':'';
  hint.hidden=!text.textContent;
  if(smallScreen.matches && (isPlacement(next)||['delete','connect'].includes(next)))showInspector(false);
  renderAside();
}
function build(on){
  construction=on;$('build-toggle').classList.toggle('on',on);
  $('build-toggle').setAttribute('aria-pressed',String(on));
  $('build-toggle').querySelector('span').textContent=on?'Завершить строительство':'Строительство';
  if(on){setView('scheme');showInspector(true);}
  setTool('select');
}
function setView(next){
  if(next!=='scheme')arrangement.cancel();
  view=next;
  if(next==='balance')periodRenderedAt=-Infinity;
  for(const name of ['scheme','balance']){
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
      build(false);focusObject(g.id);showInspector(true);
      if(!g.qualitative)startConnections(g);
      toast('Размещено: '+g.label);
    });
  }else if(tool==='select'&&!construction)pick(null);
}
// Safari before 15.4 exposes <dialog> as a regular element.
function openDialog(dialog) {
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
  return '<div class="group">'+heading('Паспортная подача шихты',amount(capacity,'т/ч'))+
    model.feedMix.map(({material,fraction})=>kv(MATERIALS[material],amount(fraction*100,'%')+' · '+amount(fraction*capacity,'т/ч'))).join('')+'</div>';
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
  const status=blockers.length?'Остановлено обслуживанием':group?.online===false?'Установка остановлена':online?'В работе':'Выведено из работы';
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

function uralsAssayPanel() {
  const cuts=[
    ['До 180 °C · нафта и лёгкие концы', URALS_CUTS.naphtha + URALS_CUTS.lightEnds],
    ['180–360 °C · средние дистилляты', URALS_CUTS.distillate],
    ['360–540 °C · вакуумный газойль', URALS_CUTS.vgo],
    ['Выше 540 °C · вакуумный остаток', URALS_CUTS.residue],
  ];
  return '<details class="recipe"><summary>Справочный assay Urals</summary>'+
    kv('Плотность при 15 °C',amount(URALS_ASSAY.densityAt15C_kgM3,'кг/м³'))+
    heading('Выход на 100 т образца')+cuts.map(([label,share])=>kv(label,amount(share*100,'т'))).join('')+
    '<a class="ref-link" href="'+URALS_ASSAY.source+'" target="_blank" rel="noopener">Лабораторная разгонка TBP · таблица 1 ↗</a>'+
    '<p class="quiet">Сера в отдельном образце Urals — '+amount(URALS_QUALITY_REFERENCE.sulfurWtPct,'мас. %.')+'</p>'+
    '<a class="ref-link" href="'+URALS_QUALITY_REFERENCE.supplement+'" target="_blank" rel="noopener">Анализ серы · таблица S9 ↗</a></details>';
}
function renderGroup(group) {
  const members=world.nodes.filter(n=>n.groupId===group.id);
  const offsite=group.offsiteId && offsiteById(group.offsiteId);
  const links=world.edges.filter(e=>e.groupId===group.id);
  const label=group.offsiteId?'Объект обслуживания':'Расчётная установка';
  const specification=GROUP_TYPES[group.type];
  const model=PROCESS_TYPES[group.type];
  return '<div class="identity"><div class="object-icon">'+icon('map')+'</div><div><h3>'+escapeText(group.label)+'</h3><div class="item-code">'+escapeText(group.id)+' · '+label+'</div></div></div>'+
    serviceControl(group)+operatingControls(group,members)+sourceControl(members)+parkControls(world,group)+equipmentPassport(group)+headerPanel(group)+'<div class="group-actions"><button data-focus>Приблизить</button>'+connectionControls(group)+
    (group.qualitative?'':'<button data-period-report>Баланс установки</button>')+
    '<button data-remove-installation>Демонтировать установку</button></div>'+
    (!group.qualitative?renderProcessUses(group,members):'')+offsiteDetails(offsite)+serviceLinks(group)+(group.type==='source'?uralsAssayPanel():'')+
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
  const stats=schematic?'':'<div class="group">'+heading('Параметры')+'<div id="object-stats"></div></div>';
  const load=node&&!schematic?'<div class="group">'+heading('Задание нагрузки','<span id="load-value"></span>')+'<input type="range" id="load" min="0" max="100" step="1" value="'+Math.round(node.setting*100)+'" aria-label="Задание нагрузки аппарата в процентах"></div>':'';
  const products=node&&!schematic?'<details class="recipe"><summary>Допустимые потоки</summary><p class="quiet">Вход · '+escapeText(node.inputs.map(i=>MATERIALS[i]).join(', ') || 'Поставка извне')+'</p><p class="quiet">Выход · '+escapeText(node.outputs.map(i=>MATERIALS[i]).join(', ') || 'Отгрузка за границы завода')+'</p></details>':'';
  const recipe=node?.recipe ? stageRecipe(node.recipe,node.recipe.coupled?'Вклад аппарата':undefined,PROCESS_TYPES[node.type]) :
    node&&['column','visbreak'].includes(node.process)?recipeDetails(node.type):'';
  const caption=node?.offsiteId?'Внешний вид объекта ОЗХ':node?'Разрез аппарата':'Продольный разрез линии';
  const cutaway=node||!edge.schematic?'<figure class="cutaway-panel"><canvas id="specimen" width="420" height="320" aria-label="'+caption+'"></canvas><figcaption>'+caption+'</figcaption></figure>':'';
  const offsite=node?.offsiteId && offsiteById(node.offsiteId);
  const calculation=schematic?'':(node&&group?'<button class="model-report-button" data-period-report>Баланс процесса</button>'+operatingControls(group,[node])+sourceControl([node]):'')+qualityPanel();
  return back+title+nav+cutaway+calculation+(node && group && !schematic?'<div class="group-actions">'+connectionControls(group)+'</div>':'')+(offsite?serviceControl(group)+serviceLinks(group):node?serviceControl(node,group):'')+offsiteDetails(offsite)+(node&&!offsite?'<div class="group">'+heading('Процесс')+'<p class="quiet">'+escapeText(localOperation(node))+'</p></div>':'')+stats+load+(schematic?'':stockPanel())+recipe+products+
    (node?.type==='source'?uralsAssayPanel():'')+
    (lineList?'<details class="recipe" '+(schematic?'open':'')+'><summary>'+(node?'Подключённые потоки':'Концы линии')+'</summary><div class="apparatus-list">'+lineList+'</div></details>':'');
}
function chooseBuild(type) {
  const spec=GROUP_TYPES[type] || (isBlueprintType(type)?designGroupSpec(type):null);
  if(!spec)return;
  const design=sizingOptions(type);
  const minimum=design?quoteProcessSize(type,design.minTph).cost:spec.cost;
  if(world.cash<minimum){toast('Недостаточно средств на строительство');return;}
  buildMenu.selectProcess(type);build(true);setTool(type);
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
  const anchor=panel.querySelector('#connection-title,.build-global,.group-actions,.identity');
  if(anchor)anchor.after(host);else panel.prepend(host);
  mountGameAdvisor(host,world,{
    groupId:group?.id??null,
    onBuild:chooseBuild,
    onInspect(id){if(construction)build(false);showInspector(true);focusObject(id);},
    onMode:changeMode,
    onConnect({groupId,from,to,kind,material,receiptPriority}) {
      const sender=objectById(from),receiver=objectById(to),group=objectById(groupId);
      if(!sender||!receiver||!group)return;
      startConnections(group,{from:sender,to:receiver,kind,material,receiptPriority});
    },
  });
}
function renderAside(){
  boundariesNav();
  const panel=$('inspector');
  $('aside-title').textContent=construction?'Строительство':'Инспектор';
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
      setLine(kind){pipeKind=kind;setTool('connect');},
      connectSite(){guard(()=>{const result=applyProcessRoutes(world,null);toast(autoRouteMessage(result));});},
      removeId:selected && objectById(selected)?selected:null,onRemove:requestRemoval
    });
  }else if(g){
    $('aside-tag').textContent=g.offsiteId?'ОЗХ':'УСТАНОВКА';panel.innerHTML=renderGroup(g);
    panel.querySelector('[data-focus]').onclick=()=>scene.focus(g.id);
  }else if(n||e){
    const group=world.groups.find(o=>o.id===(n||e).groupId);
    $('aside-tag').textContent=n?'АППАРАТ':'ЛИНИЯ';panel.innerHTML=renderObject(n,e,group);
    if(n || !e.schematic){
      const offline=n ? !isNodeOnline(world,n) : !isNodeOnline(world,e.from) || !isNodeOnline(world,e.to);
      preview.set($('specimen'),n||e,!n,offline,Boolean(group?.qualitative&&group.showProcess));
    }
    if($('component-list'))installComponents(n,e);
    if(n){
      if($('load')){
        $('load').oninput=()=>{settleClock();setLoad(world,n.id,Number($('load').value)/100);changedScene();markForSave();updateReadouts();};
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
      const schematic=(ownerGroup || world.groups.find(site=>site.id===n?.groupId))?.qualitative;
      const affectsProduction=!schematic || (ownerGroup && world.serviceDependencies?.some(d=>d.serviceId===ownerGroup.id));
      if(affectsProduction)beginProductionComparison(world,(online?'Ввод в работу · ':'Остановка · ')+obj.label+' · '+obj.id);
      if(ownerGroup)setGroupOnline(world,ownerGroup.id,online);else setNodeOnline(world,n.id,online);
      renderAside();changedScene();
    });
  }
  for(const checkbox of panel.querySelectorAll('[data-dependency]'))checkbox.onchange=()=>guard(()=>{
    const target=world.groups.find(item=>item.id===checkbox.dataset.dependency);
    if(ownerGroup.online===false)beginProductionComparison(world,(checkbox.checked?'Назначение обслуживания · ':'Снятие зависимости · ')+ownerGroup.label+' → '+target.label);
    setServiceDependency(world,ownerGroup.id,target.id,checkbox.checked);
    renderAside();
    panel.querySelector('.service-links').open=true;
    changedScene();
  });
  const selectedGroup=g || world.groups.find(site=>site.id===(n||e)?.groupId);
  const report=panel.querySelector('[data-period-report]');
  if(report&&selectedGroup)report.onclick=()=>{
    setView('balance');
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
    note.textContent=autoRouteMessage(plan);
    auto.parentElement.after(note);
    auto.onclick=()=>guard(()=>{
      const result=applyProcessRoutes(world,selectedGroup);
      renderAside();toast(autoRouteMessage(result));
    });
  }
  for(const button of panel.querySelectorAll('[data-object]'))button.onclick=()=>focusObject(button.dataset.object);
  for(const button of panel.querySelectorAll('[data-build-process]'))button.onclick=()=>{
    const key=button.dataset.buildProcess;chooseBuild(GROUP_TYPES[key]?key:'card:'+key);
  };
  if(construction || g || !n&&!e)attachAdvisor(panel,construction?null:g);
  const selector=$('process-mode');
  if(selector && selectedGroup)selector.onchange=()=>changeMode(selectedGroup.id,selector.value);
  bindSourceControl(panel,world,(node,assay,props)=>guard(()=>{
    setSourceQuality(world,node.id,props);node.assayName=assay;
    renderAside();toast('Новый паспорт применяется к следующим поставкам');
  }));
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
function setMetric(id,value,unit){
  const html=(unit==='₽'?money:fmt).format(value)+' <small>'+unit+'</small>';
  setMarkup($(id),html);
}
function updateMapRates(){
  let feed=0, shipped=0;
  for(const node of world.nodes){
    if(node.process==='source' && node.outputs[0]===M.crude)feed+=node.rate;
    else if(node.process==='sale')shipped+=node.rate;
  }
  setText($('map-feed-rate'),hourlyRate.format(feed*3600)+' т/ч');
  setText($('map-sale-rate'),hourlyRate.format(shipped*3600)+' т/ч');
}
function updateReadouts(){
  lastReadoutTick=world.time;
  const elapsed=elapsedTime(world.time);
  setText($('elapsed-days'),elapsed.days+' д');setText($('elapsed-time'),elapsed.clock);
  setText($('map-count'),'Установки '+world.groups.length+'  /  Аппараты '+world.nodes.length);
  if(view==='scheme')updateMapRates();
  if(view==='balance'){
  if(!periodView){periodView=renderLedger($('period-ledger'),world);periodRenderedAt=performance.now();}
  else if(performance.now()-periodRenderedAt>=800){periodView.refresh(world);periodRenderedAt=performance.now();}
  const a=totals(world);
  setMetric('metric-input',world.inputByMaterial[M.crude],'т');setMetric('metric-sold',a.sold,'т');
  setMetric('metric-stock',a.stored,'т');setMetric('metric-cash',world.cash,'₽');

    const inboundParts=world.inputByMaterial.map((value,i)=>i!==M.crude && value>0?kv(MATERIALS[i],amount(value,'т')):'').join('');
    const otherInputs=kv('Прочие поступления',amount(a.input-world.inputByMaterial[M.crude],'т'))+
      (inboundParts?'<div class="ledger-parts" aria-label="Состав прочих поступлений">'+inboundParts+'</div>':'');
    setMarkup($('mass-ledger'),kv('Начальный запас',amount(a.initial,'т'))+kv('Поступило нефти',amount(world.inputByMaterial[M.crude],'т'))+otherInputs+kv('Запас в установках и линиях',amount(a.stored,'т'))+kv('Отгружено продукции',amount(a.sold,'т'))+kv('Выведено при демонтаже',amount(a.recovered,'т'))+kv('Собственные нужды и вывод',amount(a.offsite,'т'))+kv('Невязка баланса',amount(Math.abs(a.error),'т')));
    setMarkup($('cash-ledger'),kv('Начальный капитал',amount(world.cash-a.revenue+a.expenses,'₽'))+kv('Выручка',amount(a.revenue,'₽'))+kv('Закупка сырья и ресурсов',amount(a.purchases,'₽'))+kv('Эксплуатационные затраты',amount(a.operating,'₽'))+kv('Капитальные затраты',amount(a.construction,'₽'))+kv('Денежный остаток',amount(world.cash,'₽')));
    const materialRows=amounts=>MATERIALS.map((name,i)=>amounts[i]>0?kv(name,amount(amounts[i],'т'),COLORS[i]):'').join('') || '<p class="quiet">С начала моделирования поток ещё не поступал.</p>';
    const totalShipped=sum(world.soldByMaterial);
    const proportions=world.soldByMaterial.map((tonnes,i)=>{
      if(tonnes<=0)return '';
      return '<i style="width:'+(tonnes*100/totalShipped).toFixed(2)+'%;background:'+COLORS[i]+'"></i>';
    });
    setMarkup($('shipment-mix'),proportions.join(''));
    $('shipment-mix').hidden=totalShipped<=0;
    setMarkup($('products-ledger'),materialRows(world.soldByMaterial));
    setMarkup($('offsite-ledger'),materialRows(world.offsiteByMaterial));
    renderProductionComparison($('production-impact'),world);
    const u=utilityDemand(world.distilledTonnes);
    setMarkup($('utility-ledger'),kv('Переработано нефти',amount(world.distilledTonnes,'т'))+
      kv('Электроэнергия',amount(u.electricKWh,'кВт·ч'))+kv('Топливо',amount(u.fuelGJ,'ГДж'))+
      kv('Пар',amount(u.steamTonnes,'т'))+kv('Циркуляция охлаждающей воды',amount(u.coolingM3,'м³')));
    const hasProcessEnergy=a.generatedKWh>0 || a.consumedKWh>0;
    $('process-energy').hidden=!hasProcessEnergy;
    if(hasProcessEnergy)setMarkup($('energy-ledger'),kv('Генерация электроэнергии',amount(a.generatedKWh,'кВт·ч'))+
      kv('Электроэнергия расчётных процессов',amount(a.consumedKWh,'кВт·ч')));
    return;
  }
  if(!inspectorOpen || wizard)return;
  if(construction){
    for(const button of $('inspector').querySelectorAll('[data-build]')){
      const disabled=world.cash<Number(button.dataset.price);
      if(button.disabled!==disabled)button.disabled=disabled;
    }
    return;
  }
  const group=world.groups.find(g=>g.id===selected);
  if(group){
    if($('header-meters'))setMarkup($('header-meters'),headerReadout(world,group));
    if(!$('group-stats'))return;
    const members=world.nodes.filter(n=>n.groupId===group.id);
    const ids=new Set(members.map(n=>n.id));
    const internal=world.edges.filter(e=>e.groupId===group.id);
    if($('operating-readout'))setMarkup($('operating-readout'),operatingReadout(world,group,members));
    if($('park-readout'))setMarkup($('park-readout'),parkReadout(world,group,inventoryQuality));
    const nodeMass=members.reduce((total,n)=>total+sum(n.stock),0);
    const pipeMass=internal.reduce((total,e)=>total+e.cells.reduce((m,cell)=>m+sum(cell),0),0);
    const outbound=world.edges.filter(e=>ids.has(e.from)&&!ids.has(e.to));
    const inbound=world.edges.filter(e=>ids.has(e.to)&&!ids.has(e.from));
    const flow=edges=>amount(edges.reduce((total,e)=>total+e.rate*3600,0),'т/ч');
    setMarkup($('group-stats'),kv('Запас в аппаратах и линиях',amount(nodeMass+pipeMass,'т'))+
      kv('Подача во входные линии',flow(inbound))+kv('Подача в выходные линии',flow(outbound)));
    return;
  }
  const n=world.nodes.find(o=>o.id===selected),e=world.edges.find(o=>o.id===selected);
  if(!n&&!e || !$('object-stats'))return;
  const stock=n?n.stock:MATERIALS.map((_,i)=>e.cells.reduce((acc,c)=>acc+c[i],0));
  const stockMass=sum(stock);
  setMarkup($('object-stats'),kv(n?'Фактическая нагрузка':'Расход на входе',amount((n||e).rate*3600,'т/ч'))+
    (n?kv('Номинальная нагрузка',amount(n.nominalRate*3600,'т/ч'))+kv('Вместимость',amount(n.capacity,'т')):kv('Направление',e.from+' → '+e.to))+
    (n?.drumPhase?kv('Фаза камеры',{fill:'Подача сырья',finish:'Завершение партии',unload:'Выгрузка кокса'}[n.drumPhase]):'')+
    kv('Температура · оценка',thermalReadout(n||e))+kv('Масса внутри',amount(stockMass,'т'))+
    (n?kv('Заполнение',amount(fillPercent(n),'%'))+'<div class="fill-gauge"><i style="width:'+fillPercent(n)+'%"></i></div>':'')+(n?.process==='sale'?kv('Отгружено всего',amount(n.soldTonnes,'т')):''));
  if($('stream-quality'))setMarkup($('stream-quality'),qualityReadout(n,e));
  if(n && $('operating-readout')){
    const train=world.groups.find(g=>g.id===n.groupId);
    if(train)setMarkup($('operating-readout'),operatingReadout(world,train,[n]));
  }
  if(n)setText($('load-value'),Math.round(n.setting*100)+' %');
  if(componentUI)componentUI.forEach((entry,i)=>{
    const width=stockMass ? (stock[i]*100/stockMass).toFixed(2) : '0';
    if(width!==entry.width){entry.segment.style.width=width+'%';entry.width=width;}
    const hidden=stock[i]===0 && !entry.relevant;
    if(entry.row.hidden!==hidden)entry.row.hidden=hidden;
    if(!hidden)setText(entry.value,fmt.format(stock[i]));
  });
}
function updateTransport(){
  setText($('map-run-state'),paused?'Пауза':'Работа');
  $('map-run-state').dataset.state=paused?'paused':'running';
  $('clock').title=paused?'Модель на паузе':'Модельное время';
  const period=PERIODS[timing.period];
  $('speed').textContent=period.short+'/'+timing.duration+'с';
  $('speed').title=period.name+' за '+timing.duration+' реальных секунд · Настроить время';
  $('speed').setAttribute('aria-label',$('speed').title);
  $('time-period').value=timing.period;$('time-duration').value=String(timing.duration);
  $('pause').innerHTML=icon(paused?'play':'pause');
  $('pause').setAttribute('aria-label',paused?'Продолжить моделирование':'Приостановить моделирование');
  $('pause').title=paused?'Продолжить · Пробел':'Пауза · Пробел';paintIcons($('pause'));
}
$('legend').innerHTML='<details><summary>Обозначения сред · '+MATERIALS.length+'</summary><div>'+MATERIALS.map((m,i)=>'<span><i class="dot" style="background:'+COLORS[i]+'"></i>'+escapeText(m)+'</span>').join('')+'</div></details>'+thermalLegendHTML();
const openCapacity=configureSizeDialog($('capacity-dialog'),openDialog,(type,capacity)=>{
  if(type!==tool)return;
  buildCapacity=capacity;setTool(type);
});
$('place-config').onclick=()=>openCapacity(tool,buildCapacity,world.cash,GROUP_TYPES[tool].label);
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
  const previous=priorKeys.map(key=>localStorage.getItem(key)).find(Boolean);
  if(previous){
    $('prior-save').hidden=false;
    $('download-prior').onclick=()=>{
      const link=document.createElement('a'), url=URL.createObjectURL(new Blob([previous],{type:'application/json'}));
      link.href=url;link.download='fraktsiya-previous.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    };
  }
}catch { /* Browser storage can be disabled. */ }
function updateSiteControls(){
  populateSites();
  const site=siteById(activeSite);
  $('workspace-menu').textContent=(site.id==='demo'?'Площадки':site.label)+' ▾';
  $('workspace-menu').title='Выбрать площадку · '+site.label;
  $('scenario-description').textContent=site.template==='demo'?demoDescription:'Площадка для строительства собственного НПЗ. Начальный капитал — 1 млрд ₽.';
}
async function openSite(id,{preserveCurrent=true}={}){
  const site=siteById(id);
  if(!site||switching||id===activeSite)return;
  switching=true;
  try{
  const record=await restore(site);
  if(!siteById(id))return;
  arrangement.reset();settleClock();
  if(preserveCurrent)save();
  stopScheduling();
  activeSite=id;
  try{storage?.setItem(ACTIVE_SITE_KEY,id);}catch{}
  periodView?.destroy();periodView=null;periodRenderedAt=0;
  world=record?.world || initialWorld(site);
  paused=record?record.paused===true:site.template==='empty';
  timing=timeMode(record?.timing);
  modelDebt=Number.isFinite(record?.modelDebt) && record.modelDebt>0 ? record.modelDebt : 0;
  selected=selectionFor(record);
  construction=false;tool='select';buildCapacity=undefined;origin=wizard=removeId=null;
  buildMenu.selectCategory('process');animationClock=0;
  $('build-toggle').classList.remove('on');$('build-toggle').setAttribute('aria-pressed','false');
  $('build-toggle').querySelector('span').textContent='Строительство';
  $('map-hint').hidden=true;$('select-tool').classList.add('selected');$('pan-tool').classList.remove('selected');
  delete $('installation-select').dataset.revision;
  updateThermalState(world);
  scene.setWorld(world);scene.select(selected);arrangement.topologyChanged();
  updateSiteControls();updateTransport();showInspector(record?.inspectorOpen===true);
  setView('scheme');renderAside();
  lastClock=lastThermal=performance.now();
  // Persist the initial empty layout too, including a deliberate paused start.
  save();invalidateMap();
  }finally{switching=false;}
}
async function editDirectory(edit){
  function apply(){
    // Another tab may have created or removed sites since this dialog opened.
    const current=storage?.getItem(DIRECTORY_KEY)?loadDirectory(storage):sites;
    const rows=edit(current);
    if(storage)storage.setItem(DIRECTORY_KEY,JSON.stringify(rows));
    sites=rows;
    return rows;
  }
  if(navigator.locks?.request)return navigator.locks.request(DIRECTORY_KEY,apply);
  return apply();
}
function populateSites(){
  const list=$('site-list');
  list.replaceChildren();
  for(const site of sites){
    const row=document.createElement('div');row.className='site-row';
    const button=document.createElement('button');button.value=site.id;button.id='open-'+site.id;
    button.className='site-choice';button.disabled=site.id===activeSite;
    button.setAttribute('aria-current',String(button.disabled));
    const label=document.createElement('strong');label.textContent=site.label;
    const note=document.createElement('small');
    const layout=button.disabled?world:sessionSaves.get(site.id)?.world;
    note.textContent=layout?(button.disabled?'Открыта':'Продолжить')+' · Установки '+layout.groups.length+' · '+elapsedTime(layout.time).days+' д':
      site.template==='demo'?'Стартовая схема · 5 млн т/год':'Собственная схема НПЗ';
    button.append(label,note);
    const remove=document.createElement('button');remove.value='delete:'+site.id;remove.textContent='Удалить';
    remove.className='site-remove';remove.setAttribute('aria-label','Удалить площадку «'+site.label+'»');
    row.append(button,remove);list.append(row);
  }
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
    $('site-delete-info').textContent='Удалить «'+deletingSite.label+'» вместе с её установками и историей?';
    $('site-delete-dialog').returnValue='cancel';openDialog($('site-delete-dialog'));
  }else if(siteById(action))openSite(action).catch(e=>toast(e.message));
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
    const fallback=sites.find(s=>s.id!==site.id);
    if(site.id===activeSite&&fallback){
      const record=await restore(fallback);
      if(record)sessionSaves.set(fallback.id,record);
    }
    const rows=await editDirectory(current=>withoutSite(current,site.id));
    if(activeSite===site.id)await openSite(rows[0].id,{preserveCurrent:false});
    sessionSaves.delete(site.id);await repository.remove(siteSaveKey(site));
    toast('Площадка удалена');showSites();
  }catch(e){toast(e.message);}
});
window.addEventListener('storage',async event=>{
  if(event.key===DIRECTORY_KEY){
    sites=loadDirectory(storage);
    if(!siteById(activeSite)){
      sessionSaves.delete(activeSite);
      try{await openSite(sites[0].id,{preserveCurrent:false});}catch(e){toast(e.message);}
    }
    if($('workspace-dialog').hasAttribute('open'))populateSites();
  }else for(const site of sites)if(site.id!==activeSite && event.key===siteSaveKey(site))sessionSaves.delete(site.id);
});
$('empty-build').onclick=()=>{buildMenu.selectCategory('storage');build(true);};
$('inspect-toggle').onclick=()=>{showInspector($('workspace').classList.contains('inspector-hidden'));save();};
$('close-inspector').onclick=()=>{showInspector(false);save();};
$('open-advisor').onclick=()=>{
  build(true);
  const details=$('game-advisor')?.querySelector('details');
  if(details){details.open=true;details.scrollIntoView({block:'nearest'});}
};
$('scheme-tab').onclick=()=>setView('scheme');
$('balance-tab').onclick=()=>setView('balance');
$('pause').onclick=()=>{
  settleClock();paused=!paused;
  resetSamples();resetFps();updateTransport();updateReadouts();preview.invalidate();invalidateMap();save();
};
$('speed').onclick=()=>openDialog($('time-dialog'));
function changeTiming(){
  settleClock();
  timing=timeMode({period:$('time-period').value,duration:$('time-duration').value});
  updateTransport();updateReadouts();save();
}
$('time-period').onchange=changeTiming;$('time-duration').onchange=changeTiming;
$('help').onclick=()=>openDialog($('help-dialog'));
$('select-tool').onclick=()=>setTool('select');
$('pan-tool').onclick=()=>setTool('pan');
$('build-toggle').onclick=()=>build(!construction);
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
  setText($('fps-readout'),paused?'Пауза':'… FPS');
}
function sampleFps(now,painted){
  if(!fpsEnabled || paused)return;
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

let suspended=document.hidden, exactBatch=8, catchingUp=false;
function settleClock(){advanceClock(performance.now(),true);}
function advanceClock(now,flush=false){
  const elapsed=Math.max(0,now-lastClock)/1000;
  lastClock=Math.max(lastClock,now);
  if(!paused && !suspended){
    animationClock+=elapsed;
    modelDebt+=elapsed*modelRate(timing);
  }else if(!flush)return;
  // Keep the map and its controls available while an assay or mode change
  // propagates through the plant. Only completed physical time is displayed.
  catchingUp=false;
  if(modelDebt>0) {
    const deadline=performance.now()+(flush || view==='balance'?12:9);
    do {
      const started=performance.now();
      const {seconds,exactSeconds}=advancePlaybackSlice(world,modelDebt,exactBatch,flush);
      if(!seconds)break;
      modelDebt=Math.max(0,modelDebt-seconds);
      if(exactSeconds>0) {
        const measured=4*exactSeconds/Math.max(.25,performance.now()-started);
        exactBatch=Math.max(1,Math.min(96,Math.round(.5*exactBatch+.5*measured)));
      }
      markForSave();
    }while(modelDebt>0 && performance.now()<deadline);
    catchingUp=modelDebt>=1 && performance.now()>=deadline;
  }
  // An operator action takes effect at the indicated model time. A backlog
  // of wall-clock time cannot be applied retrospectively after that action.
  if(flush)modelDebt=0;
}
function resetSamples(){
  lastSample=samples=sampleMs=workMs=slowWindows=fastWindows=fastFrames=rapidFrames=0;
  baselineMs=1000/60;
}
function stopScheduling(){
  if(frameId!==null){cancelAnimationFrame(frameId);frameId=null;}
  if(backgroundTimer!==null){clearTimeout(backgroundTimer);backgroundTimer=null;}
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
window.addEventListener('pagehide',()=>{arrangement.cancel();suspendClock();});
window.addEventListener('pageshow',event=>{if(event.persisted && suspended)resumeClock();});
document.addEventListener('visibilitychange',()=>document.hidden?suspendClock():resumeClock());
function frame(now){
  frameId=null;
  if(suspended || document.hidden)return;
  const begin=performance.now();
  advanceClock(now);
  if(!paused && now-lastThermal>=250){updateThermalState(world);lastThermal=now;}
  if(view==='scheme'){
    let painted=false;
    if(!paused || mapDirty){
      mapDirty=false;
      painted=scene.draw(world.remainder,animationClock);
      sampleFps(now,painted);
    }
    if(inspectorOpen)preview.draw(world,!paused,qualityLevels[quality],animationClock);
    if(!paused && painted)samplePerformance(now,performance.now()-begin);
  }
  if(world.time!==lastReadoutTick && now-lastHUD>=250){
    lastHUD=now;
    updateReadouts();
  }
  if(!paused){
    if(view==='scheme' || catchingUp)requestFrame();
    else if(backgroundTimer===null)backgroundTimer=setTimeout(()=>{backgroundTimer=null;requestFrame();},240);
  }
}
renderAside();updateTransport();updateSiteControls();paintIcons();scene.fit();resetFps();
initialized=true;lastClock=performance.now();
if(!saved)markForSave();
requestFrame();

}
startGame().catch(error=>{
  const message=document.getElementById('toast');
  message.hidden=false;message.textContent='Не удалось открыть площадку. '+error.message;
});

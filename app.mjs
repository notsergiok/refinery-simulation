import { TYPES, GROUP_TYPES, MATERIALS, COLORS, createEmptyWorld, createWorld, buildGroup, connect, removeGroup, removeNode, removeEdge, setLoad, setGroupOnline, setNodeOnline, isNodeOnline, effectiveGroupOnline, serviceBlockers, setServiceDependency, fillPercent, advanceTime, totals } from './engine.mjs';
import { apparatusDescription } from './plant.mjs';
import { scenarioOperation } from './scenario-operations.mjs';
import { designGroupSpec, isBlueprintType } from './blueprint.mjs';
import { createLibrary, escapeText } from './library-view.mjs';
import { cards, offsites, cardById, offsiteById, streamLegend } from './catalog.mjs';
import { createScene } from './canvas.mjs';
import { createLayoutControls } from './layout-controls.mjs';
import { utilityDemand } from './utility.mjs';
import { createInspectorPreview } from './inspector-preview.mjs';
import { renderConnections } from './connections-view.mjs';
import { beginProductionComparison, renderProductionComparison } from './production-monitor.mjs';
import { PERIODS, modelRate, elapsedTime, timeMode } from './time-control.mjs';
import { updateThermalState, thermalReadout, thermalLegendHTML } from './thermal.mjs';
import { M } from './scenario-data.mjs';
import { URALS_ASSAY, URALS_CUTS, URALS_QUALITY_REFERENCE } from './urals-assay.mjs';

const $ = id => document.getElementById(id);
const priorKeys = ['fraktsiya.world.equipment-cdu-r01-visbreaking-r11-v1','fraktsiya.world.cdu-r01-visbreaking-r11-v1'];
const sites = {
  demo:{scenario:'urals-dual-avt-5mt-v1',label:'Демонстрационный НПЗ'},
  empty:{scenario:'empty-layout-v1',label:'Своя площадка'}
};
const saveVersion=4, activeSiteKey='fraktsiya.workspace.active';
const sessionSaves=new Map();
const keyFor=site=>'fraktsiya.world.'+sites[site].scenario;
function preferredSite(){
  try{return localStorage.getItem(activeSiteKey)==='empty'?'empty':'demo';}catch{return 'demo';}
}
let activeSite=preferredSite();
window.addEventListener('storage',event=>{
  const inactive=activeSite==='demo'?'empty':'demo';
  if(event.key===keyFor(inactive))sessionSaves.delete(inactive);
});
const fmt = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2});
const hourlyRate = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1});
const money = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 0});
const sum = numbers => numbers.reduce((a,b) => a+b, 0);
const amount = (n, unit) => (unit === '₽' ? money : fmt).format(n) + ' ' + unit;
const pipeNames = {all:'Универсальная линия',gas:'Газопровод',liquid:'Жидкостная линия',heavy:'Линия тяжёлого продукта',solid:'Транспорт твёрдого продукта'};
const iconPaths = {
  book:'M2 4h7l3 2 3-2h7v15h-7l-3 2-3-2H2z M12 6v14',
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
function restore(site){
  if(sessionSaves.has(site))return sessionSaves.get(site);
  try{
    const saved=JSON.parse(localStorage.getItem(keyFor(site)));
    if(saved?.version!==saveVersion || saved.scenario!==sites[site].scenario) return null;
    const w=saved.world, finite=Number.isFinite;
    const stock=a=>Array.isArray(a)&&a.length===MATERIALS.length&&a.every(v=>finite(v)&&v>=0);
    const validSitePoint=n=>(n.siteX===undefined && n.siteY===undefined) || (finite(n.siteX) && finite(n.siteY));
    const validID=id=>typeof id==='string' && /^[a-zA-Z0-9._:-]+$/.test(id);
    const nonnegative=v=>finite(v)&&v>=0;
    if(!Array.isArray(w.nodes)||!Array.isArray(w.groups)||!Array.isArray(w.edges)||!stock(w.soldByMaterial)||!stock(w.inputByMaterial)||!stock(w.offsiteByMaterial))return null;
    const counters=['time','remainder','distilledTonnes','cash','nextId','input','sold','recovered','initial','offsite','revenue','purchases','operating','construction'];
    if(!counters.every(k=>nonnegative(w[k])))return null;
    if(!w.groups.every(g=>validID(g.id)&&finite(g.x)&&finite(g.y)&&g.width>0&&g.height>0))return null;
    const groupIds=new Set(w.groups.map(g=>g.id));
    if(!w.nodes.every(n=>validID(n.id)&&(!n.groupId||groupIds.has(n.groupId))&&stock(n.stock)&&finite(n.x)&&finite(n.y)&&validSitePoint(n)&&Array.isArray(n.inputs)&&Array.isArray(n.outputs)&&nonnegative(n.rate)&&nonnegative(n.setting)&&n.setting<=1))return null;
    const ids=new Set(w.nodes.map(n=>n.id));
    if(!w.edges.every(e=>validID(e.id)&&ids.has(e.from)&&ids.has(e.to)&&Array.isArray(e.cells)&&e.cells.every(stock)))return null;
    const objects=[...w.groups,...w.nodes,...w.edges];
    if(new Set(objects.map(o=>o.id)).size!==objects.length)return null;
    return saved;
  }catch{return null;}
}
function initialWorld(site){
  if(site==='empty'){
    const empty=createEmptyWorld();
    empty.cash=1e9;
    return empty;
  }
  // The standalone build includes a fresh snapshot made by this same engine.
  return typeof __REFINERY_START_JSON__==='string'?JSON.parse(__REFINERY_START_JSON__):createWorld();
}
const saved=restore(activeSite);
let world=saved?.world || initialWorld(activeSite);
let timing=timeMode(saved?.timing);
let paused=saved?saved.paused===true:activeSite==='empty';
let construction=false, tool='select', pipeKind='all', origin=null;
function selectionFor(record){
  if(record && (record.selected===null || objectById(record.selected)))return record.selected;
  return world.groups.find(g=>g.type==='avt')?.id || world.groups[0]?.id || world.nodes[0]?.id || null;
}
let selected=selectionFor(saved);
let view='scheme', removeId=null, toastTimer;
let initialized=false, frameId=null, backgroundTimer=null, mapDirty=true;
let needsSave=false, autosaveTimer=null, idleSave=null;
let lastReadoutTick=-1, lastHUD=0, lastClock=0, lastPhysics=0, lastThermal=0, animationClock=0;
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
let wizard=null, category='process', referenceCategory='', inspectorOpen=false;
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
const library=createLibrary((id,live)=>{
  category=offsiteById(id)?'offsite':'process';
  const type=live?({'1.02':'column','4.10':'cracker'})[id]:(offsiteById(id)?'offsite:':'card:')+id;
  build(true);
  setTool(type);
  $('workspace').scrollIntoView({block:'nearest'});
});
function cardIdFor(group) {
  if(group?.cardId)return group.cardId;
  const reference=(group?.reference || '').match(/\b\d\.\d{2}\b/);
  return reference?.[0] || ({column:'1.02',cracker:'4.10'})[group?.type];
}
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
function browseCard(id){setView('library');library.openCard(id);}
function clickGroup(id){
  if(tool==='delete')requestRemoval(id);
  else if(isPlacement(tool))toast('Выберите свободное место вне контура');
  else if(tool==='connect')toast('Выберите аппарат, к которому нужно подключить линию');
  else {if(construction)build(false);inspectPicked(id);}
}
function save(){
  if(autosaveTimer!==null){clearTimeout(autosaveTimer);autosaveTimer=null;}
  if(idleSave!==null){window.cancelIdleCallback(idleSave);idleSave=null;}
  const record={version:saveVersion,scenario:sites[activeSite].scenario,world,timing,paused,selected,inspectorOpen,modelDebt,fpsEnabled};
  sessionSaves.set(activeSite,record);
  try{
    localStorage.setItem(keyFor(activeSite),JSON.stringify(record));
    needsSave=false;
    setText($('save-status'),'Сохранено в этом браузере');
  }catch{setText($('save-status'),'Сохранение в браузере недоступно');}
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
  wizard=null;tool=next;origin=null;scene.setMode(next);
  $('select-tool').classList.toggle('selected',next==='select');
  $('pan-tool').classList.toggle('selected',next==='pan');
  const hint=$('map-hint');
  $('place-nearby').hidden=!isPlacement(next);
  const text=$('hint-text');
  text.textContent=isPlacement(next)?'Укажите свободное место для '+(isBlueprintType(next)?'справочной схемы':'установки'):next==='connect'?'Выберите аппарат-отправитель':next==='delete'?'Выберите объект для демонтажа':'';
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
  for(const name of ['scheme','balance','library']){
    $(name==='scheme'?'workspace':name).hidden=name!==next;
    const tab=$(name+'-tab');
    tab.classList.toggle('active',name===next);
    if(name===next)tab.setAttribute('aria-current','page');
    else tab.removeAttribute('aria-current');
  }
  if(next!=='scheme'&&construction)build(false);
  if(next==='library')library.render();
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
      const g=buildGroup(world,tool,x,y);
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
    if (!button) return;
    event.preventDefault();
    close(button.value);
  }
  function submit(event) {
    event.preventDefault();
    close('cancel');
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
function stageRecipe(recipe) {
  const formatSide=entries=>(entries || []).map(([i,v])=>kv(MATERIALS[i],amount(v*100,'т'))).join('');
  return '<details class="recipe"><summary>Материальный расчёт на 100 т основного сырья</summary><p class="quiet">'+escapeText(recipe.source || '')+'</p>'+heading('Вход')+formatSide(recipe.inputs)+heading('Выход')+formatSide(recipe.outputs)+'</details>';
}
function objectById(id) {
  return world.nodes.find(n=>n.id===id) || world.edges.find(e=>e.id===id) || world.groups.find(g=>g.id===id);
}
function choice(item, text) {
  return '<button data-object="'+escapeText(item.id)+'"><span>'+escapeText(text || item.label || item.id)+'</span><small>'+escapeText(item.id)+'</small></button>';
}
function processName(node) {
  if(node.process==='design')return node.stageName || 'Справочный аппарат';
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
function cardButton(group) {
  if(group?.offsiteId)return '<button class="ref-link" data-card="'+escapeText(group.offsiteId)+'">ОЗХ · '+escapeText(group.offsiteId)+' ↗</button>';
  const id=cardIdFor(group);
  return id?'<button class="ref-link" data-card="'+escapeText(id)+'">Карточка '+escapeText(id)+' ↗</button>':'';
}
function processControl(group) {
  if(!group?.qualitative || group.offsiteId)return '';
  return '<div class="group"><button data-animation aria-pressed="'+Boolean(group.showProcess)+'">'+(group.showProcess?'Скрыть ход процесса':'Показать ход процесса')+'</button><p class="quiet animation-note">Учебная анимация показывает направление и характер потоков. Массовые расходы для схемы не заданы.</p></div>';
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
  return '<details class="recipe"><summary>Urals · состав сырья и разгонка</summary>'+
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
  const label=group.qualitative?'Справочная компоновка':'Расчётная установка';
  return '<div class="identity"><div class="object-icon">'+icon('map')+'</div><div><h3>'+escapeText(group.label)+'</h3><div class="item-code">'+escapeText(group.id)+' · '+label+'</div></div></div>'+
    serviceControl(group)+'<div class="group-actions"><button data-focus>Приблизить</button>'+(group.qualitative?'':'<button data-connections>Подключить потоки</button>')+cardButton(group)+'</div>'+
    offsiteDetails(offsite)+serviceLinks(group)+(group.type==='source'?uralsAssayPanel():'')+
    (group.qualitative?processControl(group):'<div class="group">'+heading('В границах установки')+'<div id="group-stats"></div></div>')+
    '<div class="group">'+heading('Оборудование и порты',members.length)+'<div class="apparatus-list">'+members.map(n=>choice(n)).join('')+'</div></div>'+
    (links.length?'<details class="recipe"><summary>Внутренние связи · '+links.length+'</summary><div class="apparatus-list">'+links.map(e=>choice(e,e.label||e.from+' → '+e.to)).join('')+'</div></details>':'');
}
function renderObject(node,edge,group) {
  const obj=node || edge;
  const members=group?world.nodes.filter(n=>n.groupId===group.id):[];
  const idx=members.findIndex(n=>n.id===obj.id);
  const back=group?'<button class="crumb" data-object="'+escapeText(group.id)+'">← '+escapeText(group.label)+'</button>':'';
  const schematic=group?.qualitative || edge?.schematic;
  const label=node?.label || edge?.label || pipeNames[edge?.kind] || 'Линия';
  const kind=node?processName(node):schematic?(streamLegend[edge.streamType] || 'Связь по инженерной схеме'):pipeNames[edge.kind];
  const title='<div class="identity"><div class="object-icon">'+icon(node?'inspect':'pipe')+'</div><div><h3>'+escapeText(label)+'</h3><div class="item-code">'+escapeText(obj.id)+' · '+escapeText(kind)+'</div></div></div>';
  const links=node?world.edges.filter(e=>e.from===obj.id||e.to===obj.id):[];
  const lineList=node?links.map(e=>choice(e,(e.to===obj.id?'↘ ':'↗ ')+(e.label || objectById(e.to===obj.id?e.from:e.to)?.label || e.id))).join(''):
    [edge.from,edge.to].map((id,i)=>choice(objectById(id),(i?'Приём · ':'Подача · ')+objectById(id).label)).join('');
  const nav=idx<0?'':'<div class="group-actions">'+
    (idx>0?'<button data-object="'+escapeText(members[idx-1].id)+'" aria-label="Предыдущий аппарат">← Назад</button>':'')+
    (idx+1<members.length?'<button data-object="'+escapeText(members[idx+1].id)+'" aria-label="Следующий аппарат">Далее →</button>':'')+'</div>';
  const stats=schematic?'':'<div class="group">'+heading('Параметры')+'<div id="object-stats"></div></div>';
  const load=node&&!schematic?'<div class="group">'+heading('Задание нагрузки','<span id="load-value"></span>')+'<input type="range" id="load" min="0" max="100" step="1" value="'+Math.round(node.setting*100)+'" aria-label="Задание нагрузки аппарата в процентах"></div>':'';
  const products=node&&!schematic?'<details class="recipe"><summary>Допустимые потоки</summary><p class="quiet">Вход · '+escapeText(node.inputs.map(i=>MATERIALS[i]).join(', ') || 'Поставка извне')+'</p><p class="quiet">Выход · '+escapeText(node.outputs.map(i=>MATERIALS[i]).join(', ') || 'Отгрузка за границы завода')+'</p></details>':'';
  const recipe=node?.recipe ? stageRecipe(node.recipe) : node&&['column','visbreak'].includes(node.process)?recipeDetails(node.type):'';
  const caption=node?.offsiteId?'Внешний вид объекта ОЗХ':node?'Разрез аппарата':'Продольный разрез линии';
  const cutaway=node||!edge.schematic?'<figure class="cutaway-panel"><canvas id="specimen" width="420" height="320" aria-label="'+caption+'"></canvas><figcaption>'+caption+'</figcaption></figure>':'';
  const offsite=node?.offsiteId && offsiteById(node.offsiteId);
  return back+title+nav+cutaway+(offsite?serviceControl(group)+serviceLinks(group):node?serviceControl(node,group):'')+offsiteDetails(offsite)+(node&&!offsite?'<div class="group">'+heading('Процесс')+'<p class="quiet">'+escapeText(localOperation(node))+'</p></div>':'')+stats+load+(schematic?'':stockPanel())+recipe+products+
    (node?.type==='source'?uralsAssayPanel():'')+
    (lineList?'<details class="recipe" '+(schematic?'open':'')+'><summary>'+(node?'Подключённые потоки':'Концы линии')+'</summary><div class="apparatus-list">'+lineList+'</div></details>':'')+processControl(group)+cardButton(group);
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
      },toast,settleClock);
      return;
    }
    wizard=null;
  }
  if(construction){
    $('aside-tag').textContent='КАТАЛОГ';
    const currentCard=tool.startsWith('card:')?cardById(tool.slice(5)):tool.startsWith('offsite:')?offsiteById(tool.slice(8)):null;
    const special=currentCard?'<div class="blueprint-notice"><strong>'+escapeText(currentCard.name)+'</strong><p>Размещение справочной компоновки. Выберите свободное место на поле.</p></div>':'';
    const categories={process:'Переработка',storage:'Парки',offsite:'ОЗХ',lines:'Линии'};
    const storage=['source','intermediate','tank','primaryStorage'];
    const offsite=['utility','offsites','market','waterSupply','wastewater','hydrogenSupply','primaryRail'];
    const available=Object.entries(GROUP_TYPES).filter(([key])=>(storage.includes(key)?'storage':offsite.includes(key)?'offsite':'process')===category);
    const tabs='<div class="build-categories">'+Object.entries(categories).map(([k,label])=>'<button data-category="'+k+'" class="'+(k===category?'active':'')+'">'+label+'</button>').join('')+'</div>';
    const inventory=heading('Комплекты установок','Цена, ₽')+available.map(([k,t])=>'<button class="palette-item '+(tool===k?'active':'')+'" data-build="'+k+'" '+(world.cash<t.cost?'disabled':'')+'>'+icon(k)+escapeText(t.label)+'<small>'+money.format(t.cost)+'</small></button>').join('');
    const pipes=heading('Прокладка между аппаратами')+'<div class="line-tools">'+Object.entries(pipeNames).map(([k,v])=>'<button class="'+(tool==='connect'&&pipeKind===k?'active':'')+'" data-line="'+k+'">'+v+'</button>').join('')+'</div><p class="quiet">Выберите два аппарата на карте. Совместимую среду можно указать до покупки линии.</p>';
    const catalog=category==='offsite'?offsites:category==='process'?cards:[];
    const sectionNames=[...new Set(catalog.map(item=>item.group))];
    const subcategory=sectionNames.includes(referenceCategory)?referenceCategory:'';
    const reference=sectionNames.length?'<div class="build-reference"><label for="ref-category">Справочные объекты</label><select id="ref-category"><option value="">Выберите раздел</option>'+
      sectionNames.map(name=>'<option '+(name===subcategory?'selected':'')+' value="'+escapeText(name)+'">'+escapeText(name)+'</option>').join('')+'</select>'+
      (subcategory?catalog.filter(item=>item.group===subcategory).map(item=>'<button class="palette-item" data-blueprint="'+(category==='offsite'?'offsite:':'card:')+escapeText(item.id)+'"><small>'+escapeText(item.id)+'</small>'+escapeText(item.name)+'</button>').join(''):'')+'</div>':'';
    panel.innerHTML=tabs+special+(category==='lines'?pipes:inventory+reference)+'<button class="ref-link" id="all-cards">Инженерный справочник ↗</button><div class="group"><button id="demolish">'+icon('trash')+'Демонтировать объект</button></div>';
    if($('ref-category'))$('ref-category').onchange=e=>{referenceCategory=e.target.value;renderAside();};
    for(const button of panel.querySelectorAll('[data-blueprint]'))button.onclick=()=>setTool(button.dataset.blueprint);
    for(const tab of panel.querySelectorAll('[data-category]'))tab.onclick=()=>{category=tab.dataset.category;setTool('select');};
    for(const b of panel.querySelectorAll('[data-build]'))b.onclick=()=>setTool(b.dataset.build);
    for(const b of panel.querySelectorAll('[data-line]'))b.onclick=()=>{pipeKind=b.dataset.line;setTool('connect');};
    $('demolish').onclick=()=>setTool('delete');$('all-cards').onclick=()=>setView('library');
    if(tool==='delete'&&selected&&objectById(selected)){
      const removeCurrent=document.createElement('button');
      removeCurrent.id='remove-current';removeCurrent.textContent='Демонтировать выбранный объект · '+selected;
      removeCurrent.onclick=()=>requestRemoval(selected);$('demolish').after(removeCurrent);
    }
  }else if(g){
    $('aside-tag').textContent=g.qualitative?'СХЕМА':'УСТАНОВКА';panel.innerHTML=renderGroup(g);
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
      const schematic=ownerGroup?.qualitative || n?.process==='design';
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
  const route=panel.querySelector('[data-connections]');
  if(route)route.onclick=()=>startConnections(g);
  const animation=panel.querySelector('[data-animation]');
  if(animation){
    const group=g || world.groups.find(item=>item.id===(n||e)?.groupId);
    animation.onclick=()=>{group.showProcess=!group.showProcess;renderAside();changedScene();save();};
  }
  for(const button of panel.querySelectorAll('[data-object]'))button.onclick=()=>focusObject(button.dataset.object);
  for(const button of panel.querySelectorAll('[data-card]'))button.onclick=()=>browseCard(button.dataset.card);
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
  if(view==='library')return;
  if(view==='scheme')updateMapRates();
  if(view==='balance'){
  const a=totals(world);
  setMetric('metric-input',world.inputByMaterial[M.crude],'т');setMetric('metric-sold',a.sold,'т');
  setMetric('metric-stock',a.stored,'т');setMetric('metric-cash',world.cash,'₽');

    const inboundParts=world.inputByMaterial.map((value,i)=>i!==M.crude && value>0?kv(MATERIALS[i],amount(value,'т')):'').join('');
    const otherInputs=kv('Прочие поступления',amount(a.input-world.inputByMaterial[M.crude],'т'))+
      (inboundParts?'<div class="ledger-parts" aria-label="Состав прочих поступлений">'+inboundParts+'</div>':'');
    setMarkup($('mass-ledger'),kv('Начальный запас',amount(a.initial,'т'))+kv('Нефть Urals',amount(world.inputByMaterial[M.crude],'т'))+otherInputs+kv('Запас в установках и линиях',amount(a.stored,'т'))+kv('Отгружено продукции',amount(a.sold,'т'))+kv('Выведено при демонтаже',amount(a.recovered,'т'))+kv('Собственные нужды и вывод',amount(a.offsite,'т'))+kv('Невязка баланса',amount(Math.abs(a.error),'т')));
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
    return;
  }
  if(!inspectorOpen || wizard)return;
  if(construction){
    for(const button of $('inspector').querySelectorAll('[data-build]')){
      const disabled=world.cash<GROUP_TYPES[button.dataset.build].cost;
      if(button.disabled!==disabled)button.disabled=disabled;
    }
    return;
  }
  const group=world.groups.find(g=>g.id===selected);
  if(group){
    if(!$('group-stats'))return;
    const members=world.nodes.filter(n=>n.groupId===group.id);
    const ids=new Set(members.map(n=>n.id));
    const internal=world.edges.filter(e=>e.groupId===group.id);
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
$('place-nearby').onclick=()=>{
  if(!isPlacement(tool))return;
  const spec=isBlueprintType(tool)?designGroupSpec(tool):GROUP_TYPES[tool];
  if(!world.groups.length){clickGround(0,0);return;}
  const right=world.groups.reduce((bound,g)=>Math.max(bound,g.x+g.width/2),0);
  const object=objectById(selected);
  const site=world.groups.find(g=>g.id===(object?.groupId || selected));
  clickGround(right+spec.width/2+140,site?.y || 0);
};
$('library-tab').onclick=()=>setView('library');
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
  const personal=activeSite==='empty';
  $('workspace-menu').textContent=(personal?'Своя площадка':'Площадки')+' ▾';
  $('workspace-menu').title='Выбрать площадку · '+sites[activeSite].label;
  $('scenario-description').textContent=personal?'На своей площадке вы выбираете состав установок и поставщиков, размещаете оборудование и соединяете совместимые потоки. Стартовый капитал — 1 млрд ₽.':demoDescription;
  for(const name of ['demo','empty']){
    const button=$('open-'+name);
    button.disabled=activeSite===name;
    button.setAttribute('aria-current',String(button.disabled));
  }
}
function openSite(site){
  if(site===activeSite || !Object.prototype.hasOwnProperty.call(sites,site))return;
  arrangement.reset();
  settleClock();save();stopScheduling();
  const record=restore(site);
  activeSite=site;
  try{localStorage.setItem(activeSiteKey,site);}catch{ /* Private sessions keep both worlds in memory. */ }
  world=record?.world || initialWorld(site);
  paused=record?record.paused===true:site==='empty';
  timing=timeMode(record?.timing);
  modelDebt=Number.isFinite(record?.modelDebt) && record.modelDebt>0 ? record.modelDebt : 0;
  selected=selectionFor(record);
  construction=false;tool='select';origin=wizard=removeId=null;
  category='process';referenceCategory='';animationClock=0;
  $('build-toggle').classList.remove('on');$('build-toggle').setAttribute('aria-pressed','false');
  $('build-toggle').querySelector('span').textContent='Строительство';
  $('map-hint').hidden=true;$('select-tool').classList.add('selected');$('pan-tool').classList.remove('selected');
  delete $('installation-select').dataset.revision;
  updateThermalState(world);
  scene.setWorld(world);scene.select(selected);arrangement.topologyChanged();
  updateSiteControls();updateTransport();showInspector(record?.inspectorOpen===true);
  setView('scheme');renderAside();
  lastClock=lastPhysics=lastThermal=performance.now();
  // Persist the initial empty layout too, including a deliberate paused start.
  save();invalidateMap();
}
$('workspace-menu').onclick=()=>{
  const dialog=$('workspace-dialog');
  for(const name of ['demo','empty']){
    const layout=name===activeSite?world:restore(name)?.world;
    const detail=$('open-'+name).querySelector('small');
    if(layout){
      const elapsed=elapsedTime(layout.time);
      detail.textContent=(name===activeSite?'Открыта':'Продолжить')+' · Установки '+layout.groups.length+' · '+elapsed.days+' д '+elapsed.clock;
    }else{
      detail.textContent=name==='empty'?'Строительство с нуля · стартовый капитал 1 млрд ₽':'Действующий завод на нефти Urals';
    }
  }
  dialog.returnValue='cancel';
  openDialog(dialog);
};
$('workspace-dialog').addEventListener('close',()=>openSite($('workspace-dialog').returnValue));
$('empty-build').onclick=()=>{category='storage';build(true);};
$('inspect-toggle').onclick=()=>{showInspector($('workspace').classList.contains('inspector-hidden'));save();};
$('close-inspector').onclick=()=>{showInspector(false);save();};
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

let suspended=document.hidden;
function settleClock(){advanceClock(performance.now(),true);}
function advanceClock(now,flush=false){
  const elapsed=Math.max(0,now-lastClock)/1000;
  lastClock=Math.max(lastClock,now);
  if(!paused && !suspended){
    animationClock+=elapsed;
    modelDebt+=elapsed*modelRate(timing);
  }else if(!flush)return;
  // Batch physical integration separately from the map's display clock. All
  // elapsed time is settled at the old rate before changing any model input.
  if(modelDebt>0 && (flush || now-lastPhysics>=120)){
    advanceTime(world,modelDebt);
    modelDebt=0;
    lastPhysics=now;
    markForSave();
  }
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
  suspended=false;lastClock=lastPhysics=performance.now();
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
    if(view==='scheme')requestFrame();
    else if(backgroundTimer===null)backgroundTimer=setTimeout(()=>{backgroundTimer=null;requestFrame();},240);
  }
}
renderAside();updateTransport();updateSiteControls();paintIcons();scene.fit();resetFps();
initialized=true;lastClock=lastPhysics=performance.now();
if(!saved)markForSave();
requestFrame();

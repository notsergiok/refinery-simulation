import { TYPES, GROUP_TYPES, MATERIALS, COLORS, createWorld, buildGroup, connect, removeGroup, removeNode, removeEdge, setLoad, step, totals } from './engine.mjs';
import { apparatusDescription } from './plant.mjs';
import { designGroupSpec } from './blueprint.mjs';
import { createLibrary, escapeText } from './library-view.mjs';
import { cardById, streamLegend } from './catalog.mjs';
import { createScene } from './canvas.mjs';
import { utilityDemand } from './utility.mjs';
import { drawEquipment } from './sprites.mjs';

const $ = id => document.getElementById(id);
const priorKey = 'fraktsiya.world.cdu-r01-visbreaking-r11-v1';
const scenarioId = 'equipment-cdu-r01-visbreaking-r11-v1';
const saveVersion = 3;
const storageKey = 'fraktsiya.world.' + scenarioId;
const fmt = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2});
const money = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 0});
const sum = numbers => numbers.reduce((a,b) => a+b, 0);
const amount = (n, unit) => (unit === '₽' ? money : fmt).format(n) + ' ' + unit;
const pipeNames = {all:'Универсальная линия',gas:'Газопровод',liquid:'Жидкостная линия'};
const iconPaths = {
  book:'M2 4h7l3 2 3-2h7v15h-7l-3 2-3-2H2z M12 6v14',
  map:'M3 4h6v5H3z M15 15h6v5h-6z M6 9v8h9 M9 6h9v9',
  chart:'M3 4v16h18 M7 15l4-5 3 2 6-7',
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
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=48;
    const c=canvas.getContext('2d'); c.scale(2,2);
    c.strokeStyle=getComputedStyle(holder).color; c.lineWidth=1.6; c.lineJoin=c.lineCap='round';
    c.stroke(new Path2D(iconPaths[holder.dataset.icon] || iconPaths.map));holder.append(canvas);
  }
}
function restore(){
  try{
    const saved=JSON.parse(localStorage.getItem(storageKey));
    if(saved?.version!==saveVersion || saved.scenario!==scenarioId) return null;
    const w=saved.world, finite=Number.isFinite;
    const stock=a=>Array.isArray(a)&&a.length===MATERIALS.length&&a.every(v=>finite(v)&&v>=0);
    const validID=id=>typeof id==='string' && /^[a-zA-Z0-9._:-]+$/.test(id);
    const nonnegative=v=>finite(v)&&v>=0;
    if(!Array.isArray(w.nodes)||!Array.isArray(w.groups)||!Array.isArray(w.edges)||!stock(w.soldByMaterial))return null;
    const counters=['time','remainder','distilledTonnes','cash','nextId','input','sold','recovered','initial','revenue','purchases','operating','construction'];
    if(!counters.every(k=>nonnegative(w[k])))return null;
    if(!w.groups.every(g=>validID(g.id)&&finite(g.x)&&finite(g.y)&&g.width>0&&g.height>0))return null;
    const groupIds=new Set(w.groups.map(g=>g.id));
    if(!w.nodes.every(n=>validID(n.id)&&(!n.groupId||groupIds.has(n.groupId))&&stock(n.stock)&&finite(n.x)&&finite(n.y)&&Array.isArray(n.inputs)&&Array.isArray(n.outputs)&&nonnegative(n.rate)&&nonnegative(n.setting)&&n.setting<=1))return null;
    const ids=new Set(w.nodes.map(n=>n.id));
    if(!w.edges.every(e=>validID(e.id)&&ids.has(e.from)&&ids.has(e.to)&&Array.isArray(e.cells)&&e.cells.every(stock)))return null;
    const objects=[...w.groups,...w.nodes,...w.edges];
    if(new Set(objects.map(o=>o.id)).size!==objects.length)return null;
    return saved;
  }catch{return null;}
}
const saved=restore();
const world=saved?.world || createWorld();
const speeds=[1,2,5,10];
let speed=speeds.includes(saved?.speed)?saved.speed:1;
let paused=saved?.paused===true, construction=false, tool='select', pipeKind='all', origin=null;
let selected=world.groups.find(g=>g.type==='column')?.id || world.groups[0]?.id || world.nodes[0]?.id || null;
let view='scheme', removeId=null, lastSave=0, toastTimer;
const scene=createScene($('plant'),world,{onNode:clickNode,onGroup:clickGroup,onEdge:clickEdge,onGround:clickGround,
  onZoom(scale){$('zoom-value').textContent=Math.round(scale*100)+'%';}
});
scene.select(selected);
const library=createLibrary((id,live)=>{
  const type=live?({'1.02':'column','4.10':'cracker'})[id]:'card:'+id;
  build(true);
  setTool(type);
  $('workspace').scrollIntoView({block:'nearest'});
});
function cardIdFor(group) {
  return group?.cardId || ({column:'1.02',cracker:'4.10'})[group?.type];
}
function isPlacement(mode){return Object.prototype.hasOwnProperty.call(GROUP_TYPES,mode)||mode.startsWith('card:');}
function focusObject(id){pick(id);scene.focus(id);}
function browseCard(id){setView('library');library.openCard(id);}
function clickGroup(id){
  if(tool==='delete')requestRemoval(id);
  else if(isPlacement(tool))toast('Выберите свободное место вне контура');
  else if(tool==='connect')toast('Выберите аппарат, к которому нужно подключить линию');
  else {if(construction)build(false);pick(id);}
}
function save(){
  try{localStorage.setItem(storageKey,JSON.stringify({version:saveVersion,scenario:scenarioId,world,speed,paused}));
    $('save-status').textContent='Сохранено в этом браузере';}
  catch{$('save-status').textContent='Сохранение в браузере недоступно';}
}
function toast(message){
  $('toast').textContent=message;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').hidden=true;},3100);
}
function pick(id){selected=id;scene.select(id);renderAside();$('inspector').scrollTop=0;}
function setTool(next){
  tool=next;origin=null;scene.setMode(next);
  $('select-tool').classList.toggle('selected',next==='select');
  $('pan-tool').classList.toggle('selected',next==='pan');
  const hint=$('map-hint');
  $('place-nearby').hidden=!isPlacement(next);
  const text=$('hint-text');
  text.textContent=isPlacement(next)?'Укажите свободное место для '+(next.startsWith('card:')?'справочной схемы':'установки'):next==='connect'?'Выберите аппарат-отправитель':next==='delete'?'Выберите объект для демонтажа':'';
  hint.hidden=!text.textContent;
  renderAside();
}
function build(on){
  construction=on;$('build-toggle').classList.toggle('on',on);
  $('build-toggle').setAttribute('aria-pressed',String(on));
  $('build-toggle').querySelector('span').textContent=on?'Завершить строительство':'Строительство';
  if(on)setView('scheme');
  setTool('select');
}
function setView(next){
  view=next;
  for(const name of ['scheme','balance','library']){
    $(name==='scheme'?'workspace':name).hidden=name!==next;
    $(name+'-tab').classList.toggle('active',name===next);
  }
  if(next!=='scheme'&&construction)build(false);
  if(next==='library')library.render();
  updateReadouts();
}
function guard(fn){
  try{fn();save();updateReadouts();}catch(e){toast(e.message);}
}
function clickNode(id){
  if(tool==='delete'){requestRemoval(id);return;}
  if(tool==='connect'){
    if(!origin){origin=id;scene.select(id);$('hint-text').textContent='От '+id+' → выберите аппарат-получатель';return;}
    guard(()=>{const e=connect(world,origin,id,pipeKind);pick(e.id);origin=null;setTool('connect');toast('Линия '+e.id+' введена в работу');});
  }else if(isPlacement(tool)){toast('Для установки нужно свободное место');}
  else {if(construction)build(false);pick(id);}
}
function clickEdge(id){
  if(tool==='delete')requestRemoval(id);
  else if(tool==='connect')toast('Выберите аппарат на конце линии');
  else {if(construction)build(false);pick(id);}
}
function clickGround(x,y){
  if(isPlacement(tool)){
    guard(()=>{
      const g=buildGroup(world,tool,x,y);
      build(false);focusObject(g.id);toast('Размещено: '+g.label);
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
  const controls = () => Array.from(dialog.querySelectorAll('button:not(:disabled)')).filter(button => button.offsetWidth > 0);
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
const kv=(label,value)=>'<div class="kv"><span>'+escapeText(label)+'</span><strong>'+escapeText(value)+'</strong></div>';
const heading=(label,unit='')=>'<div class="subhead"><h3>'+label+'</h3><small>'+unit+'</small></div>';
function recipeDetails(type){
  const recipe=TYPES[type].recipe;
  if(!recipe)return '';
  const rows=recipe.yields.map((fraction,i)=>fraction>0?kv(MATERIALS[i],amount(fraction*100,'т')):'').join('');
  return '<details class="recipe"><summary>Выходы на 100 т сырья · '+recipe.source+'</summary>'+rows+'</details>';
}
function objectById(id) {
  return world.nodes.find(n=>n.id===id) || world.edges.find(e=>e.id===id) || world.groups.find(g=>g.id===id);
}
function choice(item, text) {
  return '<button data-object="'+escapeText(item.id)+'"><span>'+escapeText(text || item.label || item.id)+'</span><small>'+escapeText(item.id)+'</small></button>';
}
function processName(node) {
  if(node.process==='design')return node.stageName || 'Справочный аппарат';
  return ({source:'Приём сырья', column:'Физическое разделение', visbreak:'Термический крекинг', sale:'Отгрузка продукта'})[node.process] || 'Перемещение и накопление';
}
function localOperation(n) {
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
  const id=cardIdFor(group);
  return id?'<button class="ref-link" data-card="'+escapeText(id)+'">Карточка '+escapeText(id)+' ↗</button>':'';
}
function processControl(group) {
  if(!group?.qualitative)return '';
  return '<div class="group"><button data-animation aria-pressed="'+Boolean(group.showProcess)+'">'+(group.showProcess?'Скрыть ход процесса':'Показать ход процесса')+'</button><p class="quiet animation-note">Учебная анимация показывает направление и характер потоков. Массовые расходы для схемы не заданы.</p></div>';
}
function renderGroup(group) {
  const members=world.nodes.filter(n=>n.groupId===group.id);
  const links=world.edges.filter(e=>e.groupId===group.id);
  const label=group.qualitative?'Справочная компоновка':'Действующая установка';
  return '<div class="identity"><div class="object-icon">'+icon('map')+'</div><div><h3>'+escapeText(group.label)+'</h3><div class="item-code">'+escapeText(group.id)+' · '+label+'</div></div></div>'+
    '<div class="group-actions"><button data-focus>Приблизить контур</button>'+cardButton(group)+'</div>'+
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
  const title='<div class="identity"><div class="object-icon'+(node?' specimen-icon':'')+'">'+(node?'<canvas id="specimen" width="170" height="152"></canvas>':icon('pipe'))+'</div><div><h3>'+escapeText(label)+'</h3><div class="item-code">'+escapeText(obj.id)+' · '+escapeText(kind)+'</div></div></div>';
  const links=node?world.edges.filter(e=>e.from===obj.id||e.to===obj.id):[];
  const lineList=node?links.map(e=>choice(e,(e.to===obj.id?'↘ ':'↗ ')+(e.label || objectById(e.to===obj.id?e.from:e.to)?.label || e.id))).join(''):
    [edge.from,edge.to].map((id,i)=>choice(objectById(id),(i?'Приём · ':'Подача · ')+objectById(id).label)).join('');
  const nav=idx<0?'':'<div class="group-actions">'+
    (idx>0?'<button data-object="'+escapeText(members[idx-1].id)+'" aria-label="Предыдущий аппарат">← Назад</button>':'')+
    (idx+1<members.length?'<button data-object="'+escapeText(members[idx+1].id)+'" aria-label="Следующий аппарат">Далее →</button>':'')+'</div>';
  const stats=schematic?'':'<div class="group">'+heading('Параметры')+'<div id="object-stats"></div></div>';
  const load=node&&!schematic?'<div class="group">'+heading('Задание нагрузки','<span id="load-value"></span>')+'<input type="range" id="load" min="0" max="100" step="1" value="'+Math.round(node.setting*100)+'" aria-label="Задание нагрузки аппарата в процентах"></div>':'';
  const products=node&&!schematic?'<details class="recipe"><summary>Допустимые потоки</summary><p class="quiet">Вход · '+escapeText(node.inputs.map(i=>MATERIALS[i]).join(', ') || 'Поставка извне')+'</p><p class="quiet">Выход · '+escapeText(node.outputs.map(i=>MATERIALS[i]).join(', ') || 'Отгрузка за границы завода')+'</p></details>':'';
  const recipe=node&&['column','visbreak'].includes(node.process)?recipeDetails(node.type):'';
  return back+title+nav+(node?'<div class="group">'+heading('Процесс')+'<p class="quiet">'+escapeText(localOperation(node))+'</p></div>':'')+stats+load+(schematic?'':stockPanel())+recipe+products+
    (lineList?'<details class="recipe" '+(schematic?'open':'')+'><summary>'+(node?'Подключённые потоки':'Концы линии')+'</summary><div class="apparatus-list">'+lineList+'</div></details>':'')+processControl(group)+cardButton(group);
}
function renderAside(){
  boundariesNav();
  const panel=$('inspector');
  $('aside-title').textContent=construction?'Строительство':'Инспектор';
  const n=world.nodes.find(o=>o.id===selected),e=world.edges.find(o=>o.id===selected);
  const g=world.groups.find(o=>o.id===selected);
  if(construction){
    $('aside-tag').textContent='КАТАЛОГ';
    const currentCard=tool.startsWith('card:')?cardById(tool.slice(5)):null;
    const special=currentCard?'<div class="blueprint-notice"><strong>'+escapeText(currentCard.name)+'</strong><p>Размещение справочной компоновки. Выберите свободное место на поле.</p></div>':'';
    panel.innerHTML=special+heading('Комплекты установок','Цена, ₽')+Object.entries(GROUP_TYPES).map(([k,t])=>'<button class="palette-item '+(tool===k?'active':'')+'" data-build="'+k+'" '+(world.cash<t.cost?'disabled':'')+'>'+icon(k)+escapeText(t.label)+'<small>'+money.format(t.cost)+'</small></button>').join('')+
      '<button class="ref-link" id="all-cards">Открыть инженерный справочник ↗</button><div class="group">'+heading('Прокладка линии')+'<div class="line-tools">'+Object.entries(pipeNames).map(([k,v])=>'<button class="'+(tool==='connect'&&pipeKind===k?'active':'')+'" data-line="'+k+'">'+v+'</button>').join('')+'</div><p class="quiet">10 000 ₽ за подключение и 90 ₽ за единицу длины.</p></div><div class="group"><button id="demolish">'+icon('trash')+'Демонтировать объект</button></div>';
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
    if(n){
      const ctx=$('specimen').getContext('2d');ctx.translate(85,125);ctx.scale(1.45,1.45);drawEquipment(ctx,n.equipmentType || n.type);
      if($('load')){
        $('load').oninput=()=>{setLoad(world,n.id,Number($('load').value)/100);updateReadouts();};
        $('load').onchange=save;
      }
    }
  }else{
    $('aside-tag').textContent='';panel.innerHTML='<p class="quiet">Выберите контур, аппарат или линию на карте.</p>';
  }
  const animation=panel.querySelector('[data-animation]');
  if(animation){
    const group=g || world.groups.find(item=>item.id===(n||e)?.groupId);
    animation.onclick=()=>{group.showProcess=!group.showProcess;renderAside();scene.draw(world.remainder);save();};
  }
  for(const button of panel.querySelectorAll('[data-object]'))button.onclick=()=>focusObject(button.dataset.object);
  for(const button of panel.querySelectorAll('[data-card]'))button.onclick=()=>browseCard(button.dataset.card);
  paintIcons(panel);updateReadouts();
}
function setMetric(id,value,unit){
  const html=(unit==='₽'?money:fmt).format(value)+' <small>'+unit+'</small>';
  if($(id).innerHTML!==html)$(id).innerHTML=html;
}
function updateReadouts(){
  const a=totals(world);
  setMetric('metric-input',a.input,'т');setMetric('metric-sold',a.sold,'т');
  setMetric('metric-stock',a.stored,'т');setMetric('metric-cash',world.cash,'₽');
  const h=Math.floor(world.time/3600),m=Math.floor(world.time/60)%60,s=world.time%60;
  $('clock').textContent=[h,m,s].map(v=>String(v).padStart(2,'0')).join(':');
  $('map-count').textContent='Установки '+world.groups.length+'  /  Аппараты '+world.nodes.length;
  if(view==='library')return;
  if(view==='balance'){
    $('mass-ledger').innerHTML=kv('Начальный запас',amount(a.initial,'т'))+kv('Поступило сырья',amount(a.input,'т'))+kv('Запас в установках и линиях',amount(a.stored,'т'))+kv('Отгружено продукции',amount(a.sold,'т'))+kv('Выведено при демонтаже',amount(a.recovered,'т'))+kv('Невязка баланса',amount(Math.abs(a.error),'т'));
    $('cash-ledger').innerHTML=kv('Начальный капитал',amount(world.cash-a.revenue+a.expenses,'₽'))+kv('Выручка',amount(a.revenue,'₽'))+kv('Закупка нефти',amount(a.purchases,'₽'))+kv('Эксплуатационные затраты',amount(a.operating,'₽'))+kv('Капитальные затраты',amount(a.construction,'₽'))+kv('Денежный остаток',amount(world.cash,'₽'));
    $('products-ledger').innerHTML=MATERIALS.map((label,i)=>kv(label,amount(world.soldByMaterial[i],'т'))).join('');
    const u=utilityDemand(world.distilledTonnes);
    $('utility-ledger').innerHTML=kv('Переработано нефти',amount(world.distilledTonnes,'т'))+
      kv('Электроэнергия',amount(u.electricKWh,'кВт·ч'))+kv('Топливо',amount(u.fuelGJ,'ГДж'))+
      kv('Пар',amount(u.steamTonnes,'т'))+kv('Циркуляция охлаждающей воды',amount(u.coolingM3,'м³'));
    return;
  }
  if(construction){
    for(const button of $('inspector').querySelectorAll('[data-build]'))button.disabled=world.cash<GROUP_TYPES[button.dataset.build].cost;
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
    $('group-stats').innerHTML=kv('Запас в аппаратах и линиях',amount(nodeMass+pipeMass,'т'))+
      kv('Подача во входные линии',flow(inbound))+kv('Подача в выходные линии',flow(outbound));
    return;
  }
  const n=world.nodes.find(o=>o.id===selected),e=world.edges.find(o=>o.id===selected);
  if(!n&&!e || !$('object-stats'))return;
  const stock=n?n.stock:MATERIALS.map((_,i)=>e.cells.reduce((acc,c)=>acc+c[i],0));
  const stockMass=sum(stock);
  $('object-stats').innerHTML=kv(n?'Фактическая нагрузка':'Расход на входе',amount((n||e).rate*3600,'т/ч'))+
    (n?kv('Номинальная нагрузка',amount(n.nominalRate*3600,'т/ч'))+kv('Вместимость',amount(n.capacity,'т')):kv('Направление',e.from+' → '+e.to))+
    kv('Масса внутри',amount(stockMass,'т'))+(n?.process==='sale'?kv('Отгружено всего',amount(n.soldTonnes,'т')):'');
  if(n)$('load-value').textContent=Math.round(n.setting*100)+' %';
  $('component-strip').innerHTML=stock.map((v,i)=>'<i style="width:'+(stockMass?100*v/stockMass:0)+'%;background:'+COLORS[i]+'"></i>').join('');
  $('component-list').innerHTML=stock.map((v,i)=>'<div class="stock-row"><i class="dot" style="background:'+COLORS[i]+'"></i><span>'+MATERIALS[i]+'</span><b>'+fmt.format(v)+'</b></div>').join('');
}
function updateTransport(){
  $('live').classList.toggle('paused',paused);
  $('live').querySelector('span').textContent=paused?'Модель на паузе':'Моделирование';
  $('footer-status').textContent=paused?'Время остановлено':'Модель активна';
  $('speed').textContent=speed+'×';
  $('pause').innerHTML=icon(paused?'play':'pause');
  $('pause').setAttribute('aria-label',paused?'Продолжить моделирование':'Приостановить моделирование');
  $('pause').title=paused?'Продолжить · Пробел':'Пауза · Пробел';paintIcons($('pause'));
}
$('legend').innerHTML=MATERIALS.map((m,i)=>'<span><i class="dot" style="background:'+COLORS[i]+'"></i>'+m+'</span>').join('');
$('place-nearby').onclick=()=>{
  if(!isPlacement(tool))return;
  const spec=tool.startsWith('card:')?designGroupSpec(tool.slice(5)):GROUP_TYPES[tool];
  const right=world.groups.reduce((bound,g)=>Math.max(bound,g.x+g.width/2),0);
  const object=objectById(selected);
  const site=world.groups.find(g=>g.id===(object?.groupId || selected));
  clickGround(right+spec.width/2+140,site?.y || 0);
};
$('library-tab').onclick=()=>setView('library');
$('installation-select').onchange=e=>{
  const id=e.target.value;
  if(construction)build(false);
  if(id)focusObject(id);
  else {pick(null);scene.fit();}
};
try {
  const previous=localStorage.getItem(priorKey);
  if(previous){
    $('prior-save').hidden=false;
    $('download-prior').onclick=()=>{
      const link=document.createElement('a'), url=URL.createObjectURL(new Blob([previous],{type:'application/json'}));
      link.href=url;link.download='fraktsiya-v2.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    };
  }
}catch { /* Browser storage can be disabled. */ }
$('scheme-tab').onclick=()=>setView('scheme');
$('balance-tab').onclick=()=>setView('balance');
$('pause').onclick=()=>{paused=!paused;updateTransport();save();};
$('speed').onclick=()=>{speed=speeds[(speeds.indexOf(speed)+1)%speeds.length];updateTransport();save();};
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
window.addEventListener('pagehide',save);
let lastFrame=performance.now(),lastHUD=0,lastPaint=0;
document.addEventListener('visibilitychange',()=>{
  lastFrame=performance.now();
  if(document.hidden)save();
});
function frame(now){
  const elapsed=Math.max(0,Math.min((now-lastFrame)/1000,.25));lastFrame=now;
  if(!document.hidden){
    if(!paused)step(world,speed*elapsed);
    if(view==='scheme'&&now-lastPaint>=1000/32){scene.draw(world.remainder);lastPaint=now;}
    if(now-lastHUD>350){updateReadouts();lastHUD=now;}
    if(now-lastSave>10000){save();lastSave=now;}
  }
  requestAnimationFrame(frame);
}
renderAside();updateTransport();paintIcons();scene.fit();scene.draw(world.remainder);save();
requestAnimationFrame(frame);

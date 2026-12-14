import {displayNumber} from './display-number.mjs';
import {constructionQuote,formatUsdMillion} from './construction.mjs';
import {availableFunds} from './game-money.mjs';
import {GROUP_TYPES} from './engine.mjs';
import {offsites} from './catalog.mjs';
import {PROCESS_TYPES,PROCESS_FEED_CLASSES,BUILTIN_BUILD_CLASSES} from './process-catalog.mjs';
import {purchasePrice,salePrice} from './project-prices.mjs';
import {boundaryOptions} from './process-boundaries.mjs';
import {escapeText} from './inspector-notes.mjs';

import {sizingOptions,quoteProcessSize} from './game-sizing.mjs';
import {headerOptions} from './plant-headers.mjs';
import {capacityMarkup} from './capacity-units.mjs';
const sections={primary:'Первичная переработка',secondary:'Вторичная переработка',blending:'Смешение'};
const categories={process:'Установки',storage:'Парки',offsite:'ОЗХ',lines:'Линии'};
const money=displayNumber({maximumFractionDigits:0});
const serviceGroups=[...new Set(offsites.map(item=>item.group))];

function choices(id,label,options,selected){
  const values=options.map(([value,name])=>'<option value="'+escapeText(value)+'"'+(selected===value?' selected':'')+'>'+escapeText(name)+'</option>');
  return '<label class="build-filter">'+label+'<select id="'+id+'">'+values.join('')+'</select></label>';
}

function price(type,capacityTph){
  const estimate=constructionQuote(type,capacityTph);
  return estimate?formatUsdMillion(estimate.usdMillion,{unit:true}):'Без оценки';
}
function row(type,label,cost,tool,world,code='',buildCapacity){
  const cash=availableFunds(world);
  const size=Number.isFinite(cash)&&sizingOptions(type);
  const threshold=size?quoteProcessSize(type,size.minTph,world).cost:cost;
  const capacity=tool===type&&buildCapacity!=null?buildCapacity:GROUP_TYPES[type]?.nominalRate*3600;
  const rating=capacity>0?capacityMarkup(capacity):'';
  return '<button class="palette-item'+(tool===type?' active':'')+'" data-build="'+escapeText(type)+'" data-price="'+threshold+'"'+(cash<threshold?' disabled':'')+'>'+
    '<span>'+escapeText(label)+(code?'<small class="build-code">'+escapeText(code)+'</small>':'')+rating+'</span><small>'+price(type,capacity)+'</small></button>';
}

export function createBuildMenu(){
  let category='process',section='primary',feed='',service='operating',boundary='import',boundaryType='',headerType='header:hydrogen',search='';
  function selectCategory(next){
    category=next;search='';
  }
  function render(panel,world,tool,{setTool,setLine,connectSite,pipeNames,pipeKind,removeId,onRemove,buildCapacity,onSize}){
    const tabs=Object.entries(categories).map(([key,title])=>'<button data-category="'+key+'" class="'+(key===category?'active':'')+'" aria-pressed="'+(key===category)+'">'+title+'</button>').join('');
    let filters='',intro='',entries=[];
    const builtin=(where)=>Object.entries(BUILTIN_BUILD_CLASSES).filter(([type,c])=>c.section===where && GROUP_TYPES[type])
      .map(([type,c])=>({type,label:GROUP_TYPES[type].label,cost:GROUP_TYPES[type].cost,feed:c.feedClass}));
    if(category==='process'){
      filters=choices('build-section','Раздел',Object.entries(sections),section);
      entries=builtin(section);
      for(const [type,model] of Object.entries(PROCESS_TYPES)){
        if(model.section!==section)continue;
        entries.push({type,label:model.label,cost:GROUP_TYPES[type].cost,feed:model.feedClass,code:model.id});
      }
      if(section==='secondary'){
        const availableClasses=PROCESS_FEED_CLASSES.filter(name=>entries.some(item=>item.feed===name));
        filters+=choices('build-feed','Основное сырьё',[['','Все виды сырья'],...availableClasses.map(name=>[name,name])],feed);
        if(feed)entries=entries.filter(item=>item.feed===feed);
      }
    }else if(category==='storage'){
      entries=builtin('storage');
    }else if(category==='offsite'){
      filters=choices('build-offsite-scope','Раздел ОЗХ',[
        ['operating','Снабжение и отгрузка'],['boundaries','Внешние поставки и отгрузка'],
        ...serviceGroups.map(name=>['service:'+name,name])
      ],service);
      if(service==='operating')entries=builtin('offsite');
      else if(service==='boundaries'){
        filters+=choices('boundary-mode','Направление',[['import','Внешняя поставка'],['dispatch','Отгрузка или вывод']],boundary);
        const available=boundaryOptions[boundary];
        if(!available.some(o=>o.type===boundaryType))boundaryType=available[0]?.type || '';
        filters+=choices('boundary-material','Материал',available.map(o=>[o.type,o.label]),boundaryType);
        const current=available.find(o=>o.type===boundaryType);
        if(current){
          entries=[{type:current.type,label:current.infrastructure,cost:current.cost}];
          const unitPrice=boundary==='import'?purchasePrice(world.prices,current.material,current.unitPrice):salePrice(world.prices,current.material);
          const transaction=boundary==='dispatch' && !unitPrice?'Вывод без выручки':
            (boundary==='import'?'Цена поставки':'Цена реализации')+' · '+money.format(unitPrice)+' ₽/т';
          intro='<p class="quiet terminal-price">'+transaction+'</p>';
        }
      }else {
        entries=offsites.filter(o=>'service:'+o.group===service).map(o=>({type:'offsite:'+o.id,label:o.name,cost:0,code:o.id}));
        intro='<p class="quiet terminal-price">Обслуживаемые установки можно назначить в инспекторе размещённого объекта.</p>';
      }
    }
    const header=headerOptions.find(h=>h.type===headerType)??headerOptions[0];
    const headerPicker=category==='lines'&&header?'<section class="model-section"><h3>Сбор и распределение</h3>'+
      choices('header-material','Материал',headerOptions.map(h=>[h.type,h.label]),header.type)+row(header.type,GROUP_TYPES[header.type].label,header.cost,tool,world)+
      '<p class="quiet">Каждая подводящая и отводящая ветвь подключается своей линией.</p></section>':'';
    const sizing=sizingOptions(tool),quote=sizing?quoteProcessSize(tool,buildCapacity,world):null;
    const design=quote?'<div class="build-design"><span>'+escapeText(GROUP_TYPES[tool].label)+'</span><button id="build-capacity">Мощность · '+
      capacityMarkup(quote.capacityTph)+'</button><small>'+price(tool,quote.capacityTph)+'</small></div>':'';
    const lines='<div class="line-tools">'+Object.entries(pipeNames).map(([kind,label])=>'<button data-line="'+kind+'" class="'+(tool==='connect'&&pipeKind===kind?'active':'')+'">'+escapeText(label)+'</button>').join('')+'</div><p class="quiet">Выберите на карте аппарат-отправитель и аппарат-получатель.</p>';
    const searchable=category!=='lines' && !(category==='offsite' && service==='boundaries');
    panel.innerHTML=design+'<div class="build-global"><button id="connect-site">Соединить площадку</button></div><div class="build-categories">'+tabs+'</div>'+filters+
      (searchable?'<input id="build-search" class="build-search" type="search" aria-label="Поиск в текущем разделе" placeholder="Найти в этом разделе…" value="'+escapeText(search)+'">':'')+
      (category==='lines'?lines+headerPicker:intro+'<div id="build-items"></div>')+
      '<div class="group"><button id="demolish">Демонтировать объект</button>'+
      (tool==='delete'&&removeId?'<button id="remove-current">Демонтировать выбранный объект · '+escapeText(removeId)+'</button>':'')+'</div>';
    const configure=panel.querySelector('#build-capacity');
    if(configure)configure.onclick=onSize;
    if(category==='lines'){
      const picker=panel.querySelector('#header-material');
      picker.onchange=()=>{headerType=picker.value;setTool('select');};
      const headerButton=panel.querySelector('button[data-build]');
      if(headerButton)headerButton.onclick=()=>setTool(headerButton.dataset.build);
    }
    const items=panel.querySelector('#build-items');
    function list(){
      if(!items)return;
      const normalize=text=>text.toLocaleLowerCase('ru').replace(/ё/g,'е');
      const q=searchable?normalize(search.trim()):'';
      const found=entries.filter(o=>normalize([o.label,o.code,o.feed].filter(Boolean).join(' ')).includes(q));
      if(!found.length){items.innerHTML='<p class="quiet">В этом разделе подходящих объектов нет.</p>';return;}
      const linesFor=rows=>rows.map(o=>row(o.type,o.label,o.cost,tool,world,o.code,buildCapacity)).join('');
      if(category==='process' && section==='secondary' && !feed){
        const groups=PROCESS_FEED_CLASSES.map(name=>[name, found.filter(o=>o.feed===name)]).filter(([,rows])=>rows.length);
        items.innerHTML=groups.map(([name,rows])=>'<h4 class="build-feed-title">'+escapeText(name)+'</h4>'+linesFor(rows)).join('');
      }else items.innerHTML=linesFor(found);
    }
    list();
    if(items)items.onclick=event=>{const b=event.target.closest('button[data-build]');if(b && !b.disabled)setTool(b.dataset.build);};
    const query=panel.querySelector('#build-search');
    if(query)query.oninput=()=>{search=query.value;list();};
    function filter(id,change){const select=panel.querySelector('#'+id);if(select)select.onchange=()=>{change(select.value);search='';setTool('select');};}
    filter('build-section',value=>{section=value;feed='';});
    filter('build-feed',value=>{feed=value;});
    filter('build-offsite-scope',value=>{service=value;});
    filter('boundary-mode',value=>{boundary=value;boundaryType='';});
    filter('boundary-material',value=>{boundaryType=value;});
    for(const b of panel.querySelectorAll('[data-category]')) b.onclick=()=>{selectCategory(b.dataset.category);setTool('select');};
    for(const b of panel.querySelectorAll('[data-line]')) b.onclick=()=>setLine(b.dataset.line);
    panel.querySelector('#connect-site').onclick=connectSite;
    panel.querySelector('#demolish').onclick=()=>setTool('delete');
    const remove=panel.querySelector('#remove-current');
    if(remove)remove.onclick=()=>onRemove(removeId);
  }
  function selectProcess(type){
    if(type.startsWith('header:')){selectCategory('lines');headerType=type;return;}
    if(GROUP_TYPES[type]?.boundary){
      selectCategory('offsite');
      service='boundaries';boundary=GROUP_TYPES[type].boundaryMode;boundaryType=type;
      return;
    }
    const c=BUILTIN_BUILD_CLASSES[type] || PROCESS_TYPES[type];
    if(!c)return;
    selectCategory(c.section==='storage' || c.section==='offsite'?c.section:'process');
    if(category==='process'){section=c.section;feed=c.section==='secondary'?c.feedClass:'';}
    if(category==='offsite')service='operating';
  }
  return {render,selectCategory,selectProcess};
}

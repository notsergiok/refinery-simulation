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
import {plantCapacityMarkup} from './gas-capacity.mjs';
const sections={primary:'Первичная переработка',secondary:'Вторичная переработка',blending:'Смешение'};
const categories={process:'Установки',storage:'Парки',offsite:'ОЗХ',lines:'Линии'};
const money=displayNumber({maximumFractionDigits:0});
// The offsite sections index the existing equipment. The same process can
// also be found by feed, the same collector by material, and so on.
const areas={
  hydrogen:{
    label:'Водород',plants:['card:2.09','psa','card:6.07','card:5.10'],
    utilities:['hydrogenSupply','utility','offsites'],materials:['hydrogen','richGas'],
    services:['G05','G06','G07']
  },
  sulfur:{
    label:'Сера',plants:['card:2.12','card:2.10','card:2.10:amine','card:2.11'],
    utilities:['offsites'],materials:['sulfur','acidGas','sourGas'],
    extra:['sourWater','stripperAcidGas','leanAmine','richAmine','spentAmine'],
    services:['S01','S02','S03','S04','S05']
  }
};
const dedicatedServices=new Set(Object.values(areas).flatMap(area=>area.services));
const generalServices=offsites.filter(o=>!dedicatedServices.has(o.id));
const serviceGroups=[...new Set(generalServices.map(item=>item.group))];
const serviceEntry=o=>({type:'offsite:'+o.id,label:o.name,cost:0,code:o.id});

// Keep a single production entry for each technology. A service object
// such as S03 has no material balance and cannot stand in for a Claus unit.
const aliases={
  'card:2.09':'установка производства водорода водород h2 smr конверсия метана упв upv',
  'card:2.12':'установка производства серы сера элементарная сера серу упс ups sru клаус claus h2s сероводород',
  'card:2.10':'амин сероводород h2s кислый газ',
  'card:2.10:amine':'амин сероводород h2s кислый газ',
  'card:6.07':'водород h2 электролиз',
  'card:5.10':'водород h2 газификация',
  hydrogenSupply:'водород h2 закупка',
  utility:'водород h2 всг кца вода',
  psa:'водород h2 кца psa короткоцикловая адсорбция'
};
const byMedium={hydrogen:'водород h2',richGas:'водород всг',acidGas:'сероводород h2s',sourGas:'сероводород h2s',stripperAcidGas:'сероводород h2s'};
const normalize=s=>s.trim().toLowerCase().replace(/ё/g,'е').replace(/₂/g,'2');
const production=[
  ...Object.entries(BUILTIN_BUILD_CLASSES).filter(([type,c])=>(sections[c.section]||type==='psa')&&GROUP_TYPES[type])
    .map(([type,c])=>({type,label:GROUP_TYPES[type].label,cost:GROUP_TYPES[type].cost,feed:c.feedClass,section:c.section})),
  ...Object.entries(PROCESS_TYPES).map(([type,model])=>({type,label:model.label,cost:GROUP_TYPES[type].cost,
    feed:model.feedClass,section:model.section,code:model.id}))
];

export function offsiteCatalogue(scope){
  const area=areas[scope];
  if(!area)return [];
  const equipment=type=>({type,label:GROUP_TYPES[type].label,cost:GROUP_TYPES[type].cost});
  const forMedia=(mode,keys=area.materials)=>keys.map(key=>mode+':'+key).filter(type=>GROUP_TYPES[type]).map(equipment);
  const groups=[
    {title:scope==='hydrogen'?'Производство и выделение':'Производство и подготовка сырья',
      rows:area.plants.map(type=>production.find(item=>item.type===type))},
    {title:'Заводская сеть',rows:area.utilities.map(equipment)},
    {title:'Сбор и распределение',rows:forMedia('header')},
    {title:'Внешние поставки',rows:forMedia('import')},
    {title:'Отгрузка и отвод',rows:forMedia('dispatch')}
  ];
  if(area.extra)groups.push({title:'Кислые воды и амины · линии и терминалы',collapsed:true,
    rows:['header','import','dispatch'].flatMap(mode=>forMedia(mode,area.extra))});
  groups.push({title:'Обслуживание · без выпуска',collapsed:true,service:true,
    rows:offsites.filter(o=>area.services.includes(o.id)).map(serviceEntry)});
  return groups;
}

function matches(item,words){
  const text=normalize([item.label,item.code,item.feed,aliases[item.type],byMedium[item.type.split(':')[1]]].filter(Boolean).join(' '));
  return words.every(word=>{
    // Hydrogen sulfide and hydrocarbons are not hydrogen production.
    if(['водород','водорода','h2'].includes(word))return text.split(/[^a-zа-я0-9]+/).some(s=>s===word);
    return text.includes(word);
  });
}
export function findProduction(text){
  const q=normalize(text),words=q.split(/\s+/);
  if(!q)return [];
  const primary=/^(?:сера|серы|серу|упс|клаус|claus)/.test(q)?'card:2.12':'card:2.09';
  return production.filter(o=>matches(o,words)).sort((a,b)=>Number(b.type===primary)-Number(a.type===primary));
}

function choices(id,label,options,selected){
  const values=options.map(([value,name])=>'<option value="'+escapeText(value)+'"'+(selected===value?' selected':'')+'>'+escapeText(name)+'</option>');
  return '<label class="build-filter">'+label+'<select id="'+id+'">'+values.join('')+'</select></label>';
}

function price(type,capacityTph){
  const estimate=constructionQuote(type,capacityTph);
  return estimate?formatUsdMillion(estimate.usdMillion,{unit:true}):'Без оценки';
}
function nameplate(type,capacity){
  if(!(capacity>0))return '';
  const line=text=>'<span class="catalog-nameplate">'+text+'</span>';
  // The utility block's common rating is not its hydrogen production.
  if(type==='utility'){
    const rate=key=>GROUP_TYPES.utility.units.find(u=>u.key===key).nominalRate*3600;
    return line('КЦА · '+plantCapacityMarkup('psa',rate('psa')))+
      line('Подпитка H₂ · '+plantCapacityMarkup(type,rate('h2in')))+
      line('Вода · '+plantCapacityMarkup(type,rate('water')));
  }
  return line((type==='offsites'?'На поток · ':'')+plantCapacityMarkup(type,capacity));
}
function row(type,label,cost,tool,world,code='',buildCapacity){
  const cash=availableFunds(world);
  const size=Number.isFinite(cash)&&sizingOptions(type);
  const threshold=size?quoteProcessSize(type,size.minTph,world).cost:cost;
  const capacity=tool===type&&buildCapacity!=null?buildCapacity:GROUP_TYPES[type]?.nominalRate*3600;
  const rating=nameplate(type,capacity);
  return '<button class="palette-item'+(tool===type?' active':'')+'" data-build="'+escapeText(type)+'" data-price="'+threshold+'"'+(cash<threshold?' disabled':'')+'>'+
    '<span>'+escapeText(label)+(type.startsWith('offsite:')?'<span class="service-only">Обслуживание · без выпуска</span>':'')+(code?'<small class="build-code">'+escapeText(code)+'</small>':'')+rating+'</span><small>'+price(type,capacity)+'</small></button>';
}

export function createBuildMenu(){
  let category='process',section='primary',feed='',service='operating',boundary='import',boundaryType='',headerType='header:hydrogen',search='';
  function selectCategory(next){
    category=next;search='';
  }
  function render(panel,world,tool,{setTool,selectBuild,setLine,connectSite,pipeNames,pipeKind,removeId,onRemove,buildCapacity,onSize}){
    const tabs=Object.entries(categories).map(([key,title])=>'<button data-category="'+key+'" class="'+(key===category?'active':'')+'" aria-pressed="'+(key===category)+'">'+title+'</button>').join('');
    let filters='',intro='',entries=[],groups=[];
    const builtin=(where)=>Object.entries(BUILTIN_BUILD_CLASSES).filter(([type,c])=>c.section===where && GROUP_TYPES[type])
      .map(([type,c])=>({type,label:GROUP_TYPES[type].label,cost:GROUP_TYPES[type].cost,feed:c.feedClass}));
    if(category==='process'){
      filters=choices('build-section','Раздел',Object.entries(sections),section);
      entries=production.filter(o=>o.section===section);
      if(section==='secondary'){
        const availableClasses=PROCESS_FEED_CLASSES.filter(name=>entries.some(item=>item.feed===name));
        filters+=choices('build-feed','Основное сырьё',[['','Все виды сырья'],...availableClasses.map(name=>[name,name])],feed);
        if(feed)entries=entries.filter(item=>item.feed===feed);
      }
    }else if(category==='storage'){
      entries=builtin('storage');
    }else if(category==='offsite'){
      filters=choices('build-offsite-scope','Раздел ОЗХ',[
        ['operating','Снабжение и отгрузка'],
        ...Object.entries(areas).map(([key,area])=>[key,area.label]),
        ['boundaries','Внешние поставки и отгрузка'],
        ...serviceGroups.map(name=>['service:'+name,name==='Сера, выбросы и отходы'?'Выбросы и отходы':name])
      ],service);
      if(service==='operating')entries=builtin('offsite');
      else if(areas[service]){
        groups=offsiteCatalogue(service);
        entries=groups.flatMap(group=>group.rows);
      }else if(service==='boundaries'){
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
        entries=generalServices.filter(o=>'service:'+o.group===service).map(serviceEntry);
        intro='<p class="quiet terminal-price">Обслуживаемые установки можно назначить в инспекторе размещённого объекта.</p>';
      }
    }
    const header=headerOptions.find(h=>h.type===headerType)??headerOptions[0];
    const headerPicker=category==='lines'&&header?'<section class="model-section"><h3>Сбор и распределение</h3>'+
      choices('header-material','Материал',headerOptions.map(h=>[h.type,h.label]),header.type)+row(header.type,GROUP_TYPES[header.type].label,header.cost,tool,world)+
      '<p class="quiet">Каждая подводящая и отводящая ветвь подключается своей линией.</p></section>':'';
    const sizing=sizingOptions(tool),quote=sizing?quoteProcessSize(tool,buildCapacity,world):null;
    const design=quote?'<div class="build-design"><span>'+escapeText(GROUP_TYPES[tool].label)+'</span><button id="build-capacity">Мощность · '+
      plantCapacityMarkup(tool,quote.capacityTph)+'</button><small>'+price(tool,quote.capacityTph)+'</small></div>':'';
    const lines='<div class="line-tools">'+Object.entries(pipeNames).map(([kind,label])=>'<button data-line="'+kind+'" class="'+(tool==='connect'&&pipeKind===kind?'active':'')+'">'+escapeText(label)+'</button>').join('')+'</div><p class="quiet">Выберите на карте аппарат-отправитель и аппарат-получатель.</p>';
    const searchable=category!=='lines' && !(category==='offsite' && service==='boundaries');
    const allProcesses=searchable&&(category==='process'||category==='offsite');
    const searchLabel=allProcesses?'Поиск по всем установкам и текущему разделу':'Поиск в текущем разделе';
    panel.innerHTML=design+'<div class="build-global"><button id="connect-site">Соединить площадку</button></div><div class="build-categories">'+tabs+'</div>'+filters+
      (searchable?'<input id="build-search" class="build-search" type="search" aria-label="'+searchLabel+'" placeholder="'+(allProcesses?'Название или код объекта…':'Найти в этом разделе…')+'" value="'+escapeText(search)+'">':'')+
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
      const q=searchable?normalize(search):'';
      const linesFor=rows=>rows.map(o=>row(o.type,o.label,o.cost,tool,world,o.code,buildCapacity)).join('');
      const found=q?entries.filter(o=>matches(o,q.split(/\s+/))):entries;
      const group=(name,rows)=>rows.length?'<h4 class="build-feed-title">'+escapeText(name)+'</h4>'+linesFor(rows):'';
      if(q&&allProcesses){
        const results=findProduction(q);
        items.innerHTML=(group('Установки · все разделы',results)+
          (category==='offsite'?group('ОЗХ · текущий раздел',found.filter(o=>!results.some(p=>p.type===o.type))):''))||'<p class="quiet">Подходящих объектов нет.</p>';
        return;
      }
      if(!found.length){items.innerHTML='<p class="quiet">В этом разделе подходящих объектов нет.</p>';return;}
      if(groups.length){
        items.innerHTML=groups.map(({title,rows,collapsed})=>collapsed?
          '<details class="recipe"><summary>'+escapeText(title)+'</summary>'+linesFor(rows)+'</details>':group(title,rows)).join('');
      }else if(category==='process' && section==='secondary' && !feed){
        items.innerHTML=PROCESS_FEED_CLASSES.map(name=>group(name,found.filter(o=>o.feed===name))).join('');
      }else items.innerHTML=linesFor(found);
    }
    list();
    if(items)items.onclick=event=>{
      const b=event.target.closest('button[data-build]');
      if(b&&!b.disabled)selectBuild(b.dataset.build);
    };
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
    const area=Object.keys(areas).find(key=>areas[key].plants.includes(type));
    if(area){selectCategory('offsite');service=area;return;}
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
  return {render,selectCategory,selectProcess,clearSearch(){search='';}};
}

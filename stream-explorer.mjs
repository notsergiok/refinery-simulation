import {feedRegister} from './feed-register.mjs';
import {MATERIALS,COLORS,MATERIAL_PHASES} from './scenario-data.mjs';
import {receivedMaterial,feedServiceReason} from './feed-services.mjs';
import {escapeText as esc} from './inspector-notes.mjs';
import {planProcessRoutes} from './process-routing.mjs';
import {formatDaily} from './capacity-units.mjs';

const phase={gas:'Газ',heavy:'Тяжёлый продукт',liquid:'Жидкость',solid:'Твёрдый продукт'};
const mark=m=>'<i class="stream-mark" style="background:'+COLORS[m]+'"></i>';
const normalize=s=>s.toLowerCase().replace(/ё/g,'е').replace(/₂/g,'2');
const searchIndex=feedRegister.map(row=>normalize([row.label,row.key,phase[MATERIAL_PHASES[row.material]],
  ...[...row.consumers,...row.producers].map(x=>[x.label,x.type,MATERIALS[x.accepted]].join(' '))].join(' ')));

export function siteStreams(world){
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  const records=feedRegister.map(()=>({used:false,lines:[],possible:[]}));
  for(const n of world.nodes){
    for(const m of [...n.inputs,...n.outputs])records[m].used=true;
  }
  for(const edge of world.edges){
    if(edge.schematic)continue;
    const from=nodes.get(edge.from),to=nodes.get(edge.to);
    for(const m of edge.materials??[]){
      const input=receivedMaterial(edge,m);
      records[m].lines.push({edge,from,to,input,reason:feedServiceReason(to,m,input)});
    }
  }
  const plan=planProcessRoutes(world);
  for(const r of plan.routes)records[r.material].possible.push(r);
  return {records,groups};
}
export function openStreams(dialog,world,{material,openDialog,onConnect,onBuild,onInspect}){
  const {records,groups}=siteStreams(world);
  dialog.innerHTML='<div class="eng-head"><div><small>Сырьё и продукты · '+feedRegister.length+' потоков</small>'+
    '<h2 id="streams-title">Совместимость потоков</h2></div><form method="dialog"><button value="cancel" class="eng-icon" aria-label="Закрыть">×</button></form></div>'+
    '<div class="stream-grid"><section class="stream-index">'+
    '<input type="search" id="stream-search" placeholder="Поток, установка или код" aria-label="Найти поток или установку">'+
    '<select id="stream-filter" aria-label="Охват справочника"><option value="all">Все потоки</option>'+
    '<option value="active">На схеме</option><option value="substitute">С альтернативным приёмом</option>'+
    '<option value="possible">Есть проект подключения</option></select>'+
    '<div id="stream-list" aria-label="Потоки"></div></section>'+
    '<article id="stream-detail" aria-label="Источники и назначение"></article></div>';
  const find=sel=>dialog.querySelector(sel);
  const search=find('#stream-search'),scope=find('#stream-filter'),list=find('#stream-list'),detail=find('#stream-detail');
  const cancel=find('.eng-icon');
  let after,selected=material??null;
  const leave=fn=>{after=fn;cancel.click();};
  const ref=(node)=>esc([groups.get(node.groupId)?.label,node.label,node.id].filter(Boolean).join(' · '));
  function units(entries,consumer){
    if(!entries.length)return '<p class="eng-empty">'+(consumer?'Приём на технологические установки не предусмотрен.':'В каталоге нет технологического производителя.')+'</p>';
    return entries.map(x=>{
      const installed=world.groups.filter(g=>g.type===x.type);
      const status=consumer?(x.alternative?'Допустимая замена':'По рецептуре'):'Источник';
      const actions=installed.length?installed.map(g=>'<button data-inspect="'+esc(g.id)+'">'+esc(g.id)+' →</button>').join(''):
        '<button data-design="'+esc(x.type)+'">В каталог →</button>';
      return '<div class="stream-unit"><div><small class="'+(x.alternative?'is-sub':'')+'">'+status+
        (x.type.startsWith('card:')?' · '+esc(x.type.slice(5)):'')+'</small><b>'+esc(x.label)+'</b>'+
        (x.alternative?'<p>Приём как «'+esc(MATERIALS[x.accepted])+'»</p>':'')+
        (x.reason?'<p>'+esc(x.reason)+'</p>':'')+'</div><div class="stream-unit-actions">'+actions+'</div></div>';
    }).join('');
  }
  function show(m){
    list.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
    selected=m;
    const button=list.querySelector('[data-material="'+m+'"]');
    detail.scrollTop=0;
    if(!button){detail.innerHTML='<p class="eng-empty">Измените запрос или фильтр.</p>';return;}
    button.setAttribute('aria-pressed','true');
    if(button.offsetTop<list.scrollTop||button.offsetTop+button.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=button.offsetTop;
    const row=feedRegister[m],{lines,possible}=records[m];
    const external=lines.filter(x=>!x.edge.groupId);
    const inner=lines.filter(x=>x.edge.groupId);
    const line=({edge,from,to,input,reason})=>'<button data-inspect="'+esc(edge.id)+'" class="stream-line"><span>'+ref(from)+' → '+ref(to)+
      (input!==m?'<em>Назначение · '+esc(MATERIALS[input])+'</em>':'')+
      (reason?'<small>'+esc(reason)+'</small>':'')+'</span><b>'+esc(edge.id)+' →</b></button>';
    const boundary=[[row.importType,'Внешняя поставка'],[row.dispatchType,'Отгрузка или отвод']].map(([type,label])=>{
      if(!type)return '';
      const existing=world.groups.filter(g=>g.type===type);
      return existing.length?existing.map(g=>'<button data-inspect="'+esc(g.id)+'">'+label+' · '+esc(g.id)+' →</button>').join(''):
        '<button data-design="'+esc(type)+'">+ '+label+'</button>';
    }).join('');
    const proposed=possible.map((r,i)=>'<div class="stream-candidate"><span>'+ref(r.from)+' → '+ref(r.to)+
      '<small>Расчётная подача · '+formatDaily(r.rate*3600)+'</small></span><button data-check="'+i+'">Проверить линию</button></div>').join('');
    detail.innerHTML='<div class="stream-title"><small>'+esc(phase[MATERIAL_PHASES[m]]??row.phase)+' · '+esc(row.key)+'</small>'+
      '<h3>'+mark(m)+esc(row.label)+'</h3></div>'+
      (row.note?'<p>'+esc(row.note)+'</p>':'')+
      (proposed?'<h4>Проекты новых линий</h4>'+proposed:'')+
      '<details class="stream-actual" '+(lines.length&&lines.length<=2?'open':'')+'><summary>Линии на схеме · '+lines.length+'</summary>'+
      (lines.length?[...external,...inner].map(line).join(''):'<p>Физических линий пока нет.</p>')+'</details>'+
      '<h4>Куда направить · '+row.consumers.length+'</h4><p>Совместимость указана по назначению входа. Проверьте доступную подачу, состав смеси и остальные компоненты в мастере обвязки.</p>'+
      units(row.consumers,true)+'<h4>Где образуется · '+row.producers.length+'</h4>'+units(row.producers,false)+
      (boundary?'<h4>Граница НПЗ</h4><div class="stream-boundary">'+boundary+'</div>':'');
  }
  function filter(){
    const query=normalize(search.value.trim());
    const rows=feedRegister.filter(row=>{
      const m=row.material;
      return searchIndex[m].includes(query)&&(scope.value==='all'||scope.value==='active'&&records[m].used||
        scope.value==='substitute'&&row.consumers.some(x=>x.alternative)||scope.value==='possible'&&records[m].possible.length);
    }).sort((a,b)=>Number(!normalize(a.label).includes(query))-Number(!normalize(b.label).includes(query))||
      Number(records[b.material].used)-Number(records[a.material].used)||a.label.localeCompare(b.label,'ru'));
    list.innerHTML=rows.map(row=>'<button data-material="'+row.material+'" aria-pressed="false">'+mark(row.material)+'<span>'+esc(row.label)+'</span>'+
      (records[row.material].lines.length?'<small title="Линий на схеме">'+records[row.material].lines.length+'</small>':'')+'</button>').join('')||'<p class="eng-empty">Нет совпадений</p>';
    show(rows.find(x=>x.material===selected)?.material??rows[0]?.material);
  }
  list.onclick=e=>{const button=e.target.closest('button');if(button)show(Number(button.dataset.material));};
  detail.onclick=e=>{
    const button=e.target.closest('button');
    if(!button)return;
    const {inspect,design,check}=button.dataset;
    if(inspect)leave(()=>onInspect(inspect));
    if(design)leave(()=>onBuild(design));
    if(check!=null){
      const line=records[selected].possible[Number(check)];
      leave(()=>onConnect(line));
    }
  };
  search.oninput=()=>{selected=null;filter();};
  scope.onchange=filter;
  dialog.addEventListener('close',()=>{dialog.replaceChildren();after?.();},{once:true});
  openDialog(dialog);filter();
}

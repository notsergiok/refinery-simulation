import {annualSankey,traceChain,families,gradeName,materialFamily} from './sankey.mjs';
import {sankeyLayout} from './sankey-layout.mjs';
import {MATERIALS} from './scenario-data.mjs';
import {escapeText as esc} from './inspector-notes.mjs';

const exact=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:4});
const tenth=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1});
const pct=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
const tonnes=x=>Math.abs(x)<.00005&&x!==0?(x<0?'−':'')+'&lt;0,0001 т':exact.format(x)+' т';
const sign=x=>x>0?'+':'';
const compact=x=>x>0&&x<50?'&lt;0,1':tenth.format(x/1000);
const short=s=>s.length>19?s.slice(0,18).trimEnd()+'…':s;
const familyColor=m=>families[materialFamily(m)].color;
const color=n=>n.material==null?'#6dceff':familyColor(n.material);
const pos=n=>Number(n.toFixed(2));
const tone=(c,text)=>'<i class="sk-dot" style="--tone:'+c+'"></i>'+esc(text);
const field=(k,v)=>'<div><dt>'+esc(k)+'</dt><dd>'+v+'</dd></div>';
const endpoint=n=>n.material==null?n.label:n.label+' · '+gradeName(n.material);
function role(n){
  if(n.allocated)return 'Распределено';
  if(n.gate)return n.sold?'Отгрузка':'Израсходовано';
  if(n.level===0)return 'Приём';
  if(n.level===6||n.level===8)return n.offsite?'Отвод':'Отгрузка';
  return n.incoming+n.received?'Поступило':'Выпуск';
}
const fullNode=n=>endpoint(n)+' · '+n.group;
const lineName=(l,nodes)=>nodes.get(l.source).short+' → '+nodes.get(l.target).short;
const lineAmount=l=>Math.max(l.sent,l.delivered);
const lineInfo=(l,nodes)=>MATERIALS[l.material]+' · '+lineName(l,nodes)+' · '+exact.format(l.delivered)+' т';
const signed=x=>sign(x)+tonnes(x);

function metrics(t){
  const amount=x=>Math.abs(x)>=1e4?tenth.format(x/1000)+'<small> тыс. т</small>':exact.format(x)+'<small> т</small>';
  const data=[
    ['Поступило',amount(t.received),'#ffb96d'],
    ['Отгружено',amount(t.sold),'#58e9c8'],
    ['Отвод и удаление',amount(t.offsite+t.removed),'#c1aaff'],
    ['Изменение при переработке',Math.abs(t.conversion)<.00005?'0<small> т</small>':sign(t.conversion)+amount(t.conversion),'#8bb6fc'],
    ['Изменение запасов',Math.abs(t.change)<.00005?'0<small> т</small>':sign(t.change)+amount(t.change),'#64dfff']
  ];
  return data.map(([label,value,c])=>'<div style="--tone:'+c+'"><dt>'+label+'</dt><dd>'+value+'</dd></div>').join('');
}

function paths(l,k){
  const color=families[l.family].color;
  const marker=(p)=>{
    const large=p.size>9;
    if(!large&&!l.reverse)return '';
    const path=l.reverse?'M-4,-4L0,0L-4,4M2,-4L6,0L2,4':'M-2.5,-4L2,0L-2.5,4';
    return '<g transform="translate('+pos(p.x)+' '+pos(p.y)+') rotate('+pos(p.angle)+')">'+
      (l.reverse?'<circle r="8" fill="#101c2d" stroke="'+color+'" stroke-width=".8"/>':'')+
      '<path d="'+path+'" fill="none" stroke="'+(l.reverse?color:'#f7fcff')+'" stroke-width="1.65" opacity="'+(l.reverse?1:.73)+'" stroke-linecap="round"/></g>';
  };
  return '<g class="sk-ribbon" data-sk-line="'+k+'" style="--tone:'+color+'">'+
    '<path class="sk-band" d="'+l.path+'" fill="'+color+'"/>'+
    '<path class="sk-wire" d="'+l.center+'" fill="none" stroke="'+color+'"/>'+
    l.arrows.map(marker).join('')+'</g>';
}

function chart(layout){
  const nodes=new Map(layout.nodes.map(n=>[n.id,n]));
  const order=layout.links.map((l,k)=>[l,k]).sort(([a],[b])=>lineAmount(b)-lineAmount(a));
  let body=layout.stages.map(s=>'<g transform="translate('+pos(s.x)+' 0)">'+
      '<line y1="31" y2="'+(layout.height-5)+'" stroke="#203248" stroke-dasharray="2 5"/>'+
      '<text class="sk-stage" y="19" text-anchor="middle">'+esc(s.title.toUpperCase())+'</text></g>').join('');
  body+=order.map(([l,k])=>paths(l,k)).join('');
  body+=order.map(([l,k])=>'<path class="sk-target" d="'+l.center+'" data-sk-hit="'+k+'" fill="none" stroke="transparent" stroke-width="10" aria-label="'+esc(lineInfo(l,nodes))+'"/>').join('');
  for(const [i,n] of layout.nodes.entries()){
    const c=color(n),label=short(n.short),mass=compact(n.tonnes);
    body+='<g class="sk-node" data-sk-node="'+i+'" style="--tone:'+c+
      '" tabindex="0" role="button" aria-label="'+esc(fullNode(n)+' · '+role(n)+' '+exact.format(n.tonnes)+' т')+'">'+
      '<path class="sk-plaque" d="'+n.path+'"/>'+
      '<path class="sk-bar" d="M'+n.leftX+','+n.leftTop+'V'+n.leftBottom+'M'+n.rightX+','+n.rightTop+'V'+n.rightBottom+'" stroke="'+c+'"/>'+
      '<text class="sk-unit" x="'+pos(n.x)+'" y="'+pos(n.y-3)+'" font-size="'+(label.length>16?11.5:12.5)+'" text-anchor="middle">'+esc(label)+'</text>'+
      '<text class="sk-value" x="'+pos(n.x)+'" y="'+pos(n.y+11)+'" text-anchor="middle" fill="'+c+'">'+mass+'</text></g>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" class="sk-svg" role="group" aria-label="Годовое распределение потоков в тысячах тонн" viewBox="0 0 '+
    layout.width+' '+layout.height+'">'+body+'</svg>';
}

function routeTable(graph,nodes){
  return '<table aria-label="Годовые показания на обоих концах линий"><thead><tr><th>Линия</th><th>Материал</th><th>Откуда</th><th>Куда</th><th>Подано, т</th><th>Принято, т</th><th>Δ в линии, т</th></tr></thead><tbody>'+
    graph.links.map((l,k)=>'<tr data-sk-row="'+k+'"><td><button type="button" data-sk-select="'+k+'">'+esc(l.allocation??l.edgeId)+'</button></td>'+
      '<td>'+tone(familyColor(l.material),MATERIALS[l.material])+'</td><td>'+esc(fullNode(nodes.get(l.source)))+'</td><td>'+esc(fullNode(nodes.get(l.target)))+'</td>'+
      '<td>'+exact.format(l.sent)+'</td><td>'+exact.format(l.delivered)+'</td><td>'+exact.format(l.sent-l.delivered)+'</td></tr>').join('')+'</tbody></table>';
}
function routeDetail(l,nodes){
  const from=nodes.get(l.source),to=nodes.get(l.target);
  const link=(n,tag,part)=>'<button class="sk-end" data-sk-owner="'+esc(n.id)+'"><b>'+esc(endpoint(n))+'</b><small>'+
    esc(l.allocation?n.group+' · '+part:n.group+' · '+tag+' · '+part)+'</small></button>';
  return '<small>'+esc(l.allocation??'Линия '+l.edgeId)+'</small><h3>'+tone(familyColor(l.material),MATERIALS[l.material])+'</h3>'+
    link(from,l.from,l.fromLabel)+'<div class="sk-arrow">↓</div>'+link(to,l.to,l.toLabel)+
    (l.material!==l.accepted?'<p>Приём в составе потока «'+esc(MATERIALS[l.accepted])+'».</p>':'')+
    (l.allocation?'<dl>'+field('Передано',tonnes(l.delivered))+'</dl>'+
      '<p>Расчётное распределение на границе НПЗ. Отдельного трубопровода и запаса в пути нет.</p>':
    '<dl>'+field('Подано',tonnes(l.sent))+field('Принято',tonnes(l.delivered))+
    field('Δ запаса в трубе',signed(l.sent-l.delivered))+'</dl>'+
    '<p>Толщина ленты у каждого конца соответствует годовому показанию на этом конце трубы. Разность остаётся в запасах линии.</p>');
}
function nodeDetail(n,graph,nodes){
  const lines=(side,title)=>{
    const routes=graph.links.map((l,k)=>[l,k]).filter(([l])=>l[side]===n.id).sort(([a],[b])=>lineAmount(b)-lineAmount(a));
    if(!routes.length)return '';
    const inlet=side==='target';
    return '<h4>'+title+'</h4>'+routes.map(([l,k])=>{
      const peer=nodes.get(inlet?l.source:l.target);
      return '<button class="sk-end" data-sk-select="'+k+'"><b>'+tone(familyColor(l.material),gradeName(l.material))+
        ' · '+tonnes(inlet?l.delivered:l.sent)+'</b><small>'+esc((l.allocation??l.edgeId)+' · '+peer.short+' · '+peer.group)+'</small></button>';
    }).join('');
  };
  return '<small>'+esc(n.group)+'</small><h3>'+esc(endpoint(n))+'</h3><dl>'+
    (n.received?field('Внешняя поставка',tonnes(n.received)):'')+
    (n.incoming?field('По входным линиям',tonnes(n.incoming)):'')+
    (n.outgoing?field(n.allocated?'Передано внутри НПЗ':'По выходным линиям',tonnes(n.outgoing)):'')+
    (n.consumed?field('Израсходовано',tonnes(n.consumed)):'')+
    (n.produced?field('Выпущено',tonnes(n.produced)):'')+
    (n.sold?field('Реализовано',tonnes(n.sold)):'')+
    (n.offsite?field('Отвод',tonnes(n.offsite)):'')+
    (n.gate?'':field('Запас на начало',tonnes(n.opening))+field('Запас на конец',tonnes(n.closing)))+'</dl>'+
    (n.allocated?'<p>Внутренняя передача исключена из отгрузки. В продажах учтён только остаток после распределения.</p>':'')+
    (n.gate&&!graph.all?'<p>Видны только нефтяные потоки. Для сверки полного состава выберите «Все среды».</p>':'')+
    (n.tanks.length?'<h4>Хранение на конец года</h4>'+n.tanks.map(t=>'<p>'+esc(t.id+' · '+t.label)+
      '<br><strong>'+tonnes(t.closing)+'</strong> из '+tonnes(t.capacityT)+(t.capacityT?' · '+pct.format(100*t.closing/t.capacityT)+' %':'')+'</p>').join(''):'')+
    (n.boundary.length?'<h4>На границе НПЗ</h4>':'')+n.boundary.map(s=>'<p>'+esc(s.nodeLabel)+' · '+tonnes(s.tonnes)+'</p>').join('')+
    lines('target','Входящие линии')+lines('source','Исходящие линии');
}
function balanceDetail(t,all){
  return '<small>360 суток</small><h3>Сверка потоков</h3><dl>'+
    field('Запас на начало',tonnes(t.opening))+field('Поступление',tonnes(t.received))+
    field('Образовано − израсходовано',signed(t.produced-t.consumed))+
    field('Изменение сорта',signed(t.reclassifiedIn-t.reclassifiedOut))+
    field('Отгрузка',tonnes(t.sold))+field('Отвод и удаление',tonnes(t.offsite+t.removed))+
    field('Запас на конец',tonnes(t.closing))+field('Невязка',Math.abs(t.residual)<.00005?'&lt; 0,00005 т':tonnes(t.residual))+'</dl>'+
    (all?'':'<p>Граница включает нефтяные и синтетические углеводородные потоки, газовые смеси и кокс. У каждой смеси учитывается полная масса. Водород, вода, кислый газ, кислородсодержащие добавки и прочие среды доступны в режиме «Все среды».</p>')+
    '<p>Поступления и изменение массы выбранных потоков при переработке покрывают отгрузку, отвод и прирост запасов. Итоги включают оборудование и трубопроводы.</p>'+
    '<p>Установки и источники показывают суммарное поступление. Терминал распределяет поток между продажей, отводом и внутренними нуждами. В итоговую отгрузку входят только продажи, включая продукцию товарных пулов.</p>'+
    '<p>Цветная кромка блока охватывает все ленты с этой стороны. При возврате часть лент на одной стороне может двигаться навстречу остальным.</p>'+
    '<p>Стрелки указывают направление передачи. Двойные стрелки показывают обратное направление между колонками. Тонкие линии увеличены до одного пикселя. Промежуточные переделы нельзя суммировать с приёмом и отгрузкой.</p>';
}

export function renderSankey(host,world,forecast){
  const datasets=new Map();
  const current=all=>{
    if(!datasets.has(all))datasets.set(all,annualSankey(world,forecast,all));
    return datasets.get(all);
  };
  let graph=current(false),layout,nodes,all=false,table=false,zoom=1,pick=null,hover=null;
  let grade=null,family=null,anchored=false,observer,frame,trace=null;
  host.innerHTML='<div class="sk-root">'+
    '<header class="sk-header"><div><h2>Диаграмма Санки</h2><span>360 суток · '+(forecast.forecastApproximation?'оценка режима':'годовой расчёт')+'</span></div>'+
    '<div class="sk-switch"><button data-sk-all="0">Нефть и продукты</button><button data-sk-all="1">Все среды</button></div>'+
    '<select aria-label="Выделить поток" data-sk-grade></select>'+
    '<button data-sk-table>Линии</button></header>'+
    '<div class="sk-measures"><dl></dl><button data-sk-check title="Как сходится баланс">Сверка</button></div>'+
    '<div class="sk-sheet"><div class="sk-tools"><strong>тыс. т / год</strong>'+
    '<span data-sk-help>Выберите узел или ленту для детализации</span>'+
    '<button data-sk-clear hidden>Сбросить цепочку ×</button>'+
    '<div class="sk-zoom"><button aria-label="Уменьшить" data-sk-zoom="-1">−</button><output></output>'+
    '<button aria-label="Увеличить" data-sk-zoom="1">+</button><button aria-label="Уместить диаграмму" data-sk-zoom="0">Вписать</button></div></div>'+
    '<div class="sk-scroll" tabindex="0"></div><div class="sk-list" hidden></div>'+
    '<div class="sk-legend" aria-label="Группы потоков"></div>'+
    '<aside class="sk-card" hidden aria-label="Детали распределения"><button aria-label="Закрыть детали" data-sk-close>×</button><div></div></aside>'+
    '<div class="sk-tip" hidden></div></div></div>';
  const root=host.firstElementChild,$=s=>root.querySelector(s);
  const sheet=$('.sk-sheet'),scroll=$('.sk-scroll'),list=$('.sk-list'),tip=$('.sk-tip'),card=$('.sk-card'),
    selector=$('[data-sk-grade]'),summary=$('.sk-measures dl'),legend=$('.sk-legend'),check=$('[data-sk-check]');
  function hide(){
    card.hidden=true;tip.hidden=true;pick=hover=trace=null;
  }
  function reset(){
    hide();grade=family=null;selector.value='';
    illuminate();
  }
  function read(el){
    const target=el?.closest('[data-sk-node],[data-sk-hit],[data-sk-line]');
    if(!target)return null;
    const d=target.dataset;
    return d.skNode!=null?{node:layout.nodes[Number(d.skNode)]}:{link:layout.links[Number(d.skHit??d.skLine)]};
  }
  function match(l){
    return grade!=null?l.material===grade:family?l.family===family:true;
  }
  function illuminate(){
    const active=pick??hover,focused=!!active||grade!=null||!!family;
    $('[data-sk-clear]').hidden=!trace;
    $('[data-sk-help]').hidden=!!trace;
    const show=new Set(active?.node?[active.node.id]:[]);
    scroll.querySelectorAll('[data-sk-line]').forEach(el=>{
      const l=layout.links[Number(el.dataset.skLine)];
      const on=trace?trace.has(l.id):active?.link?l.id===active.link.id:active?.node?
        l.source===active.node.id||l.target===active.node.id:match(l);
      if(on){show.add(l.source);show.add(l.target);}
      el.classList.toggle('sk-dim',!on);
      el.classList.toggle('sk-active',focused&&on);
    });
    scroll.querySelectorAll('[data-sk-node]').forEach(el=>{
      const n=layout.nodes[Number(el.dataset.skNode)];
      const own=!active&&n.material!=null&&match({material:n.material,family:materialFamily(n.material)});
      el.classList.toggle('sk-dim',focused&&!show.has(n.id)&&!own);
      el.classList.toggle('sk-active',n.id===active?.node?.id);
    });
    legend.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.skFamily===family)));
    for(const row of list.querySelectorAll('tbody tr'))row.hidden=!match(graph.links[Number(row.dataset.skRow)]);
  }
  function view(){
    const svg=scroll.querySelector('svg');if(!svg)return;
    const width=scroll.clientWidth,height=scroll.clientHeight;
    const fit=Math.min(width/layout.width,height/layout.height);
    // Keep labels readable on a phone. The explicit Fit command always
    // permits viewing the entire network, also on narrow displays.
    const factor=(anchored?fit:Math.max(.8,fit))*zoom;
    svg.style.width=layout.width*factor+'px';svg.style.height=layout.height*factor+'px';
    $('.sk-zoom output').textContent=Math.round(factor*100)+'%';
    $('[data-sk-zoom="-1"]').disabled=zoom<=.4;
    $('[data-sk-zoom="1"]').disabled=zoom>=4;
  }
  function draw(){
    if(table||!graph.nodes.length||!scroll.clientWidth||!scroll.clientHeight)return;
    layout=sankeyLayout(graph,{width:scroll.clientWidth,height:scroll.clientHeight});
    const scale=Math.max(.8,Math.min(1,scroll.clientWidth/layout.width,scroll.clientHeight/layout.height));
    if(scale<1)layout=sankeyLayout(graph,{width:scroll.clientWidth/scale,height:scroll.clientHeight/scale});
    scroll.innerHTML=chart(layout);
    const widths=Array.from(scroll.querySelectorAll('.sk-unit'),el=>[el,el.getComputedTextLength()]);
    for(const [el,w] of widths){
      const n=layout.nodes[Number(el.parentElement.dataset.skNode)];
      const usable=n.rightX-n.leftX-18;
      if(w>usable)el.setAttribute('font-size',Number(el.getAttribute('font-size'))*usable/w);
    }
    tip.hidden=true;hover=null;
    view();illuminate();
  }
  function resize(){cancelAnimationFrame(frame);frame=requestAnimationFrame(draw);}
  function refresh(){
    hide();zoom=1;anchored=false;
    nodes=new Map(graph.nodes.map(n=>[n.id,n]));
    for(const b of root.querySelectorAll('[data-sk-all]'))b.setAttribute('aria-pressed',String(!!Number(b.dataset.skAll)===all));
    selector.innerHTML='<option value="">Все потоки</option>'+graph.grades.slice().sort((a,b)=>MATERIALS[a].localeCompare(MATERIALS[b],'ru'))
      .map(m=>'<option value="'+m+'">'+esc(MATERIALS[m])+'</option>').join('');
    selector.disabled=!graph.grades.length;
    selector.value=grade==null?'':String(grade);
    summary.innerHTML=metrics(graph.totals);
    const ok=Math.abs(graph.totals.residual)<=.001;
    check.dataset.state=ok?'closed':'open';
    check.textContent=ok?'✓ Сверка':'! Невязка';
    const used=new Set(graph.grades.map(materialFamily));
    legend.innerHTML=Object.entries(families).filter(([key])=>used.has(key)).map(([key,f])=>
      '<button data-sk-family="'+key+'">'+tone(f.color,f.label)+'</button>').join('');
    list.innerHTML=routeTable(graph,nodes);
    scroll.replaceChildren();
    if(!graph.nodes.length)scroll.innerHTML='<p class="sk-empty">За этот год передача выбранных потоков не зарегистрирована.</p>';
    scroll.scrollTop=scroll.scrollLeft=list.scrollTop=list.scrollLeft=0;
    $('[data-sk-table]').disabled=!graph.links.length;
    toggle(table&&!!graph.links.length);
  }
  function toggle(show){
    hide();table=show;
    $('[data-sk-table]').textContent=show?'Диаграмма':'Линии · '+graph.links.length;
    $('.sk-tools').hidden=scroll.hidden=show;list.hidden=!show;
    $('.sk-zoom').hidden=!graph.nodes.length;
    draw();illuminate();
  }
  function open(record){
    hide();
    pick=record;
    const content=record?.node?nodeDetail(record.node,graph,nodes):record?.link?routeDetail(record.link,nodes):balanceDetail(graph.totals,all);
    card.querySelector('div').innerHTML=(record&&!table?
      '<button class="sk-trace" data-sk-trace>Выделить всю цепочку</button>':'')+content;
    card.hidden=false;
    card.classList.toggle('sk-card-left',!!(record&&!table&&(record.node?
      layout.nodes.find(n=>n.id===record.node.id)?.x>layout.width*.55:
      layout.links.find(l=>l.id===record.link.id)?.arrows[0].x>layout.width*.55)));
    card.scrollTop=0;
    illuminate();
  }
  selector.onchange=()=>{hide();family=null;grade=selector.value===''?null:Number(selector.value);illuminate();};
  root.onclick=e=>{
    const b=e.target.closest('button');
    if(b){
      const d=b.dataset;
      if(d.skAll!=null&&all!==!!Number(d.skAll)){
        all=!!Number(d.skAll);grade=family=null;graph=current(all);refresh();
      }else if(d.skFamily!=null){
        const chosen=family===d.skFamily;reset();family=chosen?null:d.skFamily;illuminate();
      }else if(d.skTable!=null)toggle(!table);
      else if(d.skZoom!=null){
        const direction=Number(d.skZoom),cx=(scroll.scrollLeft+scroll.clientWidth/2)/scroll.scrollWidth,
          cy=(scroll.scrollTop+scroll.clientHeight/2)/scroll.scrollHeight;
        if(!direction){anchored=true;zoom=1;}
        else zoom=Math.max(.4,Math.min(4,zoom*1.23**direction));
        view();
        scroll.scrollLeft=cx*scroll.scrollWidth-scroll.clientWidth/2;
        scroll.scrollTop=cy*scroll.scrollHeight-scroll.clientHeight/2;
      }else if(d.skClose!=null){hide();illuminate();}
      else if(d.skTrace!=null&&pick){
        trace=traceChain(graph,pick);card.hidden=true;
        illuminate();
      }else if(d.skClear!=null)reset();
      else if(d.skCheck!=null)open(null);
      else if(d.skOwner!=null)open({node:nodes.get(d.skOwner)});
      else if(d.skSelect!=null)open({link:graph.links[Number(d.skSelect)]});
      return;
    }
    if(scroll.contains(e.target)){
      const item=read(e.target);
      if(item)open(item);else reset();
    }
  };
  root.onkeydown=e=>{
    if(e.key==='Escape'){if(card.hidden)reset();else{hide();illuminate();}e.stopPropagation();}
    else if((e.key==='Enter'||e.key===' ')&&e.target.hasAttribute('data-sk-node')){
      e.preventDefault();open(read(e.target));
    }
  };
  scroll.onpointermove=e=>{
    if(e.pointerType==='touch'||!card.hidden)return;
    const item=read(e.target);
    if(!item){if(hover){hover=null;tip.hidden=true;illuminate();}return;}
    if(item.node!==hover?.node||item.link!==hover?.link){
      hover=item;
      const {link:l,node:n}=item;
      tip.innerHTML=l?
        '<b>'+tone(families[l.family].color,MATERIALS[l.material])+'</b><span>'+esc(lineName(l,nodes))+'</span>'+tonnes(l.delivered)+' · '+esc(l.allocation??l.edgeId):
        '<b>'+esc(endpoint(n))+'</b><span>'+esc(n.group)+' · '+role(n)+'</span>'+tonnes(n.tonnes)+
          (n.allocated?'<span>Внутри НПЗ '+tonnes(n.allocated)+' · '+(n.offsite?'Отвод '+tonnes(n.offsite):'Продано '+tonnes(n.sold))+'</span>':'');
      tip.hidden=false;illuminate();
    }
    const rect=sheet.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
    tip.style.left=Math.max(0,Math.min(x+14,rect.width-tip.offsetWidth-5))+'px';
    tip.style.top=Math.max(0,y+tip.offsetHeight+18>rect.height?y-tip.offsetHeight-14:y+14)+'px';
  };
  scroll.onpointerleave=scroll.onscroll=()=>{if(hover){hover=null;tip.hidden=true;illuminate();}};
  if(typeof ResizeObserver==='function'){
    observer=new ResizeObserver(resize);observer.observe(scroll);
  }else window.addEventListener('resize',resize);
  refresh();
  return ()=>{observer?.disconnect();cancelAnimationFrame(frame);window.removeEventListener('resize',resize);root.remove();};
}

import {displayNumber,outsideLimit} from './display-number.mjs';
import {escapeText as esc} from './inspector-notes.mjs';
import {blendGrades,blendPlan,blendRatio,blendTanks,optimizeBlend} from './blend-planner.mjs';
import {mountMultigrade} from './multigrade-view.mjs';
import {createProductParkControls} from './game-product-park.mjs';

const amount=displayNumber({maximumFractionDigits:4});
const percent=displayNumber({maximumFractionDigits:2});
const fmt=x=>x>0&&x<.0001?'<0,0001':amount.format(x);
const pct=x=>percent.format(x*100)+' %';
const inputNumber=x=>Number.isFinite(x)?String(+(Math.abs(x)>=.0001?x.toFixed(4):x.toPrecision(3))).replace('.',','):'';
const parse=text=>/^[+-]?\d*([.,]\d+)?$/.test(text)?Number(text.replace(',','.')):NaN;
const option=(v,text)=>'<option value="'+esc(v)+'">'+esc(text)+'</option>';
const color=i=>['#54def8','#b79bff','#4ce2aa','#ffba68','#86a7ff','#fa8ea9'][i%6];
const label=(name,body)=>'<label><span>'+name+'</span>'+body+'</label>';
const coldLabels={cfppC:'ПТФ, °C',cloudC:'Помутнение, °C'};
// iOS decimal pads may not offer a minus sign. Allow the full keyboard
// for both cold-flow temperatures.
const input=(name,key,v)=>'<input type="text" aria-label="'+esc(name)+'" inputmode="'+(coldLabels[key]?'text':'decimal')+'" data-value="'+key+'" value="'+inputNumber(v)+'">';
function componentRow(l,i,g){
  const q=l.quality;
  const field=(name,key,value)=>l.trial?input(name+' · '+l.label,key,value):fmt(value);
  return '<div class="bp-row" data-component="'+i+'">'+
    '<div class="bp-origin"><i style="background:'+color(i)+'"></i><span><strong>'+esc(l.label==='Депарафинизированное ДТ'?'ДТ после депарафинизации':l.label)+'</strong><small>'+
    (l.trial?'Вне схемы':esc(l.nodeId+' · '+l.tank))+'</small></span>'+
    (l.trial?'<button type="button" data-remove-trial aria-label="Удалить пробу">×</button>':'')+'</div>'+
    label('Сера, мг/кг',field('Сера, мг/кг','s',q.sulfurWtPct*10000))+
    label('ρ, кг/м³',field('Плотность, кг/м³','d',q.densityKgM3))+
    label(g.indexName,field(g.indexName,'index',q[g.index]))+
    label('Запас, т',field('Запас, т','available',l.available))+
    label('Отбор, т',input('Отбор, т · '+l.label,'taken',l.taken))+
    '<span class="bp-frac"></span>'+
    (g.cold?'<div class="bp-cold">'+Object.entries(coldLabels).map(([key,name])=>
      label(name,l.trial||l.manual.includes(key)?input(name+' · '+l.label,key,q[key]):fmt(q[key]))).join('')+'</div>':'')+'</div>';
}
function limitText({min,max}){
  if(min!=null&&max!=null)return fmt(min)+'–'+fmt(max);
  return min!=null?'≥ '+fmt(min):'≤ '+fmt(max);
}
function qualityText(row,limits){
  if(row?.value==null)return '—';
  return row.status==='outside'?esc(outsideLimit(row.value,limits,fmt)):fmt(row.value);
}
function renderQuality(grade,plan){
  const limits=grade.limits;
  const fields=[
    ['sulfurMgKg','Сера, мг/кг',{max:10000*limits.sulfurWtPct.max}],
    ['densityKgM3','ρ при 15 °C, кг/м³',limits.densityKgM3],
    [grade.index,grade.indexName,limits[grade.index]]
  ];
  if(grade.cold)for(const [key,name] of Object.entries(coldLabels))fields.push([key,name,limits[key]]);
  const booster=plan?.checks.find(row=>row.key==='booster');
  if(booster)fields.push(['booster','Добавки, мас. %',booster.limits]);
  const missing=plan?.checks.some(row=>row.status==='missing');
  const result=!plan?.sample?'Нет смеси':missing?'Не хватает данных о низкотемпературных свойствах':
    plan.passed?'В пределах расчётных критериев':'Есть отклонения';
  return '<div class="bp-stats"><span>Партия, т<b>'+fmt(plan?.total??0)+'</b></span><span>Объём, м³<b>'+
    fmt(plan?.volume??0)+'</b></span><span>Остаток, т<b>'+fmt(plan?.left??0)+'</b></span></div>'+
    '<div class="bp-stack" aria-hidden="true">'+(plan?.total?plan.portions.map((p,i)=>'<i style="background:'+
      color(i)+';width:'+(100*p.taken/plan.total)+'%"></i>').join(''):'')+'</div>'+
    '<div class="bp-checks">'+fields.map(([key,label,limits])=>{
      const row=plan?.checks.find(r=>r.key===key);
      return '<div data-quality="'+key+'" data-status="'+(row?.status??'')+'"><span>'+label+'</span><b>'+
        qualityText(row,limits)+'</b><small>Цель '+limitText(limits)+
        (row?.status==='outside'?' · отклонение':row?.status==='missing'?' · нет анализа':'')+'</small></div>';
    }).join('')+'</div><p class="bp-verdict" data-state="'+(plan?.sample?plan.passed?'pass':'fail':'')+'">'+result+
      (plan?.trial?' · с расчётной пробой':'')+'</p>';
}

// The open dialog takes an immutable snapshot of tank assays. Only a named
// physical controller may be changed, never inventories or historical reports.
export function openBlendPlanner(dialog,world,{openDialog,groupId,onStrategy,onRatio,annual,diesel=false,onDiesel}){
  const parks=createProductParkControls(world).map(c=>c.group);
  const mixers=world.groups.filter(g=>g.type==='blend'&&world.nodes.some(n=>n.groupId===g.id&&n.key==='mixer'));
  const initialFamily=mixers.some(m=>m.id===groupId)?'gasoline':'diesel';
  let grade=blendGrades.find(g=>g.family===initialFamily),scope=groupId;
  let lots=[],all=[],seq=0,result=null,action=null;
  dialog.innerHTML='<div class="bp-head"><div><small>ОТГРУЗКА · СНИМОК НА '+Math.floor(world.time/86400)+' СУТ.</small>'+
    '<h2 id="blend-title">Смешение продуктов</h2></div><form method="dialog"><button value="cancel" type="submit">Закрыть</button></form></div>'+
    '<div class="bp-tabs"><button type="button" id="bp-single" aria-pressed="true">Проба партии</button>'+
    '<button type="button" id="bp-many" aria-pressed="false">Программа АИ-92, 95 и 100</button>'+
    '<button type="button" id="bp-diesel" aria-pressed="false">Программа ДТ</button></div>'+
    '<div id="mg-program" hidden></div><div id="diesel-program" hidden></div>'+
    '<div id="bp-batch"><div class="bp-filters">'+label('Целевая марка','<select id="blend-grade">'+blendGrades.map(g=>option(g.id,g.label)).join('')+'</select>')+
    label('Партии в резервуарах','<select id="blend-scope"></select>')+'</div>'+
    '<div class="bp-grid"><section class="bp-panel"><div class="bp-head"><h3>Компоненты</h3><button type="button" id="blend-add">+ Расчётная проба</button></div>'+
    '<p id="blend-info"></p><p id="blend-cold" hidden>Введите для каждой партии предельную температуру фильтруемости (ПТФ) и температуру помутнения. Подбор пропустит партии без этих анализов. Ручной ввод действует только в пробе.</p><div id="blend-rows"></div>'+
    '<div class="bp-tools"><button type="button" id="blend-all">Весь запас</button><button type="button" id="blend-solve" class="action">Подобрать максимум</button></div>'+
    '<p id="blend-alert" role="status"></p></section><section class="bp-panel"><h3>Паспорт смеси</h3>'+
    '<div id="blend-result" aria-live="polite"></div>'+
    '<p>Сера усредняется по массе, ЦЧ и ИОЧ оценочно по объёму. Для выпуска нужен полный анализ по стандарту.</p>'+
    '<p id="blend-cold-method" hidden>Для ПТФ и помутнения оцениваем смесь по объёмным долям с индексом exp(T/20). Целевой годовой выпуск задаётся во вкладке «Программа ДТ».</p></section></div>'+
    '<section id="blend-control"></section><details><summary>Как использовать расчёт</summary>'+
    '<p>В подбор попадают только доступные резервуары с известной пробой. Отключённые ёмкости, запасы труб и аппаратов не учитываются. Общий расчёт по разным паркам предполагает возможность перекачки. Для её проверки откройте мастер обвязки.</p>'+
    '<p>Подбор максимизирует массу партии по выбранным критериям без технологического запаса. Для добавляемых МТБЭ, толуола и ксилолов принят общий проектный лимит 10 мас. %. Требуются проверки кислорода и давления паров. Можно изменить отбор каждой партии вручную. Ноль исключает её из пробы до следующего подбора. Остатки остаются раздельными.</p>'+
    '<p>Расчётная проба позволяет оценить возможную закупку. Закрытие окна сбрасывает её. Схема меняется только при применении настроек конкретного узла. Для бензина отдельно проверьте ароматические соединения, бензол, летучесть и МОЧ, для ДТ — вязкость, вспышку и фильтруемость.</p></details></div>';
  const find=s=>dialog.querySelector(s);
  const tabs={single:find('#bp-batch'),many:find('#mg-program'),diesel:find('#diesel-program')};
  let dieselMounted=false;
  function switchPanel(active){
    for(const [key,panel] of Object.entries(tabs)){
      find('#bp-'+key).setAttribute('aria-pressed',String(key===active));
      panel.hidden=key!==active;
    }
    if(active==='many'&&!tabs.many.childElementCount)mountMultigrade(tabs.many,world,annual);
    if(active==='diesel'&&!dieselMounted){
      onDiesel(tabs.diesel);
      dieselMounted=true;
    }
  }
  find('#bp-diesel').hidden=!onDiesel;
  for(const key of Object.keys(tabs))find('#bp-'+key).onclick=()=>switchPanel(key);
  const product=find('#blend-grade'),area=find('#blend-scope'),rows=find('#blend-rows'),control=find('#blend-control');
  const note=find('#blend-alert'),solve=find('#blend-solve'),full=find('#blend-all');
  product.value=grade.id;
  const targets=()=>grade.family==='diesel'?parks:mixers;
  function refreshScope(){
    all=blendTanks(world,grade.id);
    const ids=new Set([...targets().map(g=>g.id),...all.map(l=>l.groupId).filter(Boolean)]);
    if(!ids.has(scope)&&scope!=='all')scope=targets()[0]?.id??'all';
    area.innerHTML=option('all','Все совместимые резервуары')+world.groups.filter(g=>ids.has(g.id)).map(g=>option(g.id,g.id+' · '+g.label)).join('');
    area.value=scope;
    chooseTanks();
  }
  function chooseTanks(){
    lots=all.filter(l=>scope==='all'||l.groupId===scope).map(l=>({...l,quality:{...l.quality},taken:l.available,
      manual:Object.keys(coldLabels).filter(key=>l.quality[key]==null)}));
    const info=find('#blend-info');
    info.textContent=lots.length?'Задайте отбор или найдите наибольшую партию в пределах выбранных критериев.':
      'Нет доступных партий с анализом. Выберите другой парк или добавьте расчётную пробу.';
    draw();
  }
  function draw(){
    find('#blend-cold').hidden=find('#blend-cold-method').hidden=!grade.cold;
    rows.innerHTML=lots.map((l,i)=>componentRow(l,i,grade)).join('');
    full.disabled=solve.disabled=!lots.length;
    assess();
  }
  function controller(){
    action=null;
    const group=targets().find(g=>g.id===scope);
    if(!group){
      control.innerHTML='<p>Проба не изменяет запасы. Для изменения дозирования выберите конкретный смеситель бензинов или товарный парк ДТ.</p>';
      return;
    }
    if(grade.family==='diesel'){
      const blend=group.dieselStrategy==='blend';
      control.innerHTML='<div><h3>Парк ДТ · '+esc(scope)+' · '+(blend?'Смешение':'Раздельная отгрузка')+'</h3>'+
        '<p>Дозатор РВС-А и РВС-Б подбирает пропорции по сере, плотности и ЦЧ дорожного ДТ. '+
        (grade.cold?'Сезонный выпуск и режим депарафинизации настраиваются в «Программе ДТ». ':'')+
        'Расчётные пробы и ручной отбор в парк не передаются.</p></div>'+
        '<button type="button" id="blend-strategy">'+(blend?'Разделить отгрузку':'Включить смешение ДТ')+'</button>';
      find('#blend-strategy').onclick=()=>apply(()=>onStrategy(group.id,blend?'separate':'blend'));
    }else{
      const mixer=world.nodes.find(n=>n.groupId===scope&&n.key==='mixer');
      const fixed=mixer.blendRatio,ratio=result&&blendRatio(result,scope);
      const composition=r=>'изомеризат '+pct(r/(1+r))+' · риформат '+pct(1/(1+r));
      const proposed=ratio?'Применить по массе — '+composition(ratio)+'. При дефиците компонента снизится выпуск.':
        'Для ручного дозирования нужны изомеризат и риформат этого комплекса в массовом отношении от 0,05 до 12. Уберите прочие партии из отбора.';
      control.innerHTML='<div><h3>Бензин · '+esc(scope)+' · '+(fixed?composition(fixed):'Автоматическое дозирование')+'</h3><p>'+proposed+
        ' Настройка фиксирует отношение для следующих расчётов. Качество зависит от питания.</p></div><div class="bp-actions">'+
        (fixed?'<button type="button" id="blend-auto">Вернуть авторежим</button>':'')+
        '<button id="blend-ratio" type="button" '+(ratio?'':'disabled')+'>Задать пропорцию</button></div>';
      if(fixed)find('#blend-auto').onclick=()=>apply(()=>onRatio(group.id,null));
      find('#blend-ratio').onclick=()=>apply(()=>onRatio(group.id,ratio));
    }
  }
  function apply(cb){
    action=cb;
    find('form button').click();
  }
  function assess(message=''){
    try{
      result=blendPlan(grade.id,lots,lots.map(l=>l.taken));
      note.textContent=message;
    }catch(error){result=null;note.textContent=error.message;}
    find('#blend-result').innerHTML=renderQuality(grade,result);
    rows.querySelectorAll('.bp-frac').forEach((el,i)=>{
      el.textContent=result?.total?pct(lots[i].taken/result.total):'—';
    });
    controller();
  }
  product.onchange=()=>{
    const prior=grade;
    grade=blendGrades.find(g=>g.id===product.value);
    if(prior.family===grade.family)draw();
    else {scope=groupId;refreshScope();}
  };
  area.onchange=()=>{scope=area.value;chooseTanks();};
  find('#blend-add').onclick=()=>{
    const diesel=grade.family==='diesel';
    lots.push({label:'Проба '+(++seq),trial:true,material:grade.family,available:10,taken:10,
      quality:diesel?{cetane:49,densityKgM3:845,sulfurWtPct:.002}:{ron:100,densityKgM3:798,sulfurWtPct:.0005}});
    draw();
    rows.lastElementChild.querySelector('input').select();
  };
  rows.onclick=e=>{
    const del=e.target.closest('[data-remove-trial]');
    if(!del)return;
    lots.splice(Number(del.closest('[data-component]').dataset.component),1);draw();
  };
  rows.oninput=e=>{
    const field=e.target.dataset.value;
    if(!field)return;
    const l=lots[Number(e.target.closest('[data-component]').dataset.component)];
    const text=e.target.value.trim().replace('−','-'),v=parse(text);
    if(field==='s')l.quality.sulfurWtPct=v/10000;
    if(field==='d')l.quality.densityKgM3=v;
    if(field==='index')l.quality[grade.index]=v;
    if(coldLabels[field])l.quality[field]=text?v:null;
    if(field==='available'){
      if(!Number.isFinite(l.taken)||l.taken===l.available||l.taken>v){
        l.taken=v;e.target.closest('[data-component]').querySelector('[data-value=taken]').value=inputNumber(v);
      }
      l.available=v;
    }
    if(field==='taken')l.taken=e.target.value===inputNumber(l.available)?l.available:v;
    assess();
  };
  full.onclick=()=>{for(const l of lots)l.taken=l.available;draw();};
  solve.onclick=()=>{
    try{
      const plan=optimizeBlend(grade.id,lots);
      plan.portions.forEach((p,i)=>lots[i].taken=p.taken);
      draw();
      const skipped=plan.incomplete?'Без полного анализа пропущено партий · '+plan.incomplete+'. ':'';
      note.textContent=skipped+(plan.total?'Максимальная партия по запасам и качеству · '+fmt(plan.total)+' т.':
        plan.incomplete?'Добавьте недостающие температуры и повторите подбор.':
          'Из этих партий нельзя получить выбранную марку в пределах выбранных критериев.');
    }catch(error){note.textContent=error.message;}
  };
  refreshScope();
  if(diesel&&onDiesel)switchPanel('diesel');
  dialog.returnValue='cancel';
  dialog.addEventListener('close',()=>{dialog.replaceChildren();if(action)action();},{once:true});
  openDialog(dialog);
}

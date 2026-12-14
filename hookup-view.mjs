import {constructionRate,formatConstruction} from './construction.mjs';
import {planHookup,applyHookup,productionAlternatives} from './hookup-plan.mjs';
import {MATERIALS} from './scenario-data.mjs';
import {plantCapacityMarkup} from './gas-capacity.mjs';
import {formatDaily} from './capacity-units.mjs';
import {escapeText as esc} from './inspector-notes.mjs';

const count=(n,key)=>'<strong data-hookup-count="'+key+'">'+n+'</strong>';
function line(item,groups,rate){
  const alt=item.material!==item.inputMaterial && item.inputMaterial!=null;
  const endpoint=side=>'<span>'+esc(item[side+'Label'])+'<small>'+esc([item[side+'Group'],item[side],groups.get(item[side+'Group'])?.shortLabel].filter(Boolean).join(' · '))+'</small></span>';
  return '<li class="hook-line"><div><b>'+esc(MATERIALS[item.material])+'</b><em>'+formatDaily(item.rateTph)+' · '+formatConstruction(item.cost,rate)+'</em></div>'+
    '<div class="hook-path">'+endpoint('from')+'<i aria-hidden="true">→</i>'+endpoint('to')+'</div>'+
    (alt?'<p>Позиция приёма · '+esc(MATERIALS[item.inputMaterial])+'</p>':'')+
    (item.reason?'<p>'+esc(item.reason)+'</p>':'')+'</li>';
}
function facility(b,rate){
  return '<li class="hook-build"><div><b>'+esc(b.label)+'</b><em>'+esc(b.groupId)+'</em></div>'+
    '<strong>'+(b.capacityTph>0?plantCapacityMarkup(b.type,b.capacityTph)+' · ':'')+formatConstruction(b.cost,rate)+'</strong>'+
    (b.reason?'<p>'+esc(b.reason)+'</p>':'')+'</li>';
}
function block(title,items,fn,expanded=false){
  if(!items.length)return '';
  return '<details class="hook-section" '+(expanded?'open':'')+'><summary>'+title+' <span>'+items.length+'</span></summary><ul>'+items.map(fn).join('')+'</ul></details>';
}
function diagnostic(d,groups){
  const meta=[groups.get(d.groupId)?.shortLabel,d.groupId,d.nodeId].filter(Boolean).join(' · ');
  const rates=Number.isFinite(d.requiredTph);
  const name=MATERIALS[d.material]??'';
  const detail=name&&d.detail.startsWith(name+' · ')?d.detail.slice(name.length+3):d.detail;
  return '<li class="hook-diagnostic" data-state="'+esc(d.code)+'"><div><b>'+esc(name)+'</b><em>'+esc(meta)+'</em></div>'+
    '<p>'+esc(detail)+'</p>'+
    (rates?'<div class="hook-rates"><span>Подвод<b>'+formatDaily(d.suppliedTph??0)+'</b></span><span>Требуется<b>'+formatDaily(d.requiredTph)+'</b></span>'+
      (Number.isFinite(d.plannedTph)&&Math.abs(d.plannedTph-d.suppliedTph)>1e-6?'<span>По плану<b>'+formatDaily(d.plannedTph)+'</b></span>':'')+'</div>':'')+'</li>';
}
const states={
  empty:'Сначала разместите технологическую установку',
  budget:'План превышает заданное финансирование',
  blocked:'Есть ограничения для подключения',
  complete:'Новых подключений не требуется',
  ready:'План обвязки готов'
};
function renderPlan(plan,groups,rate){
  const available=plan.diagnostics.filter(d=>d.code==='supplied');
  const missing=plan.diagnostics.filter(d=>!['supplied','partial'].includes(d.code));
  const partial=plan.diagnostics.filter(d=>d.code==='partial');
  const warn=plan.warnings.filter(d=>d.code!=='partial'||!partial.some(p=>d.nodeId===p.nodeId&&d.material===p.material));
  const unchanged=plan.status!=='ready';
  const prior=groups.get(plan.groupId)?.label??'Вся площадка';
  const title=plan.issues.length&&plan.status==='ready'?'Часть ограничений останется':states[plan.status];
  const describe=d=>diagnostic(d,groups);
  const routes=block('Линии и направления',plan.routes,r=>line(r,groups,rate),true);
  const builds=block('Новые объекты',plan.builds,b=>facility(b,rate),true);
  const help=plan.status==='empty'?'Начните с установки или приёмного узла.':'Проверка связей не гарантирует фактическую загрузку. После расчёта сверьте расходы и запасы в балансе.';
  return '<div class="hook-summary"><div><small>'+esc(prior)+'</small><b>'+esc(title)+'</b></div>'+
    '<span>Объекты'+count(plan.builds.length,'builds')+'</span><span>Линии'+count(plan.routes.length,'routes')+'</span>'+
    '<span>Оценка затрат<strong>'+formatConstruction(plan.cost,rate)+'</strong></span></div>'+
    '<div class="hook-columns"><section><h3>Диагностика схемы</h3>'+
    (missing.some(d=>d.code==='missing')&&!plan.options.producer?
      '<details class="hook-section hook-production"><summary>Проверить собственное производство</summary><div></div></details>':'')+
    block('Требуют внимания',missing,describe,true)+
    block('Частичная загрузка',partial,describe,!missing.length)+
    block('С подачей',available,describe,!missing.length&&!partial.length)+
    (!plan.diagnostics.length?'<p>Нет входов для проверки.</p>':'')+'</section>'+
    '<section><h3>'+(unchanged?'Итог проверки':'Предлагаемые изменения')+'</h3>'+
    (partial.length?'<p>Частичная загрузка возможна при действующих связях. Мастер не покупает дополнительное сырьё только ради выхода на номинальную мощность.</p>':'')+
    (plan.diversions.length?'<p class="eng-warning">Будет перенаправлена часть действующей отгрузки. Линии '+plan.diversions.map(esc).join(', ')+'.</p>':'')+
    block(unchanged?'Ограничения':'После обвязки останутся ограничения',plan.issues,describe,true)+
    block('Замечания',warn,describe)+builds+routes+
    (!routes&&!builds?'<p>Объектов и линий для добавления нет.</p>':'')+
    '<p>'+help+'</p></section></div>';
}

// A draft never writes to the live project. Closing a dialog also invalidates
// pending redraws, including a calculation scheduled on the preceding frame.
export function openHookup(dialog,world,groupId,{openDialog,onApplied,onBuild,onManual}){
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  dialog.innerHTML='<div class="eng-head"><div><small>Инженерная проверка</small><h2 id="hookup-title">Мастер обвязки</h2></div>'+
    '<button type="button" class="eng-icon" aria-label="Закрыть мастер">×</button></div>'+
    '<div class="hook-options"><select id="hookup-scope" aria-label="Граница обвязки"></select>'+
    '<label><input id="hookup-imports" type="checkbox" checked> Новые поставки</label>'+
    '<label><input id="hookup-dispatch" type="checkbox" checked> Хранение и отгрузка</label></div>'+
    '<details class="hook-supply" hidden><summary>Выбрать внешние поставки</summary><div></div></details>'+
    '<div class="hook-preview" hidden><span>Собственное производство · весь НПЗ</span><button type="button">Вернуться к исходному плану</button></div>'+
    '<div class="hook-main" aria-live="polite"></div>'+
    '<form method="dialog" class="eng-actions"><button id="hookup-manual" type="button">Настроить линии</button>'+
    '<button id="hookup-build" type="button" hidden>Выбрать установку</button>'+
    '<button id="hookup-cancel" value="cancel">Закрыть</button><button class="action" id="hookup-apply" type="button" disabled>Применить план</button></form>';
  const find=sel=>dialog.querySelector(sel);
  const scope=find('#hookup-scope'),body=find('.hook-main'),apply=find('#hookup-apply');
  const manual=find('#hookup-manual'),build=find('#hookup-build'),cancel=find('#hookup-cancel');
  const supply=find('.hook-supply'),imports=find('#hookup-imports');
  let plan,frame,then;
  let permitted=null;
  scope.add(new Option('Весь НПЗ',''));
  for(const g of world.groups)scope.add(new Option(g.label+' · '+g.id,g.id));
  scope.value=groups.has(groupId)?groupId:'';
  const leave=callback=>{then=callback;cancel.click();};
  const fail=error=>{
    const note=document.createElement('p');note.className='eng-warning';note.textContent=error.message;
    body.prepend(note);body.scrollTop=0;
  };
  const options=find('.hook-options'),preview=find('.hook-preview');
  function showPlan(p){
    plan=p;
    const proposed=!!p.options.producer;
    preview.hidden=!proposed;
    options.hidden=proposed;
    supply.hidden=proposed||!imports.checked||!supply.querySelector('input');
    manual.hidden=proposed||!scope.value||groups.get(scope.value)?.qualitative===true;
    body.innerHTML=renderPlan(p,groups,constructionRate(world));
    body.scrollTop=0;
    body.dataset.status=p.status;
    apply.disabled=p.status!=='ready'||!p.steps.length;
    build.hidden=p.status!=='empty';
    apply.textContent=p.issues.length?'Применить частично':'Применить план';
    const production=find('.hook-production');
    if(!production)return;
    production.ontoggle=()=>{
      if(!production.open||!production.isConnected)return;
      production.ontoggle=null;
      const output=production.querySelector('div');
      output.textContent='Проверяем доступное сырьё и варианты обвязки…';
      requestAnimationFrame(()=>{
        if(!production.isConnected)return;
        try{
          const variants=productionAlternatives(world,p);
          if(!variants.length){
            output.textContent='Не найдено новых установок с доступным основным сырьём и подтверждённой подачей на недостающие входы.';
            return;
          }
          output.innerHTML='<p>Варианты рассчитаны для всего НПЗ. Откройте план, чтобы сверить все новые объекты и линии до подтверждения.</p>'+
            variants.map((v,i)=>'<article><b>'+esc(v.title)+'</b><p>'+esc(v.reason)+'</p>'+
              v.supply.map(r=>'<p>'+esc(MATERIALS[r.material])+' → '+esc(r.toGroup)+' · '+formatDaily(r.rateTph)+'</p>').join('')+
              '<button data-production="'+i+'">Показать план · '+formatConstruction(v.plan.cost,constructionRate(world))+'</button></article>').join('');
          output.onclick=e=>{
            const btn=e.target.closest('button');
            if(btn)showPlan(variants[Number(btn.dataset.production)].plan);
          };
        }catch(error){output.textContent=error.message;}
      });
    };
  }
  preview.querySelector('button').onclick=update;
  function update(){
    cancelAnimationFrame(frame);
    apply.disabled=true;plan=null;delete body.dataset.status;
    supply.hidden=!imports.checked||!supply.querySelector('input');
    const target=scope.value||null;
    manual.hidden=!target||groups.get(target)?.qualitative===true;
    build.hidden=true;
    body.textContent='Проверяем входы, отводы и действующие линии…';
    frame=requestAnimationFrame(()=>{
      if(!dialog.hasAttribute('open'))return;
      try{
        plan=planHookup(world,target,{imports:imports.checked,dispatch:find('#hookup-dispatch').checked,allowedImports:permitted});
        if(imports.checked && permitted===null){
          const offered=[...new Set(plan.builds.filter(b=>b.type.startsWith('import:')).map(b=>b.material))];
          supply.querySelector('div').innerHTML=offered.map(m=>'<label><input type="checkbox" value="'+m+'" checked> '+esc(MATERIALS[m])+'</label>').join('');
          supply.hidden=!offered.length;
        }
        showPlan(plan);
      }catch(error){body.replaceChildren();fail(error);}
    });
  }
  apply.onclick=()=>{
    if(!plan||apply.disabled)return;
    apply.disabled=true;
    try{
      const result=applyHookup(world,plan);
      leave(()=>onApplied(result));
    }catch(error){fail(error);}
  };
  find('.eng-icon').onclick=()=>cancel.click();
  build.onclick=()=>leave(onBuild);
  manual.onclick=()=>leave(()=>onManual(groups.get(scope.value)));
  find('.hook-options').onchange=e=>{
    if(e.target===scope){
      permitted=null;
      supply.querySelector('div').replaceChildren();
      supply.open=false;
    }
    update();
  };
  supply.onchange=()=>{
    const all=supply.querySelectorAll('input');
    const active=Array.from(all).filter(x=>x.checked).map(x=>Number(x.value));
    permitted=active.length===all.length?null:active;
    update();
  };
  dialog.returnValue='cancel';
  dialog.addEventListener('close',()=>{
    cancelAnimationFrame(frame);dialog.replaceChildren();then?.();
  },{once:true});
  openDialog(dialog);update();
}

import {displayNumber} from './display-number.mjs';
import {escapeText as esc} from './inspector-notes.mjs';
import {productionUnits,programOptions,modeNames} from './production-options.mjs';
import {programForm,readProgramForm} from './production-form.mjs';
import {kpis,comparison,rubles} from './production-tables.mjs';
import {annualProgram,acceptProgram,undoProgram,contractedTonnes} from './production-job.mjs';
import {clearProductionTargets} from './production-controls.mjs';
import {runProduction} from './production-runner.mjs';
import {aviationProgram} from './reference-design.mjs';
import {M} from './scenario-data.mjs';
import {crudeCatalog} from './model/assays.mjs';

const sections={sales:'Продукция',groups:'Установки',purchases:'Закупки',quality:'Качество и сбыт',money:'Финансы'};
const count=displayNumber({maximumFractionDigits:2});
const resultFormat=displayNumber({maximumFractionDigits:3});
const notes=(items,style='')=>items.map(s=>'<p class="pg-hint '+style+'">'+esc(s)+'</p>').join('');
const caption=choice=>choice.recipe.share?crudeCatalog[choice.recipe.alt.id].label+' · '+count.format(choice.recipe.share*100)+' %':'Текущее сырьё';
const action=(id,text,style='')=>'<button type="button" id="pg-'+id+'" class="'+style+'">'+text+'</button>';
// Display the selected annual solution, including reduced throughput and outages.
// A fixed delivery contract is optional, so alternative loads remain testable.
function aviationReport(data){
  if(!data)return '';
  const lots=aviationProgram.map(row=>({...row,kt:contractedTonnes(data.sales,M[row.id])/1000}));
  const total=lots.reduce((t,s)=>t+s.kt,0),target=lots.reduce((t,s)=>t+s.annualKt,0);
  const format=t=>count.format(t)+' тыс. т';
  const markers=lots.map(({label,annualKt,kt})=>{
    const share=total>0?pct(kt/total):'—';
    return '<div><span>'+label+' · '+share+'</span><strong>'+format(kt)+'</strong>'+
      '<small>Задание · '+format(annualKt)+'</small></div>';
  }).join('');
  function pct(f){return count.format(100*f)+' %';}
  return '<section class="pg-jet" aria-label="Годовая отгрузка авиакеросина">'+
    '<div><span>Авиакеросин за год</span><strong>'+format(total)+'</strong>'+
    '<small>Задание · '+format(target)+'</small></div>'+markers+
    '<button type="button" id="pg-jet-contract" title="Установить точные объёмы в условиях отгрузки"></button></section>';
}
function changes(choice,units){
  const picks=Object.entries(choice.recipe.modes);
  return picks.flatMap(([id,m])=>{
    const u=units.find(unit=>unit.id===id);
    if(!u||u.mode===m)return [];
    return [u.label+' · '+id+' → '+modeNames[m].toLowerCase()+' · '+u.targets[m]];
  });
}
function fallbackSettings(world){
  const input=world.programSettings;
  if(!input)return {};
  // Drop obsolete requirements when a project lost its supplier or buyer.
  const next={...input};
  for(const [key,proc,dir] of [['sales','sale','inputs'],['purchases','source','outputs']]){
    const available=new Set(world.nodes.filter(n=>n.process===proc).flatMap(n=>n[dir]));
    next[key]=Object.fromEntries(Object.entries(input[key]??{}).filter(([id])=>available.has(+id)));
  }
  try{return programOptions(world,next);}catch{return {};}
}
function header(world){
  return '<header class="pg-head"><div><small>Планирование · 360 суток</small><h2>Производственная программа</h2></div>'+
    '<div>'+(world.productionUndo?action('undo','Отменить применение'):
    world.edges.some(e=>e.productionTargets)?action('clear','Снять распределение'):'')+
    action('prices','Цены проекта')+action('sankey','Диаграмма Санки')+'</div></header>';
}
export function createProductionPage(host,world,{navigate,save,changed}){
  const units=productionUnits(world);
  const find=sel=>host.querySelector(sel);
  let forecast,base,options,search,choice,verification,task,cancel,tab='sales',gone=false;
  host.innerHTML='<div class="pg-wrap">'+header(world)+'<div class="pg-layout">'+
    '<form id="pg-form"><fieldset></fieldset><footer><button class="action" id="pg-run" type="submit" disabled>Оптимизировать</button>'+
    action('stop','Остановить')+'</footer></form>'+
    '<article class="pg-report"><div class="pg-message" role="status"></div><div class="pg-result"></div>'+
    '<div class="pg-tag"></div><div class="pg-metrics"></div><div class="pg-delivery"></div><div class="pg-matrix"></div></article></div></div>';
  const form=find('#pg-form'),fields=form.querySelector('fieldset'),submit=find('#pg-run'),stop=find('#pg-stop');
  const message=find('.pg-message'),result=find('.pg-result'),matrix=find('.pg-matrix');
  fields.innerHTML=programForm(world,units,fallbackSettings(world));
  const delivery=find('.pg-delivery');
  const jetLimits=()=>aviationProgram.flatMap(({id,annualKt})=>['min','max'].map(key=>({
    input:find('#pg-sales-'+M[id]+'-'+key),annualKt
  })));
  function syncContract(){
    const button=find('#pg-jet-contract');
    if(!button)return;
    const limits=jetLimits(),available=limits.every(r=>r.input);
    const fixed=available&&limits.every(r=>r.input.valueAsNumber===r.annualKt);
    button.disabled=!!task||!available;
    button.textContent=fixed?'Снять задание':'Закрепить задание';
    button.title=!available?'Нужна отгрузка обеих марок':fixed?'Снять ограничения по обеим маркам':
      'Установить минимум и максимум отгрузки каждой марки по заданию';
    return fixed;
  }
  delivery.onclick=e=>{
    if(task||e.target.id!=='pg-jet-contract')return;
    const fixed=syncContract();
    for(const {input,annualKt} of jetLimits())input.value=fixed?'':String(annualKt);
    const sales={...world.programSettings?.sales};
    for(const {id,annualKt} of aviationProgram){
      if(fixed)delete sales[M[id]];
      else sales[M[id]]={minT:annualKt*1000,maxT:annualKt*1000};
    }
    world.programSettings={...world.programSettings,sales};
    save();
    if(search)reset();
    syncContract();
    status(fixed?'Ограничения на отгрузку авиакеросина сняты':'Объёмы обеих марок закреплены в условиях отгрузки · запустите оптимизацию','ready');
  };
  stop.hidden=true;
  const navigateTo=name=>{navigate(name);};
  find('#pg-prices').onclick=()=>navigateTo('prices');
  find('#pg-sankey').onclick=()=>navigateTo('sankey');
  function status(label,stage='',progress=null){
    message.dataset.stage=stage;
    message.innerHTML='<span>'+esc(label)+'</span>'+(progress==null?'':'<progress max="100" value="'+Math.max(0,Math.min(progress,100))+'"></progress>');
  }
  function setTask(next){
    task=next;
    submit.disabled=!!next||!forecast||!world.nodes.length;
    stop.hidden=!next;
    submit.hidden=!!next;
    fields.disabled=!!next;
    syncContract();
  }
  function stopTask(){
    cancel?.();
    cancel=null;
    setTask(null);
  }
  function render(){
    const plan=choice?.result,verified=verification?.actual;
    find('.pg-tag').textContent=verified?'Проверка на схеме · 360 суток':plan?'План · стационарный расчёт':'Базовый вариант · 360 суток';
    find('.pg-metrics').innerHTML=kpis(base,verified??plan);
    if(world.reference?.version===2){
      delivery.innerHTML=aviationReport(verified??plan??base);
      syncContract();
    }
    if(!base){
      matrix.replaceChildren();
      return;
    }
    matrix.innerHTML='<div class="pg-tabs">'+Object.entries(sections).map(([key,label])=>
      '<button type="button" data-pg-tab="'+key+'" aria-pressed="'+(key===tab)+'">'+label+'</button>').join('')+'</div>'+
      comparison(base,plan,verified,tab,units);
  }
  function variantLabel(row){
    const change=changes(row,units).length;
    const value=resultFormat.format(row.result.money.operatingResult/1e6);
    return caption(row)+' · '+value+' млн ₽'+(change?' · смена режима у '+change+' уст.':'');
  }
  function alternatives(){
    result.replaceChildren();
    if(!search)return;
    if(!choice){
      const issues=search.errors.map(([reason])=>reason).slice(0,4);
      result.innerHTML=notes(issues,'pg-down')+(search.conflicts?.length?
        '<h3>В текущих режимах без ограничений</h3>'+notes(search.conflicts):'');
      return;
    }
    const actual=verification?.actual,issues=verification?.issues??[];
    const plan=choice.result;
    const variants=search.choices.map((row,i)=>'<option value="'+i+'" '+(row===choice?'selected':'')+'>'+
      esc((i+1)+'. '+variantLabel(row))+'</option>').join('');
    const changedModes=changes(choice,units);
    const details=changedModes.length?'<details><summary>Изменения режимов · '+changedModes.length+'</summary>'+notes(changedModes)+'</details>':'';
    let explanation=actual?'<p class="pg-hint">Отклонение от плана · '+rubles(actual.money.operatingResult-plan.money.operatingResult)+
      '. Изменение запасов · '+count.format(actual.stockChange)+' т.</p>':'';
    if(actual?.approximate)explanation+=notes(['Переходный режим не стабилизировался. Годовой прогноз использует приближение.'],'pg-note');
    if(actual&&actual.money.operatingResult<base.money.operatingResult-.01)
      explanation+=notes(['Операционный результат ниже базового. Сверьте цель и заданные ограничения.'],'pg-note');
    if(actual&&actual.heat==null)explanation+=notes(['Нет отдельного теплового расчёта для этой конфигурации.']);
    if(actual&&!issues.length)explanation+=notes(['При применении изменятся настройки проекта. Отмена доступна до следующей правки схемы или цен.']);
    result.innerHTML='<div class="pg-proposal"><div class="pg-row"><label>Вариант и расчётный результат<select id="pg-variant" '+(task?'disabled':'')+'>'+variants+'</select></label>'+
      (task?'':actual?(issues.length?'':action('apply','Применить программу','action')):action('verify','Проверить на схеме','action'))+'</div>'+
      '<p class="pg-hint">Рассмотрено · '+search.tested+' &nbsp; Допустимо · '+search.feasible+' &nbsp; '+
      (search.full?'Все заданные комбинации':'Поочерёдный подбор режимов')+'</p>'+details+notes(plan.warnings,'pg-note')+
      notes(issues,'pg-down')+explanation+'</div>';
  }
  function verify(){
    verification=null;
    setTask('verify');
    status(world.studyBasis==='continuous'?'Проверяем годовой баланс в непрерывном режиме…':'Проверяем пуск и выход на режим…','verify',0);
    alternatives();render();
    cancel=runProduction(world,{stage:'verify',options,choice},m=>{
      if(gone)return;
      if(m.error){stopTask();status(m.error,'error');alternatives();return;}
      if(!m.done){
        status('Проверка на схеме · '+m.value.day+' из 360 суток','verify',m.value.day/3.6);
        return;
      }
      stopTask();
      verification=m.value;
      const blocked=verification.issues.length>0;
      status(blocked?'Годовой расчёт выявил нарушения ограничений':'Проверено за год · баланс и ограничения соблюдены',blocked?'error':'verified');
      alternatives();render();
    });
  }
  function solve(settings){
    search=choice=verification=null;
    options=settings;
    world.programSettings=options;
    save();
    setTask('solve');
    status('Составляем балансы и подбираем загрузки…','solve');
    alternatives();render();
    cancel=runProduction(world,{stage:'solve',options},m=>{
      if(gone)return;
      if(m.error){stopTask();status(m.error,'error');return;}
      if(!m.done){
        status('Подбор программы · рассмотрено '+m.value.tested+', допустимо '+m.value.feasible,'solve');
        return;
      }
      stopTask();
      search=m.value;
      choice=search.choices[0];
      if(!choice){
        status('Подходящий план не найден','infeasible');
        alternatives();return;
      }
      base=annualProgram(forecast,choice.result.groups);
      verify();
    });
  }
  function reset(){
    if(task)return;
    search=choice=verification=null;
    if(base)status('Условия изменены · повторите оптимизацию','ready');
    alternatives();render();
  }
  function applyChange(fn,verified){
    try{
      fn();
      changed(verified);
    }catch(e){status(e.message,'error');}
  }
  if(find('#pg-undo'))find('#pg-undo').onclick=()=>applyChange(()=>undoProgram(world));
  if(find('#pg-clear'))find('#pg-clear').onclick=()=>applyChange(()=>clearProductionTargets(world));
  fields.onclick=e=>{
    if(e.target.id==='pg-reset'){
      fields.innerHTML=programForm(world,units);
      delete world.programSettings;
      save();reset();
    }
  };
  fields.onchange=fields.oninput=e=>{
    syncContract();
    if(e.target.id==='pg-alt'){
      find('.pg-additive').hidden=!e.target.value;
      find('#pg-alt-price').disabled=!e.target.value;
    }
    if(e.target.id==='pg-blend')find('#pg-risk').hidden=!e.target.checked;
    if(search)reset();
  };
  form.addEventListener('invalid',e=>{
    const box=e.target.closest('details');
    if(box)box.open=true;
  },true);
  form.onsubmit=e=>{
    e.preventDefault();
    if(!forecast||task)return;
    try{solve(readProgramForm(world,form));}
    catch(error){stopTask();status(error.message,'error');}
  };
  stop.onclick=()=>{
    stopTask();status('Остановлено · схема сохранена без изменений','cancelled');alternatives();
  };
  matrix.onclick=e=>{
    const key=e.target.closest('[data-pg-tab]')?.dataset.pgTab;
    if(key){tab=key;render();}
  };
  result.onchange=e=>{
    if(e.target.id!=='pg-variant'||task)return;
    choice=search.choices[+e.target.value];
    verification=null;
    status('Вариант выбран · требуется годовая проверка','planned');
    alternatives();render();
  };
  result.onclick=e=>{
    if(task)return;
    if(e.target.id==='pg-verify')verify();
    if(e.target.id==='pg-apply'&&verification?.verified){
      applyChange(()=>acceptProgram(world,choice,options,verification.actual),verification.verified);
    }
  };
  return {
    update(next,progress,error){
      if(gone||next&&next===forecast)return;
      forecast=next;
      if(error){status(error,'error');return;}
      if(!next){
        status('Рассчитываем базовый год · '+Math.floor(progress*100)+' %','baseline',progress*100);
        return;
      }
      setTask(null);
      base=annualProgram(next,units);
      if(!world.nodes.length)status('Добавьте на схему установки и линии для оптимизации','empty');
      else if(world.productionUndo)status('Программа применена · показатели рассчитаны на схеме','applied');
      else if(base.approximate)status('Базовый год · приближённый переходный режим','ready');
      else status('Базовый год рассчитан · задайте условия или запустите подбор','ready');
      render();
    },
    destroy(){gone=true;stopTask();}
  };
}

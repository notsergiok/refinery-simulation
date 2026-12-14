import {displayNumber} from './display-number.mjs';
import {escapeText as esc} from './inspector-notes.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {crudeSources,gradeChoices,modes,modeNames,programOptions} from './production-options.mjs';
import {purchasePrice} from './project-prices.mjs';
import {crudeCatalog} from './model/assays.mjs';

const priceFormat=displayNumber({maximumFractionDigits:2});
const option=(id,label,selected)=>'<option value="'+esc(String(id))+'"'+(id===selected?' selected':'')+'>'+esc(label)+'</option>';
const number=(label,id,value,max)=>'<input id="'+id+'" type="number" min="0" step="any"'+(max?' max="'+max+'"':'')+
  ' value="'+(Number.isFinite(value)?Number(value.toFixed(7)):'')+'" placeholder="—" aria-label="'+esc(label)+'">';
const hint=t=>'<p class="pg-hint">'+t+'</p>';

function limits(settings,key,id,label,mode=''){
  const load=key==='loads',r=settings[key]?.[id]??{},q=load?100:.001;
  const prefix='pg-'+key+'-'+id+'-',suffix=load?'%':'тыс. т/год';
  const titles=['Минимум','Максимум'];
  return '<div class="pg-bound" data-kind="'+key+'" data-id="'+id+'"><b>'+esc(label)+'</b>'+mode+
    '<div>'+['min','max'].map((k,i)=>'<label>'+titles[i]+number(label+' · '+titles[i]+', '+suffix,prefix+k,r[k+(load?'':'T')]*q,load?100:null)+'</label>').join('')+'</div></div>';
}
function boundary(world,key,settings){
  const sale=key==='sales';
  const materials=world.nodes.filter(n=>n.process===(sale?'sale':'source')).flatMap(n=>sale?n.inputs:n.outputs);
  const available=[...new Set(materials)].sort((a,b)=>MATERIALS[a].localeCompare(MATERIALS[b],'ru'));
  return available.length?'<details><summary>'+(sale?'Отгрузка':'Снабжение')+' <span>тыс. т/год</span></summary>'+
    available.map(i=>limits(settings,key,i,MATERIALS[i])).join('')+'</details>':'';
}
function feed(world,opt){
  const sources=crudeSources(world);
  if(!sources.length)return '';
  const names=[...new Set(sources.map(s=>crudeCatalog[s.assayName??'urals']?.label??'Смесь проекта'))];
  const prices=[...new Set(sources.map(n=>purchasePrice(world.prices,M.crude,n.price)))];
  return '<details '+(opt?'open':'')+'><summary>Сырьевая корзина</summary>'+
    hint('Сейчас · '+esc(names.join(', '))+' · '+prices.map(p=>priceFormat.format(p)).join(' / ')+' ₽/т')+
    '<label>Дополнительный сорт<select id="pg-alt">'+option('','Только действующие поставки','')+
      gradeChoices.map(([id,c])=>option(id,c.label+(c.measured?'':' · сценарий'),opt?.id)).join('')+'</select></label>'+
    '<div class="pg-additive" '+(opt?'':'hidden')+'><label>Цена дополнительного сорта, ₽/т'+number('Цена дополнительного сорта, ₽/т','pg-alt-price',opt?.price,1e7)+'</label>'+
    '<label>Массовая доля<select id="pg-share">'+option('auto','Подобрать с шагом 25 %',opt?.share==null?'auto':null)+
      [.25,.5,.75,1].map(v=>option(v,v*100+' %',opt?.share)).join('')+'</select></label>'+
    hint('Для всех вводов нефти. При применении обновятся анализ и средневзвешенная цена новых поставок. Запасы сохранят прежний состав.')+'</div></details>';
}

export function programForm(world,units,settings={}){
  const flexible=units.some(u=>u.mode!=='fixed');
  return '<div class="pg-body"><div class="pg-row"><h3>Условия расчёта</h3><button id="pg-reset" type="button" class="pg-link">Сбросить</button></div>'+
    '<label>Цель<select id="pg-objective">'+option('profit','Максимум опер. прибыли',settings.objective)+
      option('throughput',crudeSources(world).length?'Максимум приёма нефти':'Максимум отгрузки',settings.objective)+'</select></label>'+
    (flexible?'<label class="pg-tick"><input id="pg-search" type="checkbox" '+(settings.search!==false?'checked':'')+'>Подобрать режимы установок</label>':
      hint('Подбор загрузок при заданных режимах установок.'))+
    (world.nodes.some(n=>n.type==='blend'&&n.key==='mixer')?'<label class="pg-tick"><input id="pg-blend" type="checkbox" '+(settings.applyBlends?'checked':'')+'>Фиксировать рецепт бензина</label>'+
      '<p id="pg-risk" class="pg-hint" '+(settings.applyBlends?'':'hidden')+'>Жёсткое соотношение компонентов может вызвать переполнение парка и сократить выпуск.</p>':'')+
    hint('Пустые поля оставляют действующие пределы оборудования и линий. Цены берутся из проекта.')+
    '<button type="button" class="pg-link" data-diesel-program>Программа ДТ · сезон и выпуск</button>'+
    feed(world,settings.alt)+boundary(world,'purchases',settings)+boundary(world,'sales',settings)+
    (units.length?'<details><summary>Установки <span>загрузка, %</span></summary>'+units.map(u=>{
      const select=u.mode==='fixed'?hint(modeNames.fixed):'<select aria-label="Режим '+esc(u.label+' · '+u.id)+'">'+option('','По настройке цели','')+
        modes.map(m=>option(m,modeNames[m]+' · '+u.targets[m],settings.modes?.[u.id])).join('')+'</select>';
      return limits(settings,'loads',u.id,u.label+' · '+u.id,select);
    }).join('')+'</details>':'')+
    '<details><summary>Метод расчёта</summary>'+hint('Непрерывный материальный баланс по подключённым линиям. В каждом наборе режимов линейная модель выбирает расходы и пересчитывает свойства сырья. На больших схемах режимы подбираются поочерёдно. Итог — лучший из рассмотренных вариантов.')+
    hint('Годовая проверка имитирует работу с текущими запасами, циклами и качеством отгрузки. Программа меняет подачу, режимы и распределение на развилках. Остальные расходы устанавливаются в процессе работы.')+'</details></div>';
}

export function readProgramForm(world,form){
  const get=id=>form.querySelector('#pg-'+id);
  const data={objective:get('objective').value,search:!!get('search')?.checked,applyBlends:!!get('blend')?.checked,
    purchases:{},sales:{},loads:{},modes:{}};
  if(get('alt')?.value){
    const input=get('alt-price');
    if(!input.value)throw new Error('Укажите цену поставки дополнительного сорта нефти.');
    data.alt={id:get('alt').value,price:input.valueAsNumber,share:get('share').value==='auto'?null:Number(get('share').value)};
  }
  for(const box of form.querySelectorAll('.pg-bound')){
    const {kind,id}=box.dataset;
    const [a,b]=box.querySelectorAll('input');
    const load=kind==='loads',range={};
    const mode=box.querySelector('select')?.value;
    if(mode)data.modes[id]=mode;
    if(a.value)range[load?'min':'minT']=a.valueAsNumber*(load?.01:1000);
    if(b.value)range[load?'max':'maxT']=b.valueAsNumber*(load?.01:1000);
    if(a.value&&b.value&&a.valueAsNumber>b.valueAsNumber){
      box.closest('details').open=true;
      a.focus();
      throw new Error('Минимум превышает максимум · '+box.querySelector('b').textContent);
    }
    if(a.value||b.value)data[kind][id]=range;
  }
  return programOptions(world,data);
}

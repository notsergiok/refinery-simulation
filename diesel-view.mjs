import {displayNumber} from './display-number.mjs';
import {coldMonths,dieselPlan,isDewax} from './diesel-season.mjs';
import {needsSeasonalReserve} from './reference-season.mjs';
import {periodReport} from './game-ledger.mjs';
import {M} from './scenario-data.mjs';

const labels='Янв Фев Мар Апр Май Июн Июл Авг Сен Окт Ноя Дек'.split(' ');
const grades={summerT:'Летнее',winterT:'Зимнее',arcticT:'Арктическое'};
const keys=Object.keys(grades);
const number=displayNumber({maximumFractionDigits:2});
const kt=t=>number.format(t/1000);
const sum=(rows,key)=>rows.reduce((total,r)=>total+r[key],0);
const referenceDefaults={months:[1,2,3,10,11,12],winterT:2400000,arcticT:1100000};

function chart(rows,plan){
  const total=r=>keys.reduce((a,k)=>a+r[k],0);
  const max=Math.max(1,...rows.map(total));
  return '<div class="dt-key">'+keys.map(k=>'<div><small><i class="'+k+'"></i>'+grades[k]+'</small><b>'+kt(sum(rows,k))+'</b></div>').join('')+'</div>'+
    '<div class="dt-chart"><div class="dt-row dt-labels"><span></span><span></span><span>ДТ-Л</span><span>ДТ-З</span><span>ДТ-А</span></div>'+rows.map((r,i)=>'<div class="dt-row"><span>'+labels[i]+'</span><div>'+
      keys.map(k=>'<i class="'+k+'" style="width:'+r[k]*100/max+'%"></i>').join('')+'</div>'+
      keys.map(k=>'<span>'+(r[k]>0?kt(r[k]):'–')+'</span>').join('')+'</div>').join('')+'</div>'+
    '<p>За год через реактор прошло '+kt(sum(rows,'feedT'))+' тыс. т гидрогенизата. Расход H₂ на депарафинизацию — '+number.format(sum(rows,'hydrogenT'))+' т.</p>'+
    (plan?'<div class="dt-goals">'+keys.slice(1).map(k=>{
      const made=sum(rows,k),missing=plan[k]-made;
      return '<p>'+grades[k]+' · '+kt(made)+' из '+kt(plan[k])+' ттг'+(missing>1?' <strong>Не хватает '+kt(missing)+'</strong>':'')+'</p>';
    }).join('')+'</div>':'');
}

export function mountDiesel(host,world,{annual,progress,onBuild,onApply}){
  const ref=world.studyBasis==='continuous'&&world.groups.some(g=>g.type==='train:winter');
  if(!ref&&!world.nodes.some(isDewax)){
    host.innerHTML='<div class="bp-panel"><h3>На площадке нет секции депарафинизации</h3>'+
      '<p>Гидроочистка 2.04 снижает серу. Для зимнего и арктического топлива нужна дополнительная секция, которая преобразует парафины. Установите комбинированный блок, подведите дизельную фракцию и водород, подключите выходы к парку.</p>'+
      '<button type="button">Построить гидроочистку и депарафинизацию ДТ</button></div>';
    host.querySelector('button').onclick=onBuild;
    return;
  }
  let plan=world.dieselPlan,reserve=needsSeasonalReserve(world);
  const defaults=ref?referenceDefaults:{months:coldMonths};
  const start=plan??defaults;
  const find=s=>host.querySelector(s);
  host.innerHTML='<div class="bp-grid"><div class="bp-panel"><h3>Сезонная программа завода</h3>'+
    '<p>Гидроочистка → депарафинизация или летний обход → '+(ref?'смешение → ':'')+'товарный парк</p>'+
    '<p>'+(ref?'Оба заказа распределяются поровну по выбранным месяцам. Реактор готовит низкозастывающий компонент для смешения. Из оставшегося сырья выпускается летнее ДТ.':
    'В выбранные месяцы сначала выпускается арктическое ДТ, затем зимнее. После выполнения заказа и вне сезона гидрогенизат поступает в обход реактора на выпуск летнего ДТ.')+'</p>'+
    '<form id="dt-plan"><div class="dt-input">'+keys.slice(1).map(k=>'<label>'+grades[k]+', ттг<input name="'+k+'" type="number" min="0" max="10000000" step="any" inputmode="decimal" required value="'+(start[k]==null?'':start[k]/1000)+'"></label>').join('')+'</div>'+
    '<p>Месяцы работы секции · 1 ттг = 1 000 т за год</p><div class="dt-months">'+labels.map((s,i)=>'<label><input type="checkbox" name="months" value="'+(i+1)+'" '+(start.months.includes(i+1)?'checked':'')+'><span>'+s+'</span></label>').join('')+'</div>'+
    (reserve?'<label class="dt-reserve"><input type="checkbox" required> Разрешить расширение секций ДТ, водорода, ОЗХ и линий под пиковые нагрузки. Изменятся смета и настройки оптимизации.</label>':'')+
    '<div class="dt-actions"><button type="submit" class="primary">Применить программу</button>'+
    '<button type="button" id="dt-reset">'+(ref?'Базовый план':'Авто')+'</button></div></form>'+
    '<p id="dt-mode" role="status"></p><details><summary>Какие свойства меняются</summary>'+
    '<p>При реакции парафинов с водородом улучшается фильтруемость. Более глубокое превращение увеличивает выход лёгких продуктов и расход H₂. При обходе эти затраты секции равны нулю.</p>'+
    '<p>Пределы по фильтруемости и помутнению, °C. Зимнее класса 2 — −32 и −22. Арктическое класса 4 — −44 и −34. Расчётные свойства требуют подтверждения анализом партии. Проверить компоненты можно в «Пробе партии».</p></details></div>'+
    '<div class="bp-panel"><h3>Выпуск за год · тыс. т</h3><div id="dt-result" aria-live="polite"></div></div></div>';
  const status=find('#dt-mode'),form=find('#dt-plan'),result=find('#dt-result');
  const mode=()=>plan?'Применены годовые цели. Ноль отключает выпуск соответствующей марки.':ref?
    'Действует прежняя непрерывная программа. Базовый план заполнит поля для сезонного расчёта.':
    'Авто · январь — арктическое, остальные месяцы с ноября по март — зимнее, с апреля по октябрь — летнее. Объёмы определяет загрузка.';
  status.textContent=mode();
  const dirty=new Set();
  form.oninput=e=>{dirty.add(e.target.name);status.textContent='Есть изменения. Для пересчёта примените программу.';};
  let last;
  function refresh(){
    const forecast=annual();
    if(!forecast){
      const step=progress();
      result.textContent=typeof step==='string'?'Ошибка расчёта. '+step:'Рассчитываем год по схеме · '+number.format(step)+' %';
      last=null;
      return;
    }
    if(forecast===last)return;
    last=forecast;
    const {months:rows,note}=forecast.dieselCampaign??{};
    if(!rows?.length){result.textContent='Нет данных о выпуске. Проверьте состав и подключение установки.';return;}
    if(!plan&&!ref)for(const key of keys.slice(1))if(!dirty.has(key))form.elements[key].value=Math.round(sum(rows,key))/1000;
    result.innerHTML=chart(rows,plan);
    const sales=periodReport(forecast,'year',0).sales.filter(s=>s.material===M.diesel||s.material===M.finishedDiesel);
    const tonnes=sales.reduce((a,s)=>a+s.tonnes,0);
    const industrial=sales.filter(s=>s.marketId==='industrialDistillate').reduce((a,s)=>a+s.tonnes,0);
    const message=document.createElement('p');
    message.textContent='Отгружено '+kt(tonnes)+' тыс. т ДТ, в том числе промышленным потребителям '+kt(industrial)+' тыс. т. На отгрузку влияют запасы и фактическое качество партий.';
    result.append(message);
    if(note||!rows.some(r=>r.summerT+r.winterT+r.arcticT)||plan&&keys.slice(1).some(k=>sum(rows,k)<plan[k]-1)){
      const warning=document.createElement('p');
      warning.className='dt-warning';
      warning.textContent=note||'Проверьте подачу сырья и водорода, загрузку и отвод продуктов. При нехватке времени добавьте месяцы работы.';
      result.prepend(warning);
    }
  }
  function resetFields(value){
    for(const box of form.elements.months)box.checked=value.months.includes(+box.value);
    for(const k of keys.slice(1))form.elements[k].value=value[k]==null?'':value[k]/1000;
  }
  function apply(value){
    try{
      onApply(value,reserve);
      find('.dt-reserve')?.remove();
      reserve=false;plan=value;dirty.clear();
      status.textContent=mode();
      refresh();
    }catch(e){status.textContent=e.message;}
  }
  form.onsubmit=e=>{
    e.preventDefault();
    try{
      const months=Array.from(form.elements.months).filter(b=>b.checked).map(b=>+b.value);
      apply(dieselPlan({months,winterT:form.elements.winterT.valueAsNumber*1000,arcticT:form.elements.arcticT.valueAsNumber*1000}));
    }catch(err){status.textContent=err.message;}
  };
  find('#dt-reset').onclick=()=>{
    resetFields(defaults);
    if(ref)status.textContent='Базовые значения заполнены. Нажмите «Применить программу».';
    else apply(null);
  };
  host.addEventListener('studyupdated',refresh);
  refresh();
}

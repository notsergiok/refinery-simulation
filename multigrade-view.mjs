import {displayNumber} from './display-number.mjs';
import {escapeText as esc} from './inspector-notes.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {fuelLabels,gasolineRons} from './model/fuel-classes.mjs';
import {optimizeGasolinePool,gasolinePriceIndices} from './multigrade.mjs';
import {gasolineReceipts} from './gasoline-receipts.mjs';
import {blendTanks} from './blend-planner.mjs';
import {periodReport} from './game-ledger.mjs';

const number=displayNumber({maximumFractionDigits:3});
const fmt=x=>!Number.isFinite(x)?'—':x>0&&x<.0005?'&lt;0,001':number.format(x);
const quantity=(name,label,value='')=>'<input type="text" data-prop="'+name+'" inputmode="decimal" aria-label="'+label+'" value="'+value+'">';
const grid=(head,rows)=>'<div class="mg-scroll"><table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+
  '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
function read(row,key,otherwise){
  const input=row.querySelector('[data-prop="'+key+'"]'),raw=input.value.trim();
  if(!raw&&otherwise!=null)return otherwise;
  if(!/^\d*([.,]\d+)?$/.test(raw))throw Error('Укажите неотрицательное число в поле «'+input.getAttribute('aria-label')+'».');
  return Number(raw.replace(',','.'));
}
const choices=[['mtbe',116,740,2],['alkylate',97,700,2],['reformate',100,795,2],['isomerate',88,670,2],['toluene',120,867,1]];
const gradeRow=ron=>['АИ-'+ron,
  '<select aria-label="Класс АИ-'+ron+'">'+[5,4,3,2].map(k=>'<option value="K'+k+'">К'+k+'</option>').join('')+'</select>',
  quantity('min','Минимум АИ-'+ron,0),quantity('max','Максимум АИ-'+ron),
  quantity('price','Индекс АИ-'+ron,Math.round(gasolinePriceIndices[ron]*100)),
  '<button type="button" data-duplicate="'+ron+'" aria-label="Добавить другой класс АИ-'+ron+'">+ Класс</button>'];
function results(plan){
  if(plan.status!=='optimal')return '<p data-state="fail">'+(plan.status==='infeasible'?
    'Заданные минимумы недостижимы. Уменьшите их или проверьте доступные компоненты и требования по классам.':
    'Не удалось подтвердить решение с нужной точностью. Проверьте границы объёмов.')+'</p>';
  const grades=plan.grades;
  const stat=(title,v)=>'<span>'+title+'<b>'+fmt(v)+'</b></span>';
  const passport=['ron','mon','densityKgM3','sulfurMgKg','benzeneVolPct','aromaticsVolPct','olefinsVolPct','oxygenWtPct','vaporPressureKPa'];
  const rows=grades.map(g=>['АИ-'+g.ron+' · К'+g.ecoClass.slice(1),'<b>'+fmt(g.tonnes)+'</b>',...passport.map(k=>fmt(g.quality?.[k]))]);
  const material=plan.lots.map((lot,i)=>[esc(lot.label)+'<small>'+esc(lot.tank??lot.nodeId??'')+'</small>',fmt(lot.available),
    ...grades.map(g=>fmt(g.portions[i]?.taken)),fmt(lot.left)]);
  return '<div class="bp-stats">'+stat('Доступно, т',plan.available)+stat('Выпуск по плану, т',plan.total)+stat('Остаток, т',plan.left)+'</div>'+
    (plan.total>0?'':'<p data-state="fail">Из этого набора с заданными ограничениями выпуск равен нулю. Проверьте состав, октановое число и доступность компонентов.</p>')+
    grid(['Марка','Тонн','ИОЧ','МОЧ','Плотн.','Сера','Бензол','Аром.','Олеф.','Кисл.','ДНП'],rows)+
    '<p>Плотность в кг/м³, сера в мг/кг, кислород в % масс., бензол, ароматика и олефины в % об., ДНП в кПа.</p>'+
    '<h3>Распределение компонентов, т</h3>'+grid(['Поток','Доступно',...grades.map(g=>'АИ-'+g.ron+' · К'+g.ecoClass.slice(1)),'Остаток'],material)+
    (plan.estimated.length?'<p>По крайней мере в одной пробе использованы оценки для следующих показателей — '+
      plan.estimated.map(k=>esc(fuelLabels[k]??k)).join(', ')+'.</p>':'');
}
export function mountMultigrade(root,world,annual){
  const tanks=blendTanks(world,'ai-92');
  const receipts=annual?gasolineReceipts(annual,periodReport(annual,'year',0)):{lots:[],excluded:[]};
  const find=q=>root.querySelector(q);
  root.innerHTML='<div class="bp-filters"><label>Компоненты<select id="mg-source"><option value="feed">На входе в смешение · 360 суток</option>'+
    '<option value="tanks">В резервуарах · на дату снимка</option></select></label>'+
    '<label>Цель<select id="mg-objective"><option value="volume">Сначала тоннаж, затем стоимость</option>'+
    '<option value="value">Сначала стоимость, затем тоннаж</option></select></label></div>'+
    '<section class="bp-panel"><div class="bp-head"><h3>Задание по маркам</h3><label>Сезон<select id="mg-season">'+
    '<option value="summer">Лето</option><option value="winter">Зима</option></select></label></div>'+
    '<div id="mg-grades">'+grid(['Марка','Экокласс','Минимум, т','Максимум, т','Индекс цены за т',''],gasolineRons.map(gradeRow))+'</div>'+
    '<p>Пустой максимум снимает ограничение спроса. Ноль исключает заказ. К одной марке можно добавить другие классы. Начальные цены условные. АИ-100 — сценарий с ИОЧ ≥ 100 и МОЧ ≥ 88.</p>'+
    '<details><summary>Проверить дополнительную закупку</summary>'+grid(['Проба','Тонн','ИОЧ','кг/м³','Сера, мг/кг'],[[
      '<select id="mg-extra" aria-label="Компонент закупки">'+choices.map(([k])=>'<option value="'+k+'">'+esc(MATERIALS[M[k]])+'</option>').join('')+'</select>',
      quantity('mass','Дополнительная закупка, т',0),quantity('ron','ИОЧ закупки'),quantity('density','Плотность закупки'),quantity('s','Сера закупки')]])+
    '<p>Для примера подставлены ориентировочные свойства. Уточните их по паспорту партии. Затраты на закупку в целевой функции не учитываются.</p></details>'+
    '<div class="bp-tools"><button type="button" class="action" id="mg-solve">Рассчитать программу</button></div>'+
    '<p id="mg-note"></p><div id="mg-result" aria-live="polite"></div></section>'+
    '<p>Расчёт предполагает возможность совместного использования компонентов разных линий. Состав каждой линии усреднён за выбранный период. Общий лимит отдельных добавок — 10 % масс. Требуется лабораторная проверка. Расчёт не меняет схему, запасы и продажи.</p>';
  if(!receipts.lots.length&&tanks.length)find('#mg-source').value='tanks';
  const extra=find('#mg-extra'),output=find('#mg-result');
  const orders=find('#mg-grades tbody');
  [...orders.rows].forEach((row,i)=>row.dataset.ron=gasolineRons[i]);
  orders.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const row=button.closest('tr'),ron=row.dataset.ron;
    if(button.hasAttribute('data-duplicate')){
      const used=[...orders.rows].filter(r=>r.dataset.ron===ron).map(r=>r.querySelector('select').value);
      const next=['K5','K4','K3','K2'].find(k=>!used.includes(k));
      if(!next||used.length>=4){output.textContent='Для марки уже заданы четыре класса.';return;}
      const copy=row.cloneNode(true);
      copy.querySelector('select').value=next;
      copy.querySelector('[data-prop=min]').value=0;
      copy.querySelector('[data-prop=max]').value='';
      copy.querySelector('button').outerHTML='<button type="button" aria-label="Удалить дополнительный класс АИ-'+ron+'">Удалить</button>';
      row.after(copy);
    }else row.remove();
    root.oninput();
  };
  function fill(){
    const [,ron,density,s]=choices[extra.selectedIndex];
    for(const [k,x] of Object.entries({ron,density,s}))find('[data-prop="'+k+'"]').value=x;
  }
  function solve(){
    const feed=find('#mg-source').value==='feed',lots=(feed?receipts.lots:tanks).slice();
    find('#mg-note').textContent=feed?(!annual?'Годовой расчёт ещё не готов. Откройте смешение после его завершения.':
      'Взята подача на границе смешения без повторного учёта базы перед дозатором. '+(annual.forecastApproximation?'Годовой режим оценочный. ':'')+
      (receipts.excluded.length?'Исключено потоков с неполным анализом — '+receipts.excluded.length+'.':'')):
      'Взяты только доступные ёмкости с анализом. Годовая подача в запас не входит.';
    try{
      const grades=[...orders.rows].map(row=>({ron:Number(row.dataset.ron),ecoClass:row.querySelector('select').value,
        min:read(row,'min',0),max:read(row,'max',Infinity),price:read(row,'price')}));
      const mass=read(root,'mass',0);
      if(mass>0)lots.push({material:extra.value,label:MATERIALS[M[extra.value]],tank:'Сценарная закупка',available:mass,
        quality:{ron:read(root,'ron'),densityKgM3:read(root,'density'),sulfurMgKg:read(root,'s')}});
      if(!lots.length){output.textContent='Нет компонентов для смешения. Выберите другой источник или задайте пробную закупку.';return;}
      const plan=optimizeGasolinePool(lots,{grades,season:find('#mg-season').value,objective:find('#mg-objective').value});
      output.innerHTML=results(plan);
    }catch(error){output.textContent=error.message;}
  }
  root.oninput=()=>{output.textContent='Задание изменено. Нажмите «Рассчитать программу».';};
  extra.onchange=fill;
  find('#mg-source').onchange=solve;
  find('#mg-solve').onclick=solve;
  fill();solve();
}

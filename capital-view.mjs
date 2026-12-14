import {displayNumber} from './display-number.mjs';
import {fallbackQuote,fetchCbrRate} from './cbr-rate.mjs';
import {moscowDate} from './cbr-series.mjs';
import {formatUsdMillion,plantEstimate} from './construction.mjs';
import {formatAnnual} from './capacity-units.mjs';
import {escapeText as esc} from './inspector-notes.mjs';

const exchangeRate=displayNumber({minimumFractionDigits:4,maximumFractionDigits:4});
const usd=n=>formatUsdMillion(n,{unit:true});
const sources={benchmark:'Публикация',analogue:'Аналог',model:'Оценка проекта',composite:'По секциям'};
const panels=new WeakMap(),jobs=new WeakMap();

function item(row){
  const base=row.method==='model'?'':row.sourceLabel+' · ';
  const q=row.count>1?row.count+' × ':'';
  return '<li><div><span>'+esc(row.label)+'</span><b>'+usd(row.usdMillion)+'</b></div>'+
    '<small>'+sources[row.method]+' · '+esc(base)+row.basisYear+' г.</small>'+
    '<small>'+q+formatAnnual(row.capacityTph)+' · база '+formatAnnual(row.referenceTph)+'</small></li>';
}
function describe(panel,world){
  const fx=world.capitalFx??fallbackQuote;
  const date=fx.asOf.split('-').reverse().join('.');
  const status=jobs.has(world)?'Запрос данных…':fx.source==='cbr'?'Банк России':
    fx.automatic?'Резерв проекта':'Встроенные данные ЦБ';
  panel.querySelector('#capital-auto').checked=jobs.has(world)||!!fx.automatic;
  panel.querySelector('#capital-refresh').disabled=jobs.has(world);
  panel.querySelector('#capital-rate').textContent=exchangeRate.format(fx.rate)+' ₽/$';
  panel.querySelector('#capital-status').textContent=status+' · с 01.01 по '+date+' · '+fx.days+' дн.';
}

// The editable design may be replaced while a request or a study is running.
// Never apply a response to another site, or reset the user's price draft.
export async function updateCapitalRate(world,automatic,commit){
  jobs.get(world)?.abort();
  const paint=()=>{const el=panels.get(world);if(el?.isConnected)describe(el,world);};
  let quote=fallbackQuote;
  if(automatic){
    const job=new AbortController();
    jobs.set(world,job);
    paint();
    quote=await fetchCbrRate({signal:job.signal});
    if(job.signal.aborted)return;
    const cached=world.capitalFx;
    if(quote.source==='bundled'&&cached?.asOf>quote.asOf)quote={...cached,source:'bundled'};
  }
  jobs.delete(world);
  const next={...quote,automatic};
  if(JSON.stringify(world.capitalFx)!==JSON.stringify(next))commit(world,next);
  paint();
}
export function syncCapitalRate(world,commit,force=false){
  if(!world.capitalFx?.automatic||jobs.has(world))return;
  if(force||world.capitalFx.asOf!==moscowDate())return updateCapitalRate(world,true,commit);
}
export function renderCapital(panel,world,commit){
  const cost=plantEstimate(world);
  const row=(name,value)=>'<div class="cap-row"><span>'+name+'</span><b>'+usd(value)+'</b></div>';
  const missing=cost.unpriced.length;
  panel.innerHTML='<h3>Строительство НПЗ</h3>'+
    '<div class="cap-total" id="capital-total">'+usd(cost.total)+'</div>'+
    '<p>Цены 2026 года</p>'+
    row('Установки',cost.processes)+row('Инфраструктура',cost.offsites)+row('Связи между объектами',cost.pipes)+
    (missing?'<p class="pr-loss">Вне сметы · '+missing+' без оценки</p>':'')+
    '<details><summary>Смета по объектам · '+cost.rows.length+'</summary>'+
    '<p>База мощности по основному сырью. Дефлятор США за 2026 год предварительный.</p>'+
    '<ul>'+cost.rows.sort((a,b)=>b.usdMillion-a.usdMillion).map(item).join('')+
    cost.unpriced.map(name=>'<li>'+esc(name)+' · без оценки</li>').join('')+'</ul>'+
    '<a href="https://github.com/notsergiok/refinery-simulation/blob/main/docs/construction.md" target="_blank" rel="noopener noreferrer">Методика и источники ↗</a></details>'+
    '<div class="cap-row"><span>Средний курс с января</span><b id="capital-rate"></b></div>'+
    '<p id="capital-status" role="status"></p>'+
    '<div class="cap-row"><label><input type="checkbox" id="capital-auto">Автообновление ЦБ РФ</label>'+
    '<button type="button" id="capital-refresh" title="Включить автообновление и запросить данные ЦБ РФ">Обновить</button></div>';
  panels.set(world,panel);
  describe(panel,world);
  panel.querySelector('#capital-auto').onchange=e=>updateCapitalRate(world,e.target.checked,commit);
  panel.querySelector('#capital-refresh').onclick=()=>updateCapitalRate(world,true,commit);
}

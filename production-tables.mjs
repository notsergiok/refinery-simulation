import {displayNumber} from './display-number.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {escapeText as esc} from './inspector-notes.mjs';
import {families,materialFamily,gradeName} from './sankey.mjs';
import {totalT,crudeT,modeNames} from './production-options.mjs';

const n=displayNumber({maximumFractionDigits:2});
const pct=displayNumber({maximumFractionDigits:1});
const whole=displayNumber({maximumFractionDigits:0});
export const tonnes=x=>Math.abs(x)<1&&x!==0?n.format(x):whole.format(x);
export function rubles(value){
  const v=Math.abs(value);
  return v>=1e9?n.format(value/1e9)+' млрд ₽':v>=1e6?n.format(value/1e6)+' млн ₽':whole.format(value)+' ₽';
}
const signed=(x,format)=>(x>0?'+':'')+format(x);
const color=m=>m===M.cokerHeavy?'#eb99dd':families[materialFamily(m)].color;
function delta(d,fmt,good=1){
  if(Math.abs(d)<.001)return '<span class="pg-dim">—</span>';
  return '<span class="'+(good*d>0?'pg-up':'pg-down')+'">'+signed(d,fmt)+'</span>';
}
const metrics=[
  ['Опер. результат',x=>x.money.operatingResult,rubles],
  ['Выручка',x=>x.money.revenue,rubles],
  ['Приём нефти',x=>crudeT(x.purchases),x=>tonnes(x)+' т'],
  ['Отгрузка',x=>totalT(x.sales),x=>tonnes(x)+' т']
];
export function kpis(base,variant){
  return metrics.map(([label,calc,format])=>{
    const x=base?calc(base):null,y=variant?calc(variant):x;
    return '<div><span>'+label+'</span><strong>'+ (y==null?'…':format(y))+'</strong>'+
      (variant&&base?'<small>'+delta(y-x,format)+' <span>к базе</span></small>':'')+'</div>';
  }).join('');
}
function gradeTotals(data,key){
  const groups=new Map();
  for(const row of data?.[key]??[]){
    const m=row.material;
    const item=groups.get(m)??{material:m,tonnes:0,rubles:0};
    item.tonnes+=row.tonnes;
    item.rubles+=key==='sales'?row.revenue:row.purchaseRubles;
    groups.set(m,item);
  }
  return groups;
}
function splitBar(data,label,materials){
  const sales=gradeTotals(data,'sales');
  const total=totalT(data.sales);
  const parts=materials.map(m=>{
    const t=sales.get(m)?.tonnes??0;
    if(!(t>0))return '';
    const share=100*t/total;
    return '<i style="width:'+share+'%;background:'+color(m)+'" title="'+esc(MATERIALS[m])+' · '+tonnes(t)+' т · '+pct.format(share)+' %">'+(share>=9?pct.format(share)+' %':'')+'</i>';
  });
  return '<div class="pg-composition"><small>'+label+'</small><div>'+(total?parts.join(''):'Нет отгрузки')+'</div></div>';
}
export function comparison(base,plan,actual,tab,units){
  if(!base)return '';
  const variant=actual??plan;
  const order=Array.from(new Set([base,plan,actual].flatMap(x=>(x?.sales??[]).map(r=>r.material))));
  const values=gradeTotals(variant??base,'sales');
  order.sort((a,b)=>(values.get(b)?.tonnes??0)-(values.get(a)?.tonnes??0));
  const mix='<div class="pg-mix"><h3>Структура отгрузки</h3>'+splitBar(base,'База',order)+
    (variant?splitBar(variant,actual?'Проверка':'План',order):'')+
    '<div class="pg-key">'+order.map(m=>'<span><i style="background:'+color(m)+'"></i>'+esc(gradeName(m))+'</span>').join('')+'</div></div>';
  const table=makeTable(base,plan,actual,tab,units);
  return mix+'<div class="pg-twrap"><table><thead><tr>'+table.head.map(v=>'<th>'+esc(v)+'</th>').join('')+
    '</tr></thead><tbody>'+table.rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+
    '</tbody></table></div>'+(!table.rows.length?'<p class="pg-hint">За расчётный год нет данных для выбранного раздела.</p>':'')+
    (tab==='groups'?'<p class="pg-hint">Загрузка по основному сырью за 8 640 часов. Режим относится ко всем технологическим процессам выбранного блока.</p>':'');
}
// A ledger stores one sale per month and commercial lot. On the annual
// comparison keep different terminals, contracts and quality tiers separate.
// Never display an unknown sulfur assay as zero or extrapolate partial data.
function annualLots(sales){
  const lots=new Map();
  for(const sale of sales){
    if(!(sale.tonnes>0))continue;
    const q=sale.quality;
    const key=JSON.stringify([sale.terminalId??sale.nodeId??sale.terminal,sale.material,
      sale.marketId,sale.channel,sale.grade,q?.productGrade]);
    if(!lots.has(key))lots.set(key,{...sale,tonnes:0,revenue:0,sulfurSum:0});
    const lot=lots.get(key);
    lot.tonnes+=sale.tonnes;
    lot.revenue+=sale.revenue;
    const sulfur=q?.sulfurMgKg??(Number.isFinite(q?.sulfurWtPct)?q.sulfurWtPct*10000:NaN);
    lot.sulfurSum+=sulfur*sale.tonnes;
  }
  return Array.from(lots.values()).filter(s=>s.tonnes>.00001).sort((a,b)=>b.tonnes-a.tonnes);
}
function makeTable(base,plan,actual,tab,units){
  const stages=[base,plan,actual].filter(Boolean);
  const cols=['База','План','Проверка'].slice(0,stages.length);
  const head=[],rows=[];
  function numbers(values,fmt,invert=1){
    const list=values.map(fmt);
    if(plan)list.push(delta(values.at(-1)-values[0],fmt,invert));
    return list;
  }
  function titles(title){
    head.push(title,...cols);
    if(plan)head.push('Δ к базе');
  }
  if(tab==='sales'||tab==='purchases'){
    const tables=stages.map(data=>gradeTotals(data,tab));
    const mats=Array.from(new Set(tables.flatMap(m=>[...m.keys()])));
    const grades=m=>tables.map(t=>t.get(m)?.tonnes??0);
    mats.sort((a,b)=>Math.max(...grades(b))-Math.max(...grades(a)));
    titles((tab==='sales'?'Отгрузка':'Поступление')+', т/год');
    head.push('₽/т',tab==='sales'?'Выручка':'Затраты');
    const peak=Math.max(...mats.flatMap(grades),1);
    for(const m of mats){
      const end=tables.at(-1).get(m);
      const bar='<div class="pg-bar"><i style="width:'+100*(end?.tonnes??0)/peak+'%;background:'+color(m)+'"></i></div>';
      rows.push([esc(MATERIALS[m])+bar,...numbers(grades(m),tonnes),end?.tonnes?whole.format(end.rubles/end.tonnes):'—',rubles(end?.rubles??0)]);
    }
    if(mats.length)rows.push(['<b>Итого</b>',...numbers(stages.map(s=>totalT(s[tab])),tonnes),'',rubles(stages.at(-1).money[tab==='sales'?'revenue':'purchases'])]);
  }else if(tab==='groups'){
    titles('Загрузка, %');
    head.push(plan?'Целевой режим':'Режим');
    for(const g of plan?.groups??base.groups){
      const unit=units.find(u=>u.id===g.id),target=unit?.mode==='fixed'?'fixed':(g.mode??unit?.mode);
      const values=stages.map(s=>100*(s.groups.find(k=>k.id===g.id)?.load??0));
      rows.push([esc(g.label)+'<small>'+esc(g.id)+'</small>',...numbers(values,x=>n.format(x)),
        '<span class="pg-mode" title="'+esc(unit?.targets[target]??'')+'">'+(plan&&unit&&unit.mode!==target?modeNames[unit.mode]+' → ':'')+(modeNames[target]??'—')+'</span>']);
    }
  }else if(tab==='money'){
    titles('За модельный год');
    for(const [title,key,good] of [['Выручка','revenue',1],['Сырьё и ресурсы','purchases',-1],['Эксплуатация','operating',-1],['Операционный результат','operatingResult',1]]){
      rows.push([title,...numbers(stages.map(s=>s.money[key]),rubles,good)]);
    }
  }else{
    head.push('Поток','Марка или рынок','Масса, т/год','Сера, мг/кг','₽/т');
    for(const s of annualLots(stages.at(-1).sales)){
      const sulfur=s.sulfurSum/s.tonnes;
      const terminal=s.terminal?'<small>'+esc(s.terminal)+'</small>':'';
      rows.push([esc(MATERIALS[s.material])+terminal,esc(s.channel??s.marketId??'—'),tonnes(s.tonnes),
        Number.isFinite(sulfur)?n.format(sulfur):'—',whole.format(s.revenue/s.tonnes)]);
    }
  }
  return {head,rows};
}

import {MATERIALS} from './scenario-data.mjs';

export const flowNames={incoming:'Из линии в аппарат',outgoing:'Из аппарата в линию',received:'Внешнее поступление',
  sold:'Отгрузка',offsite:'Передача на ОЗХ',removed:'Демонтаж',consumed:'Сырьё процесса',produced:'Продукт процесса'};
const incoming=new Set(['incoming','received']),outgoing=new Set(['outgoing','sold','offsite','removed']);
export const cuts=['< 100 °C','100–180 °C','180–240 °C','240–360 °C','360–540 °C','≥ 540 °C'];
const qualityHead=['Сера, мг/кг','Плотность, кг/м³','Температура, °C','Давление, бар абс.','Цетановое','Октановое'];
const qualityFields=['sulfurMgKg','densityKgM3','temperatureC','pressureBar','cetane','ron'];

// Grade shares are calculated before applying filters, for the same line,
// direction and period. A second pipe carrying the same grade stays distinct.
export function streamEntries(streams,direction='all',material='all'){
  const groups=new Map();
  const identity=s=>JSON.stringify([s.direction,s.edgeId??null,s.nodeId??null,s.from??null,s.to??null,s.marketId??null]);
  for(const s of streams){const id=identity(s);groups.set(id,(groups.get(id)??0)+s.tonnes);}
  return streams.filter(s=> s.tonnes>0 && (material==='all'||String(s.material)===String(material)) &&
    (direction==='all' || direction==='lines'&&s.edgeId!=null || direction==='external'&&!s.edgeId&&['received','sold','removed','offsite'].includes(s.direction) || direction==='in'&&incoming.has(s.direction) || direction==='out'&&outgoing.has(s.direction) ||
      direction==='reaction'&&['consumed','produced'].includes(s.direction)))
    .map(s=>({stream:s,share:s.tonnes/groups.get(identity(s))}))
    .sort((a,b)=>b.stream.tonnes-a.stream.tonnes || String(a.stream.edgeId??'').localeCompare(String(b.stream.edgeId??'')) || a.stream.material-b.stream.material);
}
function endpoint(s,side){
  const label=s[side+'Label'],group=s[side+'GroupLabel'],id=s[side];
  if(label || id)return [group,[label,id].filter((v,j,arr)=>v && arr.indexOf(v)===j).join(' · ')].filter(Boolean).join(' / ');
  const local=[s.nodeLabel,s.nodeId].filter((v,j,arr)=>v&&arr.indexOf(v)===j).join(' · ');
  if(side==='from'){
    if(s.direction==='received')return s.counterparty??'Внешняя поставка';
    if(s.direction==='produced')return 'Превращение в аппарате';
    return local||'—';
  }
  if(s.direction==='consumed')return 'Превращение в аппарате';
  if(s.direction==='sold')return s.channel??'За границу НПЗ';
  if(s.direction==='offsite')return 'Собственные нужды / отвод';
  if(s.direction==='removed')return 'Демонтаж';
  return local||'—';
}
export function attachStreamTable(parent,ui){
  const {el,select,table,replaceRows,unit,pct,options,openNode}=ui;
  const filters=el('div');filters.className='period-selectors stream-selectors';
  const [dl,direction]=select('Направление','direction',[['all','Все'],['lines','Только физические линии'],['external','Внешние операции'],['in','Поступление'],['out','Вывод'],['reaction','Превращения']]);
  const [ml,material]=select('Материал','material',[['all','Все материалы']]);
  const [ql,quality]=select('Состав и качество','assay',[['properties','Свойства'],['tbp','Разгонка TBP, мас. %']]);
  filters.append(dl,ml,ql);parent.append(filters);
  const note=el('p');note.className='period-note';parent.append(note);
  let rows=[],lastInputs=null,limit=35,gradeSignature='';
  const tableHost=el('div');parent.append(tableHost);
  const more=el('button');more.type='button';more.dataset.ledgerMore='';more.className='ledger-more';parent.append(more);
  function paint(){
    if(!lastInputs)return;
    const {streams,available}=lastInputs;
    filters.hidden=!available;tableHost.hidden=!available;more.hidden=true;
    if(!available){note.textContent='За этот интервал архив физических потоков отсутствует.';return;}
    const grades=[...new Set(streams.map(s=>s.material))].sort((a,b)=>(MATERIALS[a]??'').localeCompare(MATERIALS[b]??'','ru'));
    if(gradeSignature!==grades.join(',')){
      options(material,[['all','Все материалы'],...grades.map(i=>[String(i),MATERIALS[i]??String(i)])]);
      gradeSignature=grades.join(',');
    }
    const showCuts=quality.value==='tbp',picked=streamEntries(streams,direction.value,material.value);
    const heads=['Движение','Линия / аппарат','Откуда','Куда','Материал','Масса, т','Доля, %',...(showCuts?cuts:qualityHead)];
    const key=heads.join('|');
    if(tableHost.dataset.heads!==key){tableHost.replaceChildren();rows=table(tableHost,'lines','Потоки и анализы за период',heads);tableHost.dataset.heads=key;}
    note.textContent=showCuts?'Разгонка показывает массовые доли шести температурных фракций. Прочерк означает, что фракционный анализ отсутствует.':
      'Доля показывает массу сорта в данном потоке и направлении за период. Анализы взвешены по прошедшим партиям. Прочерк означает отсутствие измерения.';
    function link(s,side){
      const text=endpoint(s,side),id=s[side];
      if(!id)return text;
      const btn=el('button',text);btn.type='button';btn.className='period-endpoint';
      btn.dataset.ledgerEndpoint=id;btn.title='Открыть отчёт аппарата за этот интервал';btn.onclick=()=>openNode(id);return btn;
    }
    replaceRows(rows,picked.slice(0,limit).map(({stream:s,share})=>{
      const renamed=Number.isInteger(s.carriedMaterial)&&Number.isInteger(s.acceptedMaterial)&&s.carriedMaterial!==s.acceptedMaterial;
      const materialName=renamed?MATERIALS[s.carriedMaterial]+' → '+MATERIALS[s.acceptedMaterial]:MATERIALS[s.material]??String(s.material);
      const q=s.quality??{},details=showCuts?cuts.map((_,i)=>Number.isFinite(q.tbpFractions?.[i])?pct(q.tbpFractions[i]*100):'—'):
        qualityFields.map(k=>k==='sulfurMgKg'?pct(q[k]):unit(q[k]));
      return {attrs:{material:s.material,line:s.edgeId??'',direction:s.direction},cells:[flowNames[s.direction]??s.direction,
        s.edgeId?[s.edgeLabel,s.edgeId].filter((v,j,arr)=>v && arr.indexOf(v)===j).join(' · '):s.nodeLabel??s.nodeId??'—',
        link(s,'from'),link(s,'to'),materialName,unit(s.tonnes),pct(100*share),...details]};
    }),streams.length?'Нет потоков, соответствующих фильтрам.':'За этот период зарегистрированного движения не было.');
    if(picked.length>limit){more.hidden=false;more.textContent='Ещё '+Math.min(35,picked.length-limit)+' из '+(picked.length-limit);}
  }
  for(const s of [direction,material,quality])s.onchange=()=>{limit=35;paint();};
  more.onclick=()=>{limit+=35;paint();};
  return {update(streams,available,reset=false){
    if(reset){limit=35;direction.value='all';material.value='all';}
    lastInputs={streams,available};paint();
  }};
}

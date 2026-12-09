import { M, MATERIALS } from './scenario-data.mjs';
import { makeStream } from './model/quality.mjs';
import { crudeAssays } from './model/assays.mjs';
import { gameProcessSpec } from './game-process.mjs';
import { getOperatingCase, inventoryQuality } from './engine.mjs';
import { escapeText } from './inspector-notes.mjs';

const names = Object.keys(M);
const num = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const precision = new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:4});
const labels = { low:'Мягкий', normal:'Штатный', high:'Жёсткий' };
const phase = {liquid:'Жидкость',gas:'Газ',solid:'Твёрдая фаза'};
const kv=(label,value)=>'<div class="kv"><span>'+escapeText(label)+'</span><strong>'+escapeText(String(value))+'</strong></div>';
const val=(n,unit)=>Number.isFinite(n)?precision.format(n)+' '+unit:'—';

export function operatingControls(group,nodes) {
  if (!group || !nodes.some(n=>n.recipe && gameProcessSpec(n.type,n.key))) return '';
  const mode=group.operatingMode??'normal';
  return '<section class="model-section"><label class="model-field" for="process-mode">Технологический режим<select id="process-mode">'+
    Object.entries(labels).map(([v,label])=>'<option value="'+v+'" '+(v===mode?'selected':'')+'>'+label+'</option>').join('')+
    '</select></label><div id="operating-readout"></div></section>';
}
export function operatingReadout(world,group,nodes) {
  const cases=nodes.filter(n=>n.recipe && (!n.recipe.coupled || n.recipe.primaryBasis>0));
  const rows=[];
  for(const node of cases) {
    const spec=gameProcessSpec(node.type,node.key);
    if(!spec)continue;
    const calc=getOperatingCase(world,node);
    const point=spec.modes?.[group.operatingMode??'normal'];
    if(point) {
      rows.push(kv(node.label, val(point.temperatureC,'°C')+' · '+val(point.pressureBar,'бар абс.')));
      if(Number.isFinite(point.minLoad) && Number.isFinite(point.maxLoad) && node.nominalRate>0) {
        const actual=num.format(100*node.rate/node.nominalRate);
        rows.push(kv('Загрузка · паспортный диапазон',actual+' % · '+num.format(100*point.minLoad)+'–'+num.format(100*point.maxLoad)+' %'));
      }
    }
    if(calc?.error)rows.push('<p class="quiet">'+escapeText(calc.error)+'</p>');
    if(calc?.energy && node.rate>0) {
      const tph=node.rate*3600,energy=calc.energy;
      rows.push('<div class="duty-strip" aria-label="Ресурсы аппарата">'+
        ['heatingMW','coolingMW','electricityMW'].map((key,i)=>'<span>'+['Нагрев','Отвод тепла','Электричество'][i]+' <b>'+
          val(energy[key]*tph,'МВт')+'</b></span>').join('')+'</div>');
    }
  }
  return rows.join('');
}
export function sourceControl(nodes) {
  const node=nodes.find(n=>n.process==='source' && n.outputs.length===1 && (n.outputs[0]===M.crude ||
    makeStream(names[n.outputs[0]],0).tbpFractions));
  if(!node)return '';
  const i=node.outputs[0], q=makeStream(names[i],0,node.sourceQuality??{});
  const assay=i===M.crude?'<label class="model-field" for="feed-assay">Нефть на входе<select id="feed-assay">'+
    Object.entries({urals:'Urals',light:'Лёгкая малосернистая',heavy:'Тяжёлая сернистая',custom:'Свой анализ'}).map(([v,label])=>
    '<option value="'+v+'" '+(v===(node.assayName??'urals')?'selected':'')+'>'+label+'</option>').join('')+'</select></label>':'';
  const field=(name,label,value,step,min,max)=>'<label>'+label+'<input type="number" name="'+name+'" value="'+value+'" min="'+min+
    '" max="'+max+'" step="'+step+'" required></label>';
  return '<section class="model-section" data-feed-node="'+escapeText(node.id)+'">'+assay+
    '<details class="recipe feed-analysis"><summary>Задать качество поставки</summary><form id="quality-form">'+
    field('sulfur','Сера, мг/кг',Number((q.sulfurWtPct*10000).toFixed(4)),'any',0,1000000)+
    field('density','Плотность, кг/м³',q.densityKgM3,'any',1,2500)+
    (q.cetane!=null?field('cetane','Цетановое число',q.cetane,'any',0,120):'')+
    (q.ron!=null?field('ron','Октановое число (ИОЧ)',q.ron,'any',0,150):'')+
    (i===M.crude?'<label class="assay-bins">Выходы TBP, мас. % <small>до 100 / 180 / 240 / 360 / 540 °C и остаток</small><span>'+
      q.tbpFractions.map((f,j)=>'<input aria-label="Разрез TBP '+(j+1)+'" type="number" min="0" max="100" step="any" name="cut'+j+'" value="'+Number((f*100).toFixed(5))+'" required>').join('')+'</span></label>':'')+
    '<button class="action" type="submit">Применить к новой поставке</button></form></details></section>';
}
export function bindSourceControl(panel,world,apply) {
  const root=panel.querySelector('[data-feed-node]');
  if(!root)return;
  const n=world.nodes.find(n=>n.id===root.dataset.feedNode),select=root.querySelector('#feed-assay');
  const details=root.querySelector('details');
  if(select)select.onchange=()=>{
    if(select.value==='custom'){details.open=true;details.querySelector('input').focus();return;}
    apply(n,select.value,{...crudeAssays[select.value]});
  };
  root.querySelector('form').onsubmit=event=>{
    event.preventDefault();
    const input=event.currentTarget.elements;
    const props={sulfurWtPct:input.sulfur.valueAsNumber/10000,densityKgM3:input.density.valueAsNumber};
    if(input.cetane)props.cetane=input.cetane.valueAsNumber;
    if(input.ron)props.ron=input.ron.valueAsNumber;
    if(input.cut0) props.tbpFractions=Array.from({length:6},(_,j)=>input['cut'+j].valueAsNumber/100);
    apply(n,'custom',props);
  };
}
export function qualityPanel(){
  return '<section class="model-section" id="stream-panel"><h3>Качество потока</h3><div id="stream-quality"></div></section>';
}
export function qualityReadout(node,edge) {
  const object=node??edge;
  const ids=new Set(node?[...node.inputs,...node.outputs]:edge.materials);
  const rows=[];
  for(const i of ids) {
    const cell=node?null:edge.cells.reduce((found,c,j)=>c[i]>1e-10?j:found,-1);
    if(node?node.stock[i]<=1e-10:cell<0)continue;
    const q=inventoryQuality(object,i,cell??undefined);
    if(!q)continue;
    rows.push('<article class="assay-readout" data-quality-grade="'+i+'"><h4>'+escapeText(MATERIALS[i])+'</h4>'+
      kv('Сера',val(q.sulfurWtPct*10000,'мг/кг'))+kv('Плотность при 15 °C',val(q.densityKgM3,'кг/м³'))+
      kv('Состояние', (phase[q.phase]??'')+' · '+val(q.temperatureC,'°C')+' · '+val(q.pressureBar,'бар абс.'))+
      (q.cetane!=null?kv('Цетановое число',num.format(q.cetane)):'')+(q.ron!=null?kv('ИОЧ',num.format(q.ron)):'')+
      (q.tbpFractions?'<p class="quiet">Разгонка до 180 / 360 / 540 °C и остаток, мас. % · '+
        [q.tbpFractions[0]+q.tbpFractions[1],q.tbpFractions[2]+q.tbpFractions[3],q.tbpFractions[4],q.tbpFractions[5]]
          .map(v=>num.format(100*v)).join(' / ')+'</p>':'')+'</article>');
  }
  return rows.join('') || '<p class="quiet">Для анализа нужна партия в этом аппарате или линии.</p>';
}

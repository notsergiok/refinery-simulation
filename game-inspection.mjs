import {displayNumber} from './display-number.mjs';
import {referenceGrade} from './reference-products.mjs';
import { M, MATERIALS } from './scenario-data.mjs';
import { makeStream, densityProfile } from './model/quality.mjs';
import { crudeAssays } from './model/assays.mjs';
import { gameProcessSpec } from './game-process.mjs';
import { getOperatingCase, inventoryQuality } from './engine.mjs';
import { escapeText } from './inspector-notes.mjs';

import { operatingTarget } from './game-operating-targets.mjs';
import { assaySelector, browseCrudes, cutTable } from './crude-browser.mjs';
import { formatDaily } from './capacity-units.mjs';

const names = Object.keys(M);
const num = displayNumber({maximumFractionDigits:2});
const precision = displayNumber({maximumSignificantDigits:4});
const doseInput = new Intl.NumberFormat('ru-RU',{useGrouping:false,maximumSignificantDigits:12});
const phase = {liquid:'Жидкость',gas:'Газ',solid:'Твёрдая фаза'};
const kv=(label,value)=>'<div class="kv"><span>'+escapeText(label)+'</span><strong>'+escapeText(String(value))+'</strong></div>';
const val=(n,unit)=>Number.isFinite(n)?precision.format(n)+' '+unit:'—';

export function operatingControls(group,nodes) {
  if(!group)return '';
  const specs=nodes.filter(n=>n.recipe).map(n=>gameProcessSpec(n.type,n.key)).filter(Boolean);
  if(nodes.some(n=>n.recipe?.train))return '<section class="model-section"><div id="operating-readout"></div></section>';
  if(!specs.length)return '';
  const spec=specs.find(s=>['card:2.04','card:1.02','card:3.01','card:3.02'].includes(s.id))??specs[0];
  const mode=group.operatingMode??'normal';
  const doser=nodes.find(n=>n.type==='etherDosing'&&n.key==='mixer');
  const dosing=doser?'<div class="feed-analysis"><form id="ether-dose">'+
    '<label class="assay-bins">МТБЭ в готовой смеси на выходе дозатора, % масс.'+
    '<input id="ether-percent" inputmode="decimal" required value="'+doseInput.format(100*(doser.etherShare??.05))+'"></label>'+
    '<button type="submit">Применить дозировку</button></form>'+
    '<p class="target-note">До 10 % на этой ступени. Подача эфира обязательна. Остальной бензин можно направить на отдельную отгрузку.</p></div>':'';
  return '<section class="model-section"><label class="model-field" for="process-mode">Режим всей установки<select id="process-mode">'+
    ['low','normal','high'].map(v=>'<option value="'+v+'" '+(v===mode?'selected':'')+'>'+escapeText(operatingTarget(spec,v).label)+'</option>').join('')+
    '</select></label><p class="target-note">'+escapeText(operatingTarget(spec,mode).description)+'</p>'+dosing+'<div id="operating-readout"></div></section>';
}

function products(calc,node){
  if(!calc?.outputs?.length)return '';
  const best=[...calc.outputs].sort((a,b)=>b[1]-a[1]).slice(0,3);
  const h=calc.hydrotreating,d=calc.dewaxing;
  const details=[];
  if(h){
    details.push('<div class="sulfur-goal" data-target="'+h.targetSulfurMgKg+'">'+
      kv('Цель по сере',val(h.targetSulfurMgKg,'мг/кг'))+
      kv('Вход → расчётный выход',num.format(h.inletSulfurMgKg)+' → '+num.format(h.productSulfurMgKg)+' мг/кг')+'</div>',
      kv('Предельная загрузка по контакту',val(h.maxLoadFraction*100,'%')),
      kv('Время контакта при этой загрузке',val(h.contactFactor,'× ном.')));
    if(h.saturationFraction!=null){
      details.push(kv('Олефины · вход → выход',num.format(h.inletOlefinsVolPct)+' → '+num.format(h.productOlefinsVolPct)+' % об.'),
        kv('Доля насыщенных олефинов',val(100*h.saturationFraction,'%')),
        kv('Потеря ИОЧ',val(h.ronLoss,'ед.')),
        kv('H₂ на насыщение олефинов',val(h.saturationHydrogenKgPerT,'кг/т')),
        kv('H₂S в газе на тонну сырья',val(h.dryGas*1000,'кг/т')));
    }
    if(!h.targetAchieved||h.note)details.push('<p class="target-warning">'+escapeText(h.note||'Цель по сере недостижима при заданных условиях.')+'</p>');
  }
  if(h||d)details.push(kv('H₂ на тонну основного сырья',val((h??d).hydrogenKgPerT,'кг/т')));
  if(d?.grade){
    const q=calc.outputQuality[M.diesel];
    details.push(kv('Оценка ПТФ',val(q.cfppC,'°C')),kv('Помутнение',val(q.cloudC,'°C')));
  }
  if(d)details.push('<p class="target-note">'+escapeText(d.description)+'</p>');
  for(const [i,k] of best){
    const q=calc.outputQuality?.[i];
    if(k<=0)continue;
    details.push(kv(d?.grade&&i===M.diesel?referenceGrade(d.grade).label:MATERIALS[i],num.format(100*k/calc.primaryTph)+' % · '+formatDaily(node.rate*k*3600)));
    if(q?.cetane!=null||q?.ron!=null){
      details.push('<div class="output-spec">'+
        (q.cetane!=null?'ЦЧ '+num.format(q.cetane):'ИОЧ '+num.format(q.ron))+' · S '+val(q.sulfurWtPct*10000,'мг/кг')+
        ' · '+val(q.densityKgM3,'кг/м³')+'</div>');
    }
  }
  return details.join('');
}
function trainReadout(world,node){
  const train=node.recipe.train;
  const seasonal=world.dieselPlan&&['winter','blend-summer','blend-winter','blend-arctic'].includes(train.id);
  const rows=['<article class="process-target"><h4>'+(seasonal?'Сезонная программа ДТ':'Стационарный режим')+'</h4>',
    kv('Загрузка',val(100*node.rate/node.nominalRate,'%'))];
  const gen=train.generator,rate=node.rate*3600;
  rows.push(kv(gen?'Электрогенерация':'Потребление электроэнергии',val(rate*(gen?.electricity??train.electric)/1000,'МВт')),
    kv(gen?'Тепло к установкам':'Потребление тепла',val(rate*(gen?.heat??train.heat)/1000,'МВт')));
  for(const [key,caption] of [['to','Входы'],['from','Выходы']]){
    const amounts=new Map();
    for(const line of world.edges){
      if(line[key]!==node.id||line.schematic)continue;
      line.materials.forEach((m,i)=>amounts.set(m,(amounts.get(m)??0)+(line.deliveryRates?.[i]??0)));
    }
    rows.push('<p class="target-note">'+caption+' · т/сут</p>');
    for(const [m,flow] of amounts)rows.push(kv(MATERIALS[m],num.format(flow*86400)));
  }
  rows.push('<p class="target-note">Проектная рецептура. Подачу ограничивают сырьё, оборудование и приём продуктов. Задание нагрузки доступно в карточке аппарата.</p></article>');
  return rows.join('');
}
export function operatingReadout(world,group,nodes) {
  const cases=nodes.filter(n=>n.recipe && (!n.recipe.coupled || n.recipe.primaryBasis>0));
  const rows=[];
  for(const node of cases) {
    if(node.recipe.train){rows.push(trainReadout(world,node));continue;}
    const spec=gameProcessSpec(node.type,node.key);
    if(!spec)continue;
    const calc=getOperatingCase(world,node);
    const point=spec.modes?.[group.operatingMode??'normal'];
    const heading=calc?.dewaxing?.bypass?'Летний обход · реактор отключён':operatingTarget(spec,group.operatingMode??'normal').label;
    rows.push('<article class="process-target" data-process="'+escapeText(spec.id)+'"><h4>'+escapeText(heading)+'</h4>');
    if(point&&!calc?.dewaxing?.bypass) {
      rows.push(kv(node.label, val(point.temperatureC,'°C')+' · '+val(point.pressureBar,'бар абс.')));
      if(Number.isFinite(point.minLoad) && Number.isFinite(point.maxLoad) && node.nominalRate>0) {
        const actual=num.format(100*node.rate/node.nominalRate);
        rows.push(kv('Загрузка · паспортный диапазон',actual+' % · '+num.format(100*point.minLoad)+'–'+num.format(100*point.maxLoad)+' %'));
      }
    }
    if(['4.01','4.02','4.03'].includes(spec.cardId)){
      rows.push('<p class="target-note">В бензин переходит 4 % серы сырья. Газ крекинга содержит H₂S до очистки. В модели он учтён в общем выходе газа.</p>');
    }
    if(calc?.error)rows.push('<p class="quiet">'+escapeText(calc.error)+'</p>');
    if(calc?.outputs?.length){
      rows.push('<p class="target-note">Основные выходы · % к основному сырью и темп за сутки</p>',products(calc,node));
    }
    if(calc?.energy && node.rate>0) {
      const tph=node.rate*3600,energy=calc.energy;
      rows.push('<div class="duty-strip" aria-label="Ресурсы аппарата">'+
        ['heatingMW','coolingMW','electricityMW'].map((key,i)=>'<span>'+['Нагрев','Отвод тепла','Электричество'][i]+' <b>'+
          val(energy[key]*tph,'МВт')+'</b></span>').join('')+'</div>');
    }
    rows.push('</article>');
  }
  return rows.join('');
}
export function sourceControl(nodes) {
  const node=nodes.find(n=>n.process==='source' && n.outputs.length===1 && (n.outputs[0]===M.crude ||
    makeStream(names[n.outputs[0]],0).tbpFractions));
  if(!node)return '';
  const i=node.outputs[0], q=makeStream(names[i],0,node.sourceQuality??{});
  const assay=i===M.crude?assaySelector(node.assayName??'urals',q):'';
  const field=(name,label,value,step,min,max)=>'<label>'+label+'<input type="number" name="'+name+'" value="'+value+'" min="'+min+
    '" max="'+max+'" step="'+step+'" required></label>';
  return '<section class="model-section" data-feed-node="'+escapeText(node.id)+'">'+assay+
    '<details class="recipe feed-analysis"><summary>Задать качество поставки</summary><form id="quality-form">'+
    field('sulfur','Сера, мг/кг',Number((q.sulfurWtPct*10000).toFixed(4)),'any',0,1000000)+
    field('density','Плотность, кг/м³',q.densityKgM3,'any',1,2500)+
    (q.cetane!=null?field('cetane','Цетановое число',q.cetane,'any',0,120):'')+
    (q.ron!=null?field('ron','Октановое число (ИОЧ)',q.ron,'any',0,150):'')+
    (q.olefinsVolPct!=null?field('olefinsVolPct','Олефины, % об.',q.olefinsVolPct,'any',0,100):'')+
    (i===M.crude?'<label class="assay-bins">Выходы TBP, мас. % <small>до 100 / 180 / 240 / 360 / 540 °C и остаток</small><span>'+
      q.tbpFractions.map((f,j)=>'<input aria-label="Разрез TBP '+(j+1)+'" type="number" min="0" max="100" step="any" name="cut'+j+'" value="'+Number((f*100).toFixed(5))+'" required>').join('')+'</span></label>':'')+
    (i===M.crude?'<label class="profile-choice"><input name="profiles" type="checkbox">Задать серу и плотность каждой фракции</label>'+
      '<fieldset class="cut-editor" disabled hidden><legend>Общие свойства будут рассчитаны по фракциям</legend>'+
      '<b>°C</b><b>S, мг/кг</b><b>кг/м³</b>'+
      densityProfile(q).map((v,j)=>'<span>'+['до 100','100–180','180–240','240–360','360–540','от 540'][j]+'</span>'+
        field('s'+j,'',Number((q.tbpSulfurWtPct[j]*1e4).toFixed(4)),'any',0,1e6)+field('d'+j,'',Number(v.toFixed(2)),'any',1,2500)).join('')+
      '</fieldset>':'')+
    '<button class="action" type="submit">Применить к новой поставке</button></form></details></section>';
}
export function bindSourceControl(panel,world,apply,openDialog) {
  const root=panel.querySelector('[data-feed-node]');
  if(!root)return;
  const n=world.nodes.find(n=>n.id===root.dataset.feedNode),select=root.querySelector('#feed-assay');
  const details=root.querySelector('details.feed-analysis');
  const form=details.querySelector('form');
  if(select){
    root.querySelector('#browse-crudes').onclick=()=>browseCrudes(document.getElementById('assay-dialog'),select.value,
      openDialog,id=>apply(n,id,{...crudeAssays[id]}));
    const {profiles,sulfur,density}=form.elements;
    profiles.onchange=()=>{
      const cuts=form.querySelector('.cut-editor');
      cuts.hidden=cuts.disabled=!profiles.checked;
      sulfur.disabled=density.disabled=profiles.checked;
    };
    for(const label of form.querySelectorAll('.cut-editor label')){
      const input=label.querySelector('input');
      input.setAttribute('aria-label',(input.name[0]==='s'?'Сера':'Плотность')+' фракции '+(Number(input.name[1])+1));
    }
    form.oninput=()=>form.elements.cut0.setCustomValidity('');
  }
  if(select)select.onchange=()=>{
    if(select.value==='custom'){details.open=true;details.querySelector('input').focus();return;}
    apply(n,select.value,{...crudeAssays[select.value]});
  };
  form.onsubmit=event=>{
    event.preventDefault();
    const input=event.currentTarget.elements;
    const props={sulfurWtPct:input.sulfur.valueAsNumber/10000,densityKgM3:input.density.valueAsNumber};
    if(input.cetane)props.cetane=input.cetane.valueAsNumber;
    if(input.ron)props.ron=input.ron.valueAsNumber;
    if(input.olefinsVolPct)props.olefinsVolPct=input.olefinsVolPct.valueAsNumber;
    if(input.cut0){
      const fractions=Array.from({length:6},(_,j)=>input['cut'+j].valueAsNumber/100);
      const total=fractions.reduce((a,b)=>a+b,0);
      if(Math.abs(total-1)>1e-6){
        // Report the difference, since an invalid 99.9 % also rounds to 100 %.
        input.cut0.setCustomValidity('Сумма выходов должна быть 100 %. '+
          (total<1?'Не хватает ':'Превышение на ')+precision.format(Math.abs(1-total)*100)+' п. п.');
        input.cut0.reportValidity();
        return;
      }
      const f=props.tbpFractions=fractions.map(x=>x/total);
      if(input.profiles.checked){
        props.tbpSulfurWtPct=f.map((_,i)=>input['s'+i].valueAsNumber/10000);
        props.tbpDensityKgM3=f.map((_,i)=>input['d'+i].valueAsNumber);
        props.sulfurWtPct=f.reduce((s,m,i)=>s+m*props.tbpSulfurWtPct[i],0);
        props.densityKgM3=1/f.reduce((v,m,i)=>v+m/props.tbpDensityKgM3[i],0);
      }
    }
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
    rows.push('<article class="assay-readout" data-quality-grade="'+i+'"><h4>'+escapeText(referenceGrade(q.productGrade)?.label??MATERIALS[i])+'</h4>'+
      kv('Сера',val(q.sulfurWtPct*10000,'мг/кг'))+kv('Плотность при 15 °C',val(q.densityKgM3,'кг/м³'))+
      kv('Состояние', (phase[q.phase]??'')+' · '+val(q.temperatureC,'°C')+' · '+val(q.pressureBar,'бар абс.'))+
      (q.cetane!=null?kv('Цетановое число',num.format(q.cetane)):'')+(q.ron!=null?kv('ИОЧ',num.format(q.ron)):'')+
      (q.olefinsVolPct!=null?kv('Олефины',val(q.olefinsVolPct,'% об.')):'')+
      (q.cfppC!=null?kv('Температура фильтруемости',val(q.cfppC,'°C')):'')+
      (q.flashClosedC!=null?kv('Температура вспышки',val(q.flashClosedC,'°C')):'')+
      (q.crystallizationC!=null?kv('Начало кристаллизации',val(q.crystallizationC,'°C')):'')+
      (q.freezingPointC!=null?kv('Температура замерзания',val(q.freezingPointC,'°C')):'')+
      (q.viscosity50!=null?kv('Вязкость при 50 °C',val(q.viscosity50,'мм²/с')):'')+
      cutTable(q)+'</article>');
  }
  return rows.join('') || '<p class="quiet">Для анализа нужна партия в этом аппарате или линии.</p>';
}

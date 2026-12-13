import {M,MATERIALS,OPERATING_HOURS} from './scenario-data.mjs';
import {crudeCatalog} from './model/assays.mjs';
import {referenceGradeIds,referenceGrade,gradeDeviations} from './reference-products.mjs';
import {boundaryCategory} from './game-boundary-view.mjs';
import {fuelBalance} from './fuel-balance.mjs';
import {DAY_SECONDS} from './game-ledger.mjs';

const residues=[M.atmosphericResidue,M.vacuumResidue,M.visResidue,M.bunkerFuel];
const inventory=new Set(['crude','motor','aviation','products','intermediate','chemical','lpg','gas','hydrogen','sulfur']);
const markets={aviation:'Авиатопливо',roadGasoline:'Автобензин',roadDiesel:'Автомобильное ДТ',marineGlobal:'Бункеровка вне ECA',
  marineECA:'Бункеровка в ECA',component:'Продажа на рынке'};
const minimumT=1e-8;
const sum=(rows,f)=>rows.reduce((v,r)=>v+f(r),0);

// Summarise actual commercial lots. Never turn an absent sample into a zero
// reading or infer a named grade from a terminal's intended service.
function shipments(sales){
  const sets=new Map();
  for(const sale of sales){
    if(!(sale.tonnes>=minimumT))continue;
    const {material,quality:q,marketId,grade}=sale;
    const spec=referenceGrade(q?.productGrade);
    const id=spec&&M[spec.material]===material?spec.id:null;
    const key=[material,id,marketId,grade].join('|');
    if(!sets.has(key))sets.set(key,{id,material,label:id?spec.label:MATERIALS[material],channel:markets[marketId]??sale.channel,lots:[]});
    sets.get(key).lots.push(sale);
  }
  return [...sets.values()].map(({lots,...product})=>{
    const tonnes=sum(lots,l=>l.tonnes);
    const sampled=lots.every(l=>l.quality&&(l.sampledTonnes??l.tonnes)>=l.tonnes*(1-1e-9));
    const has=key=>sampled&&lots.every(l=>Number.isFinite(l.quality[key]));
    const volume=has('densityKgM3')&&lots.every(l=>l.quality.densityKgM3>0)?sum(lots,l=>l.tonnes/l.quality.densityKgM3):null;
    const mean=k=>has(k)?sum(lots,l=>l.tonnes*l.quality[k])/tonnes:null;
    const volumeMean=k=>volume&&has(k)?sum(lots,l=>l.tonnes*l.quality[k]/l.quality.densityKgM3)/volume:null;
    const unchecked=!!product.id&&(!sampled||lots.some(l=>gradeDeviations(referenceGrade(product.id),l.quality).length));
    const sulfurMgKg=mean('sulfurMgKg')??(has('sulfurWtPct')?mean('sulfurWtPct')*1e4:null);
    return {...product,tonnes,unchecked,sulfurMgKg,densityKgM3:volume?tonnes/volume:null,
      ron:volumeMean('ron'),mon:volumeMean('mon'),cetane:volumeMean('cetane'),cfppC:mean('cfppC'),
      flashClosedC:mean('flashClosedC'),viscosity50:mean('viscosity50'),
      crystallizationC:mean('crystallizationC'),freezingPointC:mean('freezingPointC')};
  }).sort((a,b)=>Number(!!b.id)-Number(!!a.id)||referenceGradeIds.indexOf(a.id)-referenceGradeIds.indexOf(b.id)||
    a.material-b.material||b.tonnes-a.tonnes);
}

function scheduledStops(world,r){
  const plan=world.dieselPlan,stops=new Set();
  if(!world.reference?.seasonalCapacity||!plan||!(r.end>r.start))return stops;
  const seconds=DAY_SECONDS*30,months=[];
  for(let i=Math.floor(r.start/seconds);i*seconds<r.end;i++)months.push(1+i%12);
  const cold=months.some(m=>plan.months.includes(m));
  for(const id of ['winter','arctic'])if(!cold||!plan[id+'T'])stops.add('train:blend-'+id);
  if(stops.size===2)stops.add('train:winter');
  const summer=world.dieselCampaign?.summerMonths;
  if(summer&&!months.some(m=>summer.includes(m)))stops.add('train:blend-summer');
  return stops;
}

export function siteSummary(world,r){
  const rows=new Map(r.materials.map(m=>[m.material,m]));
  const value=(m,k)=>rows.get(m)?.[k]??0;
  const steam=k=>value(M.steam,k)+value(M.hpSteam,k);
  const crude=value(M.crude,'received'),loss=value(M.loss,'sold')+value(M.loss,'offsite');
  const soldResidue=sum(residues,m=>value(m,'sold'));
  // Do not clamp or silently attribute changes in stock to conversion.
  const depth=crude>minimumT?100*(1-(soldResidue+loss)/crude):null;
  const growth=r.materials.filter(m=>inventory.has(boundaryCategory(m.material))&&m.closing-m.opening>.001)
    .map(m=>({material:m.material,delta:m.closing-m.opening})).sort((a,b)=>b.delta-a.delta);
  const streams=r.streams??[],covered=Array.isArray(r.streams)&&r.scopeCoverage!==null&&
    !(r.scopeCoverage?.start>r.start||r.scopeCoverage?.end<r.end);
  const meters=new Map(),active=new Set();
  for(const s of streams){
    if(s.direction==='received'&&s.material===M.crude)
      meters.set(s.nodeId,(meters.get(s.nodeId)??0)+s.tonnes);
    if(s.direction==='consumed'&&s.tonnes>=minimumT)active.add(s.groupId);
  }
  const inlets=world.nodes.filter(n=>n.process==='source'&&n.outputs[0]===M.crude).map(n=>({
    id:n.id,label:n.label,assay:n.assayName==='custom'?'Смесь проекта':crudeCatalog[n.assayName??'urals']?.label??n.assayName??'—',
    capacityKt:n.nominalRate*3600*OPERATING_HOURS/1000,received:covered?meters.get(n.id)??0:null
  }));
  const trains=new Set(world.nodes.filter(n=>n.recipe).map(n=>n.groupId));
  const groups=world.groups.filter(g=>trains.has(g.id)&&!g.qualitative&&g.type!=='design');
  const stops=scheduledStops(world,r);
  const inactive=covered?groups.filter(g=>!active.has(g.id)):null;
  const idle=inactive?.filter(g=>!stops.has(g.type))??null;
  const plannedIdle=inactive?.filter(g=>stops.has(g.type))??[];
  const products=shipments(r.sales??[]);
  const named=new Set(products.filter(p=>p.id).map(p=>p.id));
  const expected=['island','grid'].includes(world.reference?.mode)?referenceGradeIds:[];
  const missing=expected.filter(id=>!named.has(id)&&!stops.has('train:blend-'+id));
  const energy=r.energy?.incomplete?null:r.energy;
  const mwh=x=>Number.isFinite(x)?x/1000:null;
  const net=energy?.netElectricityKWh;
  // Eliminate only arithmetic cancellation of near-identical grid readings.
  const netMWh=Number.isFinite(net)?(Math.abs(net)<1e-10*Math.max(1,energy.electricityKWh??0)?0:net/1000):null;
  return {depth,crude,loss,soldResidue,growth,covered,inlets,groups:groups.length,idle,plannedIdle,products,missing,
    consumed:value(M.crude,'consumed'),methane:value(M.methane,'received'),hydrogen:value(M.hydrogen,'sold'),
    steamBought:steam('received'),steamSold:steam('sold'),steamMade:steam('produced'),
    boughtH2:value(M.hydrogen,'received'),madeH2:value(M.hydrogen,'produced'),
    electricity:mwh(energy?.electricityKWh),generated:mwh(energy?.generatedKWh),
    bought:netMWh==null?null:Math.max(0,netMWh),surplus:netMWh==null?null:Math.max(0,-netMWh)};
}

export function attachSiteSummary(parent,{el,unit,pct,compactQuantity,table,replaceRows,details}){
  const stats=el('span'),panel=details(stats);
  panel.className='site-overview ledger-card';
  parent.append(panel);
  const note=el('p'),issues=el('p');
  issues.className='site-issues';
  panel.append(note,issues,el('h4','Приём сырья'));
  const feed=table(panel,'site-feed','Приём сырья по линиям',['Линия','Сырьё по проекту','Мощность, тыс. т/год','Приём за период, т']);
  const meterNote=el('p');
  panel.append(meterNote,el('h4','Энергоснабжение и водород'));
  const power=table(panel,'site-power','Приём, выработка и отгрузка ресурсов',['Ресурс','Извне','Выработка','Отгрузка / избыток']);
  const powerNote=el('p');
  panel.append(powerNote,
    el('h4','Отгруженная продукция'));
  const sales=table(panel,'site-sales','Продажи по маркам и каналам',['Марка или продукт','Канал','Масса, т','Сера, мг/кг','Плотность, кг/м³','ИОЧ','МОЧ','ЦЧ','ПТФ, °C','Вспышка, °C','Т кр. / зам., °C','ν₅₀, мм²/с']);
  panel.append(el('p','Для ТС-1 показано начало кристаллизации, для Jet A-1 — температура замерзания. ИОЧ, МОЧ и цетановое число усреднены по объёму, остальные анализы — по массе. Прочерк означает отсутствие полного измерения или неприменимость показателя. Средние за период не подтверждают соответствие отдельных партий стандарту.'));
  let draw;
  panel.addEventListener('toggle',()=>{if(panel.open)draw?.();});
  const compact=t=>compactQuantity(t,'т').join(' ');
  function metric(label,value,attention=false){
    const item=el('span',label);
    item.append(el('strong',value));
    if(attention)item.dataset.attention='';
    return item;
  }
  return (r,world,local)=>{
    panel.hidden=local;
    if(local){draw=null;return;}
    const a=siteSummary(world,r);
    const continuous=(r.studyBasis??world.studyBasis)==='continuous';
    const quantity=a.idle&&a.groups?(a.groups-a.idle.length-a.plannedIdle.length)+' / '+a.groups:'—';
    const incomplete=a.growth.length||!a.consumed||!a.products.length||a.missing.length||a.products.some(p=>p.unchecked);
    stats.replaceChildren(
      metric('Расчётная глубина',a.depth==null?'—':pct(a.depth)+' %'+(incomplete?' *':''),incomplete),
      metric('Установки с расходом',quantity,a.idle?.length),
      metric('Из сети, нетто',unit(a.bought,'МВт·ч')),
      metric('Продано H₂',unit(a.hydrogen,'т'),a.hydrogen>minimumT),
      el('span',continuous?'Стационарный режим · Марки и ресурсы':'Сырьё, энергия и марки')
    );
    draw=()=>{
      note.textContent=(continuous?'Стационарный режим без холодного пуска и заполнения резервуарных парков. ':'')+
        'Расчётная глубина за период = 100 × [1 − (проданные атмосферный остаток, гудрон, остаток висбрекинга и судовое топливо ('+
        compact(a.soldResidue)+') + отведённые и проданные потери ('+compact(a.loss)+')) / приём нефти и конденсата ('+compact(a.crude)+')]. Оценка по отгрузке без поправки на изменение запасов. Может отличаться от нормативной глубины.';
      if(a.plannedIdle.length)note.textContent+=' Вне программы периода — '+a.plannedIdle.map(g=>g.label).join(', ')+'.';
      const warnings=[];
      if(!a.crude)warnings.push('Без поступления сырья глубина не определяется.');
      if(a.crude&&!a.consumed)warnings.push('Расход сырой нефти в процессах не зарегистрирован.');
      if(!a.covered)warnings.push('Архив потоков неполный. Расход по установкам и приём по линиям не определены.');
      if(a.idle?.length)warnings.push('Без расхода за период — '+a.idle.map(g=>g.label+' · '+g.id).join(', ')+'.');
      if(a.growth.length)warnings.push('Выросли запасы — '+a.growth.slice(0,3).map(m=>MATERIALS[m.material]+' +'+compact(m.delta)).join(', ')+
        (a.growth.length>3?', остальные материалы +'+compact(sum(a.growth.slice(3),m=>m.delta)):'')+'.');
      if(a.missing.length)warnings.push('Нет отгрузки по маркам — '+a.missing.map(id=>referenceGrade(id).label).join(', ')+'.');
      if(!a.products.length)warnings.push('Нет зарегистрированных продаж.');
      if(a.products.some(p=>p.unchecked))warnings.push('У отмеченных строк анализ неполный или выходит за пределы требований к марке.');
      issues.hidden=!warnings.length;
      issues.textContent=(incomplete?'* ':'')+warnings.join(' ');
      replaceRows(feed,a.inlets.map(n=>({attrs:{meter:n.id},cells:[n.label+' · '+n.id,n.assay,unit(n.capacityKt),unit(n.received)]})),
        'На текущей схеме нет узлов приёма нефти.');
      const diff=a.crude-sum(a.inlets,n=>n.received);
      meterNote.textContent='Мощности по '+unit(OPERATING_HOURS)+' ч/год и состав установок взяты из текущей схемы. Установка учтена при любом расходе в процессе за период, включая неполную работу.'+
        (a.covered&&Math.abs(diff)>.001?' Разница между общим приёмом и учётом текущих линий '+unit(diff,'т')+'.':'');
      const totals=a.covered?fuelBalance(world,r)?.actual?.totals:null;
      const external=totals?Math.max(0,totals.grossFuelLossT-totals.ownFuelLossT):null;
      const row=(name,...values)=>({cells:[name,...values.map(v=>unit(v))]});
      replaceRows(power,[
        row('Природный газ, т',a.methane,null,null),
        row('Топливо, т',external,null,null),
        row('Пар, т',a.steamBought,a.steamMade,a.steamSold),
        row('Электроэнергия, МВт·ч',a.bought,a.generated,a.surplus),
        row('Водород, т',a.boughtH2,a.madeH2,a.hydrogen)
      ]);
      powerNote.textContent='Электропотребление '+unit(a.electricity,'МВт·ч')+
        '. Покупка показана за вычетом собственной выработки. В последнем столбце для электроэнергии указан расчётный избыток без выручки за продажу в сеть. '+
        'В топливе учтены внешние поставки и топливо неизвестного происхождения. Метан для печей входит в приём газа. Строки не суммируются.';
      replaceRows(sales,a.products.map(p=>({attrs:{material:p.material,productGrade:p.id??'',...(p.unchecked?{variance:'1'}:{})},
        cells:[p.label+(p.unchecked?' *':''),p.channel??'—',unit(p.tonnes),pct(p.sulfurMgKg),unit(p.densityKgM3),unit(p.ron),
          unit(p.mon),unit(p.cetane),unit(p.cfppC),unit(p.flashClosedC),unit(p.crystallizationC??p.freezingPointC),unit(p.viscosity50)]})),
        'За выбранный период продаж нет.');
    };
    if(panel.open)draw();
  };
}

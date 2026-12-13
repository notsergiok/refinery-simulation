// Offline review of net sales in kt. The detailed flow sheet often lists
// blend constituents as separate output rows. Counting them alongside the
// annual product would duplicate that sale. Use the annual profile as a cap
// and the flow sheet only as supporting evidence for direct distillate sales.
import {M,MATERIALS} from '../scenario-data.mjs';
import {boundaryCategory} from '../game-boundary-view.mjs';
import {intakeMaterial} from '../feed-services.mjs';
import {portMaterials} from '../engine.mjs';

const keys={
  reference:'В пределах профиля',
  noProcess:'Передел не предусмотрен в модели',
  gap:'Расхождение с профилем',
  unlinked:'Нет линии от поставщика',
  idle:'Нет подачи на передел',
  limited:'Приёмники у предела мощности',
  split:'Разделение потока'
};
const sum=(arr,fn)=>arr.reduce((s,r)=>s+fn(r),0);
const members=names=>new Set(names.split(' ').map(k=>M[k]));
const gasoline=members('naphtha sweetNaphtha lightNaphtha heavyNaphtha naturalGasoline fccNaphtha sweetFccNaphtha isomerate reformate oligomerGasoline alkylate mtbe ethanol aromaticRaffinate');
const middle=members('distillate lightGasOil sweetDiesel sweetGasOil hydroDiesel paraffinicDiesel syntheticGasOil');
const jet=members('kerosene sweetKerosene hefaJet atjJet ftKerosene');
const oils=members('oilDistillate deasphaltedOil');
const dieselEnds=members('diesel finishedDiesel');
const gasEnds=members('gasoline');
const dieselTreatment=members('sweetDiesel hydroDiesel sweetGasOil diesel finishedDiesel');
const jetTreatment=members('sweetKerosene hefaJet atjJet ftKerosene');
const heavy=members('vacuumResidue sdaPitch visResidue atmosphericResidue');
const primaryDistillate=/фр\.?\s*дт\s*прямог|прямог\S*\s+фр\.?\s*дт|атм\.?\s*газойль/i;
const any=(set,items)=>items.some(m=>set.has(m));

function referenceProfile(audit,run,grades){
  const grouped=audit.flows?.length>1;
  const outputs=(audit.annual??audit.partial)?.outputs??[];
  const profile=rx=>{
    const rows=outputs.filter(r=>rx.test(r.label));
    if(!rows.length||rows.some(r=>!Number.isFinite(r.value)))return null;
    return sum(rows,r=>Math.max(0,r.value));
  };
  const values={
    gasoline:profile(/^автобензин\s*-\s*всего/i)??profile(/^АИ-\d+/i),
    diesel:profile(/^дизельное топливо всего/i)??profile(/^ДТ[лзма]/i),
    jet:profile(/^(авиакеросин|ТС-1)/i),
    oil:profile(/^масла/i),
    bitumen:profile(/^(нефте)?битум/i),
    naphtha:profile(/^нафта(?:[\s*\d]|$)/i),
    distillate:profile(/^топливо ТСМ\/ТПБ/i),
    atmosphericResidue:profile(/^мазут(?:[\s*\d]|$)/i),
    vgo:profile(/^вакуумный газойль/i)
  };
  const flow=audit.flows?.find(f=>f.site===run.id);
  const straight=sum((flow?.outputs??[]).filter(r=>primaryDistillate.test(r.label)&&r.value>0),r=>r.value);
  const returned=sum((flow?.outputs??[]).filter(r=>/остаток перегонки в нефть/i.test(r.label)&&r.value>0),r=>r.value);
  const targets=grouped?{}:values;
  const outside=grouped?0:sum((grades??[]).filter(r=>r.product==='diesel'&&r.ecoClass==='вне классов'&&r.kt>0),r=>r.kt);
  return {grouped,targets,straight,outside,returned};
}

function routes(world,run){
  const byId=rows=>new Map(rows.map(x=>[x.id,x]));
  const nodes=byId(world.nodes);
  const units=run.meters.groups.map(g=>({...g,inputs:[],outputs:[]}));
  const index=byId(units);
  for(const n of world.nodes){
    const unit=index.get(n.groupId);
    if(!unit||n.process==='design')continue;
    const inputs=portMaterials(n,'inputs');
    if(inputs.length)unit.inputs.push({n,inputs});
    unit.outputs.push(...portMaterials(n,'outputs'));
  }
  // Only executed blends are evidence of a second route. A checked policy
  // switch alone does not imply that a qualifying buyer actually took a cut.
  const pools=run.gate?.pools?.filter(p=>p.tonnes>0)??[];
  const pooled=m=>sum(pools,p=>sum(p.inputs.filter(r=>r.material===m),r=>r.tonnes));
  const has=products=>units.some(u=>any(products,u.outputs))||pools.some(p=>products.has(p.material));
  const candidates=new Map();
  function buyers(m){
    if(!candidates.has(m)){
      candidates.set(m,units.filter(u=>u.inputs.some(({n,inputs})=>intakeMaterial(n,m,inputs)!=null)));
    }
    return candidates.get(m);
  }
  // Reach a finished product only through declared battery-limit ports and
  // documented substitutes. Byproducts such as H₂ are not a gasoline route.
  function reaches(m,products,allowed){
    const todo=[m],seen=new Set(todo);
    while(todo.length){
      const cut=todo.pop();
      if(pools.some(p=>products.has(p.material)&&p.inputs.some(x=>x.material===cut&&x.tonnes>0)))return true;
      for(const unit of buyers(cut)){
        if(any(products,unit.outputs))return true;
        for(const next of unit.outputs)if(allowed.has(next)&&!seen.has(next)){
          seen.add(next);todo.push(next);
        }
      }
    }
    return false;
  }
  const readings=new Map();
  for(const {id,m,t} of run.meters.transfers){
    const key=id+'|'+m;
    readings.set(key,(readings.get(key)??0)+t);
  }
  const lines=new Map();
  for(const e of world.edges){
    if(e.groupId||e.schematic)continue;
    const from=nodes.get(e.from),to=nodes.get(e.to);
    if(from.groupId===to.groupId)continue;
    for(const m of e.materials){
      if(!lines.has(m))lines.set(m,[]);
      const t=readings.get(e.id+'|'+m)??0;
      lines.get(m).push({from:from.groupId,to:to.groupId,t,terminal:to.type.startsWith('dispatch:')});
    }
  }
  function forSale(m){
    const media=lines.get(m)??[];
    const suppliers=new Set(media.filter(l=>l.terminal&&l.t>0).map(l=>l.from));
    // A different parallel train with the same product is not proof that a
    // line exists from the process which actually supplied the terminal.
    const possible=buyers(m).filter(g=>[...suppliers].some(k=>k!==g.id)||!suppliers.size);
    const linked=[];
    for(const g of possible){
      const branches=media.filter(e=>e.to===g.id&&suppliers.has(e.from));
      if(branches.length)linked.push({...g,received:sum(branches,b=>b.t)});
    }
    return {possible,linked,suppliers};
  }
  return {has,reaches,forSale,pooled};
}

function match(m,profile,graph){
  const t=profile.targets;
  if(m===M.naphtha)return [t.naphtha,'Нафта'];
  if(m===M.vgo)return [t.vgo,'Вакуумный газойль'];
  if(m===M.atmosphericResidue)return [t.atmosphericResidue,'Мазут · сопоставление по массе остатка'];
  if(m===M.distillate){
    // Non-classified DТ and industrial fuel can draw on the same straight
    // run cut. Only add the portion corroborated by the source material row.
    const industrial=t.distillate??0;
    const raw=!graph.has(dieselTreatment)?Math.min(t.diesel??0,profile.outside,Math.max(0,profile.straight-industrial)):0;
    if(industrial||raw)return [industrial+raw,raw?
      (industrial?'Топливо ТСМ/ТПБ и ДТ вне классов':'Прямогонный дистиллят в профиле ДТ вне классов'):
      'Топливо ТСМ/ТПБ · сопоставление по массе дистиллята'];
  }
  return [null,null];
}

function missingPath(m,profile,graph){
  const t=profile.targets;
  if(t.gasoline>0&&gasoline.has(m)&&!graph.reaches(m,gasEnds,gasoline))
    return 'В профиле есть автобензин. Нет полной цепочки от этого компонента до смешения.';
  if(t.diesel>profile.outside+1e-6&&middle.has(m)&&!graph.reaches(m,dieselEnds,middle))
    return dieselTreatment.has(m)?'Компонент ДТ продан отдельно. Проверить свойства партии и возможность товарного оформления или смешения.':
      'В профиле есть ДТ. Не воспроизведена полная цепочка подготовки и товарного выпуска.';
  if(t.jet>0&&jet.has(m))
    return m===M.kerosene&&!graph.has(jetTreatment)?'В профиле есть авиакеросин. Проверить качество прямогонной фракции и необходимость очистки.':
      'Проверить квалификацию и выпуск авиакеросина. Очистка сама по себе не подтверждает соответствие марке.';
  if(t.oil>0&&oils.has(m)&&!graph.has(new Set([M.baseOil])))
    return 'В профиле есть масла, в схеме отсутствует производство базового масла.';
  if(t.bitumen>0&&heavy.has(m)&&!graph.has(new Set([M.bitumen])))
    return 'В профиле есть битум. Проверить цепочку производства битума из остатков.';
  return null;
}

function diagnose(m,profile,graph){
  const {possible,linked,suppliers}=graph.forSale(m);
  const taking=linked.filter(g=>g.received>=1);
  const ids=rows=>rows.map(g=>g.id).join(', ');
  const gap=missingPath(m,profile,graph);
  const used=graph.pooled(m);
  if(used>0&&!gap)return ['split','В товарные смеси направлено '+
    (used/1000).toLocaleString('ru-RU',{maximumFractionDigits:3})+
    ' тыс. т этого компонента. Остаток продан отдельно с учётом состава партий, ограничений рецептуры и цен.',''];
  if(possible.length&&!linked.length&&suppliers.size)
    return ['unlinked','Совместимый приёмник есть. От источников поставки на терминал нет прямой подачи на него.',ids(possible)];
  if(linked.length&&!taking.length){
    const stopped=linked.every(g=>g.tonnes<1);
    return ['idle',stopped?'Связанные приёмники простаивают. Смотрите их питание и план загрузки.':
      'По этой ветви получено менее 1 т за год на приёмник. Проверить распределение между источниками.',ids(linked)];
  }
  if(gap)return ['gap',gap,ids(linked)];
  if(!possible.length&&m===M.atmosphericResidue&&profile.returned>0)
    return ['noProcess','В схеме источника остаток возвращают в нефть. Продажа этого потока в модели требует отдельной проверки границы НПЗ.',''];
  if(!possible.length&&m===M.vacuumResidue&&profile.targets.atmosphericResidue>0)
    return ['noProcess','Проверить мазутный пул. Гудрон нельзя автоматически приравнять к товарному мазуту.',''];
  if(!possible.length)return ['noProcess','Следующего совместимого передела в составе схемы нет. Сам факт отгрузки не указывает на простой.',''];
  if(!suppliers.size)return ['gap','Нет измеренной передачи на терминал. Проверить источник партии.',ids(possible)];
  if(linked.every(g=>g.tonnes>=g.capacityT*.95&&g.capacityT>0))
    return ['limited','Все подключённые приёмники загружены не менее чем на 95 %.',ids(linked)];
  const kt=sum(taking,g=>g.received)/1000;
  return ['split','С тех же источников передано на переработку '+kt.toLocaleString('ru-RU',{maximumFractionDigits:3})+
    ' тыс. т. Проверить долю шихты, остальные входы и ограничения по качеству.',ids(taking)];
}

function motor(name,run,profile,graph){
  const row=run.classes?.[name];
  return {target:profile.targets[name]??null,hasProcess:graph.has(name==='gasoline'?gasEnds:dieselTreatment),
    kt:row?row.totalT/1000:null,k5:row?row.indicative.K5/1000:null,unknown:row?row.indicative.unknown/1000:null};
}

export function productDestiny(world,run,audit,grades=[]){
  if(run.day!==360||!run.meters)throw Error('Нужны счётчики годового расчёта');
  const graph=routes(world,run),profile=referenceProfile(audit,run,grades);
  const result={total:0,...Object.fromEntries(Object.keys(keys).map(k=>[k,0])),
    gasoline:motor('gasoline',run,profile,graph),diesel:motor('diesel',run,profile,graph),rows:[],notes:[]};
  const sales=new Map();
  for(const {material:m,value} of run.outputs){
    if(boundaryCategory(m)!=='intermediate')continue;
    if(!(value>=0&&Number.isFinite(value)))throw Error('Некорректная масса отгрузки');
    sales.set(m,(sales.get(m)??0)+value);
  }
  for(const [material,kt] of sales){
    if(!kt)continue;
    const [target,ref]=match(material,profile,graph);
    const reference=Math.min(kt,target??0);
    const [code,reason,units]=reference>=kt?['reference','Сопоставлено по массе.','']:diagnose(material,profile,graph);
    result.total+=kt;
    result.reference+=reference;
    if(kt>reference)result[code]+=kt-reference;
    result.rows.push({material,label:MATERIALS[material],kt,reference,code,status:keys[code],units,
      reason:(reference>0?ref+'. ':'')+reason});
  }
  result.rows.sort((a,b)=>b.kt-a.kt);
  result.notes.push('В пределах профиля учтена только сопоставимая масса напрямую отгружаемых фракций. Название и объём не удостоверяют марку. Для остатка указан первый проверяемый признак по схеме.');
  if(result.gasoline.kt||result.diesel.kt)
    result.notes.push('Оценка К5 учитывает показатели, доступные по партиям. Полный паспорт топлива может содержать дополнительные ограничения.');
  for(const [name,fuel] of [['автобензин',result.gasoline],['ДТ',result.diesel]]){
    if(!fuel.hasProcess&&fuel.target>0){
      if(fuel===result.diesel&&profile.outside+1e-6>=fuel.target)
        result.notes.push('Весь объём ДТ в профиле указан вне классов. Для этой строки нет основания требовать К5.');
      else result.notes.push('В профиле есть '+name+', в модели отсутствует соответствующий передел. Проверить прямую отгрузку, привоз и смешение.');
    }
  }
  if(profile.grouped)result.notes.push('Профиль объединяет несколько площадок. Его объёмы не распределены между ними, межплощадочные передачи требуют отдельной сверки.');
  if(audit.partial)result.notes.push('В сценарии доступна только часть товарного профиля.');
  return result;
}

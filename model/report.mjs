import {displayNumber} from '../display-number.mjs';
import { solveFlowsheet, planningState } from './flowsheet.mjs';
import { exampleSite } from './examples.mjs';
import { recommendNext, recommendAfter } from './planning.mjs';
import { processes, materials } from './catalog.mjs';
import { operationExample } from './operations.mjs';

const formats = Array.from({length:7},(_,maximumFractionDigits)=>displayNumber({maximumFractionDigits}));
const fmt = (n, digits=2) => n==null ? '—' : formats[digits].format(n);
const hds = s => s.units.find(u => u.id==='ГО-ДТ');
const actionNames={process:'Построить процесс',connect:'Догрузить установку',supply:'Обеспечить сырьём',import:'Организовать поставку',utility:'Обеспечить мощность',quality:'Проверить качество',mode:'Изменить режим',offsite:'Подключить ОЗХ',dispatch:'Организовать отгрузку',storage:'Предусмотреть хранение',retain:'Использовать существующую связь'};
const statusNames={ready:'выполнимо',limited:'частично',conditional:'при условии'};
function cases() {
  const scenarios = [
    ['Urals, штатный режим',{}], ['Лёгкая малосернистая нефть',{assay:'light'}],
    ['Тяжёлая сернистая нефть',{assay:'heavy'}],['Urals, мягкий режим ГО',{hdsMode:'low'}],
    ['Urals, жёсткий режим ГО',{hdsMode:'high'}],['Urals, поставка H₂ 0,1 т/ч',{hydrogenTph:.1}],
    ['Urals, отключение внешнего электричества',{utilities:{electricityMW:0}}],
  ];
  return scenarios.map(([label,params])=>{const scheme=exampleSite(params);return {label,scheme,params,result:solveFlowsheet(scheme)};});
}
export function renderResults(stats) {
  const runs=cases(), base=runs[0].result;
  const lines=['# Расчётные эксперименты', '',
    'Схема принимает 625 т/ч нефти по двум отдельным линиям ЭЛОУ–АТ–ВТ. Дистиллят идёт на гидроочистку, часть ВГО — на гидрокрекинг, гудрон — на коксование. Узел смешения получает компоненты ГО и гидрокрекинга. Сернистый газ ГО направляется на установку Клауса. Остатки подач, непринятые фракции и продукция показаны на границе. Производительность 5 млн т/год соответствует 8000 ч/год при номинальной подаче.', '',
    '## Замена нефти, изменение режима и дефицит ресурсов','',
    '| Эксперимент | Гудрон двух ВТ, т/ч | Сера на входе ГО, мас. % | Сера после ГО, мг/кг | Готовая смесь ДТ, т/ч | Сера в смеси, мг/кг | Электроэнергия, МВт | Доп. топливо по НТС, МВт | Охлаждение, МВт |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|'];
  for(const {label,result:r} of runs) {
    const unit=hds(r), sOut=unit.outputs.sweetDiesel, product=r.boundary.finishedDiesel;
    const residue=r.units.filter(u=>u.process==='card:1.03').reduce((n,u)=>n+(u.outputs.vacuumResidue?.tph??0),0);
    lines.push('| '+[label,fmt(residue),fmt(unit.consumed.distillate?.sulfurWtPct,4),
      fmt(sOut?sOut.sulfurWtPct*10000:null,1),fmt(product?.tph??0),fmt(product?product.sulfurWtPct*10000:null,1),
      fmt(r.energy.electricityMW),fmt(r.energy.fuelMW),fmt(r.energy.coolingMW)].join(' | ')+' |');
  }
  const contract=base.contracts.finishedDiesel;
  const product=base.boundary.finishedDiesel;
  lines.push('', 'По демонстрационному контракту заказано '+fmt(contract.targetTph,0)+' т/ч ДТ. Проверяются сера до 10 мг/кг, цетановое число от 51 и плотность 820–845 кг/м³. На Urals приготовлено '+fmt(product.tph)+' т/ч смеси, по контракту зарезервировано '+fmt(contract.deliveredTph)+' т/ч, остаётся '+fmt(product.tph-contract.deliveredTph)+' т/ч.', '',
    '## Что меняет режим гидроочистки', '',
    'Все три опыта выполнены на Urals при неизменной схеме смешения. Подпитка H₂ указана на тонну основного дистиллята. Последняя колонка учитывает качество и договорный объём.', '',
    '| Опыт | H₂ на ГО, кг/т | Сера после ГО, мг/кг | Сера в смеси, мг/кг | ЦЧ смеси | Плотность, кг/м³ | По контракту, т/ч |',
    '|---|---:|---:|---:|---:|---:|---:|');
  for(const {label,result:r} of runs.filter(({params})=>!params.assay&&!params.utilities&&params.hydrogenTph==null)){
    const unit=hds(r),q=r.boundary.finishedDiesel;
    lines.push('| '+[label,fmt(unit.hydrotreating.hydrogenKgPerT),fmt(unit.hydrotreating.productSulfurMgKg),
      fmt(q.sulfurWtPct*10000),fmt(q.cetane),fmt(q.densityKgM3),fmt(r.contracts.finishedDiesel.deliveredTph)].join(' | ')+' |');
  }
  lines.push('', '[Уравнения и ограничения расчёта ГО](../hydrotreating.md) · [Распределение серы в продуктах гидрокрекинга](../quality.md)');
  lines.push('','Лёгкая и тяжёлая нефть — сценарные пробы. Для Urals TBP и содержание серы взяты из двух отдельных опубликованных измерений. Для выпуска нормативного ДТ нужна проверка спецификации партии. Здесь «готовая смесь» обозначает выход блока смешения.', '',
    '## Балансы установок при работе на Urals', '',
    '| Установка | Номинал, т/ч | Подача основного сырья, т/ч | Полезный нагрев, МВт | Охлаждение, МВт | Внешнее топливо, МВт | Покупная электроэнергия, МВт |',
    '|---|---:|---:|---:|---:|---:|---:|');
  for(const u of base.units)lines.push('| '+[u.id,fmt(u.capacityTph),fmt(u.actualTph),fmt(u.thermal?.heatingMW),
    fmt(u.thermal?.coolingMW),fmt(u.thermal?.fuelMW),fmt(u.thermal?.electricityMW)].join(' | ')+' |');
  lines.push('', 'На материальной границе базовой схемы вход составляет '+fmt(base.balance.inputTph,4)+' т/ч, выход — '+fmt(base.balance.outputTph,4)+' т/ч. Суммарная подача элементной серы равна '+fmt(base.balance.sulfurInputTph,5)+' т/ч, отвод — '+fmt(base.balance.sulfurOutputTph,5)+' т/ч. Невязка первого начала по независимой внешней границе площадки равна '+base.energy.boundaryResidualMW.toExponential(2)+' МВт. Энергетические ресурсы внешних служб вынесены в отдельный баланс.', '',
    '## Проверка каталога', '',
    'Численно рассчитано '+stats.modeRuns+' сочетаний установки и режима. Дополнительно для '+stats.portRuns+' прямых материальных связей продукт номинального расчёта источника подан получателю с фактическим качеством в пределах имеющегося расхода. Для остальных входов получателя заданы справочные подачи. Этот опыт проверяет перенос качества и замыкание балансов при стыковке. Достижимую загрузку без добавочных поставок проверяет расчёт конкретной схемы.',
    '', 'Максимальные абсолютные невязки в этих проверках — '+stats.maxMassResidualTph.toExponential(2)+' т/ч по массе, '+stats.maxSulfurResidualTph.toExponential(2)+' т/ч по сере и '+stats.maxEnergyResidualMW.toExponential(2)+' МВт по энергии.');
  if(stats.dryPorts?.length) lines.push('','Порты с нулевым выходом при справочном составе сырья: '+stats.dryPorts.map(x=>[x.source,x.material,x.receiver].join(' → ')).join(', ')+'.');
  const hydrotreater=hds(base), recycle=hydrotreater.internals.recirculations[0];
  lines.push('', '## Внутри гидроочистки дизельного топлива','',
    'На '+fmt(hydrotreater.actualTph)+' т/ч свежего дистиллята подаётся '+fmt(hydrotreater.consumed.hydrogen.tph,3)+' т/ч свежего H₂. По отдельному замкнутому контуру проходит '+fmt(recycle.tph,3)+' т/ч водородсодержащего газа при заданной сценарной норме 0,03 т/т. Циркуляция проходит через отдельные именованные линии и аппараты и не прибавляется к свежей поставке водорода. Расход межслойной ветви требует самостоятельного замера.');
  const {combustion,wetCooling}=base.energy.utilityBoundary;
  lines.push('', '## Внешние печи и оборотная вода', '',
    'Для этого опыта дополнительное топливо печей принято чистым метаном, коэффициент избытка воздуха — 1,15. Требуется '+fmt(combustion.fuelTph)+' т/ч метана и '+fmt(combustion.airTph)+' т/ч воздуха, образуется '+fmt(combustion.products.co2Tph)+' т/ч CO₂. В эту величину входит только дополнительное внешнее топливо печей.',
    '', 'На водяное охлаждение передано 70 % внешней холодильной нагрузки. При четырёх циклах концентрирования подпитка составляет '+fmt(wetCooling.makeupTph)+' т/ч, испарение — '+fmt(wetCooling.evaporationTph)+' т/ч, продувка — '+fmt(wetCooling.blowdownTph)+' т/ч, капельный унос — '+fmt(wetCooling.driftTph)+' т/ч. Эти расходы образуют отдельную границу общезаводского хозяйства.');
  const campaign=operationExample(), splitter=campaign.units[0];
  lines.push('', '## Недельная кампания при нехватке сырья','',
    'Сплиттер с номиналом 130 т/ч получает 39 т/ч нафты. В демонстрации порог накопления составляет три часа работы при заданной загрузке. Сокращённый сценарный межремонтный пробег позволяет увидеть несколько остановов за неделю. За '+campaign.elapsedHours+' ч выполнено пусков — '+splitter.starts+', общих ремонтов — '+splitter.repairs+'. Переработано '+fmt(splitter.processedT)+' т. Остаточная невязка запасов — '+campaign.balance.massResidualT.toExponential(2)+' т. Полный журнал по оборудованию и потреблению энергии выдаёт команда \`campaign\`.');
  const selectState=planningState(runs[0].scheme,base);
  for(const [label,recs] of [['Что строить на действующем заводе',recommendNext(selectState)],
    ['Что предусмотреть после строительства УЗК',recommendAfter(selectState,'УЗК')]]) {
    lines.push('','## '+label,'','Первые пять позиций автоматического списка для рассчитанного режима.', '',
      '| Действие | Готовность | Объект или поток | Обоснование |','|---|---|---|---|');
    for(const r of recs.slice(0,5))lines.push('| '+[actionNames[r.kind]??r.kind,statusNames[r.status]??r.status,processes[r.processId]?.label??materials[r.material]?.label??r.targetUnitId??'—',r.reason].map(v=>String(v).replaceAll('|','/')).join(' | ')+' |');
  }
  const newHds={units:[{id:'Новая ГО-ДТ',process:'card:2.04',capacityTph:100}],supply:{distillate:100}};
  const actions=recommendAfter(newHds,'Новая ГО-ДТ');
  const hydrogen=actions.find(a=>a.kind==='import'&&a.material==='hydrogen');
  if (hydrogen) lines.push('','## Если построена только гидроочистка ДТ','',
    'На площадке доступно 100 т/ч дистиллята, установлена ГО на 100 т/ч, поставки H₂ отсутствуют. Автоматическая рекомендация — '+hydrogen.reason+
    ' Варианты собственного производства водорода планировщик оценивает по доступности сырья, реагентов и энергии каждого варианта.');
  return lines.concat('','[Входная схема и сценарные пробы](../examples.mjs) · [Реестр связей](routes.md) · [Все составы завода](configurations.md)','').join('\n');
}

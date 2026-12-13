// Selected criteria only. Reference density is at 15 °C. Other temperatures
// and different test methods deliberately have separate keys. See docs/product-standards.md.
const labels={
  sulfurMgKg:'Общая сера, мг/кг', densityKgM3:'Плотность при 15 °C, кг/м³', density20KgM3:'Плотность при 20 °C, кг/м³',
  cetane:'Цетановое число', cetaneIndex:'Цетановый индекс', ron:'Октановое число, ИОЧ', mon:'Октановое число, МОЧ',
  cfppC:'Предельная температура фильтруемости, °C', cloudC:'Температура помутнения, °C',
  viscosity40:'Кинематическая вязкость при 40 °C, мм²/с', viscosity20:'Кинематическая вязкость при 20 °C, мм²/с',
  viscosity100:'Кинематическая вязкость при 100 °C, мм²/с', waterMgKg:'Вода, мг/кг',
  flashClosedC:'Вспышка в закрытом тигле, °C', flashOpenC:'Вспышка в открытом тигле, °C',
  t10VolC:'Перегонка 10 % об., °C', t50VolC:'Перегонка 50 % об., °C', t90VolC:'Перегонка 90 % об., °C',
  t95VolC:'Перегонка 95 % об., °C', polyaromaticsWtPct:'Полициклическая ароматика, % мас.',
  fameVolPct:'Метиловые эфиры жирных кислот, % об.', benzeneVolPct:'Бензол, % об.', olefinsVolPct:'Олефины, % об.',
  aromaticsVolPct:'Ароматика, % об.', oxygenWtPct:'Кислород, % мас.', ethanolVolPct:'Этанол, % об.',
  summerKPa:'Давление паров летом, кПа', crystallizationC:'Начало кристаллизации, °C',
  freezingPointC:'Температура замерзания, °C',finalBoilingC:'Конец кипения, °C',
  viscosityMinus20:'Кинематическая вязкость при −20 °C, мм²/с',netHeatMjKg:'Низшая теплота сгорания, МДж/кг',
  mercaptanSulfurMgKg:'Меркаптановая сера, мг/кг', pourC:'Температура застывания, °C',
  h2sMercaptanWtPct:'Сероводород и меркаптановая сера, % мас.', h2sWtPct:'Сероводород, % мас.',
  vapor45MPa:'Избыточное давление паров при 45 °C, МПа', propanePropyleneWtPct:'Пропан и пропилен, % мас.',
  butanesButenesWtPct:'Бутаны и бутилены, % мас.', saturatesWtPct:'Насыщенные углеводороды, % мас.',
  viscosityIndex:'Индекс вязкости', acidNumber:'Кислотное число, мг KOH/г',
  penetration25:'Пенетрация при 25 °C, 0,1 мм', softeningC:'Размягчение по КиШ, °C', ductility0:'Растяжимость при 0 °C, см',
  brittleC:'Температура хрупкости, °C', massChangeAbsPct:'Модуль изменения массы при старении, %',
  softeningChangeC:'Изменение температуры размягчения при старении, °C',
  retainedPenetrationPct:'Остаточная пенетрация, %', solubilityWtPct:'Растворимость, % мас.'
};
export {labels as specificationLabels};
const min=value=>({min:value}),max=value=>({max:value}),range=(min,max)=>({min,max});
const gost=(n,id)=>['ГОСТ '+n,'https://files.stroyinf.ru/Data/'+id+'.pdf'];
const dieselGost=gost('32511-2013','570/57041'),gasolineGost=gost('32513-2013','563/56325');
const eu=['Директива 2009/30/EC','https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32009L0030'];
const api=['API 1509 · E.1.3','https://www.api.org/products-and-services/engine-oil/documents/api-1509-documents'];
const imo=['MARPOL VI · IMO','https://www.imo.org/en/mediacentre/hottopics/pages/sulphur-2020.aspx'];
const roadDiesel=['diesel','finishedDiesel','sweetDiesel','hydroDiesel','distillate','paraffinicDiesel'];
const gasoline=['gasoline','reformate','isomerate','alkylate','sweetFccNaphtha','fccNaphtha'];
const dieselCriteria={sulfurMgKg:max(10),cetane:min(51),densityKgM3:range(820,845),cetaneIndex:min(46),
  viscosity40:range(2,4.5),flashClosedC:{gt:55},waterMgKg:max(200),t95VolC:max(360),polyaromaticsWtPct:max(8)};
const petrolCriteria={sulfurMgKg:max(10),benzeneVolPct:max(1),olefinsVolPct:max(18),aromaticsVolPct:max(35)};
const apiII={saturatesWtPct:min(90),sulfurMgKg:max(300)};
const gasCriteria={h2sMercaptanWtPct:max(.013),h2sWtPct:max(.003),vapor45MPa:max(1.6)};
function spec(id,name,materials,[standard,url],criteria,oneOf=[]){
  return {id,name,materials,standard,url,criteria,oneOf};
}

export const productStandards=[
  ...['C','A','B','D','E','F'].map(grade=>spec('diesel-'+grade,'ДТ '+('EF'.includes(grade)?'межсезонное':'летнее')+' К5 · сорт '+grade,
    roadDiesel,dieselGost,{...dieselCriteria,cfppC:max(5-5*'ABCDEF'.indexOf(grade))})),
  ...[0,1,2,3,4].map(i=>spec('diesel-class-'+i,'ДТ '+(i===4?'арктическое':'зимнее')+' К5 · класс '+i,roadDiesel,dieselGost,{
    ...dieselCriteria,cfppC:max(-20-i*6),cloudC:max(-10-i*6),densityKgM3:range(800,i<2?845:840),
    viscosity40:range([1.5,1.5,1.5,1.4,1.2][i],4),cetane:min([49,49,48,47,47][i]),cetaneIndex:min(i<3?46:43),
    flashClosedC:min([55,55,40,30,30][i])})),
  spec('en590','EN 590 · сорт C',roadDiesel,['DieselNet · таблицы 2, 3','https://dieselnet.com/standards/eu/fuel_automotive.php#en590'],
    {...dieselCriteria,flashClosedC:min(55),cfppC:max(-5),fameVolPct:max(7)}),
  spec('eu-diesel','ДТ ЕС · приложение II',roadDiesel,eu,{sulfurMgKg:max(10),cetane:min(51),densityKgM3:max(845),
    t95VolC:max(360),polyaromaticsWtPct:max(8),fameVolPct:max(7)}),
  spec('ulsd','ДТ США · ULSD',roadDiesel,['EPA · сера в ДТ','https://www.epa.gov/diesel-fuel-standards/diesel-fuel-standards-and-rulemakings'],
    {sulfurMgKg:max(15)}),
  ...[[92,83],[95,85],[98,88],[100,88]].map(([ron,mon])=>spec('ai-'+ron,
    'Бензин АИ-'+ron+'-К5'+(ron===98?' · справочно':''),gasoline,
    ron===100?['Договорные ИОЧ 100 и МОЧ 88 · остальные показатели по '+gasolineGost[0],gasolineGost[1]]:gasolineGost,{
    ron:min(ron),mon:min(mon),densityKgM3:range(725,780),...petrolCriteria,oxygenWtPct:max(2.7),ethanolVolPct:max(5)})),
  spec('eu-gasoline','Бензин ЕС · приложение I',gasoline,eu,{ron:min(95),mon:min(85),...petrolCriteria,oxygenWtPct:max(3.7),summerKPa:max(60)}),
  spec('ts-1','Керосин ТС-1',['ts1','kerosene','sweetKerosene'],gost('10227-2013','562/56251'),{
    sulfurMgKg:max(2000),density20KgM3:min(775),t10VolC:max(165),t50VolC:max(195),t90VolC:max(230),
    flashClosedC:min(28),crystallizationC:max(-60),mercaptanSulfurMgKg:max(30),viscosity20:min(1.25)}),
  spec('jet-a-1','Керосин Jet A-1',['jetA1','kerosene','sweetKerosene'],['ASTM D1655 и DEF STAN 91-091 · ExxonMobil',
    'https://www.exxonmobil.com/en/aviation/products-and-services/products/exxonmobil-jet-a-1'],{
    sulfurMgKg:max(3000),mercaptanSulfurMgKg:max(30),densityKgM3:range(775,840),aromaticsVolPct:max(25),
    t10VolC:max(205),finalBoilingC:max(300),flashClosedC:min(38),freezingPointC:max(-47),
    viscosityMinus20:{gt:0,max:8},netHeatMjKg:min(42.8)}),
  spec('pt','Пропан технический',['propane','lpg'],gost('20448-2018','698/69878'),{propanePropyleneWtPct:min(75),...gasCriteria}),
  spec('pbt','Смесь пропан-бутан техническая',['lpg','propane'],gost('20448-2018','698/69878'),{butanesButenesWtPct:max(60),...gasCriteria}),
  spec('imo-global','Судовое топливо · вне зон ECA',['bunkerFuel'],imo,{sulfurMgKg:max(5000)}),
  spec('imo-eca','Судовое топливо · зоны ECA по SOₓ',['bunkerFuel'],imo,{sulfurMgKg:max(1000)}),
  spec('m100','Мазут 100 · сера до 3 %',['bunkerFuel','atmosphericResidue','visResidue'],gost('10585-2013','562/56252'),{
    sulfurMgKg:max(30000),viscosity100:max(50),flashOpenC:min(110),pourC:max(25)}),
  spec('api-I','Базовое масло · группа I',['baseOil'],api,{viscosityIndex:{min:80,lt:120},
    saturatesWtPct:{lt:90},sulfurMgKg:{gt:300}},['saturatesWtPct','sulfurMgKg']),
  spec('api-II','Базовое масло · группа II',['baseOil'],api,{...apiII,viscosityIndex:{min:80,lt:120}}),
  spec('api-III','Базовое масло · группа III',['baseOil'],api,{...apiII,viscosityIndex:min(120)}),
  ...[[20,29,35,.03,10000,890,200],[40,61,75,.05,11000,900,220]].map(([grade,low,high,acid,s,rho,flash])=>
    spec('i-'+grade,'Масло И-'+grade+'А · сернистая нефть',['baseOil'],gost('20799-88','53/5338'),{
      viscosity40:range(low,high),acidNumber:max(acid),sulfurMgKg:max(s),density20KgM3:max(rho),pourC:max(-15),flashOpenC:min(flash)})),
  ...[[50,70,51,3.5,-16],[70,100,47,3.7,-18]].map(([low,high,soft,duct,brittle])=>
    spec('bnd-'+low,'Битум БНД '+low+'/'+high,['bitumen'],gost('33133-2014','599/59902'),{
      penetration25:range(low+1,high),softeningC:min(soft),ductility0:min(duct),brittleC:max(brittle),
      flashOpenC:min(230),massChangeAbsPct:max(.6),softeningChangeC:max(7)})),
  ...[[50,70,46,54,50,.5],[70,100,43,51,46,.8]].map(([low,high,tempMin,tempMax,pen,mass])=>
    spec('en-bitumen-'+low,'Битум '+low+'/'+high,['bitumen'],['EN 12591 · ORLEN',
      'https://www.orlen.pl/en/for-business/products/bitumens/paving-grade-bitumens/paving-grade-bitumen-'+low+'-'+high],{
      penetration25:range(low,high),softeningC:range(tempMin,tempMax),retainedPenetrationPct:min(pen),
      softeningChangeC:max(9),massChangeAbsPct:max(mass),flashOpenC:min(230),solubilityWtPct:min(99)}))
];
const profiles=new Map(productStandards.map(p=>[p.id,p]));
function profile(id){
  const p=profiles.get(id);
  if(!p)throw new RangeError('Неизвестная спецификация '+id);
  return p;
}
export function standardsFor(material){
  return productStandards.filter(p=>p.materials.includes(material));
}

// Thresholds for solveFlowsheet({productSpecs}) and quoteSale. Keep the engine's
// wt% convention, and omit fields which the simulator cannot transport.
export function screeningLimits(id){
  const {criteria,oneOf}=profile(id),rules={};
  for(const key of ['sulfurMgKg','densityKgM3','cetane','ron']){
    if(!criteria[key]||oneOf.includes(key))continue;
    const scale=key==='sulfurMgKg'?10000:1;
    rules[key==='sulfurMgKg'?'sulfurWtPct':key]=Object.fromEntries(
      Object.entries(criteria[key]).map(([op,value])=>[op,value/scale]));
  }
  return rules;
}

function check(key,actual,limits){
  if(actual==null)return 'missing';
  if(!Number.isFinite(actual))return 'invalid';
  const temperature=key.endsWith('C');
  if((temperature&&actual<=-273.15)||(!temperature&&key!=='viscosityIndex'&&actual<0)||
      (key.endsWith('Pct')&&actual>100)||(key.endsWith('MgKg')&&actual>1e6)||
      ((key.endsWith('KgM3')||/^viscosity[0-9]/.test(key))&&actual===0))return 'invalid';
  // Allow only numerical roundoff in averaged samples at the inclusive thresholds.
  const eps=1e-8*(key==='sulfurMgKg'?10000:1);
  if(actual<limits.min-eps || actual>limits.max+eps || actual<=limits.gt || actual>=limits.lt)return 'outside';
  return 'within';
}

// Any values not present in the physical stream may be supplied as a separate
// lab record. Never infer a pour point or penetration from sulfur or density.
export function assessSpecification(id,quality={},lab={}){
  const {criteria,oneOf}=profile(id);
  const rows=Object.entries(criteria).map(([key,limits])=>{
    const measured=quality?.[key]??(key==='sulfurMgKg'&&Number.isFinite(quality?.sulfurWtPct)?quality.sulfurWtPct*10000:null);
    const value=measured??lab[key];
    return {key,label:labels[key],limits,value:value??null,manual:measured==null&&Number.isFinite(value),
      alternative:oneOf.includes(key),status:check(key,value,limits)};
  });
  const required=rows.filter(r=>!r.alternative).map(r=>r.status);
  if(oneOf.length){
    const choices=rows.filter(r=>r.alternative).map(r=>r.status);
    required.push(choices.includes('within')?'within':choices.includes('missing')?'missing':'outside');
  }
  const measured=rows.filter(r=>r.status!=='missing').length;
  const status=rows.some(r=>r.status==='invalid')?'invalid':required.includes('outside')?'outside':
    !measured?'unknown':required.includes('missing')?'partial':'screened';
  return {status,rows,measured,total:rows.length};
}

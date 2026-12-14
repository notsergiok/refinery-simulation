import {constructionQuote,constructionRate} from './construction.mjs';
import {formatDaily} from './capacity-units.mjs';
import {GROUP_TYPES} from './plant.mjs';
import {processes,sizeEquipment} from './model/catalog.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {RECIPES} from './scenario-recipes.mjs';

// Fractions are section design feeds on one tonne of the complex's primary
// feed. The vacuum section is designed for the Urals 360+ yield. Different
// supplies can overload it. Chambers A/B are two positions in one coking line.
const amount=(r,k)=>r.outputs.find(([i])=>i===M[k])[1];
const naphthaYield=amount(RECIPES.naphthaHDS,'sweetNaphtha');
const section=(keys,model,ratio=1)=>({keys:keys.split(' '),model,ratio});
const wash=section('feed water desalter','1.01');
const atm=section('heater tower over kero strip bottom','1.02');
const starter={
  source:{primary:'crude',model:'receipt'},
  'import:crude':{primary:'crude',model:'receipt'},
  avt:{primary:'crude',sections:[wash,atm,section('vacHeater vac','1.03',amount(RECIPES.cdu,'atmosphericResidue'))]},
  elouAt:{primary:'crude',sections:[wash,atm]},
  at:{primary:'crude',sections:[section('feed heater tower over kero strip bottom','1.02')]},
  column:{primary:'crude',model:'1.02'},cracker:{primary:'atmosphericResidue',model:'4.10'},
  coker:{primary:'vacuumResidue',model:'4.07'},
  gasoline:{primary:'naphtha',sections:[section('feed heater hds strip','2.01'),section('split','1.04',naphthaYield),
    section('iso isoSep','3.03',naphthaYield*amount(RECIPES.split,'lightNaphtha')),
    section('reform refSep','3.01',naphthaYield*amount(RECIPES.split,'heavyNaphtha'))]},
  diesel:{primary:'distillate',sections:[section('feed hds strip','2.04'),section('dewax finish','dewax',amount(RECIPES.dieselHDS,'sweetDiesel'))]},
  blend:{primary:'reformate',model:'starterBlend'},
  psa:{primary:'richGas',model:'psa'},
  etherDosing:{primary:'gasoline',model:'etherDosing'},
};
const techKeys=new Set([...Object.keys(processes),...Object.keys(starter)]);
const clean=x=>Number(x.toPrecision(10));
const stockModes=new Set(['reaction','blend','visbreak','column']);
const description='Параллельные аппараты одной позиции работают на общие коллекторы. На схеме они представлены одной батареей с суммарной пропускной способностью и общим остановом. Стоимость — сценарная оценка строительства.';
const moduleSource='Сценарные модули на 25, 50 и 100 % базового типоразмера. Поставочный каталог для этой технологии отсутствует.';
function fixedSection(q,nominal){
  const trains=Math.max(1,Math.ceil(q/nominal-1e-12));
  const size=[.25,.5,1].find(f=>nominal*f*trains>=q*(1-1e-12));
  const rating=nominal*(size??1);
  return {count:trains,rating,installed:trains*rating,method:'standardModules',source:moduleSource};
}
function design(section,capacityTph){
  const q=capacityTph*section.ratio,card=section.model;
  if(card==='starterBlend'){
    const productTPerT=RECIPES.blend.outputs[0][1];
    const rating=200*.75/productTPerT,count=Math.max(1,Math.ceil(q/rating-1e-12));
    return {count,rating,installed:count*rating,method:'blendingSkids',source:'1.06, NPZ_I_data.json. Модули 200 м³/ч, проектная плотность смеси 0,75 т/м³. Учтена двухкомпонентная рецептура стартового завода.'};
  }
  if(card==='etherDosing'){
    const rating=200*.75*.90,count=Math.max(1,Math.ceil(q/rating-1e-12));
    return {count,rating,installed:count*rating,method:'blendingSkids',
      source:'1.06 · модуль 200 м³/ч, расчётная плотность 0,75 т/м³. До 10 % массы выпуска приходится на ввод МТБЭ.'};
  }
  if(card==='psa')return fixedSection(q,GROUP_TYPES.psa.nominalRate*3600);
  if(card==='receipt')return fixedSection(q,GROUP_TYPES.source.nominalRate*3600);
  if(card==='dewax')return fixedSection(q,GROUP_TYPES.diesel.nominalRate*3600*section.ratio);
  const passport=processes[card.startsWith('card:')?card:'card:'+card];
  if(passport.sizingMethod==='nameplateCopies')return fixedSection(q,passport.nominalTph);
  const d=sizeEquipment(passport.id,q),rated=d.installedTph/d.trainCount;
  return {count:d.trainCount,rating:rated,installed:d.installedTph,method:d.method,
    original:d.equipment,source:d.equipment.find(e=>e.sizing.method!== 'perTrain')?.sizing.source??passport.source};
}
function dimensions(section,stage,catalog){
  const d=section.original?.find(e=> catalog?e.id===stage.key:e.type===stage.equipmentType ||
    (stage.key==='split' && e.id==='c'))?.sizing;
  if(d?.volumeM3)return {volumeM3:d.volumeM3,ratedVolumeFlowM3h:d.ratedVolumeFlowM3h};
  if(d?.diameterM)return {diameterM:d.diameterM,...(d.heightBetweenTangentsM?{heightM:d.heightBetweenTangentsM}:{})};
  if(d?.ratedVolumeFlowM3h)return {ratedVolumeFlowM3h:d.ratedVolumeFlowM3h};
  if(section.method==='blendingSkids'&&stage.equipmentType==='mixer')return {ratedVolumeFlowM3h:200};
  return {};
}
function layout(type,q){
  const catalog=processes[type],legacy=starter[type],base=GROUP_TYPES[type];
  const relevant=legacy?.sections??[{model:catalog?type:legacy.model,ratio:1}];
  const sections=relevant.map(s=>({...s,...design(s,q)}));
  const hardware=[],byKey=new Map();
  const physical=catalog?new Set(catalog.equipment.map(e=>e.id)):null;
  for(const stage of base.units){
    const s=sections.find(v=>!v.keys||v.keys.includes(stage.key));
    if(!s)throw new Error('В описании мощности отсутствует аппарат '+type+'/'+stage.key);
    byKey.set(stage.key,s);
    if(physical&&!physical.has(stage.key))continue; // material terminals are not extra pressure vessels
    const serial=!catalog&&stage.key==='desalter'?2:1;
    const alternating=type==='coker'&&['drumA','drumB'].includes(stage.key) || catalog?.cardId==='4.07'&&['a','b'].includes(stage.key);
    const role=alternating?'Чередующаяся камера':serial===2?'Две последовательные ступени':
      s.count>1?'Параллельная батарея':'Рабочая позиция';
    const dimension=dimensions(s,stage,catalog);
    hardware.push({key:stage.key,label:stage.label,type:stage.equipmentType,count:s.count*serial,
      parallel:s.count,serial,capacityPerUnitTph:clean(s.rating),sectionFeed:catalog?catalog.primary:sections.length===1?legacy.primary:
        s.model==='dewax'?'sweetDiesel':s.model==='starterBlend'?'reformate':processes['card:'+s.model].primary,
      dimension,role,method:s.method,source:s.source});
  }
  return {byKey,equipment:hardware,trainCount:Math.max(...sections.map(s=>s.count)),
    installedTph:Math.min(...sections.map(s=>s.installed/s.ratio))};
}
export function sizingOptions(type){
  if(!techKeys.has(type))return null;
  const primary=processes[type]?.primary??starter[type].primary,defaultTph=GROUP_TYPES[type].nominalRate*3600;
  return {defaultTph,minTph:.001,maxTph:1e6,presets:[.5,1,2,4].map(f=>f===1?defaultTph:clean(defaultTph*f)),
    basisLabel:MATERIALS[M[primary]],primary};
}
const standard=new Map();
function standardLayout(type){
  if(!standard.has(type))standard.set(type,layout(type,sizingOptions(type).defaultTph));
  return standard.get(type);
}
function quote(type,capacityTph,world){
  const options=sizingOptions(type);
  if(!options)return null;
  const q=capacityTph===undefined?options.defaultTph:capacityTph;
  if(!Number.isFinite(q)||q<options.minTph||q>options.maxTph)throw new RangeError('Проектная подача должна составлять от '+formatDaily(options.minTph)+' до '+formatDaily(options.maxTph)+'.');
  const base=GROUP_TYPES[type],ref=standardLayout(type),d=q===options.defaultTph?ref:layout(type,q);
  const {usdMillion,exponent}=constructionQuote(type,q);
  const costRub=Math.round(usdMillion*1e6*constructionRate(world));
  const cost=world?.engineeringMode?costRub:Math.round(base.cost*(q/options.defaultTph)**exponent);
  const info={capacityTph:q,installedTph:clean(d.installedTph),trainCount:d.trainCount,cost,costRub,usdMillion,width:base.width,height:base.height,
    equipment:d.equipment.map(e=>({...e,dimension:{...e.dimension}})),basisLabel:options.basisLabel,primary:options.primary,description};
  return {info,design:d};
}
export const quoteProcessSize=(type,capacityTph,world)=>quote(type,capacityTph,world)?.info??null;
const historical=new Map();
export function installedProcessSize(group){
  if(group?.sizing)return group.sizing;
  if(!techKeys.has(group?.type))return null;
  if(!historical.has(group.type)){
    const info=quoteProcessSize(group.type);
    historical.set(group.type,{...info,installedTph:info.capacityTph,
      description:'Штатная комплектация. Подача ограничена исходной паспортной мощностью блока. Число аппаратов рассчитано для этой мощности.'});
  }
  return historical.get(group.type);
}

// The legacy automatic router saved a material or delivery label, while
// manually drawn lines have no such marker. Explicit splits and controls
// always win, even on a line originally chosen by the commissioning wizard.
export function adjustableProcessLine(edge,to,added=false){
  if(edge.schematic||edge.groupId||edge.materials?.length!==1||edge.priority==='metered'||
    edge.baseDuty!=null||edge.productionTargets||edge.headerInletPriority||edge.drawFraction!=null||edge.spillAbove!=null)return false;
  const label=MATERIALS[edge.materials[0]];
  return added||edge.label===label||edge.label===label+' → '+to.label;
}

export function connectionDesignRate(a,b,materials,accepted=materials){
  function port(node,side,grades){
    const ratios=node.recipe?.[side].filter(([m])=>grades.includes(m));
    if(ratios?.length)return node.nominalRate*ratios.reduce((sum,[,q])=>sum+q,0);
    return node.nominalRate*(side==='outputs'?node.outputRateFactor:1);
  }
  return 1.35*Math.min(port(a,'outputs',materials),port(b,'inputs',accepted));
}

// Return a new graph descriptor; never alter the template or previously built
// stock compartments. Every material port keeps its original stable key.
export function sizedGroupSpec(type,capacityTph,world){
  const selection=quote(type,capacityTph,world);
  if(!selection)throw new RangeError('Для этого объекта не задаётся проектная мощность процесса.');
  const {info,design}=selection,base=GROUP_TYPES[type],nominal=base.nominalRate*3600;
  const hardware=new Map(info.equipment.map(e=>[e.key,e]));
  const units=base.units.map(stage=>{
    const s=design.byKey.get(stage.key),sectionMax=s.installed/s.ratio;
    const factor=sectionMax/nominal,produces=stage.process==='source'||!!stage.recipe||stockModes.has(stage.process);
    // In a starter complex every named reaction is one stage, unlike card
    // models whose local reactions share a single plant throughput extent.
    const stageRate=starter[type]&&produces?s.installed/3600:(stage.nominalRate??base.nominalRate)*factor;
    const e=hardware.get(stage.key),volume=e?.dimension.volumeM3;
    // Desalter figures are shell volumes. Use 80% at design crude density as
    // the playable working inventory. Other vessels use their reference hold-up.
    const capacity=volume?e.count*volume*.80*.8735:stage.capacity*factor;
    // The coker furnace and both alternating drums share one feed meter.
    // The pump's spare installed capacity is not independent crude demand.
    const metered=produces || type==='coker' && (stage.key==='feed'||stage.key==='heater');
    return {...stage,nominalRate:stageRate,capacity,
      setting:(stage.setting??1)*(metered?Math.min(1,info.capacityTph/sectionMax):1),
      ...(stage.limits?{limits:stage.limits.map(([m,v])=>[m,v*capacity/stage.capacity])}:{})};
  });
  const links=base.links.map(link=>{
    if(link.schematic)return link;
    const a=design.byKey.get(link.from),b=design.byKey.get(link.to);
    const factor=Math.min(a.installed/a.ratio,b.installed/b.ratio)/nominal;
    return {...link,designScale:factor};
  });
  return {...base,units,links,cost:info.cost,nominalRate:info.capacityTph/3600,sizing:info};
}

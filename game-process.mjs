// A batch always uses one tonne of the primary feed. Physical inventory and
// coupling across apparatus are owned by the engine, which scales this result.
import {M} from './scenario-data.mjs';
import {RECIPES,etherPerBase} from './scenario-recipes.mjs';
import {GROUP_TYPES} from './plant.mjs';
import {EXAMPLES} from './balance-examples.mjs';
import {processes} from './model/catalog.mjs';
import {makeStream,mixStreams,transform,processCharge} from './model/quality.mjs';
import {energyBalance} from './model/energy.mjs';

const materialKeys=Object.entries(M).sort((a,b)=>a[1]-b[1]).map(([key])=>key);
export const gameMaterialKey=index=>materialKeys[index];
const named=rows=>Object.fromEntries(rows.map(([i,x])=>[materialKeys[i],x]));
const indexed=streams=>Object.entries(streams).map(([m,s])=>[M[m],s.tph]);
const bindings=new Map();
function bind(locations,recipe,cardId,label,options={}){
  const base=processes['card:'+cardId],inputs=options.inputs??named(recipe.inputs),outputs=named(recipe.outputs);
  const spec={...base,id:options.id??base.id,label,inputs,outputs,primary:Object.keys(inputs)[0],
    source:[options.source??recipe.source,options.note].filter(Boolean).join(' '),modes:options.modes??base.modes,
    utilities:options.utilities??base.utilities};
  for(const location of locations){
    const [type,key]=location.split('/'),group=GROUP_TYPES[type],stage=group.units.find(n=>n.key===key);
    const nominalTph=(stage.nominalRate??group.nominalRate)*3600;
    const actual={...spec,primaryEquipmentKey:key,equipment:[{id:key,label:stage.label,type:stage.equipmentType}],
      nominalTph,totalFeedTph:nominalTph*Object.values(inputs).reduce((a,b)=>a+b,0)};
    const internal=options.internalOutputs?{...actual,outputs:options.internalOutputs}:actual;
    bindings.set(location,{spec:actual,internal,productNames:options.productNames});
  }
}
const R=RECIPES;
const {naphtha:unstableNaphtha,...towerCuts}=named(R.cdu.outputs);
const towerOptions={internalOutputs:{unstableNaphtha,...towerCuts},
  productNames:{unstableNaphtha:'naphtha'},note:'Керосин после отпарки идёт на отдельную переработку. Остаток поступает в смесь средних дистиллятов. Отдельный ввод пара в этой схеме отсутствует.'};
bind(['avt/desalter','elouAt/desalter'],R.desalt,'1.01','Промывка и обессоливание нефти');
bind(['avt/tower','elouAt/tower'],R.cdu,'1.02','Атмосферная перегонка',towerOptions);
bind(['at/tower'],R.cdu,'1.02','АТ на подготовленной нефти',{...towerOptions,inputs:{crude:1}});
bind(['avt/vac'],R.vdu,'1.03','Вакуумная перегонка мазута',{note:'Для стартового материального баланса принята сухая перегонка без отдельного ввода пара.'});
bind(['gasoline/hds'],R.naphthaHDS,'2.01','Гидроочистка нафты');
bind(['gasoline/split'],R.split,'1.04','Сплиттер очищенной нафты');
bind(['gasoline/iso'],R.iso,'3.03','Изомеризация лёгкой нафты');
bind(['gasoline/reform'],R.reform,'3.01','Полурегенеративный риформинг');
bind(['blend/mixer'],R.blend,'1.06','Смешение бензина',{source:'Двухкомпонентная рецептура по фактическому совместному поступлению риформата и изомеризата. До получения обеих партий используется номинальное соотношение.',note:'Плотность, сера и исследовательское октановое число определяются по потокам изомеризата и риформата. Смешение октановых чисел принято линейным по объёму.'});
bind(['etherDosing/mixer'],R.etherDosing,'1.06','Дозирование МТБЭ в бензин');
bind(['diesel/hds'],R.dieselHDS,'2.04','Гидроочистка дизельного пула');
const {distillate:cokerSideCut,...dryCoker}=named(R.coke.outputs);
bind(['coker/drumA','coker/drumB'],R.coke,'4.07','Камера замедленного коксования',{
  internalOutputs:{...dryCoker,lightGasOil:cokerSideCut},productNames:{lightGasOil:'distillate'},
  note:'Сухой кокс выходит на склад. Лёгкий газойль направляется в общий пул гидроочистки, сохраняя собственную сернистость, плотность и цетановое число.'});
function localModes(temperatures,pressures,limits,location){
  return Object.fromEntries(['low','normal','high'].map((m,i)=>[m,{temperatureC:temperatures[i],pressureBar:pressures[i],
    severity:[.94,1,1.06][i],minLoad:limits[0],maxLoad:limits[1],location,source:'Иллюстративные режимы стартовой схемы.'}]));
}
bind(['utility/psa','psa/psa'],R.psa,'2.09','Короткоцикловое выделение водорода',{
  id:'game:psa',modes:localModes([30,35,40],[18,23,28],[.35,1.06],'Слой адсорбера при подаче'),
  utilities:{...processes['card:2.09'].utilities,electricityKWhPerT:17,netElectricityKWhPerT:17,reactionKJPerKg:0,
    explicitFuel:{},electricitySource:'Сценарные 17 кВт·ч/т газа для PSA и подготовки питания.'},
  note:'R18 задаёт разделение ВСГ на составляющие по фиксированному содержанию H₂. Газовый состав по компонентам и изотермы сорбции не заданы.'});
bind(['diesel/dewax'],R.dewax,'2.04','Каталитическая депарафинизация дизеля',{
  id:'game:dewax',modes:localModes([315,335,355],[35,43,51],[.6,1.08],'Каталитический реактор депарафинизации'),
  utilities:{...processes['card:2.04'].utilities,electricityKWhPerT:23,netElectricityKWhPerT:23,reactionKJPerKg:-85,
    electricitySource:'Сценарная оценка для гидроизомеризации дизельной фракции.'},
  note:'В принятой модели рост жёсткости повышает отбор нафты за счёт дизеля. Цетановое число зависит от питания и жёсткости. Сера распределяется между жидкими погонами без отдельного потока H₂S.'});

// Two older templates retain the documented Assam and Kuwait mass balances.
// A newly built column has an actual TBP cut. Its gas/LPG assay is unresolved
// within the first bin, so their shares of the overhead use the R01 reference.
const assam=EXAMPLES.find(b=>b.id==='R01').outputs;
const kuwait=EXAMPLES.find(b=>b.id==='R11').outputs;
const refLight=assam['Лёгкая нафта']+assam['Тяжёлая нафта'];
const refGas=assam['Газ C1–C2'],refLpg=assam['СУГ'];
const lightTotal=refLight+refGas+refLpg;
const assayProducts={fuelGas:refGas/100,lpg:refLpg/100,naphtha:refLight/100,
  distillate:(assam['Керосиновая фракция']+assam['Лёгкий газойль']+assam['Тяжёлый газойль'])/100,
  atmosphericResidue:assam['Мазут 360+']/100};
function referenceRecipe(primary,outputs,source){
  return {inputs:[[M[primary],1]],outputs:Object.entries(outputs).map(([m,q])=>[M[m],q]),source};
}
const assamRecipe=referenceRecipe('crude',assayProducts,'R01, проектный массовый баланс Assam. В наиболее лёгком погоне газа и СУГ принимаются доли 0,1/16,35 и 0,9/16,35 соответственно.');
bind(['column/tower'],assamRecipe,'1.02','АТ с раздельным выводом газа и СУГ',{
  internalOutputs:towerOptions.internalOutputs,
  productNames:{...towerOptions.productNames},note:'Общий выход головного погона и отбора 360+ зависит от фактической TBP.'});
const historicalTower=bindings.get('column/tower');
// Older single-node API represents a specified reference batch, with fixed yields.
historicalTower.spec.outputs={...named(R.cdu.outputs),naphtha:towerOptions.internalOutputs.unstableNaphtha*refLight/lightTotal,
  fuelGas:towerOptions.internalOutputs.unstableNaphtha*refGas/lightTotal,lpg:towerOptions.internalOutputs.unstableNaphtha*refLpg/lightTotal};
const oldSpec={...historicalTower.spec,outputs:assayProducts,id:'game:assam-batch',source:'R01. Изолированный архивный расчёт при фиксированном массовом разделении Assam.'};
bindings.set('column/column',{spec:oldSpec,internal:oldSpec});
const visRecipe=referenceRecipe('atmosphericResidue',{fuelGas:kuwait['Газ C1–C4']/100,naphtha:kuwait['Нафта висбрекинга']/100,
  distillate:kuwait['Газойль висбрекинга']/100,visResidue:kuwait['Остаток висбрекинга']/100},'R11, кувейтский остаток. Газы C1–C4 объединены. Выходы при отклонении от паспортной плотности и жёсткости меняются по модели висбрекинга.');
const {distillate:visSide,...visProducts}=named(visRecipe.outputs);
bind(['cracker/soaker'],visRecipe,'4.10','Висбрекинг мазута',{internalOutputs:{...visProducts,lightGasOil:visSide},productNames:{lightGasOil:'distillate'}});
bindings.set('cracker/cracker',bindings.get('cracker/soaker'));

function separateOverhead(products){
  const overhead=products.naphtha;
  const parcel=(m,f)=>makeStream(m,overhead.tph*f,{temperatureC:overhead.temperatureC,pressureBar:overhead.pressureBar,
    sulfurWtPct:overhead.sulfurWtPct});
  return {...products,naphtha:makeStream('naphtha',overhead.tph*refLight/lightTotal,overhead),
    fuelGas:parcel('fuelGas',refGas/lightTotal),lpg:parcel('lpg',refLpg/lightTotal)};
}
export function gameProcessSpec(type,key=null){
  return Object.hasOwn(processes,type)?processes[type]:bindings.get(`${type}/${key}`)?.spec??null;
}
// Dry dewaxing has its own mass boundary. Normal conditions reproduce the
// startup recipe. At the two alternative conditions about 0.6% of feed shifts.
function dewaxBatch(spec,feeds,mode,grade){
  // Summer bypass shares the section outlet and stabilizer. There is no
  // cracking, gas uptake or reaction duty in the bypass line.
  const raw=feeds.sweetDiesel;
  const wax=Math.max(-3,Math.min(12,(raw.densityKgM3-835)*.25));
  if(grade==='summer'){
    const diesel={...raw,material:'diesel',tph:1,productGrade:'summer',cfppC:-9+wax,cloudC:-3+wax};
    return {consumed:{sweetDiesel:raw,hydrogen:{...feeds.hydrogen,tph:0}},outputs:{diesel},primaryTph:1,
      dewaxing:{grade,bypass:true,hydrogenKgPerT:0,dieselYieldPct:100,
        description:'Летний обход реактора. Гидрогенизат поступает в стабилизатор без расхода водорода на депарафинизацию.'}};
  }
  const arctic=grade==='arctic';
  const shift=(mode.severity-1)*.1+(arctic ? .032 : 0);
  const hydrogen=spec.inputs.hydrogen*(1+4*(mode.severity-1))+(arctic ? .0004 : 0);
  const diesel=spec.outputs.diesel-shift+hydrogen-spec.inputs.hydrogen;
  const recipe={...spec,inputs:{...spec.inputs,hydrogen},
    outputs:{...spec.outputs,diesel,naphtha:spec.outputs.naphtha+shift}};
  const charge={...feeds,hydrogen:{...feeds.hydrogen,tph:hydrogen}};
  const batch=transform(recipe,charge,mode),out=batch.outputs,feed=feeds.sweetDiesel;
  const liquidMass=out.diesel.tph+out.naphtha.tph;
  const liquidS=Math.min(100,batch.sulfurInTph*100/liquidMass);
  const residualS=Math.max(0,batch.sulfurInTph-liquidMass*liquidS/100);
  for(const [m,s] of Object.entries(out)){
    const sulfurWtPct=m==='naphtha'||m==='diesel'?liquidS:residualS*100/(out.lpg.tph+out.fuelGas.tph);
    const cetane=m==='diesel'?(feed.cetane===null?null:Math.max(0,Math.min(120,feed.cetane-4*(mode.severity-1)))):s.cetane;
    const densityKgM3=m==='diesel'?Math.max(1,feed.densityKgM3-12*(mode.severity-1)):s.densityKgM3;
    out[m]=makeStream(m,s.tph,{...s,sulfurWtPct,cetane,densityKgM3,tbpSulfurWtPct:null});
  }
  if(grade){
    const cfppC=(arctic?-49:-37)+wax-25*(mode.severity-1);
    Object.assign(out.diesel,{cfppC,cloudC:cfppC+8,productGrade:grade});
  }
  batch.dewaxing={grade,hydrogenKgPerT:1000*hydrogen,dieselYieldPct:100*diesel,
    description:grade?(arctic?'Арктическая':'Зимняя')+' кампания. Изомеризация и крекинг парафинов. ПТФ и помутнение оценочные, требуется лабораторная проверка.':
      'Превращение парафинов меняет выход ДТ и лёгких фракций. Сера остаётся в жидких продуктах. Без анализа парафинов нельзя подтвердить температуру фильтруемости.'};
  return batch;
}
function collectProducts(outputs,map){
  if(!map)return outputs;
  const buckets=new Map();
  for(const stream of Object.values(outputs)){
    const m=map[stream.material]??stream.material;
    const s=m===stream.material?stream:makeStream(m,stream.tph,{...stream,material:m});
    if(!buckets.has(m))buckets.set(m,[]);
    buckets.get(m).push(s);
  }
  return Object.fromEntries([...buckets].map(([m,rows])=>[m,rows.length===1?rows[0]:mixStreams(rows)]));
}
function mixerSetting(spec,ratios){
  if(!ratios)return spec;
  const masses=Object.keys(spec.inputs).map(m=>ratios[M[m]]??ratios[m]);
  if(masses.some(q=>q==null||q===0))return spec;
  if(masses.some(q=>!Number.isFinite(q)||q<0))throw new RangeError('Некорректная пропорция компонентов бензина');
  const ratio=masses[1]/masses[0];
  if(!Number.isFinite(ratio))throw new RangeError('Некорректная пропорция компонентов бензина');
  return {...spec,inputs:{reformate:1,isomerate:ratio},outputs:{gasoline:1+ratio}};
}
export function calculateGameProcess(type,key,inputQualities={},mode='normal',options={}){
  const spec=gameProcessSpec(type,key);
  if(!spec)return null;
  if(!Object.hasOwn(spec.modes,mode))throw new RangeError('Неизвестный технологический режим '+mode);
  const binding=bindings.get(`${type}/${key}`),operating=spec.modes[mode];
  let internal=binding?.internal??spec;
  if(type==='blend'&&key==='mixer')internal=mixerSetting(spec,options.inputRatios);
  if(type==='etherDosing'&&key==='mixer'){
    const mtbe=etherPerBase(options.etherShare);
    internal={...spec,inputs:{gasoline:1,mtbe},outputs:{gasoline:1+mtbe}};
  }
  const qualities=Object.fromEntries(Object.keys(internal.inputs).map(m=>{
    const state=inputQualities[M[m]]??inputQualities[m]??{};
    if(state.material!=null&&state.material!==m)throw new RangeError('Состав пробы не соответствует сорту '+m);
    return [m,state];
  }));
  const feeds=processCharge(internal,qualities,operating);
  const batch=spec.id==='game:dewax'?dewaxBatch(internal,feeds,operating,options.dieselGrade):transform(internal,feeds,operating);
  const collected=collectProducts(batch.outputs,binding?.productNames);
  const products=type==='column'&&key==='tower'?separateOverhead(collected):collected;
  const thermalProducts=products===collected?batch.outputs:{...batch.outputs,
    unstableNaphtha:{...batch.outputs.unstableNaphtha,tph:products.naphtha.tph},fuelGas:products.fuelGas,lpg:products.lpg};
  // The blender's motor reference is specified per cubic metre of gasoline.
  // Metering a different ratio changes both the product volume and power.
  let energySpec=internal;
  if((type==='blend'||type==='etherDosing')&&key==='mixer'){
    const volume=Object.values(feeds).reduce((total,s)=>total+1000*s.tph/s.densityKgM3,0);
    energySpec={...internal,utilities:{...internal.utilities,electricityKWhPerT:.5*volume}};
  }
  const energy=batch.dewaxing?.bypass?{electricityMW:0,generatedMW:0,fuelMW:0,coolingMW:0,heatingMW:0,residualMW:0}:
    energyBalance(energySpec,batch.consumed,thermalProducts,operating);
  return {hydrotreating:batch.hydrotreating,dewaxing:batch.dewaxing,inputs:indexed(batch.consumed),outputs:indexed(products),primaryIndex:M[spec.primary],primaryTph:batch.primaryTph,
    outputQuality:Object.fromEntries(Object.entries(products).map(([m,s])=>[M[m],s])),energy,mode,source:spec.source};
}

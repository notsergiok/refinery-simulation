// One process balance per operation, in kt for the 360-day campaign.
// The upstream cuts determine every available blend component. Dedicated
// product lines and secondary feeds have priority over merchant dispatch.
import {crudeAssays} from './model/assays.mjs';
import {referenceProducts,componentAssays,seasonalDieselProducts} from './reference-products.mjs';
import {M} from './scenario-data.mjs';
const sum=map=>Object.values(map).reduce((s,v)=>s+v,0);
const scale=(rates,mass)=>Object.fromEntries(Object.entries(rates).map(([m,q])=>[m,q*mass]));
const CLEAN=1e-7;
// Each crude train supplies half of the site's 2 Mt/y aviation campaign.
// Component fractions refer to the adjacent TBP cuts at the atmospheric unit.
// Kerosene left after these draws is co-treated with diesel, never sold twice.
export const aviationProgram=[
  {id:'ts1',label:'ТС-1',annualKt:1500,light:.30,heavy:0},
  {id:'jetA1',label:'Jet A-1',annualKt:500,light:0,heavy:.19}
];
const thermalValue={fuelGas:47,lpg:46,propane:46.35,methane:50,richGas:16};
export function refineryPlan(mode,orders){
  if(!['grid','island'].includes(mode))throw Error('Неизвестная схема энергоснабжения');
  const island=mode==='island',steps=[],balance={},cuts={};
  const available=k=>Math.max(0,balance[k]??0);
  const resources={power:0,heat:0};
  // kt elemental S in each crude cut. For an analogue without a cut-by-cut
  // assay use the Urals enrichment profile, normalized to its total sulfur.
  const sulfur=Array(6).fill(0);
  const h2s=s=>s*34/32;
  function unit(id,label,col,row,inputs,outputs,heat,power,shape='reactor',extra={}){
    const basis=Object.values(inputs)[0];
    if(!(basis>CLEAN)||Math.abs(sum(inputs)-sum(outputs))>1e-6)throw Error('Баланс '+id+' · '+(sum(inputs)-sum(outputs)));
    for(const [sign,table] of [[-1,inputs],[1,outputs]])for(const [key,q] of Object.entries(table)){
      if(!Number.isInteger(M[key])||!(q>CLEAN))throw Error(id+' · '+key+' '+q);
      balance[key]=(balance[key]??0)+sign*q;
    }
    resources.heat+=heat*basis;
    resources.power+=power*basis;
    steps.push({id,label,col,row,inputs,outputs,heat,power,shape,basis,...extra});
  }
  // Product yields are design assumptions. Trim the largest product to
  // include the measured reagent uptake, instead of normalising every cut.
  function convert(id,label,col,row,inputs,rates,heat,power,shape,extra){
    const q=Object.values(inputs)[0],outputs=scale(rates,q);
    outputs[Object.keys(outputs)[0]]+=sum(inputs)-sum(outputs);
    unit(id,label,col,row,inputs,outputs,heat,power,shape,extra);
  }
  for(const [n,key] of ['urals','eagleFordCondensate'].entries()){
    const label=n?'Eagle Ford':'Urals',raw=15000,water=raw*.045;
    const clean=raw*.999,charge=clean-raw*.003;
    const {tbpFractions:f,sulfurWtPct,tbpSulfurWtPct}=crudeAssays[key];
    const profile=tbpSulfurWtPct??crudeAssays.urals.tbpSulfurWtPct;
    const mean=f.reduce((s,v,i)=>s+v*profile[i],0);
    f.forEach((v,i)=>{sulfur[i]+=charge*v*profile[i]/mean*sulfurWtPct/100;});
    const k=charge*f[2],d=charge*f[3],v=charge*f[4],vr=charge*f[5];
    const fuel=charge*(n?.008:.002),gas=charge*(n?.035:.01);
    // Back-calculate the necessary untreated cuts from the required sale
    // tonnes. Hydrogen uptake, stabilizer gas and removed H₂S are explicit.
    const aviation=aviationProgram.map(({id,label,annualKt,light,heavy})=>{
      const mid=1-light-heavy;
      const fractions=[0,light,mid,heavy,0,0];
      const feedS=fractions.reduce((s,v,i)=>s+v*profile[i],0)/mean*sulfurWtPct/100;
      const removal=.99,h2=.006,gas=.014,acid=h2s(removal*feedS);
      const product=annualKt/2,feed=product/(1+h2-gas-acid);
      const inputs={kerosene:feed*mid,...(light?{heavyNaphtha:feed*light}:{distillate:feed*heavy}),hydrogen:feed*h2};
      const outputs={sweetKerosene:product,fuelGas:feed*gas,acidGas:feed*acid};
      fractions.forEach((v,i)=>{sulfur[i]-=feed*v*profile[i]/mean*sulfurWtPct/100;});
      return {id,label,inputs,outputs,removal};
    });
    const lightJet=aviation[0].inputs.heavyNaphtha;
    if(lightJet>charge*f[1]||aviation[1].inputs.distillate>d||sum(aviation.map(x=>x.inputs.kerosene))>k)
      throw Error('Недостаточно погонов АТ для авиакеросина · '+label);
    const nap=charge*(f[0]+f[1])-fuel-gas-lightJet;
    const y=n?4:1;
    unit('wash'+n,'ЭЛОУ · '+label,1,y,{crude:raw,water},{desalted:clean,brine:water,loss:raw-clean},16,3,'desalter',{assay:key});
    unit('atm'+n,'АТ · '+label,2,y,{desalted:clean},{naphtha:nap,heavyNaphtha:lightJet,kerosene:k,distillate:d,
      atmosphericResidue:v+vr,lpg:gas,fuelGas:fuel,loss:clean-charge},205,7,'column',{assay:key,lightJetShare:lightJet/(charge*f[1])});
    unit('vac'+n,'ВТ · '+label,3,y,{atmosphericResidue:v+vr},{vgo:v,vacuumResidue:vr},118,5,'column',{assay:key});
    for(const [j,stream] of aviation.entries()){
      const {id,inputs,outputs,removal}=stream;
      unit('jet'+n+'-'+id,'ГО керосина · '+label+' · '+stream.label,2+j,y+1,inputs,outputs,
        143*outputs.sweetKerosene/inputs.kerosene,18*outputs.sweetKerosene/inputs.kerosene,'reactor',
        {aviationCut:id,crudeLine:n,removal});
    }
    cuts[key]={light:charge*f[0]-fuel-gas,heavy:charge*f[1]-lightJet};
  }
  // Vacuum bottoms to paving, low-sulfur marine feed and deep conversion.
  const vr=available('vacuumResidue');
  const rhdsFeed=77/.924;
  const rhdsAcid=h2s(rhdsFeed*sulfur[5]/vr-77*componentAssays.deSulfurResidue.sulfurWtPct/100);
  // Design sulfur split in delayed coking: 45% to coke, 20% to H₂S,
  // 20% to heavy gasoil, 12% to distillate and 3% to naphtha.
  const cokeS=(.82*vr-rhdsFeed)*sulfur[5]/vr;
  convert('asphalt','Окисление битума',4,1,{vacuumResidue:vr*.18,air:vr*.018},
    {bitumen:.975,flueGas:.105,reactionWater:.02},95,16,'column');
  unit('rhds','Гидрообессеривание остатка',4,2,{vacuumResidue:rhdsFeed,hydrogen:rhdsFeed*.028},
    {deSulfurResidue:77,acidGas:rhdsAcid,fuelGas:rhdsFeed*.025,lightGasOil:rhdsFeed*1.003-77-rhdsAcid},240,47);
  const coker=available('vacuumResidue');
  convert('coker','УЗК · тяжёлый остаток',4,3,{vacuumResidue:coker},
    {cokerHeavy:.33,coke:.265,naphtha:.118,distillate:.19,lpg:.031,fuelGas:.043,acidGas:h2s(.20*cokeS)/coker},330,18,'drum');
  // Oil train and aromatic extraction.
  const vgo=available('vgo');
  convert('oilcuts','Отбор масляных погонов',4,4,{vgo:vgo*.22},
    {oilDistillate:.89,lightGasOil:.11},92,7,'column');
  const oil=available('oilDistillate');
  convert('oils','Экстракция и депарафинизация масел',5,4,{oilDistillate:oil,hydrogen:oil*.014},
    {baseOil:.65,aromaticExtract:.185,slackWax:.115,acidGas:h2s(.8*sulfur[4])/vgo,fuelGas:.025,distillate:.023},270,52,'filter');
  const baseOil=available('baseOil')*.65;
  unit('lubricants','Компаундирование смазочных масел',6,4,{baseOil,oilAdditive:baseOil*.08},
    {lubeOil:baseOil*1.08},12,5,'mixer');
  convert('pitch','Получение электродного пека',6,3,{aromaticExtract:available('aromaticExtract')},
    {heavyAromatics:.56,electrodePitch:.31,fuelGas:.13},260,28,'column');
  const fccFeed=available('vgo')*.44;
  convert('fcc','Гидроочистка ВГО и каталитический крекинг',4,5,{vgo:fccFeed,hydrogen:fccFeed*.012},
    {fccNaphtha:.47,c3OlefinCut:.12,c4OlefinCut:.12,fccSlurry:.086,lightGasOil:.122,
      fuelGas:.054,acidGas:h2s(.85*sulfur[4])/vgo,lpg:.024},142,42,'regenerator');
  convert('needle','Коксование декантойля',5,3,{fccSlurry:available('fccSlurry')},
    {needleCoke:.39,cokerHeavy:.34,naphtha:.15,fuelGas:.12},330,26,'drum');
  const needle=available('needleCoke');
  convert('calcine','Прокалка игольчатого кокса',6,2,{needleCoke:needle},
    {calcinedCoke:.91,fuelGas:.09},465,37,'furnace');
  const carbon=available('calcinedCoke');
  convert('electrodes','Формование, обжиг и графитация электродов',7,2,
    {calcinedCoke:carbon,electrodePitch:carbon*.21},{electrode:1.08,fuelGas:.13},800,3600,'furnace');
  const hc=available('vgo')+available('cokerHeavy');
  convert('hydrocrack','Гидрокрекинг газойлей',5,5,{vgo:available('vgo'),cokerHeavy:available('cokerHeavy'),hydrogen:hc*.033},
    scale({hydroDiesel:.58,naphtha:.237,kerosene:.113,fuelGas:.035,acidGas:h2s(.998*(sulfur[4]*.78*.56+.20*cokeS))/hc,lpg:.047},hc/available('vgo')),295,83);
  const fccNap=available('fccNaphtha');
  convert('fccHds','Селективная ГО бензина КК',5,6,{fccNaphtha:fccNap,hydrogen:fccNap*.004},
    {sweetFccNaphtha:.985,acidGas:h2s(.08*sulfur[4]*fccFeed/vgo)/fccNap,fuelGas:.014},108,17);
  // Petrochemical train. Pyrolysis gasoline returns to saturation.
  const nap=available('naphtha')*.235;
  convert('steamCracker','Пиролиз лёгкой нафты',4,8,{naphtha:nap},
    {ethylene:.315,propylene:.156,c4OlefinCut:.103,heavyNaphtha:.183,heavyAromatics:.06,
      hydrogen:.009,fuelGas:.128,lpg:.046},1070,153,'furnace');
  convert('propylene','Выделение пропилена · ГФУ',5,9,{c3OlefinCut:available('c3OlefinCut')},
    {propylene:.71,lpg:.29},97,19,'column');
  for(const [i,m] of ['ethylene','propylene'].entries()){
    convert('poly'+m,i?'Полимеризация пропилена':'Полимеризация этилена',6,8+i,{[m]:available(m)*.9},
      {['poly'+m]:.992,fuelGas:.008},125,305);
  }
  const c4=available('c4OlefinCut'),ether=c4*.235;
  unit('ether','Синтез МТБЭ',6,7,{c4OlefinCut:ether,methanol:ether*32/56},{mtbe:ether*88/56},79,23);
  const butane=(c4-ether)*.85;
  convert('butane','Извлечение и изомеризация бутанов',5,7,{lpg:butane/.69},
    {iButane:.69,propane:.31},143,32);
  convert('alkylate','Алкилирование фракции C₄',7,7,{c4OlefinCut:c4-ether,iButane:butane},
    {alkylate:1.68,lpg:.17},145,31);
  const nf=available('naphtha'),pyro=available('heavyNaphtha');
  convert('nht','Гидроочистка нафты и пиробензина',4,7,{naphtha:nf,heavyNaphtha:pyro,hydrogen:(nf+pyro)*.0038},
    {sweetNaphtha:1,fuelGas:.014,acidGas:h2s(.98*(sulfur[0]+sulfur[1]+.03*cokeS))/nf,lpg:.015},127,17);
  const sweet=available('sweetNaphtha'),light=(sum(cuts.urals)+sum(cuts.eagleFordCondensate));
  const toIso=sweet*(cuts.urals.light+cuts.eagleFordCondensate.light-nap)/(light-nap+pyro);
  unit('split','Разделение гидрогенизата',6,6,{sweetNaphtha:sweet},
    {lightNaphtha:toIso,heavyNaphtha:sweet-toIso},72,6,'column');
  convert('iso','Изомеризация C₅–C₆',7,6,{lightNaphtha:toIso,hydrogen:toIso*.002},
    {isomerate:.979,lpg:.016,fuelGas:.007},129,18);
  convert('reforming','Риформинг с непрерывной регенерацией',7,5,{heavyNaphtha:sweet-toIso},
    {reformate:.863,hydrogen:.024,fuelGas:.046,lpg:.067},325,29);
  convert('btx','Экстракция БТК и ректификация',8,5,{reformate:available('reformate')*.28},
    {benzene:.115,toluene:.186,xylenes:.245,aromaticRaffinate:.42,heavyAromatics:.034},185,25,'column');
  const kerosene=available('kerosene'),dist=available('distillate'),lgo=available('lightGasOil');
  const dhdsFactor=(dist+lgo+kerosene)/dist;
  convert('dhds','Глубокая гидроочистка ДТ и остатка керосина',6,10,
    {distillate:dist,lightGasOil:lgo,kerosene,hydrogen:(dist+lgo)*.011+kerosene*.006},
    {sweetDiesel:1,sweetGasOil:103/dist,fuelGas:.015*dhdsFactor,
      acidGas:h2s(.998*(sulfur[2]+sulfur[3]+cokeS*.12+sulfur[4]*(.22*.11+.78*.44*.05)))/dist},
    156*dhdsFactor,28*dhdsFactor);
  // The island reformer is fed only from the two crude trains and the
  // first aviation train. Other gas is piped directly to the utility plant.
  const connectedGas=steps.filter(s=>['atm0','jet0-ts1','jet0-jetA1','atm1'].includes(s.id))
    .reduce((t,s)=>t+s.outputs.fuelGas,0);
  const reactorLimit=island?(connectedGas/1.4+balance.hydrogen)/.007:undefined;
  const dieselGrades=orders&&seasonalDieselProducts({sweetDiesel:available('sweetDiesel'),hydroDiesel:available('hydroDiesel')},
    {...orders,reactorLimit});
  const dewax=orders?dieselGrades.reduce((s,g)=>s+(g.inputs.diesel??0),0)/.937:available('sweetDiesel')*.29;
  if(dewax>CLEAN)convert('winter','Гидродепарафинизация ДТ',7,10,{sweetDiesel:dewax,hydrogen:dewax*.007},
    {diesel:.937,lpg:.035,fuelGas:.035},198,35);
  const acid=available('acidGas');
  if(acid*32/34>=sum(sulfur))throw Error('Извлечение серы превышает поступление с сырьём');
  unit('claus','Аминовая очистка и Клаус',7,1,{acidGas:acid,air:acid*2.2},
    {sulfur:acid*32/34*.998,flueGas:acid*(3.2-32/34*.998)},38,38,'regenerator');
  // A common commercial programme is solved once from actual available lots.
  const grades=referenceProducts(Object.fromEntries(Object.keys(componentAssays).map(k=>[k,
    orders&&['sweetDiesel','hydroDiesel','diesel'].includes(k)?0:available(k)])));
  if(orders)grades.push(...dieselGrades);
  for(const [i,p] of grades.entries()){
    const inputs=Object.fromEntries(Object.entries(p.inputs).filter(([,q])=>q>CLEAN));
    unit('blend-'+p.id,'Смешение · '+p.label,10,i,inputs,{[p.material]:sum(inputs)},0,2.1,'mixer',{grade:p.id,product:p.label});
  }
  for(const [j,{id,label,annualKt}] of aviationProgram.entries()){
    unit('blend-'+id,'Подготовка · '+label,10,grades.length+j,{sweetKerosene:annualKt},
      {[id]:annualKt},3.5,3,'filter',{grade:id,product:label,aviation:true});
  }
  if(Math.abs(balance.sweetKerosene)>CLEAN)throw Error('Невязка очищенного керосина');
  const deficit=-balance.hydrogen;
  if(!(deficit>0))throw Error('Избыточный водород · '+(-deficit));
  const feed=island?{fuelGas:deficit*1.4,lpg:deficit*1.02}:{methane:deficit*2.5};
  const steam=deficit*5.7;
  // H2 recovered after PSA. Tail gas is sent to the energy island.
  const co2=deficit*(island?5.23:5.5),tail=deficit*.48;
  unit('smr',island?'УПВ · паровая конверсия сухого газа и СУГ':'УПВ · паровая конверсия метана',
    3,10,{...feed,steam},{hydrogen:deficit,co2,richGas:tail,reactionWater:sum(feed)+steam-deficit-co2-tail},
    1650,171,'reactor',{reformer:true});
  const brine=available('brine');
  unit('water','Очистка стоков и возврат воды',2,11,{brine},{water:brine*.85,sludge:brine*.015,saltConcentrate:brine*.135},12,3,'filter');
  return utilitySystem({unit,balance,available,steps,resources,steam,island,mode});
}
function utilitySystem({unit,balance,available,steps,resources,steam,island,mode}){
  const fuel={fuelGas:available('fuelGas'),richGas:available('richGas')};
  if(island)Object.assign(fuel,{lpg:available('lpg'),propane:available('propane')});
  const heating=()=>Object.entries(fuel).reduce((s,[m,t])=>s+t*thermalValue[m]*1000/3.6,0);
  const electricity=island?resources.power:0;
  const turbine=electricity/.35;
  const load=resources.heat+steam*750;
  const required=turbine+Math.max(0,load-.4*turbine)/.9;
  if(!island&&required>heating())fuel.methane=(required-heating())*.0036/50;
  const energy=heating();
  const spare=(energy-turbine)*.9+turbine*.4-load;
  if(spare<-.001)throw Error('Дефицит энергии '+spare/1000+' ГВт·ч');
  // A local consumer takes up to 1.5 Mt/y of steam. Condense the rest
  // on the secondary turbine (net electric efficiency of 30%). The power
  // interchange is reported separately, with no assumed sales revenue.
  const exportT=Math.min(1500,Math.max(0,spare/750));
  const condensing=Math.max(0,spare-exportT*750);
  const generated=electricity+.30*condensing;
  const air=Object.entries(fuel).reduce((s,[m,t])=>s+t*({fuelGas:16.4,richGas:6.5,lpg:15.6,propane:15.67,methane:17.24}[m])*1.1,0);
  const deminWater=steam+exportT;
  unit('utilities',island?'ТЭЦ · котлы, турбины и тепло печей':'Котельная и топливная сеть печей',
    5,11,{...fuel,air,deminWater},{steam:deminWater,flueGas:sum(fuel)+air},0,0,'furnace',
    {generator:{fuel,heat:resources.heat,steam:deminWater,electricity:generated,energy,rejection:energy-generated-load-exportT*750}});
  unit('demin','Обессоливание котловой воды',3,11,{water:deminWater/.94},
    {deminWater,brine:deminWater*(1/.94-1)},0,0,'filter');
  for(const [m,t] of Object.entries(balance))if(t<-CLEAN&&!['crude','air','water','methane','methanol','oilAdditive'].includes(m))
    throw Error('Нехватка '+m+': '+t);
  for(const step of steps)step.gridPower=!island;
  return {steps,mode,resources,balance};
}

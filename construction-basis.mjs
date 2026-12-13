// Original overnight / capital figures in million nominal USD, before
// escalation and location adjustment. Each Q0 is on the model's feed basis.
// Conversions, limitations and source tables are in docs/construction.md.
const barrel=0.158987294928;
const kbpd=(volume,density)=>volume*1000*barrel*density/24;
const ref=(sourceLabel,basisYear,usd,referenceTph,exponent=.7,method='benchmark',country='US')=>
  ({sourceLabel,basisYear,usd,referenceTph,exponent,method,country});
const eia=(v,rho,c,n=.7)=>ref('EIA / IPA · табл. 5',2013,c,kbpd(v,rho),n);
const nems=(id,v,rho,c,n=.7)=>ref('EIA LFMM · '+id,1993,c,kbpd(v,rho),n);
const jedi=(row,rho,c,n=.7)=>ref('NREL JEDI · '+row,2007,c,kbpd(30,rho),n);
const proxy=(base,ratio,description,exponent=base.exponent)=>({...base,usd:base.usd*ratio,
  exponent,method:'analogue',sourceLabel:description+' · '+base.sourceLabel});
const assumption=(usd,q,n=.6)=>ref('Оценка проекта',2026,usd,q,n,'model');
const cdu=eia(250,.87,370,.6),vdu=eia(140,.965,150,.6);
// OGJ 1998 complexity is a unit cost per barrel relative to the CDU.
// Apply it only to missing benchmarks, once, at a chosen industry scale.
const nelson=(factor,kbd,density,n=.6)=>({
  ...ref('Нельсон ×'+factor+' · OGJ 1998',cdu.basisYear,cdu.usd/250*kbd*factor,
    kbpd(kbd,density),n,'analogue'),nelsonFactor:factor
});
const hds=eia(50,.84,160),fcc=eia(60,.92,150),crack=eia(40,.92,280),coke=eia(60,1.02,440);
const feed=nems('FDS',40,.92,87.944),split=nems('LNS',20,.73,9.674,.6);
const alk=eia(15,.70,230),gas=nems('DC4',10,.56,10.5,.6);
// Mobil unit 154 reports total blended gasoline. The model meters only
// the lead stream on the multi-component cards.
const blend=ref('Mobil · 154',1977,1.7,kbpd(22.045,.74),.6,'analogue');
const mixer=ratio=>({...blend,referenceTph:blend.referenceTph/ratio});
const igcc=1435.85*3.6/39.5,lipid=3785411.784*.916/8000;
const process={
  '1.01':jedi(56,.87,2.905728097,.6),
  '1.02':cdu,'1.03':vdu,'1.04':split,
  '1.05':proxy(gas,2.5,'Стабилизация и ГФУ'),
  '1.05:lpg':proxy(gas,1.8,'ГФУ'),
  '1.06':mixer(2.5),
  '1.07':mixer(1.2507817385866167),
  '1.08':mixer(1.8181818181818181),
  '2.01':eia(60,.74,110),'2.02':nems('GDS',25,.75,36.057),
  '2.03':eia(50,.80,140),'2.04':hds,
  '2.05':{...proxy(hds,1,'ГО ДТ'),referenceTph:hds.referenceTph/1.25},'2.06':proxy(feed,.85,'ГО ВГО'),'2.07':feed,
  '2.08':jedi(68,.965,146.866341952),
  '2.09':ref('NETL 3241 · SMR',2018,344.520,20.126/.5),
  '2.10':ref('NREL / Nexant · MDEA',2009,11.630061,332660*.00045359237,.6,'analogue'),
  '2.10:amine':ref('NREL / Nexant · ½ MDEA',2009,11.630061/2,844571*.00045359237,.6,'analogue'),
  '2.11':ref('NETL · SWS',2004,5.221,424171*.00045359237,.6,'analogue'),
  '2.12':ref('EIA / IPA · комплекс серы',2013,210,1000*1.0160469088/24/(32/34),.7,'analogue'),
  '3.01':nems('RSR',35,.77,50),'3.02':eia(50,.77,140),
  '3.03':eia(20,.68,100),'3.04':nems('C4I',3,.58,15.830),
  '3.05':{...alk,referenceTph:alk.referenceTph/1.9655172413793103},
  '3.06':nelson(10,10,.58,.7),
  '3.07':nems('CPL',10,.54,38.695),
  '3.08':eia(20,.80,610),
  '4.01':fcc, '4.02':jedi(63,.965,186.888462518), '4.03':proxy(fcc,1.25,'Глубокий КК'),
  '4.04':crack,'4.05':proxy(crack,.75,'Мягкий ГК'),'4.06':proxy(crack,2,'ГК остатков'),
  '4.07':coke,'4.08':proxy(coke,1.15,'Непрерывное коксование'),
  '4.09':nelson(2.75,30,.965),
  '4.10':jedi(60,1.02,72.106570994,.6),
  '5.01':nems('SDA',10,1.02,21.6),
  '5.02':nelson(1.5,30,1.02),
  '5.03':nems('LUB',6,.91,48.369),
  '5.04':ref('NETL · B1A · газификация',2018,1413.686,igcc,.7,'analogue'),
  '5.05':ref('EPA · ГТУ с котлом',2013,55.50661,44.488/4.6,.7,'analogue'),
  '5.06':ref('NETL · B1A · ПГУ',2018,3194.235,igcc,.7,'analogue'),
  '5.07':ref('NETL · CTL',2011,6398.76,794.022),
  '5.08':ref('EERC · Shenhua',2009,1500,200,.7,'analogue','CN'),
  '5.09':ref('NETL · GTL',2011,3648.567,354.365),
  '5.10':ref('NETL 3241 · H₂ из угля',2018,3460.409,211.967),
  '6.01':ref('NREL 87803 · G-2',2024,1620,lipid,.7,'analogue'),
  '6.03':ref('Jiang et al. · SAF',2020,133.4,378541.1784*.794/7900),
  '6.04':ref('NREL 87803 · G-3',2024,1730,lipid,.7,'analogue'),
  '6.05':ref('OSTI 3376223 · пиролиз ПП',2023,41.5,100000/330/24),
  '6.06':ref('Neste · Порвоо',2023,111*1.0817,150000/8000,.7,'analogue','FI'),
  '6.07':ref('Strategic Analysis · щелочной электролиз',2020,125.899,50/24/.1),
  '6.08':ref('EIA / S&L · улавливание CO₂',2023,518.893,1835,.7,'analogue')
};
for(const id of ['2.07','4.01','4.04','4.05']){
  // The variant meter measures virgin VGO only. Coker oil adds 25%.
  process[id+':cokerGasOil']={...process[id],referenceTph:.8*process[id].referenceTph};
}
process['3.05:raffinate']=process['3.05'];
const ext={
  dewax:proxy(hds,1.15,'Гидродепарафинизация'),
  lipidRetrofit:ref('NREL 87803 · G-2',2024,230,lipid,.7,'analogue'),
  psa:ref('NETL 3241 · КЦА и компрессор',2018,36.513,20.126*5.84/2.5,.7,'analogue'),
  etherDosing:assumption(4,500),blend:mixer(1.8177397787592688),
  productBlend:blend,jetFilter:assumption(6,120),
  steamCracker:ref('JG Summit',2013,800,320000/.315/8000,.7,'analogue','PH'),
  polyethylene:ref('Baystar Bay 3',2023,1400,625000/.992/8000,.7,'analogue'),
  polypropylene:ref('Braskem La Porte',2020,750,450000/.992/8000,.7,'analogue'),
  calcine:assumption(130,50,.7),electrodes:ref('Fangda',2018,210,50000/1.08/8000,.7,'analogue','CN'),pitch:assumption(60,50),
  demin:assumption(25,250),water:assumption(48,250),utilities:assumption(65,22),
  source:assumption(58,625),primaryStorage:assumption(52,420),primaryRail:assumption(48.5,400),
  finishedDieselPark:assumption(65,280),waterSupply:assumption(9,35),wastewater:assumption(11.5,40),
  hydrogenSupply:assumption(16.5,4),intermediate:assumption(44,510),utility:assumption(54,120),
  offsites:assumption(36,420),tank:assumption(65,420),market:assumption(65,400)
};
// Keys matching an entire host complex. Calculate the reference price of
// the sections once, then scale the whole complex with its own exponent.
export const assemblies={
  avt:[.6,['1.01',1],['1.02',1],['1.03',.507]],
  elouAt:[.6,['1.01',1],['1.02',1]],
  gasoline:[.7,['2.01',1],['1.04',.997],['3.03',.997*.42],['3.01',.997*.58]],
  diesel:[.7,['2.04',1],['dewax',.991]],
  '6.02':[.7,['2.04',1],['lipidRetrofit',.15/.85]],
  fcc:[.7,['2.07',1],['4.01',1]],
  butane:[.7,['1.05:lpg',1],['3.04',.5]]
};
const aliases={at:'1.02',column:'1.02',cracker:'4.10',coker:'4.07',
  wash0:'1.01',wash1:'1.01',atm0:'1.02',atm1:'1.02',vac0:'1.03',vac1:'1.03',
  asphalt:'5.02',rhds:'2.08',oilcuts:'1.03',oils:'5.03',lubricants:'productBlend',
  needle:'4.07',hydrocrack:'4.04',fccHds:'2.02',propylene:'1.05:lpg',ether:'3.06',
  alkylate:'3.05',nht:'2.01',split:'1.04',iso:'3.03',reforming:'3.02',btx:'3.08',
  dhds:'2.04',winter:'dewax',claus:'2.12',smr:'2.09'};
export function basisKey(type){
  if(type.startsWith('card:'))return type.slice(5);
  const key=type.replace(/^train:/,'');
  if(/^jet[01]-/.test(key))return '2.03';
  if(/^blend-/.test(key))return /ts1|jetA1/.test(key)?'jetFilter':'productBlend';
  return Object.prototype.hasOwnProperty.call(aliases,key)?aliases[key]:key;
}
export function basisFor(key,spec){
  if(Object.prototype.hasOwnProperty.call(process,key))return process[key];
  if(Object.prototype.hasOwnProperty.call(ext,key))return ext[key];
  if(spec?.boundary||spec?.header){
    // Single standard loading/unloading lane or a dedicated header.
    return assumption(spec.cost/(spec.header?1e6:1e5),spec.nominalRate*3600);
  }
  return null;
}

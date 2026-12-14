// A material belongs to one family irrespective of which terminal handled it.
// "sold", "received" and "offsite" remain separate journal entries. In
// particular, selling a hydrotreating intermediate doesn't certify diesel.
import {M,MATERIALS} from './scenario-data.mjs';

const groups={
  crude:['Сырая нефть','crude'],
  motor:['Бензиновая смесь и ДТ','gasoline diesel finishedDiesel'],
  aviation:['Авиационный керосин','ts1 jetA1'],
  intermediate:['Полупродукты и компоненты',
    'desalted naphtha distillate atmosphericResidue visResidue vgo vacuumResidue sweetNaphtha lightNaphtha heavyNaphtha '+
    'isomerate reformate sweetDiesel cokerHeavy kerosene sweetKerosene hydroDiesel lightGasOil sweetGasOil fccFeed '+
    'fccNaphtha sweetFccNaphtha ethanol methanol alkylate deSulfurResidue unstableNaphtha naturalGasoline dieselAdditive '+
    'mtbe oligomerGasoline heavyOligomers aromaticRaffinate heavyAromatics fccHeavyOil fccSlurry deasphaltedOil sdaPitch '+
    'oilDistillate aromaticExtract slackWax paraffinicDiesel hefaJet atjJet heavyWax treatedPyroOil syntheticGasOil polymerPitch ftKerosene electrodePitch'],
  products:['Судовое топливо, битум, масла, кокс и ароматика','bunkerFuel bitumen baseOil lubeOil coke wetCoke needleCoke calcinedCoke benzene toluene xylenes'],
  chemical:['Олефины, полимеры и электроды','ethylene propylene polyethylene polypropylene electrode'],
  lpg:['СУГ и фракции C₃–C₄','lpg c3OlefinCut c4OlefinCut nButane iButane propane c4Raffinate'],
  hydrogen:['Водород','hydrogen'],
  sulfur:['Элементарная сера','sulfur'],
  gas:['Природный и заводские газы','fuelGas methane richGas sourGas acidGas stripperAcidGas syngas'],
  feed:['Прочее сырьё','coal syncrude lipidFeed polyolefinWaste pyroOil'],
  reagents:['Реагенты и катализаторы','demulsifier acidMakeup catalystMakeup leanAmine richAmine caustic coalCatalyst oilAdditive'],
  air:['Атмосферный воздух','air'],
  oxygen:['Кислород','oxygen'],
  nitrogen:['Азот','nitrogen'],
  water:['Вода, пар и конденсат','water steam deminWater steamCondensate hpSteam reactionWater'],
  exhaust:['Дымовые газы','flueGas'],
  offGas:['Газы после улавливания CO₂','offGas'],
  co2:['Концентрированный CO₂','co2'],
  capturedCO2:['Сжатый CO₂','capturedCO2'],
  airBallast:['Инертный остаток воздуха','airBallast'],
  wastewater:['Стоки и дренажи','brine sourWater saltConcentrate chlorideWastewater'],
  waste:['Шлам и другие отходы','sludge spentAcid spentCatalyst ashSlag polymerChar sortingReject filterDust sootSlurry spentAmine spentElectrolyte'],
  loss:['Учтённые потери','loss'],
  other:['Без категории','']
};
export const boundaryLabels=Object.freeze(Object.fromEntries(Object.entries(groups).map(([id,[label]])=>[id,label])));
const category=new Map();
for(const [id,[,keys]] of Object.entries(groups)){
  for(const name of keys.split(' ').filter(Boolean)){
    const material=M[name];
    if(!Number.isInteger(material)||category.has(material))throw new Error('Проверьте группу материала '+name);
    category.set(material,id);
  }
}

export function boundaryCategory(material){
  const index=typeof material==='string'?M[material]:material;
  return category.get(index)??'other';
}

const fields=['received','sold','offsite'];
export function plantBoundary(report){
  const totals=Object.fromEntries(fields.map(field=>[field,Object.fromEntries(Object.keys(groups).map(k=>[k,0]))]));
  for(const row of report.materials){
    const key=boundaryCategory(row.material);
    for(const field of fields)totals[field][key]+=row[field]??0;
  }
  return totals;
}

// Only hide floating point traces in the presentation. Never subtract a
// below-threshold posting from a subtotal or from the mass check.
const shown=tonnes=>Math.abs(tonnes)>=1e-8;
export function attachBoundary(parent,{el,unit}){
  const title={received:'Весь внешний приём',sold:'Все отгрузки',offsite:'Отвод без продажи'};
  const grid=el('div');grid.className='boundary-columns';
  const note=el('p','Отгрузка включает отдельно проданные компоненты. Гидроочищенное ДТ до депарафинизации и керосин после очистки учтены как полупродукты. ТС-1 и Jet A-1 учтены в авиационном керосине. Название потока не подтверждает соответствие стандарту. Внутренние перекачки исключены.');
  note.className='period-note';
  parent.append(grid,note);
  const expanded=new Set();
  function row(tag,name,tonnes){
    const line=el(tag);
    line.append(el('span',name),el('b',unit(tonnes)));
    return line;
  }
  let report=null,totals=null;
  function draw(){
    if(!parent.open||parent.hidden||!report)return;
    const columns=fields.map(field=>{
      const section=el('section');
      section.dataset.boundary=field;
      section.append(row('h4',title[field]+', т',report.balance[field]));
      const ranked=Object.entries(totals[field]).filter(([,mass])=>shown(mass)).sort((a,b)=>b[1]-a[1]);
      for(const [id,mass] of ranked){
        const entries=report.materials.filter(m=>boundaryCategory(m.material)===id&&shown(m[field])).sort((a,b)=>b[field]-a[field]);
        const group=el('details'),index=field+':'+id;
        group.dataset.family=id;
        group.append(row('summary',boundaryLabels[id],mass));
        group.open=expanded.has(index);
        for(const m of entries){
          const line=row('div',MATERIALS[m.material]??'Среда '+m.material,m[field]);
          line.dataset.material=m.material;
          group.append(line);
        }
        group.addEventListener('toggle',()=>group.open?expanded.add(index):expanded.delete(index));
        section.append(group);
      }
      if(!ranked.length)section.append(el('p','За период операций нет.'));
      return section;
    });
    grid.replaceChildren(...columns);
  }
  parent.addEventListener('toggle',draw);
  return (r,breakdown)=>{
    report=r;totals=breakdown;parent.hidden=!breakdown;
    if(!breakdown)grid.replaceChildren();
    draw();
  };
}

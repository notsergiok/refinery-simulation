// Candidates modify orders for future deliveries only. Crude already held in
// tanks, vessels and pipes keeps its assay throughout the verification run.
import {M,MATERIALS} from './scenario-data.mjs';
import {gameProcessSpec} from './game-process.mjs';
import {operatingTarget} from './game-operating-targets.mjs';
import {crudeAssays,crudeCatalog} from './model/assays.mjs';
import {makeStream,mixStreams} from './model/quality.mjs';
import {supplyQuality} from './game-transport.mjs';
import {setSourceQuality} from './engine.mjs';
import {purchasePrice,setProjectPrices} from './project-prices.mjs';

export const modes=['low','normal','high'];
export const modeNames={low:'Мягкий',normal:'Базовый',high:'Жёсткий',fixed:'Фиксированный режим'};
export const gradeChoices=Object.entries(crudeCatalog).sort(([,a],[,b])=>a.label.localeCompare(b.label,'ru'));
export function crudeSources(world){
  return world.nodes.filter(n=>n.process==='source'&&n.outputs[0]===M.crude);
}
export function productionUnits(world){
  const members=new Map();
  for(const n of world.nodes){
    if(!n.recipe||!n.groupId)continue;
    const spec=gameProcessSpec(n.type,n.key);
    if(!spec&&!n.type?.startsWith('train:'))continue;
    if(!members.has(n.groupId))members.set(n.groupId,new Set());
    if(spec)members.get(n.groupId).add(spec);
  }
  return world.groups.filter(g=>members.has(g.id)&&g.online!==false).map(g=>{
    const specs=[...members.get(g.id)];
    const targets=Object.fromEntries(modes.map(m=>[m,[...new Set(specs.map(s=>operatingTarget(s,m).label))].join(' · ')]));
    const first=world.nodes.find(n=>n.groupId===g.id&&n.recipe&&(!n.recipe.coupled||n.recipe.primaryBasis))??world.nodes.find(n=>n.groupId===g.id&&n.recipe);
    const capacityT=(g.sizing?.capacityTph??first.nominalRate*3600)*8640;
    // Static trains can be loaded, bounded and measured like the flexible
    // units. They have one recipe and no mode variable in the search.
    if(!specs.length)return {id:g.id,label:g.label,capacityT,mode:'fixed',
      primary:first.recipe.primaryIndex??first.recipe.inputs[0][0],
      targets:{fixed:'Меняется только загрузка установки'}};
    return {id:g.id,label:g.label,primary:M[specs[0].primary],capacityT,mode:g.operatingMode??'normal',targets};
  });
}

const qty=(n,limit=1e12)=>{
  if(!Number.isFinite(n)||n<0||n>limit)throw new Error('Проверьте числовые значения и единицы измерения.');
  return n;
};
export function programOptions(world,input={}){
  const units=productionUnits(world);
  const result={objective:input.objective==='throughput'?'throughput':'profit',
    modes:{},loads:{},purchases:{},sales:{},search:input.search!==false,applyBlends:!!input.applyBlends};
  const check=(range,key,limit)=>{
    const out={};
    for(const k of ['min','max'])if(range?.[k+key]!=null)out[k+key]=qty(range[k+key],limit);
    if(out['min'+key]>out['max'+key])throw new Error('Нижняя граница превышает верхнюю.');
    return out;
  };
  for(const [key,dir,attr] of [['sales','sale','inputs'],['purchases','source','outputs']]){
    const possible=new Set(world.nodes.filter(n=>n.process===dir).flatMap(n=>n[attr]));
    for(const [id,range] of Object.entries(input[key]??{})){
      if(!possible.has(+id))throw new Error('Для потока «'+(MATERIALS[id]??id)+'» нет подходящего узла на границе НПЗ.');
      const clean=check(range,'T');
      if(Object.keys(clean).length)result[key][+id]=clean;
    }
  }
  for(const {id,mode} of units){
    if(mode!=='fixed'&&modes.includes(input.modes?.[id]))result.modes[id]=input.modes[id];
    const clean=check(input.loads?.[id],'',1);
    if(Object.keys(clean).length)result.loads[id]=clean;
  }
  if(input.alt){
    const {id,price}=input.alt;
    if(!Object.hasOwn(crudeAssays,id))throw new Error('Выберите сорт нефти с доступным анализом.');
    const sources=crudeSources(world);
    if(!sources.length)throw new Error('На площадке нет приёма нефти.');
    if(new Set(sources.map(n=>purchasePrice(world.prices,M.crude,n.price))).size>1)
      throw new Error('Для подбора смеси задайте общую цену приёма нефти на вкладке «Цены».');
    result.alt={id,price:qty(price,1e7),share:input.alt.share==null?null:qty(input.alt.share,1)};
  }
  return result;
}

// A previous LP target is a dispatch choice, not an irreversible derating.
// Never raise a manual limit or re-open a manually isolated piece of equipment.
export function releasePlanLimits(world){
  for(const n of world.nodes){
    const old=world.programLimits?.[n.id];
    if(old&&old.type===n.type&&old.rate===n.nominalRate&&n.setting===old.target&&
       Number.isFinite(old.limit)&&old.limit<=1&&old.limit>n.setting)n.setting=old.limit;
  }
  delete world.programLimits;
}

export function applyRecipe(world,selection){
  releasePlanLimits(world);
  for(const g of world.groups){
    const mode=selection.modes[g.id];
    if(mode&&mode!== (g.operatingMode??'normal'))g.operatingMode=mode;
  }
  if(!selection.share)return;
  const {share,alt}=selection,sources=crudeSources(world);
  const price=purchasePrice(world.prices,M.crude,sources[0].price)*(1-share)+alt.price*share;
  const additive=makeStream('crude',share,crudeAssays[alt.id]);
  for(const n of sources){
    const assay=share===1?additive:mixStreams([{...supplyQuality(n),tph:1-share},additive]);
    setSourceQuality(world,n.id,assay);
    n.assayName=share===1?alt.id:'custom';
  }
  setProjectPrices(world,{...world.prices,'buy:crude':price});
}

export const totalT=rows=>rows.reduce((sum,x)=>sum+x.tonnes,0);
export const crudeT=rows=>rows.filter(x=>x.material===M.crude).reduce((s,x)=>s+x.tonnes,0);
export function objectiveValue(objective,data,hasCrude){
  return objective==='profit'?data.money.operatingResult:hasCrude?crudeT(data.purchases):totalT(data.sales);
}

// Continuous quantities are optimized jointly at every point. Discrete modes
// use full enumeration on small sites and a bounded coordinate search on large ones.
export function* searchProgram(world,options,evaluate){
  const units=productionUnits(world).filter(u=>u.mode!=='fixed'),flex=units.filter(u=>options.search&&!options.modes[u.id]);
  const initial=Object.fromEntries(units.map(u=>[u.id,options.modes[u.id]??u.mode]));
  const shares=!options.alt?[0]:options.alt.share==null?[0,.25,.5,.75,1]:[options.alt.share];
  const full=Math.pow(3,flex.length)*shares.length<=30;
  const seen=new Set(),solutions=[],errors=new Map();
  let best;
  const hasCrude=crudeSources(world).length>0;
  const settings={applyBlends:options.applyBlends,objective:options.objective,hours:8640,purchases:options.purchases,sales:options.sales,loads:options.loads};
  function* tryOne(share,m){
    const key=JSON.stringify([share,m]);
    if(seen.has(key))return;
    seen.add(key);
    const recipe={share,alt:options.alt,modes:m};
    const result=evaluate(world,recipe,settings);
    if(result.status==='optimal'){
      const score=objectiveValue(options.objective,result,hasCrude);
      const row={recipe,result,score};
      solutions.push(row);
      if(!best||score>best.score+1e-5||Math.abs(score-best.score)<=1e-5&&result.money.operatingResult>best.result.money.operatingResult+.01)best=row;
    }else{
      const reason=result.reason||'Система ограничений несовместна с доступными потоками.';
      errors.set(reason,(errors.get(reason)??0)+1);
    }
    yield {tested:seen.size,feasible:solutions.length,score:best?.score};
  }
  for(const share of shares)yield* tryOne(share,initial);
  if(full){
    for(const share of shares)for(let i=0;i<3**flex.length;i++){
      const m={...initial};
      flex.forEach((u,k)=>{m[u.id]=modes[Math.floor(i/(3**k))%3];});
      yield* tryOne(share,m);
    }
  }else{
    for(const mode of modes)yield* tryOne(best?.recipe.share??shares[0],
      {...initial,...Object.fromEntries(flex.map(u=>[u.id,mode]))});
    for(let pass=0;pass<2;pass++){
      const start=best;
      for(const u of flex){
        const center=best?.recipe??{modes:initial,share:shares[0]};
        for(const mode of modes)yield* tryOne(center.share,{...center.modes,[u.id]:mode});
      }
      for(const share of shares)yield* tryOne(share,best?.recipe.modes??initial);
      if(start===best)break;
    }
  }
  // Keep the original settings on exact ties. A list of representative
  // alternatives per crude basket is more useful than duplicate LP bases.
  const edits=row=>units.filter(u=>row.recipe.modes[u.id]!==u.mode).length;
  const rank=(a,b)=>Math.abs(b.score-a.score)>(options.objective==='profit'?1:.00001)?b.score-a.score:
    Math.abs(b.result.money.operatingResult-a.result.money.operatingResult)>1?
      b.result.money.operatingResult-a.result.money.operatingResult:edits(a)-edits(b);
  solutions.sort(rank);
  const selected=[];
  for(const s of solutions)if(!selected.some(x=>x.recipe.share===s.recipe.share))selected.push(s);
  function sameProgram(a,b){
    return a.recipe.share===b.recipe.share&&Math.abs(a.result.money.operatingResult-b.result.money.operatingResult)<1&&
      a.result.sales.length===b.result.sales.length&&a.result.sales.every((s,i)=>{
        const t=b.result.sales[i];
        return t.material===s.material&&t.nodeId===s.nodeId&&Math.abs(t.tonnes-s.tonnes)<.001;
      });
  }
  for(const s of solutions)if(selected.length<6&&!selected.some(x=>sameProgram(x,s)))selected.push(s);
  selected.sort(rank);
  return {tested:seen.size,feasible:solutions.length,full,choices:selected,errors:[...errors.entries()]};
}

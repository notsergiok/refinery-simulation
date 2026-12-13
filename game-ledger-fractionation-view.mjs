import {M,MATERIALS} from './scenario-data.mjs';

const isGfu=type=>type==='card:1.05'||type==='card:1.05:lpg';
const iso='card:3.04',ether='card:3.06';
const alkylation=new Set(['card:3.05','card:3.05:raffinate']);
const relevant=g=>isGfu(g.type)||g.type===iso||alkylation.has(g.type);
const cuts=[M.propane,M.iButane,M.nButane,M.naturalGasoline];
const gasNames={
  [M.propane]:'Пропан C₃',[M.iButane]:'Изобутан C₄',[M.nButane]:'н-Бутан C₄',
  [M.naturalGasoline]:'Пентаны C₅+',[M.c3OlefinCut]:'Пропан-пропиленовая фракция',
  [M.c4OlefinCut]:'Бутан-бутиленовая фракция'
};
const name=m=>gasNames[m]??MATERIALS[m];
const alkFeeds=new Set([M.iButane,M.c4OlefinCut,M.c4Raffinate]);
const visible=(a,b,m)=>isGfu(a)&&cuts.includes(m)||isGfu(b)&&(m===M.lpg||m===M.unstableNaphtha)||
  b===iso&&(m===M.nButane||m===M.hydrogen)||a===iso&&m===M.iButane||
  alkylation.has(b)&&alkFeeds.has(m)||alkylation.has(a)&&(m===M.nButane||m===M.alkylate)||
  b===ether&&m===M.c4OlefinCut||a===ether&&m===M.c4Raffinate||a?.startsWith('card:4.0')&&(m===M.c3OlefinCut||m===M.c4OlefinCut);

// Conversion totals come exclusively from the reaction journal. A route is
// measured once, at its destination. Stock in vessels and lines can therefore
// make deliveries different from conversion in the same accounting interval.
export function fractionationReport(streams,groups){
  if(!groups.some(relevant))return null;
  const types=new Map(groups.map(g=>[g.id,g.type]));
  const feed={},output={},routes=[],returns=new Set(),forward=new Set();
  let alkylateT=0,isoFeedT=0,isoOutputT=0,deliveredT=0;
  for(const s of streams){
    const {material:m,tonnes:t,direction,groupId}=s;
    if(!(t>0))continue;
    const type=types.get(groupId);
    if(direction==='produced'||direction==='consumed'){
      const made=direction==='produced';
      if(isGfu(type)){
        const terms=made?output:feed;
        terms[m]=(terms[m]??0)+t;
      }
      if(type===iso&&!made&&m===M.nButane)isoFeedT+=t;
      if(type===iso&&made&&m===M.iButane)isoOutputT+=t;
      if(made&&alkylation.has(type)&&m===M.alkylate)alkylateT+=t;
      continue;
    }
    // Ignore asymptotic traces below the ledger's display precision.
    if(direction!=='incoming'||s.fromGroupId===s.toGroupId||t<1e-8)continue;
    const a=types.get(s.fromGroupId),b=types.get(s.toGroupId),accepted=s.acceptedMaterial??m;
    if(!visible(a,b,accepted)&&!visible(a,b,m))continue;
    // Never ascribe a collector's mixed feed to one of its suppliers.
    let pair=null,leg=null;
    if(b===iso&&accepted===M.nButane){
      deliveredT+=t;
      if(alkylation.has(a)){
        pair=JSON.stringify([s.fromGroupId,s.toGroupId]);leg='n';returns.add(pair);
      }
    }else if(a===iso&&alkylation.has(b)&&accepted===M.iButane){
      pair=JSON.stringify([s.toGroupId,s.fromGroupId]);leg='i';forward.add(pair);
    }
    routes.push({stream:s,pair,leg});
  }
  let recycledT=0,reverseT=0;
  for(const r of routes){
    r.loop=!!r.pair&&returns.has(r.pair)&&forward.has(r.pair);
    if(!r.loop)continue;
    if(r.leg==='n')recycledT+=r.stream.tonnes;
    else reverseT+=r.stream.tonnes;
  }
  routes.sort((a,b)=>Number(b.loop)-Number(a.loop)||b.stream.tonnes-a.stream.tonnes);
  const sum=entries=>Object.values(entries).reduce((a,b)=>a+b,0);
  return {feed,output,inputT:sum(feed),outputT:sum(output),cutsT:cuts.reduce((v,m)=>v+(output[m]??0),0),
    isoFeedT,isoOutputT,alkylateT,deliveredT,recycledT,reverseT,routes};
}

export function attachFractionation(parent,{el,table,replaceRows,unit}){
  const cards=el('div'),note=el('p'),legend=el('p');
  cards.className='fractionation-grid';note.className=legend.className='period-note';
  parent.append(cards,note);
  const routes=table(parent,'c4-routes','Подача между установками по приёмным концам линий',
    ['Линия','Откуда','Куда','Поток','Поступило, т']);
  legend.textContent='Выпуск и расход измерены в аппаратах. Поступления в таблице учтены на приёмном конце каждой линии. Они могут отличаться от расхода из-за изменения запасов. Рецикл показан только для прямых встречных потоков одной пары установок.';
  parent.append(legend);
  function card(label,t,details){
    const box=el('section');
    box.append(el('h4',label),el('strong',unit(t,'т')),el('p',details));
    cards.append(box);
  }
  let groups=[],streams=[];
  function draw(){
    if(parent.hidden||!parent.open)return;
    const data=fractionationReport(streams,groups);
    const terms=(amounts,ids)=>ids.map(m=>name(m)+' '+unit(amounts[m]??0,'т')).join(' · ');
    cards.replaceChildren();
    if(groups.some(g=>isGfu(g.type))){
      const stabilizer=groups.some(g=>g.type==='card:1.05');
      card('Переработано на ГФУ',data.inputT,terms(data.feed,stabilizer?[M.lpg,M.unstableNaphtha]:[M.lpg]));
      card('Выпуск ГФУ',data.outputT,terms(data.output,stabilizer?[M.naphtha,M.fuelGas]:cuts));
      if(stabilizer)card('В том числе C₃–C₅+',data.cutsT,terms(data.output,cuts));
    }
    if(groups.some(g=>g.type===iso))card('Изобутан с изомеризации',data.isoOutputT,'Переработано н-бутана '+unit(data.isoFeedT,'т'));
    if(groups.some(g=>alkylation.has(g.type)))card('Выпуск алкилата',data.alkylateT,'Собственное производство без внешних поставок');
    note.textContent=data.recycledT>0?
      'Прямой рецикл · '+unit(data.recycledT,'т')+' н-бутана с алкилирования ('+unit(100*data.recycledT/data.deliveredT,'%')+' поступления на изомеризацию). Встречная подача изобутана '+unit(data.reverseT,'т')+'.':
      'За этот период прямой рецикл н-бутана и изобутана не зафиксирован.';
    const endpoint=(s,side)=>[s[side+'GroupLabel'],s[side+'GroupId']].filter(Boolean).join(' · ')||s[side+'Label'];
    replaceRows(routes,data.routes.map(({stream:s,loop})=>{
      const accepted=s.acceptedMaterial??s.material;
      const material=name(s.material)+(s.material===accepted?'':' → '+name(accepted));
      return {attrs:{line:s.edgeId,material:s.material,...(loop?{recycle:'yes'}:{})},cells:[
        s.edgeId+(loop?' · рецикл':''),endpoint(s,'from'),endpoint(s,'to'),material,unit(s.tonnes)]};
    }),'За этот период передача по межустановочным линиям не зафиксирована.');
  }
  parent.addEventListener('toggle',draw);
  return (r,sourceGroups,scopes)=>{
    parent.hidden=true;
    if(!['year','month'].includes(r.kind)||r.scope.kind!=='plant'||!r.scopeCoverage)return;
    const present=new Set(scopes.filter(s=>s.kind==='group').map(s=>s.groupId));
    groups=sourceGroups.filter(g=>present.has(g.id));
    if(!groups.some(relevant))return;
    streams=r.streams;parent.hidden=false;draw();
  };
}

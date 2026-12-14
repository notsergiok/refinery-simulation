// Compare measured annual duties with the design basis. Both sides use
// t/h before conversion to an 8,000 h nameplate equivalent. The forecast
// itself still covers the full calendar and includes start-up inventories.
import {M,MATERIALS} from './scenario-data.mjs';
import {displayNumber} from './display-number.mjs';
import {formatAnnual} from './capacity-units.mjs';
import {ratedProduct} from './gas-capacity.mjs';
import {installedProcessSize} from './game-sizing.mjs';
import {jointCharge} from './pr-primary.mjs';
import {receivedMaterial} from './feed-services.mjs';
import {fuelSummary} from './pr-fuels.mjs';

const number=displayNumber({maximumFractionDigits:1});
const pct=q=>number.format(q*100)+' %';
const linked=(group,detail)=>({label:group.label+' · '+group.id,groupId:group.id,detail});
const key=(group,material)=>group+'|'+material;
export function measuredLoads(world,year){
  const hours=(year.end-year.start)/3600;
  const rates=new Map(),feeds=new Map(),lines=new Map(world.edges.map(e=>[e.id,e]));
  for(const s of year.streams){
    // Several commercial cuts can share the same internal recipe slot.
    // Label that slot with the actual materials delivered, but measure
    // throughput from consumption so stock changes cannot inflate it.
    if(s.direction==='incoming'&&s.toGroupId!==s.fromGroupId&&s.tonnes>1e-7){
      const edge=lines.get(s.edgeId);
      if(!edge)continue;
      const slot=key(s.toGroupId,receivedMaterial(edge,s.material));
      if(!feeds.has(slot))feeds.set(slot,new Set());
      feeds.get(slot).add(MATERIALS[s.material]);
      continue;
    }
    if(!['consumed','received','produced'].includes(s.direction)||!s.groupId)continue;
    const k=key(s.groupId,s.material)+'|'+s.direction;
    rates.set(k,(rates.get(k)??0)+s.tonnes/hours);
  }
  const loads=new Map();
  for(const g of world.groups){
    const size=installedProcessSize(g);
    if(!size||!(size.capacityTph>0)||M[size.primary]==null)continue;
    const source=['source','import:crude'].includes(g.type);
    const product=ratedProduct(g.type);
    const m=M[product?.material??size.primary],direction=product?'produced':source?'received':'consumed';
    const rate=(rates.get(key(g.id,m)+'|'+direction)??0)/(product?.yieldPerT??1);
    const fraction=rate/size.capacityTph;
    const label=product?'Выпуск':source?'Приём':'Подача';
    const actual=feeds.get(key(g.id,m));
    const unit=(product?product.label:actual?[...actual].join(' + '):MATERIALS[m])+' · ';
    const detail=unit+label+' в среднем '+formatAnnual(rate*(product?.yieldPerT??1))+' из '+
      formatAnnual(size.capacityTph*(product?.yieldPerT??1))+' · '+pct(fraction);
    loads.set(g.id,{rate,design:size.capacityTph,fraction,detail,source});
  }
  return loads;
}

// Highlight binding service legs only when actual throughput is low.
// An exactly loaded design pipe on a healthy unit isn't a bottleneck.
function lineLimits(world,year,loads){
  const groups=new Map(world.groups.map(g=>[g.id,g]));
  const edges=new Map(world.edges.map(e=>[e.id,e]));
  const nodes=new Map(world.nodes.map(n=>[n.id,n]));
  const hours=(year.end-year.start)/3600;
  const rows=[];
  for(const s of year.streams){
    if(s.direction!=='incoming'||!s.edgeId||s.fromGroupId===s.toGroupId)continue;
    const edge=edges.get(s.edgeId),source=nodes.get(s.from),target=groups.get(s.toGroupId);
    if(!edge||!source||!target||edge.materials.length!==1||edge.priority==='surplus')continue;
    const inlet=loads.get(s.toGroupId),outlet=loads.get(s.fromGroupId);
    if(!(inlet?.fraction<.97||outlet?.fraction<.97))continue;
    const actual=s.tonnes/hours,pipe=edge.throughput*3600;
    const pump=source.equipmentType==='pump'?source.nominalRate*source.setting*3600:Infinity;
    if(actual<.99*Math.min(pipe,pump)||!(actual>0))continue;
    if(Math.min(pipe,pump)>=.99*(outlet?.design??Infinity)&&inlet?.fraction>=.97)continue;
    const leg=pump<=pipe?source.label:'Линия '+edge.id;
    const label=MATERIALS[s.material];
    // Downstream shortfalls also occur when a producer has no more
    // of a cut to offer. Avoid asserting causality from saturation alone.
    rows.push(linked(target,leg+' · '+label+' от «'+s.fromGroupLabel+'» · расход у предела '+formatAnnual(Math.min(pipe,pump))+'.'));
  }
  return rows;
}
export function dutyReport(world,year){
  const loads=measuredLoads(world,year);
  const fuel=fuelSummary(year);
  const rows=[];
  let intake=0,capacity=0;
  for(const g of world.groups){
    const row=loads.get(g.id);
    if(!row)continue;
    if(row.source){
      intake+=row.rate;capacity+=row.design;
      continue;
    }
    rows.push(linked(g,row.detail));
  }
  const summary=capacity?'Приём нефти · '+formatAnnual(intake)+' из '+formatAnnual(capacity)+' ('+pct(intake/capacity)+'). ':'';
  const details=[...fuel];
  if(capacity)details.push('Подача и выпуск приведены к 8 000 рабочим часам. За 360 суток принято '+
    number.format(intake*(year.end-year.start)/3600)+' т нефти.');
  if(capacity&&world.groups.some(g=>g.type==='avt')){
    const plan=jointCharge(world);
    if(plan&&world.groups.every(g=>!['elouAt','at','card:1.02','card:4.04','card:4.05','card:4.04:cokerGasOil'].includes(g.type))){
      const coker=Math.min(plan.cuts.residue*intake,plan.loads.residue);
      const middle=intake*plan.cuts.middle+coker/plan.loads.residue*plan.coke.middle;
      if(plan.loads.middle>middle+1e-4)details.push('Дизельная фракция с учётом керосина и лёгкий газойль УЗК дают около '+
        formatAnnual(middle)+' при потребности '+formatAnnual(plan.loads.middle)+'. Для дозагрузки проверьте гидрокрекинг ВГО или дополнительную поставку дистиллятов.');
    }
  }
  if(capacity&&intake<.97*capacity){
    const cdu=world.groups.filter(g=>['at','elouAt','avt','column','card:1.02'].includes(g.type));
    const total=cdu.reduce((sum,g)=>sum+(loads.get(g.id)?.design??0),0);
    if(total&&total<.97*capacity)details.push('Ограничение перегонки · установленная мощность '+formatAnnual(total)+'. Выберите установку первичной переработки и нажмите «Изменить».');
    else details.push('Приём ниже проекта. Проверьте подачу утилит, отвод фракций, ручные лимиты линий и уставки аппаратов.');
    details.push(...lineLimits(world,year,loads));
  }
  details.push(...rows);
  return {summary,details,capacity,intake};
}

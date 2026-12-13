// Independently check the physical and commercial ledgers, including
// transformations which occur downstream of the last physical sales meter.
import {massAccount} from '../game-ledger.mjs';
import {heatAccount} from '../game-energy-ledger.mjs';
import {sankeyGraph} from '../sankey.mjs';
import {assessSpecification} from '../model/product-standards.mjs';

const sum=(rows,f)=>rows.reduce((s,r)=>s+f(r),0);
function reconcile(name,delta,tolerance=.01){
  if(!Number.isFinite(delta)||Math.abs(delta)>tolerance)throw Error(name+' · невязка '+delta);
}
export function auditDispatch(world,report){
  const {money,gate,balance}=report;
  if(gate?.days!==360||massAccount(report).state!=='closed'||!heatAccount(report.energy)?.closed)
    throw Error('Нужен закрытый годовой материальный и тепловой баланс');
  reconcile('Продажи, ₽',sum(report.sales,s=>s.revenue)-money.revenue,1);
  reconcile('Поступления, ₽',sum(report.materials,m=>m.purchaseRubles)-money.purchases,1);
  reconcile('Денежный результат, ₽',money.residual,1);
  reconcile('Чистая отгрузка, т',gate.soldBeforeT-(gate.utilities?.totals.divertedT??0)-balance.sold);
  for(const all of [false,true]){
    const graph=sankeyGraph(world,report,{all});
    reconcile('Отгрузка на диаграмме Санки, т',sum(graph.nodes,n=>n.sold)-graph.totals.sold);
    if(all)reconcile('Все среды на диаграмме Санки, т',graph.totals.sold-balance.sold);
  }
  for(const p of gate.pools){
    const q=p.quality;
    reconcile('Масса компонентов, т',sum(p.inputs,r=>r.tonnes)-p.tonnes);
    reconcile('Сера в компонентах, т',(sum(p.inputs,r=>r.quality.sulfurWtPct*r.tonnes)-q.sulfurWtPct*p.tonnes)/100,.00001);
    const volume=r=>r.tonnes*1000/r.quality.densityKgM3;
    reconcile('Объём компонентов, м³',sum(p.inputs,volume)-volume(p));
    for(const k of ['ron','cetane'])if(q[k]!=null){
      reconcile('Объёмный индекс '+k,sum(p.inputs,r=>r.quality[k]*volume(r))/volume(p)-q[k],1e-6);
    }
    if(['invalid','outside'].includes(assessSpecification(p.standard,q).status))
      throw Error('Нарушены измеренные ограничения профиля '+p.standard);
  }
}

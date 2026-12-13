import {fuelClassBreakdown,additionalFuelLimits} from './game-fuel-classes.mjs';
import {classLimits,fuelLabels} from './model/fuel-classes.mjs';

const steps=['K5','K4','K3','K2','outside','unknown'];
const labels={K5:'К5',K4:'К4',K3:'К3',K2:'К2',outside:'Вне классов',unknown:'Нет данных'};
const products={gasoline:'Бензин',diesel:'Дизельное топливо'};
const names={...fuelLabels,densityKgM3:'Плотность при 15 °C, кг/м³'};

export function attachFuelClasses(parent,{el,table,replaceRows,unit}){
  function range({min,max}){
    return min==null?'≤ '+unit(max):max==null?'≥ '+unit(min):unit(min)+'–'+unit(max);
  }
  function note(text){
    const n=el('p',text);n.className='period-note';return n;
  }
  const empty=note('За выбранный период отгрузок бензина и дизельного топлива не было.');
  const grid=el('div');grid.className='fuel-class-grid';
  const intro=note('В каждом столбце партия учтена один раз, в самом высоком подходящем классе. Проверка идёт до усреднения отгрузок за месяц, включая продажи промышленным потребителям.');
  const help=note('«По анализам» учитывает доступные показатели ТР ТС 013/2011 с учётом сезона ДТ. Последний столбец дополнительно проверяет требования заявленной марки. Для партий без марки применяются базовые ограничения. Это оценка без подтверждения допуска к продаже. Рынок и цена остаются прежними.');
  parent.append(empty,intro,grid,help);
  function build(product){
    const label=products[product],extra=additionalFuelLimits(product);
    const limits={...classLimits(product,'K5'),...extra};
    const number=product==='gasoline'?'ron':'cetane';
    const requirements=names[number]+' '+range(extra[number])+' и плотность '+range(extra.densityKgM3)+' кг/м³';
    const box=el('section'),total=el('span'),head=el('h4',label);
    head.append(total);box.append(head,note('Для партий без марки · '+requirements));
    grid.append(box);
    const body=table(box,'fuel-'+product,'Классы отгрузок · '+label,['Класс','Сера, мг/кг','По сере, т','По анализам, т','С доп. условиями, т']);
    const coverage=note(),checks=el('details');
    checks.append(el('summary','Отклонения от К5 и дополнительных условий'),
      note('У одной партии может быть несколько причин отклонения. Массы по строкам не суммируются.'));
    const issues=table(checks,'fuel-checks-'+product,'Проверяемые показатели · '+label,['Показатель','Базовое требование','Отклонение, т','Нет замера, т']);
    box.append(coverage,checks);
    return data=>{
      box.hidden=!data.totalT;
      if(box.hidden)return;
      total.textContent=unit(data.totalT,'т');
      replaceRows(body,steps.map(k=>({
        attrs:{fuelClass:k},
        cells:[labels[k],k.startsWith('K')?'≤ '+classLimits(product,k).sulfurMgKg.max:'—',
          ...['sulfur','screened','indicative'].map(axis=>unit(data[axis][k]))]
      })));
      const partial=data.partialT>1e-8?'Для '+unit(data.partialT,'т')+' класс оценён по неполному набору анализов.':'';
      const legacy=data.legacyT>1e-8?'В архиве нет разбивки по партиям для '+unit(data.legacyT,'т')+'.':'';
      coverage.textContent=[partial,legacy].filter(Boolean).join(' ');
      coverage.hidden=!coverage.textContent;
      const keys=[...new Set([...Object.keys(data.failed),...Object.keys(data.missing)])]
        .sort((a,b)=>(data.failed[b]??0)-(data.failed[a]??0));
      checks.hidden=!keys.length;
      replaceRows(issues,keys.map(key=>({attrs:{fuelCheck:key},cells:[names[key]??key,limits[key]?range(limits[key]):'—',unit(data.failed[key]??0),unit(data.missing[key]??0)]})));
    };
  }
  const gasoline=build('gasoline'),diesel=build('diesel');
  let sales=[];
  function draw(){
    if(parent.hidden||!parent.open)return;
    const result=fuelClassBreakdown(sales);
    empty.hidden=result.gasoline.totalT+result.diesel.totalT>0;
    grid.hidden=intro.hidden=help.hidden=!empty.hidden;
    gasoline(result.gasoline);diesel(result.diesel);
  }
  parent.addEventListener('toggle',draw);
  return (lots,local)=>{parent.hidden=local;sales=lots;draw();};
}

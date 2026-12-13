import {MATERIALS} from './scenario-data.mjs';
import {assessSpecification,productStandards} from './model/product-standards.mjs';

const families={gasoline:'Бензин',diesel:'Дизельное топливо',kerosene:'Керосин',fuelOil:'Мазут'};
const sum=(list,key)=>list.reduce((v,x)=>v+x[key],0);
const sulfur=q=>q?.sulfurMgKg??(Number.isFinite(q?.sulfurWtPct)?q.sulfurWtPct*10000:null);
const operators={min:'≥',max:'≤',gt:'>',lt:'<'};

// A pool may contain several grades across a period. Keep their assays
// separate even when a month or year has a single headline sales figure.
export function attachProductPools(panel,{el,unit,pct,compactQuantity,table,replaceRows}){
  panel.className='product-pools';
  const note=text=>{const n=el('p',text);n.className='period-note';return n;};
  const hint=el('span');hint.className='gate-hint';panel.querySelector('summary').append(hint);
  const choices=el('div'),results=el('div');
  choices.className='pool-choices';choices.setAttribute('role','group');choices.setAttribute('aria-label','Продукты смешения');
  const intro=note('');
  panel.append(intro,choices,results);
  const compact=(n,symbol)=>compactQuantity(n,symbol).join(' ');
  const change=n=>(n>1e-8?'+':'')+compact(n,'₽');
  let selected=null,pools=[];
  const buttons=new Map();
  for(const [family,label] of Object.entries(families)){
    const button=el('button');button.type='button';button.dataset.pool=family;
    button.append(el('span',label),el('strong'),el('small'));choices.append(button);
    button.onclick=()=>{selected=family;draw();};
    buttons.set(family,button);
  }
  function grade(p){
    const section=el('section');
    section.dataset.poolGrade=p.standard;
    const {quote,quality,tonnes}=p;
    const spec=productStandards.find(s=>s.id===p.standard);
    const assessment=spec?assessSpecification(p.standard,quality):null;
    const title=el('h4',quote.channel);
    const price=quote.pricePerTonne;
    const receipt=el('span',unit(tonnes,'т')+' × '+unit(price,'₽/т')+' · '+compact(tonnes*price,'₽'));
    receipt.title='Выручка '+unit(tonnes*price,'₽')+' · изменение '+change(p.deltaRubles);
    title.append(receipt);
    const source=note(spec?'Ориентир для проверки · '+spec.name+' · '+spec.standard+' · в модели '+assessment.measured+' из '+assessment.total+' показателей':
      'В справочнике нет спецификации для этого сорта.');
    const checks=el('div');checks.className='pool-checks';
    for(const row of assessment?.rows??[]){
      if(row.status==='missing')continue;
      const check=el('span',row.label+' ');
      check.dataset.result=row.status;
      const range=Object.entries(row.limits).map(([op,v])=>operators[op]+' '+pct(v)).join(' … ');
      check.append(el('b',pct(row.value)),' / '+range);checks.append(check);
    }
    section.append(title,source,checks,note(p.screening));
    if(quote.eligible===false)section.append(note(quote.reason));
    const headers=['Компонент / пост','Масса, т','Доля, %','Сера, мг/кг','Плотность, кг/м³'];
    const details=p.pool==='gasoline'?[['ИОЧ','ron'],['Олефины, % об.','olefinsVolPct']]:
      p.pool==='diesel'?[['ЦЧ','cetane']]:[];
    const samples=table(section,'pool-inputs',quote.channel+' · исходные потоки и смесь',
      [...headers,...details.map(([label])=>label),'Цена, ₽/т']);
    const sample=(mass,q,value)=>[unit(mass),unit(100*mass/tonnes),pct(sulfur(q)),unit(q?.densityKgM3),
      ...details.map(([,key])=>unit(q?.[key])),unit(value)];
    const rows=[...p.inputs].sort((a,b)=>b.tonnes-a.tonnes).map(input=>{
      const name=el('span',MATERIALS[input.material]);
      name.append(el('small',[input.terminal,input.terminalId].filter(Boolean).join(' · ')));
      return {attrs:{material:input.material},cells:[name,...sample(input.tonnes,input.quality,input.unitPrice)]};
    });
    rows.push({attrs:{poolTotal:''},cells:['На отгрузку',...sample(tonnes,quality,price)]});
    replaceRows(samples,rows);
    return section;
  }
  function draw(){
    if(panel.hidden||!panel.open)return;
    if(!pools.some(p=>p.pool===selected))selected=pools[0]?.pool;
    for(const [family,button] of buttons){
      const list=pools.filter(p=>p.pool===family);
      const mass=sum(list,'tonnes'),delta=sum(list,'deltaRubles');
      button.disabled=!list.length;
      button.setAttribute('aria-pressed',String(selected===family));
      button.querySelector('strong').textContent=list.length?compact(mass,'т'):'Нет выпуска';
      button.querySelector('small').textContent=list.length?change(delta):'За этот период';
      button.title=list.length?'Отгрузка '+unit(mass,'т')+' · изменение выручки '+unit(delta,'₽'):'';
    }
    if(!pools.length){
      intro.textContent='За период дополнительных партий нет. Готовый бензин и ДТ для автомобильного рынка сохраняют свои каналы сбыта.';
      results.replaceChildren(note('В расчёт входят доступные за сутки компоненты собственного производства. Для смешения нужны совместимое качество и подходящие цены. Раздельные продажи видны в разделе «Отгрузки, качество и рынки».'));
      return;
    }
    intro.textContent='Выберите продукт, чтобы увидеть состав и изменение выручки относительно раздельной продажи. В выпуск пула входит и один компонент, если он уже подходит по качеству.';
    results.replaceChildren(...pools.filter(p=>p.pool===selected).map(grade),
      note('Состав рассчитан по суточным партиям. Показатели качества усреднены за период. Проверка отдельных показателей не заменяет сертификацию. Цены компонентов показаны для раздельной продажи.'));
  }
  panel.addEventListener('toggle',draw);
  return (report,local)=>{
    const g=local?null:report.gate;
    pools=g?.pools??[];
    panel.hidden=!g?.poolsEnabled&&!pools.length;
    hint.textContent=pools.length?compact(sum(pools,'tonnes'),'т')+' · '+change(sum(pools,'deltaRubles')):'Нет выпуска';
    draw();
  };
}

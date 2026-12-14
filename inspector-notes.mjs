import {displayNumber} from './display-number.mjs';
import {cardById,offsiteById} from './catalog.mjs';
import {renderReferenceBalances} from './reference-balances.mjs';
import {PROCESS_TYPES} from './process-catalog.mjs';
import {MATERIALS} from './scenario-data.mjs';

const number=displayNumber();

export const escapeText = text => String(text ?? '').replace(/[&<>"']/g,char =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);

function section(title, text) {
  return typeof text==='string' && text
    ? '<section><h4>'+escapeText(title)+'</h4><p>'+escapeText(text)+'</p></section>' : '';
}

function sourceLinks(sources) {
  if(!sources?.length)return '';
  const items=sources.map(({title,url})=>{
    const label=escapeText(title);
    const link=/^https?:\/\//i.test(url) ? '<a href="'+escapeText(url)+'" target="_blank" rel="noopener noreferrer">'+label+'</a>' : label;
    return '<li>'+link+'</li>';
  });
  return '<section><h4>Источники</h4><ul>'+items.join('')+'</ul></section>';
}

// A selected installation can cite more than one process in its flowsheet.
export function appendTechnicalNotes(panel, group) {
  if(!group)return;
  if(group.offsiteId){
    const offsite=offsiteById(group.offsiteId);
    if(offsite?.sources?.length)panel.insertAdjacentHTML('beforeend','<details class="recipe technical-notes"><summary>Источники по ОЗХ</summary>'+sourceLinks(offsite.sources)+'</details>');
    return;
  }
  const ids=new Set(group.cardId?[group.cardId]:String(group.reference || '').match(/\b\d\.\d{2}\b/g) || []);
  if(!ids.size && (group.type==='column' || group.type==='cracker'))ids.add(group.type==='column'?'1.02':'4.10');
  const evidence={assay:'Лабораторный анализ нефти',example:'Расчётный пример',stoichiometric:'Стехиометрический расчёт',illustrative:'Иллюстративная модель'};
  const records=[...ids].map(id=>cardById(id)).filter(Boolean);
  if(!records.length)return;
  const notes=document.createElement('details');
  notes.className='recipe technical-notes';
  const summary=document.createElement('summary');
  summary.textContent='Технология, баланс и источники';
  notes.append(summary);panel.append(notes);
  notes.addEventListener('toggle',function openNotes(){
    if(!notes.open)return;
    for(const card of records){
      const model=PROCESS_TYPES[group.type];
      const energy=model?.energyKWhPerT || 0;
      const charge=model?.feedMix?.map(part=>MATERIALS[part.material]+' · '+number.format(part.fraction*100)+' %').join(', ');
      const basis=charge?'На 1 т основного компонента («'+MATERIALS[model.primaryMaterial]+'»). Таблица установки приведена к 100 т углеводородной шихты.':model?.basis;
      const stages=card.stages.map(stage=>'<li><strong>'+escapeText(stage.name)+'</strong><p>'+escapeText(stage.process)+'</p></li>').join('');
      const article=document.createElement('article');
      article.innerHTML='<h3>'+escapeText(card.id)+' · '+escapeText(model?.variantLabel || card.name)+'</h3>'+
        section('Принцип работы',card.principle)+section('Углеводородная шихта',charge)+section('Сырьё',card.feed)+section('Продукты',card.output)+
        section('Модельный баланс',model?.source)+section('База коэффициентов',basis)+section('Происхождение данных',evidence[model?.provenance])+
        (energy?section(energy>0?'Генерация электроэнергии':'Расход электроэнергии',number.format(Math.abs(energy))+' кВт·ч/т основного сырья'):'')+
        section('Ресурсы',card.utilities)+section('Контроль',card.control)+
        (stages?'<details><summary>Стадии процесса · '+card.stages.length+'</summary><ol>'+stages+'</ol></details>':'');
      const balances=document.createElement('div');
      renderReferenceBalances(balances,card.id);
      article.append(balances);article.insertAdjacentHTML('beforeend',sourceLinks(card.sources));notes.append(article);
    }
    notes.removeEventListener('toggle',openNotes);
  });
}

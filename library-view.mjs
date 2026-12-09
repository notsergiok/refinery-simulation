import { renderReferenceBalances } from './reference-balances.mjs';
import { cards, offsites, cardById, searchCards, searchOffsites } from './catalog.mjs';

export const escapeText = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);
const byId = id => document.getElementById(id);
const referenceText = (title, body) => body
  ? '<section><h3>'+escapeText(title)+'</h3><p>'+escapeText(body)+'</p></section>' : '';

function referenceSources(sources) {
  const links = sources.map(source => {
    const title = escapeText(source.title);
    if (!/^https?:\/\//i.test(source.url)) return '<li>'+title+'</li>';
    return '<li><a href="'+escapeText(source.url)+'" target="_blank" rel="noopener noreferrer">'+title+'</a></li>';
  }).join('');
  return links ? '<details><summary>Источники</summary><ul>'+links+'</ul></details>' : '';
}

export function createLibrary(onPlace) {
  const search = byId('library-search'), kind = byId('library-kind');
  const results = byId('library-results'), detail = byId('library-detail');
  let chosen = '1.02';
  function render() {
    const isProcess = kind.value === 'cards';
    const all = isProcess ? cards : offsites;
    const groups = byId('library-group');
    if(groups.dataset.kind!==kind.value){
      groups.replaceChildren(new Option('Все категории',''),...Array.from(new Set(all.map(c=>c.group)),name=>new Option(name,name)));
      groups.dataset.kind=kind.value;
    }
    const matches = isProcess ? searchCards(search.value.trim()) : searchOffsites(search.value.trim());
    const list = groups.value ? matches.filter(item=>item.group===groups.value) : matches;
    if (!list.some(item => item.id === chosen)) chosen = list[0]?.id;
    const current = list.find(item => item.id === chosen);
    byId('library-count').textContent = list.length+' / '+(isProcess ? cards : offsites).length;
    results.innerHTML = list.map(item => '<button data-id="'+escapeText(item.id)+'" aria-pressed="'+(item.id===chosen)+'"><small>'+escapeText(item.id)+'</small><span>'+escapeText(item.name)+'</span></button>').join('');
    if (!current) {
      detail.innerHTML='<p class="quiet">По этому запросу ничего не найдено.</p>';
      return;
    }
    const header = '<div class="ref-code">'+escapeText(current.group)+' · '+escapeText(current.id)+'</div><h2>'+escapeText(current.name)+'</h2>';
    if (!isProcess) {
      detail.innerHTML = header+'<button class="action" data-place="offsite">Разместить справочный объект ОЗХ</button>'+referenceText('Оборудование',current.equipment)+referenceText('Назначение',current.service)+referenceText('Учёт',current.metric)+referenceSources(current.sources);
      detail.querySelector('[data-place]').onclick=()=>onPlace(current.id,false);
      return;
    }
    const active = ['1.02','4.10'].includes(current.id);
    const stages = current.stages.map(stage =>
      '<li><h4>'+escapeText(stage.name)+'</h4><p>'+escapeText(stage.process)+'</p><p class="ref-equipment">'+escapeText(stage.equipment)+'</p></li>').join('');
    const inventory = (current.apparatus || []).map(part=>'<li><b>'+escapeText(part.id)+' · '+escapeText(part.name)+'</b><p>'+escapeText(part.info)+'</p></li>').join('');
    const flows = (current.streams || []).map(line=>'<li>'+escapeText(line.a)+' → '+escapeText(line.b)+' · '+escapeText(line.name)+'</li>').join('');
    const actions=active
      ? '<button class="action" data-place="live">Построить установку</button><button data-place="reference">Разместить справочную схему</button>'
      : '<button class="action" data-place="reference">Разместить схему</button>';
    detail.innerHTML = header+'<div class="ref-action">'+actions+'</div>'+
      referenceText('Принцип работы',current.principle)+referenceText('Сырьё',current.feed)+referenceText('Продукты',current.output)+
      '<section><h3>Стадии и оборудование</h3><ol>'+stages+'</ol></section>'+
      (inventory?'<details><summary>Аппараты ('+current.apparatus.length+')</summary><ul>'+inventory+'</ul></details>':'')+
      (flows?'<details><summary>Связи потоков ('+current.streams.length+')</summary><ul>'+flows+'</ul></details>':'')+
      '<div data-balances></div>'+referenceText('Ресурсы',current.utilities)+referenceText('Контроль',current.control)+referenceText('Варианты',current.variants)+referenceSources(current.sources);
    renderReferenceBalances(detail.querySelector('[data-balances]'),current.id);
    for(const button of detail.querySelectorAll('[data-place]'))
      button.onclick = () => onPlace(current.id,button.dataset.place==='live');
  }
  results.addEventListener('click', event => {
    const button = event.target.closest('button[data-id]');
    if (!button) return;
    chosen=button.dataset.id; render(); detail.scrollTop=0;
  });
  search.addEventListener('input',render);
  byId('library-group').addEventListener('change',render);
  kind.addEventListener('change',()=>{search.value='';render();});
  return {render, openCard(id) {
    kind.value=cardById(id)?'cards':'offsites';search.value='';byId('library-group').value='';chosen=id;render();
    results.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  }};
}

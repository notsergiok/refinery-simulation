// Regenerate the reviewable price list after updating a source or GDP year.
import {writeFile} from 'node:fs/promises';
import {GROUP_TYPES} from '../plant.mjs';
import {sizingOptions} from '../game-sizing.mjs';
import {constructionQuote,formatUsdMillion} from '../construction.mjs';

const labels={analogue:'Аналог',benchmark:'Источник',composite:'Секции',model:'Оценка'};
const rate=v=>v.toLocaleString('ru-RU',{maximumFractionDigits:3});
const items=Object.keys(GROUP_TYPES).filter(k=>sizingOptions(k));
const cards=items.filter(k=>k.startsWith('card:')).sort();
const complexes=items.filter(k=>!k.startsWith('card:'));
const lines=['# Стоимость установок при штатной мощности','',
  '[Методика и источники](construction.md) · [Исходные коэффициенты без округления](../construction-basis.mjs)','',
  'Столбец «База» показывает сумму в долларах года исходного ориентира, до пересчёта к 2026 году. Для составных установок база равна сумме секций в США в ценах 2026 года. Столбец «Смета» учитывает мощность по умолчанию и коэффициент площадки 1,3. Обе мощности указаны на входе по основному сырью. Суммы округлены для показа.',''];
for(const [title,types] of [['Технологические процессы и варианты',cards],['Комплексы и другие масштабируемые объекты',complexes]]){
  lines.push('## '+title,'','| Объект | Основание | Страна | Год | База, млн $ | База, т/ч | Степень | Проект, т/ч | Смета, млн $ |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|');
  for(const type of types){
    const b=constructionQuote(type);
    const note=labels[b.method]+(b.method==='model'?'':' · '+b.sourceLabel);
    const name=type.replace(/^card:/,'')+' · '+GROUP_TYPES[type].label;
    const row=[name,note,b.country,b.basisYear,formatUsdMillion(b.usd),rate(b.referenceTph),
      rate(b.exponent),rate(b.capacityTph),formatUsdMillion(b.usdMillion)];
    lines.push('| '+row.join(' | ')+' |');
  }
  lines.push('');
}
await writeFile(new URL('../docs/construction-catalog.md',import.meta.url),lines.join('\n'));

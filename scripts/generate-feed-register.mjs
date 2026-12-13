import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {feedRegister} from '../feed-register.mjs';
import {MATERIALS} from '../scenario-data.mjs';

const escapeCell=s=>s.replaceAll('|','\\|').replaceAll('\n',' ');
const describe=({label,type})=>escapeCell(label)+' (`'+type+'`)';

export function renderFeedRegister(){
  const policies=feedRegister.flatMap(r=>r.consumers);
  const md=[
    '# Потоки и назначения на НПЗ','',
    'В перечне '+feedRegister.length+' материалов, '+policies.length+' вариантов приёма, включая '+policies.filter(c=>c.alternative).length+' альтернативных. Учитываются только внешние порты. Внутренние перетоки, резервуары и коллекторы не добавляют вариантов переработки. Указаны типовые позиции приёма, для запуска установки нужны все обязательные компоненты и доступный отвод продукции.','',
    '[Обоснования, допущения и отраслевые источники](feed-services.md) · [Правила назначения сырья](../feed-services.mjs) · [Автоматическая сверка](../feed-register.test.mjs)','',
    'Этот документ обновляется командой `node scripts/generate-feed-register.mjs`.','',
  ];
  for(const row of feedRegister){
    md.push('## '+row.label+' · `'+row.key+'`','');
    const producers=row.producers.map(describe);
    if(row.importType)producers.push('внешняя поставка (`'+row.importType+'`)');
    md.push(producers.length?'Поступление от следующих источников — '+producers.join(', ')+'.':'В каталоге нет открытого источника потока.','');
    if(row.consumers.length){
      md.push('| Получатель | Приёмная позиция | Вариант | Назначение и ограничения |','| --- | --- | --- | --- |');
      for(const c of row.consumers)md.push('| '+[describe(c),escapeCell(MATERIALS[c.accepted]),c.alternative?'Замена':'Штатно',escapeCell(c.reason)].join(' | ')+' |');
      md.push('');
    }
    if(row.note)md.push(row.note,'');
    if(row.dispatchType)md.push('Отдельный вывод за границу НПЗ через `'+row.dispatchType+'`.','');
  }
  return md.join('\n');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  writeFileSync(new URL('../docs/feed-register.md',import.meta.url),renderFeedRegister());

import {writeFile} from 'node:fs/promises';
import {cbrAverage} from '../cbr-series.mjs';
import {downloadCbr,cbrUrl} from '../server/cbr.mjs';

// A failed or partial API response must never replace the working snapshot.
const snapshot=await downloadCbr();
const {rate,days,asOf}=cbrAverage(snapshot);
const file=process.argv[2]??new URL('../cbr-usd.json',import.meta.url);
const observations=snapshot.observations.map(row=>JSON.stringify(row)).join(',\n    ');
await writeFile(file,'{\n  "currency": "'+snapshot.currency+'",\n  "asOf": "'+asOf+'",\n  "observations": [\n    '+observations+'\n  ]\n}\n');
console.log(cbrUrl(asOf));
console.log(asOf,days,'дн.',rate,'₽/USD');

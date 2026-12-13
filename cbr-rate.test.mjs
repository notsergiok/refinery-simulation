import test from 'node:test';
import assert from 'node:assert/strict';
import {cbrAverage,moscowDate} from './cbr-series.mjs';
import {fallbackQuote,fallbackRate,fetchCbrRate} from './cbr-rate.mjs';
import {cbrCache,downloadCbr,parseCbrXml} from './server/cbr.mjs';
import snapshot from './cbr-usd.json' with {type:'json'};

const current={currency:'R01235',asOf:'2026-01-16',
  observations:[['2025-12-31',78.2267],['2026-01-13',78.7913],['2026-01-14',78.8527]]};
const now=Date.parse('2026-01-15T21:00:00Z');
const xml='<?xml version="1.0" encoding="windows-1251"?><ValCurs ID="R01235" DateRange1="15.12.2025" DateRange2="16.01.2026">'+
  '<Record Date="30.12.2025" Id="R01235"><Nominal>1</Nominal><Value>77,4466</Value></Record>'+
  '<Record Date="31.12.2025" Id="R01235"><Nominal>1</Nominal><Value>78,2267</Value></Record>'+
  '<Record Date="13.01.2026" Id="R01235"><Nominal>1</Nominal><Value>78,7913</Value></Record>'+
  '<Record Date="14.01.2026" Id="R01235"><Nominal>10</Nominal><Value>788,527</Value></Record></ValCurs>';

test('CBR YTD starts Jan 1, including the New Year holidays, through today in Moscow',async()=>{
  assert.equal(moscowDate(now-1),'2026-01-15');
  assert.equal(moscowDate(now),'2026-01-16');
  const series=await downloadCbr(current.asOf,async(url,{signal})=>{
    assert.equal(url,'https://www.cbr.ru/scripts/XML_dynamic.asp?date_req1=15/12/2025&date_req2=16/01/2026&VAL_NM_RQ=R01235');
    assert.ok(signal);
    return new Response(xml);
  });
  assert.deepEqual(series,current);
  assert.deepEqual(cbrAverage(series),{days:16,asOf:current.asOf,source:'cbr',rate:(12*782267+787913+3*788527)/160000});
  assert.equal(cbrAverage({...current,asOf:'2026-01-01',observations:current.observations.slice(0,1)}).rate,78.2267);
  const leap=cbrAverage({...current,asOf:'2024-03-01',observations:
    ['2024-01-01','2024-01-16','2024-01-31','2024-02-15','2024-03-01'].map(d=>[d,90])});
  assert.equal(leap.days,61);
  assert.equal(leap.rate,90);
});

test('CBR rejects a partial or mismatched series, a malformed rate and an old or future quote',()=>{
  for(const invalid of [xml.replace('R01235','R01239'),xml.replace('16.01','15.01'),xml.replace('77,4466','0'),
      xml.slice(0,-4),xml.replace('78,7913','NaN'),xml.replace('13.01','31.02'),xml.replace('14.01','13.01')])
    assert.throws(()=>parseCbrXml(invalid,current.asOf));
  for(const observations of [[],[['2026-01-02',90]],[['2026-01-01',90]],[['2026-01-01',89],['2026-01-17',85]]])
    assert.throws(()=>cbrAverage({...current,observations}));
});

test('Pages reads the official series and falls back to the raw deployment branch after a stale build',async()=>{
  const paths=[];
  const rate=await fetchCbrRate({now,pages:true,request:async(url,options)=>{
    paths.push(url);
    assert.equal(options.credentials,'omit');
    const asOf=paths.length===1?'2026-01-15':current.asOf;
    return Response.json({...current,asOf});
  }});
  assert.deepEqual(paths,['./cbr-usd.json','https://raw.githubusercontent.com/notsergiok/refinery-simulation/gh-pages/cbr-usd.json']);
  assert.deepEqual(rate,cbrAverage(current));
  const direct=await fetchCbrRate({now,server:true,pages:true,request:async(url,options)=>{
    assert.equal(url,'/api/cbr-usd');
    assert.equal(options.credentials,'same-origin');
    return Response.json(current);
  }});
  assert.deepEqual(direct,rate);
});

test('An unavailable CBR service or offline HTML always gets a valid dated internal rate',async()=>{
  assert.ok(fallbackRate>0);
  assert.deepEqual(fallbackQuote,cbrAverage(snapshot,'bundled'));
  const abort=new AbortController();
  abort.abort();
  assert.equal(await fetchCbrRate({signal:abort.signal}),fallbackQuote);
  for(const request of [async()=>{throw Error('Offline');},async()=>new Response(null,{status:503}),
      async()=>new Response('bad data'),async()=>Response.json({...current,currency:'EUR'}),
      async()=>Response.json({...current,asOf:'2026-01-17'})]){
    assert.equal(await fetchCbrRate({now,request}),fallbackQuote);
  }
});

test('Server caches one validated series per Moscow calendar date and backs off on failures',async()=>{
  let clock=now-1,calls=0;
  const series=cbrCache(()=>clock,async asOf=>{
    calls++;
    if(calls===1)throw Error('CBR unavailable');
    return {asOf};
  });
  assert.equal(await series(),null);
  assert.equal(await series(),null);
  assert.equal(calls,1);
  clock++;
  assert.deepEqual(await Promise.all([series(),series()]),[{asOf:'2026-01-16'},{asOf:'2026-01-16'}]);
  assert.equal(calls,2);
});

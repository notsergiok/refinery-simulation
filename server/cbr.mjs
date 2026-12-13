import {cbrAverage,moscowDate,usdId} from '../cbr-series.mjs';

const toCbr=(iso,separator='/')=>iso.split('-').reverse().join(separator);
const fromCbr=date=>date.split('.').reverse().join('-');
const fromDate=asOf=>(Number(asOf.slice(0,4))-1)+'-12-15';
export function cbrUrl(asOf){
  return 'https://www.cbr.ru/scripts/XML_dynamic.asp?date_req1='+toCbr(fromDate(asOf))+
    '&date_req2='+toCbr(asOf)+'&VAL_NM_RQ='+usdId;
}

// Only the numeric fields and ASCII metadata of the CBR Windows-1251 XML
// are needed. Never interpret a service error page as a successful quote.
export function parseCbrXml(xml,asOf){
  const header=xml.match(/<ValCurs\b[^>]*>/)?.[0];
  if(!header?.includes('ID="'+usdId+'"')||
    !header.includes('DateRange1="'+toCbr(fromDate(asOf),'.')+'"')||
    !header.includes('DateRange2="'+toCbr(asOf,'.')+'"')||!/<\/ValCurs>\s*$/.test(xml))
    throw Error('Ответ ЦБ не содержит запрошенный период.');
  const start=asOf.slice(0,4)+'-01-01',observations=[];
  const rows=xml.matchAll(/<Record\b([^>]*)>([\s\S]*?)<\/Record>/g);
  for(const [,attrs,body] of rows){
    const date=attrs.match(/\bDate="(\d{2}\.\d{2}\.\d{4})"/)?.[1];
    const nominal=Number(body.match(/<Nominal>\s*(\d+)\s*<\/Nominal>/)?.[1]);
    const value=Number(body.match(/<Value>\s*(\d+(?:[,.]\d+)?)\s*<\/Value>/)?.[1].replace(',','.'));
    if(!date||!attrs.includes('Id="'+usdId+'"')||!(nominal>0&&value>0))
      throw Error('Повреждена запись ЦБ.');
    observations.push([fromCbr(date),value/nominal]);
  }
  const snapshot={currency:usdId,asOf,observations};
  cbrAverage(snapshot);
  // Keep the last effective quote on Jan 1 plus this year's later changes.
  const first=observations.findIndex(([date])=>date>start);
  snapshot.observations=observations.slice(first===-1?-1:first-1);
  return snapshot;
}

export async function downloadCbr(asOf=moscowDate(),request=fetch){
  const response=await request(cbrUrl(asOf),{signal:AbortSignal.timeout(7000),redirect:'error'});
  if(!response.ok)throw Error('Банк России · HTTP '+response.status);
  return parseCbrXml(await response.text(),asOf);
}

export function cbrCache(now,download=downloadCbr){
  let pending,day,retryAt=0;
  return ()=>{
    const time=now(),asOf=moscowDate(time);
    if(day!==asOf||time>=retryAt){
      day=asOf;
      retryAt=Infinity;
      pending=download(asOf).catch(()=>{
        if(day===asOf)retryAt=now()+5*60*1000;
        return null;
      });
    }
    return pending;
  };
}

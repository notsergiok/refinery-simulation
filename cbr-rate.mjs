import snapshot from './cbr-usd.json' with {type:'json'};
import {cbrAverage,moscowDate} from './cbr-series.mjs';

export const fallbackQuote=Object.freeze(cbrAverage(snapshot,'bundled'));
export const fallbackRate=fallbackQuote.rate;
const mirror='https://raw.githubusercontent.com/notsergiok/refinery-simulation/gh-pages/cbr-usd.json';

export async function fetchCbrRate({
  signal,request=globalThis.fetch,now=Date.now(),
  server=!!globalThis.document?.querySelector('meta[name="refinery-api"]'),
  pages=globalThis.location?.hostname==='notsergiok.github.io'
}={}){
  const today=moscowDate(now);
  // XML_dynamic is not CORS-enabled. On Pages an Actions job fetches the
  // official series. Its commit may be visible before Pages itself rebuilds.
  const sources=server?['/api/cbr-usd']:['./cbr-usd.json',...(pages?[mirror]:[])];
  let latest=fallbackQuote;
  for(const url of sources){
    if(signal?.aborted)break;
    const controller=new AbortController();
    const cancel=()=>controller.abort();
    signal?.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(cancel,server?9000:5000);
    try{
      const response=await request(url,{credentials:server?'same-origin':'omit',cache:'no-store',
        referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal});
      if(!response.ok)continue;
      const quote=cbrAverage(await response.json());
      if(signal?.aborted)break;
      if(quote.asOf===today)return quote;
      if(quote.asOf<today&&quote.asOf>latest.asOf)latest={...quote,source:'bundled'};
    }catch{
      // Offline file, an unavailable server, incomplete history or invalid JSON.
    }finally{
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
    }
  }
  return latest;
}

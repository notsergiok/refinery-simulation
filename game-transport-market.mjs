import {quoteSale} from './game-market.mjs';
const offers=new WeakMap();
export function saleOffer(material,quality) {
  let quote=offers.get(quality);
  if(!quote){quote=quoteSale(material,quality);offers.set(quality,quote);}
  return quote;
}

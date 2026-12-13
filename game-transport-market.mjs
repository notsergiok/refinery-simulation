import {quoteSale} from './game-market.mjs';
const standardOffers=new WeakMap(),siteOffers=new WeakMap();
// Immutable tariff sheets and immutable assays are separate cache dimensions.
// Two worlds may share a default material passport while using different prices.
export function saleOffer(material,quality,prices) {
  let offers=standardOffers;
  if(prices){
    offers=siteOffers.get(prices);
    if(!offers){offers=new WeakMap();siteOffers.set(prices,offers);}
  }
  let quote=offers.get(quality);
  if(!quote){quote=quoteSale(material,quality,prices);offers.set(quality,quote);}
  return quote;
}

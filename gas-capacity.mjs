// Only dedicated producers quote their nominal output to the operator.
// Internally the same feed throughput drives equipment, piping and CAPEX.
import {processes} from './model/catalog.mjs';
import {M} from './scenario-data.mjs';
import {RECIPES} from './scenario-recipes.mjs';
import {capacityMarkup,formatCapacity} from './capacity-units.mjs';

const products=new Map([
  ['card:2.09',['hydrogen','Метан']],
  ['card:2.12',['sulfur','Сероводород H₂S']],
  ['card:6.07',['hydrogen','Вода']],
  ['card:5.10',['hydrogen','Уголь']],
  ['psa',['hydrogen','ВСГ']]
]);

export function ratedProduct(type){
  const entry=products.get(type);
  if(!entry)return null;
  const [material,feed]=entry;
  const yieldPerT=type==='psa'?RECIPES.psa.outputs.find(([m])=>m===M.hydrogen)[1]:
    processes[type].outputs[material];
  return {material,feed,yieldPerT,label:material==='hydrogen'?'H₂':'Сера'};
}
function rating(type,feedTph,render){
  const product=ratedProduct(type);
  return product?product.label+' · '+render(feedTph*product.yieldPerT):render(feedTph);
}
export const plantCapacityMarkup=(type,feedTph)=>rating(type,feedTph,capacityMarkup);
export const formatPlantCapacity=(type,feedTph)=>rating(type,feedTph,formatCapacity);

import {displayNumber} from './display-number.mjs';
import {OPERATING_HOURS} from './scenario-data.mjs';

// Sizing and the saved engineering model always use t/h. A day describes
// continuous duty, a nameplate year includes only scheduled running hours.
const dayFactor=24,yearFactor=OPERATING_HOURS/1000;
const number=displayNumber({maximumFractionDigits:3});
const editable=new Intl.NumberFormat('ru-RU',{useGrouping:false,maximumSignificantDigits:12});
export const nameplateYear=number.format(OPERATING_HOURS)+' рабочих часов в год';
export const formatDaily=tph=>number.format(tph*dayFactor)+' т/сут';
export const formatAnnual=tph=>number.format(tph*yearFactor)+' ттг';
export const formatCapacity=tph=>formatAnnual(tph)+' · '+formatDaily(tph);
// Only formatted numbers enter markup. Keep the daily figure secondary wherever
// the same equipment rating appears on the map, in the catalogue or in a plan.
export const capacityMarkup=tph=>'<span class="capacity-rating">'+formatAnnual(tph)+
  ' <small class="capacity-day">'+formatDaily(tph)+'</small></span>';

// Support decimal commas and pasted Russian digit grouping in all browsers.
function parse(text){
  const value=text.trim();
  if(!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d*)?$/.test(value))return NaN;
  return Number(value.replace(/\s/g,'').replace(',','.'));
}

export function bindCapacityFields(day,year,changed){
  let bounds;
  function update(tph,editing){
    const {minTph,maxTph}=bounds;
    const format=editing===day?formatDaily:formatAnnual;
    const error=!Number.isFinite(tph)?'Введите число, например 7,5.':
      tph<minTph||tph>maxTph
        ?'Диапазон · '+format(minTph)+' – '+format(maxTph)+'.'
        :'';
    for(const [input,factor] of [[day,dayFactor],[year,yearFactor]]){
      input.setCustomValidity(input===editing?error:'');
      if(input!==editing)input.value=Number.isFinite(tph)?editable.format(tph*factor):'';
    }
    // Never recover the quote from the rounded counterpart of the edited field.
    changed(error?null:tph,error);
  }
  day.oninput=()=>update(parse(day.value)/dayFactor,day);
  year.oninput=()=>update(parse(year.value)/yearFactor,year);
  return (tph,options=bounds)=>{bounds=options;update(tph);};
}

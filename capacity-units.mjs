import {OPERATING_HOURS} from './scenario-data.mjs';

// Sizing and the saved engineering model always use t/h. A day describes
// continuous duty, a nameplate year includes only scheduled running hours.
const dayFactor=24,yearFactor=OPERATING_HOURS/1000;
const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});
const editable=new Intl.NumberFormat('ru-RU',{useGrouping:false,maximumSignificantDigits:12});
export const nameplateYear=number.format(OPERATING_HOURS)+' рабочих часов в год';
export const formatDaily=tph=>number.format(tph*dayFactor)+' т/сут';
export const formatAnnual=tph=>number.format(tph*yearFactor)+' тыс. т/год';
export const formatCapacity=tph=>formatDaily(tph)+' · '+formatAnnual(tph);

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
    const error=!Number.isFinite(tph)?'Введите число, например 1 250,5.':
      tph<minTph||tph>maxTph
        ?'Диапазон · '+formatDaily(minTph)+' – '+formatDaily(maxTph)+' или '+formatAnnual(minTph)+' – '+formatAnnual(maxTph)+'.'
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

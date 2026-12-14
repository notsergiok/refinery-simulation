import {displayNumber} from './display-number.mjs';
import {OPERATING_HOURS} from './scenario-data.mjs';

// Sizing and the saved engineering model always use t/h. A day describes
// continuous duty, a nameplate year includes only scheduled running hours.
const dayFactor=24,yearFactor=OPERATING_HOURS/1000;
const number=displayNumber({maximumFractionDigits:3});
// Converted fields are for editing. Keep small sulfur and H₂ ratings legible
// without passing their rounded display values back to the sizing model.
const convertedMass=new Intl.NumberFormat('ru-RU',{useGrouping:false,maximumFractionDigits:4});
const convertedVolume=displayNumber({useGrouping:false,maximumFractionDigits:4});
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

// Dry hydrogen at 0 °C and 101.325 kPa. A normal cubic metre is a
// reference quantity, independent of the process temperature and pressure.
export const hydrogenKgPerNm3=.08988;
export const normalHydrogenFlow=tph=>tph*1000/hydrogenKgPerNm3;
export const formatHydrogenFlow=tph=>number.format(normalHydrogenFlow(tph))+' нм³/ч';

export function bindCapacityFields(day,year,changed,{volume,feed}={}){
  let bounds,fields;
  function update(tph,editing){
    const {minTph,maxTph}=bounds;
    const {factor,unit}=fields.find(f=>f.input===editing)??fields[0];
    const format=q=>number.format(q*factor)+' '+unit;
    const error=!Number.isFinite(tph)?'Введите число, например 7,5.':
      tph<minTph||tph>maxTph
        ?'Диапазон · '+format(minTph)+' – '+format(maxTph)+'.'
        :'';
    for(const field of fields){
      const input=field.input;
      input.setCustomValidity(input===editing?error:'');
      if(input===editing)continue;
      const formatter=!bounds.product?editable:input===volume?convertedVolume:convertedMass;
      input.value=error?'':formatter.format(tph*field.factor);
    }
    // Never recover the quote from a rounded counterpart of the edited field.
    changed(error?null:tph,error);
  }
  return (tph,options=bounds)=>{
    bounds=options;
    const product=options.product,ratio=product?.yieldPerT??1;
    fields=[{input:year,factor:yearFactor*ratio,unit:'ттг'},{input:day,factor:dayFactor*ratio,unit:'т/сут'}];
    function optional(input,enabled,factor,unit){
      if(!input)return;
      input.disabled=!enabled;
      input.setCustomValidity('');
      input.oninput=null;
      if(enabled)fields.push({input,factor,unit});
      else input.value='';
    }
    optional(volume,product?.material==='hydrogen',normalHydrogenFlow(ratio),'нм³/ч');
    optional(feed,!!product,yearFactor,'ттг');
    for(const {input,factor} of fields)input.oninput=()=>update(parse(input.value)/factor,input);
    update(tph);
  };
}

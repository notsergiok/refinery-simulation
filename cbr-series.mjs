// The official USD rate starts on its effective date, not on publication.
// All dates stored in a snapshot are Moscow calendar dates, without times.
export const usdId='R01235';
const dayMs=86400000;
export function moscowDate(now=Date.now()){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const value=name=>parts.find(p=>p.type===name).value;
  return [value('year'),value('month'),value('day')].join('-');
}
function dayIndex(iso){
  const ms=typeof iso==='string'&&Date.parse(iso+'T00:00:00Z');
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==iso)throw Error('Неверная дата курса.');
  return ms/dayMs;
}

export function cbrAverage({currency,asOf,observations},source='cbr'){
  if(currency!==usdId||!Array.isArray(observations)||!observations.length||observations.length>367)
    throw Error('Нет данных ЦБ по доллару США.');
  const end=dayIndex(asOf),start=dayIndex(asOf.slice(0,4)+'-01-01');
  // Keep the official 4 decimal places plus room for non-unit nominals
  // in integer arithmetic until the final division by calendar days.
  const scale=1e8;
  let previous,rate,total=0;
  for(const [date,value] of observations){
    const day=dayIndex(date);
    if(!(Number.isFinite(value)&&value>0)||day>end||
       (previous===undefined?day>start||day<start-17:day<=previous||day-previous>15))
      throw Error('Пропущены или повреждены данные ЦБ.');
    if(previous!==undefined)total+=rate*(day-Math.max(previous,start));
    previous=day;
    rate=Math.round(value*scale);
  }
  // A gap can cover weekends or the long New Year holidays. Do not silently
  // extend a truncated archive to the rest of the year.
  if(end-previous>14)throw Error('Курс ЦБ устарел.');
  const days=end-start+1;
  total+=rate*(end+1-Math.max(previous,start));
  if(!Number.isSafeInteger(total)||total<=0)throw Error('Неверное значение курса.');
  return {rate:total/(scale*days),asOf,days,source};
}

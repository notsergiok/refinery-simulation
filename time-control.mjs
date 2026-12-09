export const PERIODS = {
  day: {seconds:86400, name:'Сутки', short:'1д'},
  week: {seconds:604800, name:'Неделя', short:'7д'},
  month: {seconds:2592000, name:'Месяц (30 суток)', short:'30д'}
};
export const DURATIONS = [60,30,10];

export function timeMode(saved) {
  const period = saved?.period;
  const duration = Number(saved?.duration);
  return {
    period:Object.prototype.hasOwnProperty.call(PERIODS,period) ? period : 'day',
    duration:DURATIONS.includes(duration) ? duration : 60
  };
}

export function modelRate(mode) {
  return PERIODS[mode.period].seconds / mode.duration;
}

export function elapsedTime(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const pad = n => String(n).padStart(2,'0');
  return {
    days:Math.floor(whole / 86400),
    clock:pad(Math.floor(whole / 3600) % 24)+':'+pad(Math.floor(whole / 60) % 60)+':'+pad(whole % 60)
  };
}

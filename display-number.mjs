// Read-only output, in the unit printed next to the value. Never feed a
// rounded label back into an editor, a quality check or a material balance.
export function displayNumber(options={}){
  const fractional=new Intl.NumberFormat('ru-RU',options);
  const whole=new Intl.NumberFormat('ru-RU',{
    maximumFractionDigits:0,useGrouping:options.useGrouping??true,signDisplay:options.signDisplay??'auto'
  });
  function format(value){
    if(Math.abs(value)>=10)return whole.format(value);
    // A formatter with trailing zeroes may itself round 9.999 to 10,00.
    const result=fractional.format(Object.is(value,-0)?0:value);
    return result.replace(/^([+−-]?10),0+$/,'$1');
  }
  return {format};
}

// Keep a failed check intelligible when both numbers have the same label.
// The caller decides compliance using the original measurement and tolerance.
// A norm is part of the specification. Rounding it would change the rule
// (e.g. Jet A-1 has a minimum net heat of 42.8 MJ/kg).
const criterion=new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:12});
export const limitLabel=criterion.format;
export function outsideLimit(value,limits,format){
  const label=format(value);
  for(const [op,bound] of Object.entries(limits)){
    if(!Number.isFinite(bound)||format(bound)!==label)continue;
    if((op==='min'||op==='gt')&&value<bound)return '< '+limitLabel(bound);
    if((op==='max'||op==='lt')&&value>bound)return '> '+limitLabel(bound);
  }
  return label;
}

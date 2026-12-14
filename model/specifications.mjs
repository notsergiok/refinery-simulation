import {displayNumber,limitLabel,outsideLimit} from '../display-number.mjs';
import {materials} from './catalog.mjs';

const number = displayNumber({maximumSignificantDigits:5});
const EPS = 1e-8;
const qualityNames = {sulfurWtPct:'сера, мас. %', densityKgM3:'плотность, кг/м³', ron:'исследовательское октановое число', cetane:'цетановое число'};

export function qualityChecks(streams,rules,side){
  const issues=[];
  for(const [material,properties] of Object.entries(rules ?? {})){
    for(const [property,limit] of Object.entries(properties)){
      if(!Object.hasOwn(qualityNames,property))throw new Error(`Неизвестный показатель качества: ${property}`);
      if(!limit || (!Number.isFinite(limit.min) && !Number.isFinite(limit.max)) ||
        (limit.min!==undefined && !Number.isFinite(limit.min)) || (limit.max!==undefined && !Number.isFinite(limit.max)) || limit.min>limit.max)
        throw new RangeError(`Некорректный диапазон ${material}.${property}`);
      const actual=streams[material]?.[property];
      if(!Number.isFinite(actual) || actual<(limit.min ?? -Infinity)-EPS || actual>(limit.max ?? Infinity)+EPS){
        const criterion=[limit.min===undefined?'':`≥ ${limitLabel(limit.min)}`,limit.max===undefined?'':`≤ ${limitLabel(limit.max)}`].filter(Boolean).join(', ');
        issues.push({side,material,property,value:Number.isFinite(actual)?actual:null,...limit,
          reason:`${materials[material]?.label ?? material} (${side==='input'?'сырьё':'продукт'}): ${qualityNames[property]} ${Number.isFinite(actual)?outsideLimit(actual,limit,number.format):'не определено'}, требуется ${criterion}.`});
      }
    }
  }
  return issues;
}

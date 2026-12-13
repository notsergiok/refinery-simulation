// Resource settlement is opt-in for historical ledgers and CLI studies.
export function usesFuelDispatch(mode){
  return mode==='gas'||mode==='own'||mode==='chp';
}

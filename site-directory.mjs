// The first two identifiers and their storage keys are shared with older releases.
export const DIRECTORY_KEY='fraktsiya.workspace.directory';
export const ACTIVE_SITE_KEY='fraktsiya.workspace.active';
const defaults=[
  {id:'demo',label:'Демонстрационный НПЗ',template:'demo',scenario:'urals-dual-avt-5mt-v1'},
  {id:'empty',label:'Своя площадка',template:'empty',scenario:'empty-layout-v1'}
];
export const validID=id=>typeof id==='string' && /^(demo|empty|site-[a-zA-Z0-9-]+)$/.test(id);
export function validSite(s){
  if(!s||!validID(s.id)||typeof s.label!=='string'||!s.label.trim()||!['demo','empty'].includes(s.template))return false;
  return s.scenario===(defaults.find(d=>d.id===s.id)?.scenario??s.id);
}
export function loadDirectory(storage){
  try{
    const rows=JSON.parse(storage.getItem(DIRECTORY_KEY));
    if(Array.isArray(rows)&&rows.length&&rows.every(validSite)&&new Set(rows.map(s=>s.id)).size===rows.length)return rows;
  }catch{ /* The original two sites also work offline and in private sessions. */ }
  return defaults.map(s=>({...s}));
}
export const siteSaveKey=site=>'fraktsiya.world.'+site.scenario;
// A review represents one source even if several local revisions are retained.
export function reviewTarget(sites,id){
  let target=sites.find(site=>site.id===id);
  for(const site of sites)if(site.calibratedFrom===id&&site.calibrationVersion>(target?.calibrationVersion??0))target=site;
  return target;
}
export function newSite(label,template='empty'){
  label=String(label??'').trim();
  if(!label||label.length>80||!['demo','empty'].includes(template))throw new Error('Введите название площадки (от 1 до 80 символов) и выберите начальную схему.');
  const uuid=globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  const id='site-'+uuid;
  return {id,label,template,scenario:id};
}
export function withoutSite(sites,id){
  const remaining=sites.filter(s=>s.id!==id);
  return remaining.length?remaining:[newSite('Новая площадка')];
}

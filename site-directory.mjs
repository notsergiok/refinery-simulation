// The first two identifiers and their storage keys are shared with older releases.
export const DIRECTORY_KEY='fraktsiya.workspace.directory';
export const ACTIVE_SITE_KEY='fraktsiya.workspace.active';
const defaults=[
  {id:'demo',label:'Демонстрационный НПЗ',template:'demo',scenario:'urals-dual-avt-5mt-v1'},
  {id:'empty',label:'Своя площадка',template:'empty',scenario:'empty-layout-v1'}
];
// The catalogue is shared, while each opened reference uses its owner's
// ordinary project storage. Merely logging in never alters an old directory.
export const referenceSites=['island','grid'].map(template=>{
  const id='site-reference-'+template+'-v2';
  const label=template==='island'?'30 млн т · Автономный НПЗ':'30 млн т · Внешние ресурсы';
  return {id,scenario:id,label,template,referenceVersion:2};
});
export const referenceFor=template=>referenceSites.find(s=>s.template===template);
const knownTemplate=template=>template==='empty'||template==='demo'||!!referenceFor(template);

// Old projects keep their original encrypted storage key. An upgrade is
// always a new project, even for a user's manually named template copy.
export function isArchivedReference(site){
  return !!referenceFor(site.template)&&(site.referenceVersion??1)===1;
}
export function latestReference(site){
  if(!isArchivedReference(site))return site;
  const current=referenceFor(site.template);
  if(site.id==='site-reference-'+site.template)return current;
  const id=site.id+'-v2';
  return {...site,id,scenario:id,referenceVersion:2};
}
export function withUpgrade(sites,site){
  const next=latestReference(site);
  const existing=sites.find(s=>s.id===next.id);
  if(existing){
    if(existing.template!==next.template||isArchivedReference(existing))throw Error('Уже существует другой проект с этим идентификатором.');
    return sites;
  }
  return [...sites,{...next}];
}

export function withReference(sites,id){
  const source=referenceSites.find(s=>s.id===id);
  if(!source)throw new Error('Неизвестный пример НПЗ.');
  return sites.some(s=>s.id===id)?sites:[...sites,{...source}];
}

export const validID=id=>typeof id==='string' && /^(demo|empty|site-[a-zA-Z0-9-]+)$/.test(id);
export function validSite(s){
  if(!s||!validID(s.id)||typeof s.label!=='string'||!s.label.trim()||!knownTemplate(s.template))return false;
  const example=referenceSites.find(r=>r.id===s.id);
  if(example&&(example.template!==s.template||s.referenceVersion!==2))return false;
  if(s.referenceVersion!=null&&(!referenceFor(s.template)||![1,2].includes(s.referenceVersion)))return false;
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
export function newSite(label,template='empty'){
  label=String(label??'').trim();
  if(!label||label.length>80||!knownTemplate(template))throw new Error('Введите название площадки (от 1 до 80 символов) и выберите начальную схему.');
  const uuid=globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  const id='site-'+uuid;
  return {id,label,template,scenario:id,...(referenceFor(template)?{referenceVersion:2}:{})};
}
export function withoutSite(sites,id){
  const remaining=sites.filter(s=>s.id!==id);
  return remaining.some(s=>!isArchivedReference(s))?remaining:[newSite('Новая площадка'),...remaining];
}

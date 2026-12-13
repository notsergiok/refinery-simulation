// Protected template sets are distributed as authenticated ciphertext only.
// Bind the key to this use and the payload to both the account and the revision.
// A verified session never has to persist its key in order to reopen a design.
import {packHistory,unpackHistory} from './game-history-archive.mjs';
import {validSite} from './site-directory.mjs';
import {profiles} from './local-profiles.mjs';

const encoder=new TextEncoder(),decoder=new TextDecoder();
async function cipher(session,iv,usage){
  const {user,key}=session,profile=profiles[user];
  if(!profile?.collection)throw new Error('В этом профиле нет коллекции.');
  const raw=Uint8Array.from(atob(key),c=>c.charCodeAt(0));
  const base=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);
  const domain=encoder.encode('refinery.collection.1/'+user+'/'+profile.collection);
  const secret=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(profile.salt),info:domain},
    base,{name:'AES-GCM',length:256},false,[usage]);
  return [{name:'AES-GCM',iv,additionalData:domain},secret];
}
export async function sealCollection(session,items){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const payload=items.map(({site,summary,record,detail})=>({site,summary,record:packHistory(record),detail:packHistory(detail)}));
  const [params,secret]=await cipher(session,iv,'encrypt');
  const body=await crypto.subtle.encrypt(params,secret,encoder.encode(JSON.stringify(payload)));
  const bytes=new Uint8Array(12+body.byteLength);
  bytes.set(iv);bytes.set(new Uint8Array(body),12);
  return bytes;
}
export async function unpackCollection(session,bytes){
  bytes=new Uint8Array(bytes);
  const [params,secret]=await cipher(session,bytes.subarray(0,12),'decrypt');
  const data=await crypto.subtle.decrypt(params,secret,bytes.subarray(12));
  const items=JSON.parse(decoder.decode(data));
  const seen=new Set();
  if(!Array.isArray(items)||!items.length)throw new Error('Пустая коллекция.');
  return items.map(({site,summary,record,detail})=>{
    if(!validSite(site)||!site.id.startsWith('site-')||seen.has(site.id))throw new Error('Повтор или ошибка площадки.');
    seen.add(site.id);
    // Unpack from a fresh box so the history cache cannot hand out an edited world.
    return {site,summary,record:()=>{
      const result=unpackHistory({...record});
      if(result.scenario!==site.scenario)throw new Error('Сохранение относится к другой площадке.');
      return result;
    },detail:async()=>unpackHistory(detail)};
  });
}
export async function fetchCollection(session){
  const file=profiles[session.user]?.collection;
  if(!file)return [];
  try{
    const res=await fetch(file,{credentials:'omit',mode:'same-origin',redirect:'error'});
    if(!res.ok)throw new Error();
    return await unpackCollection(session,await res.arrayBuffer());
  }catch{
    throw new Error('Не удалось открыть зашифрованные проекты. Проверьте доступ к сайту и повторите вход.');
  }
}

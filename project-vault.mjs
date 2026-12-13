import {profiles} from './local-profiles.mjs';
import {siteStore} from './site-save-store.mjs';
import {ACTIVE_SITE_KEY,DIRECTORY_KEY,siteSaveKey} from './site-directory.mjs';

const encoder=new TextEncoder(),decoder=new TextDecoder();
function base64(bytes){
  const pieces=[];
  for(let i=0;i<bytes.length;i+=16384)pieces.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
  return btoa(pieces.join(''));
}
const unbase64=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
async function verify(user,bytes){
  const proof=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
  if(!Object.hasOwn(profiles,user)||profiles[user].verifier!==proof)throw new Error('Проверьте логин и пароль.');
}
// Offline profiles never send a password or a project to a remote endpoint.
// They isolate test runs on one device. A public client cannot enforce site access.
export async function unlock(user,password){
  const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
  const salt=encoder.encode(profiles[user]?.salt??profiles.test1.salt);
  const raw=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,256));
  await verify(user,raw);
  return {user,key:base64(raw),expires:Date.now()+12*3600000};
}

export async function localVault(session,storage,indexed){
  const {user}=session,bytes=unbase64(session.key);
  if(!(session.expires>Date.now()))throw new Error('Сеанс завершён');
  await verify(user,bytes);
  const secret=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
  const prefix='fraktsiya.user.'+user+'.';
  const siteKey=site=>prefix+siteSaveKey(site);
  const accountStore=siteStore(storage,indexed);
  const options=(key,iv)=>({name:'AES-GCM',iv,additionalData:encoder.encode(key)});
  const directoryKey=prefix+DIRECTORY_KEY;
  const owned=key=>{
    if(typeof key!=='string'||!key.startsWith(prefix))throw new Error('Проект принадлежит другой учётной записи.');
  };
  return {
    user,siteKey,directoryKey,
    storage:storage && {
      getItem:key=>storage.getItem(prefix+key),
      setItem:(key,value)=>storage.setItem(prefix+key,value)
    },
    async read(key){
      owned(key);
      const record=await accountStore.read(key);
      if(record==null)return null;
      const plain=await crypto.subtle.decrypt(options(key,unbase64(record.iv)),secret,unbase64(record.data));
      return JSON.parse(decoder.decode(plain));
    },
    async write(key,text){
      owned(key);
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const encrypted=await crypto.subtle.encrypt(options(key,iv),secret,encoder.encode(text));
      await accountStore.write(key,{iv:base64(iv),data:base64(new Uint8Array(encrypted))});
    },
    remove(key){owned(key);return accountStore.remove(key);}
  };
}

// Serialize writes per project. An older encryption or upload must not
// overwrite a newer edit. An explicit save/logout waits for pending writes.
export function orderedVault(vault){
  const pending=new Map();
  // A server write also updates the last active site for this account.
  const lane=key=>vault.server?'account':key;
  function run(key,op){
    key=lane(key);
    const request=(pending.get(key)??Promise.resolve()).catch(()=>{}).then(op);
    pending.set(key,request);
    const clear=()=>{if(pending.get(key)===request)pending.delete(key);};
    request.then(clear,clear);
    return request;
  }
  return {...vault,
    ...(vault.updateDirectory?{updateDirectory:rows=>run('directory',()=>vault.updateDirectory(rows))}:{}),
    async read(key){
      await pending.get(lane(key));
      return vault.read(key);
    },
    write(key,record){
      const text=JSON.stringify(record);
      return run(key,()=>vault.write(key,text));
    },
    remove:key=>run(key,()=>vault.remove(key)),
    flush:()=>Promise.all([...pending.values()])
  };
}

export async function serverVault(user,request){
  const get=(path,method='GET',body)=>request(path,method,body,user);
  const {directory,active}=await get('projects');
  const state=new Map([[ACTIVE_SITE_KEY,active],[DIRECTORY_KEY,directory?JSON.stringify(directory):null]]);
  return {
    user,server:true,siteKey:site=>site.id,directoryKey:'server.'+user+'.directory',
    storage:{getItem:key=>state.get(key),setItem:(key,value)=>state.set(key,value)},
    async refreshDirectory(){
      const latest=await get('projects');
      state.set(DIRECTORY_KEY,latest.directory?JSON.stringify(latest.directory):null);
    },
    async updateDirectory(rows){
      const previous=JSON.parse(state.get(DIRECTORY_KEY));
      await get('projects','PUT',JSON.stringify({directory:rows,previous}));
      state.set(DIRECTORY_KEY,JSON.stringify(rows));
    },
    read:key=>get('projects/'+encodeURIComponent(key)),
    write:(key,text)=>get('projects/'+encodeURIComponent(key),'PUT',text),
    remove:key=>get('projects/'+encodeURIComponent(key),'DELETE')
  };
}

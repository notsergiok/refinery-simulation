import {fetchCollection} from './protected-sites.mjs';
import {profiles} from './local-profiles.mjs';
import {siteStore} from './site-save-store.mjs';
import {ACTIVE_SITE_KEY,DIRECTORY_KEY,newSite,siteSaveKey} from './site-directory.mjs';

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

export async function localVault(session,storage,indexed,load=fetchCollection){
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
  const vault={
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
  if(!profiles[user].collection)return vault;

  // Read-only originals plus a private overlay. Never save a plaintext index
  // (even project names) or initialize dozens of large local saves at login.
  const items=await load(session);
  const templates=new Map(items.map(item=>[siteKey(item.site),item]));
  const versions=new Map();
  function originalRecord(item){
    const record=item.record();
    versions.set(item,record.world.calibrationVersion??0);
    return record;
  }
  const directory=async()=>await vault.read(directoryKey)??items.map(x=>x.site);
  let rows=await directory();
  return {...vault,protected:true,
    reviews:items.map(({site,summary,detail})=>({id:site.id,label:site.label,summary,detail})),
    storage:{
      getItem(key){return key===DIRECTORY_KEY?JSON.stringify(rows):vault.storage?.getItem(key);},
      setItem(key,value){
        if(key===DIRECTORY_KEY)rows=JSON.parse(value);
        else vault.storage?.setItem(key,value);
      }
    },
    async refreshDirectory(){rows=await directory();},
    async updateDirectory(next){await vault.write(directoryKey,JSON.stringify(next));rows=next;},
    // A changed template must never overwrite an edited local project. Keep a
    // separate save key for each requested revision, even across open tabs.
    calibrationUpdate(site,world){
      const source=site.calibratedFrom??site.id;
      const item=templates.get(siteKey({scenario:source}));
      if(!item||!rows.some(r=>r.id===site.id))return null;
      if(!versions.has(item))originalRecord(item);
      const version=versions.get(item);
      if(!(version>(world.calibrationVersion??0)))return null;
      return {
        find:list=>list.find(s=>s.calibratedFrom===source&&s.calibrationVersion===version),
        create(){
          const suffix=' · Калибровка '+version;
          const copy={...newSite(item.site.label.slice(0,80-suffix.length)+suffix),
            calibratedFrom:source,calibrationVersion:version};
          return {site:copy,record:{...originalRecord(item),scenario:copy.scenario}};
        }
      };
    },
    async read(key){
      const original=templates.get(key);
      if(original&&!rows.some(r=>r.id===original.site.id))return null;
      return await vault.read(key)??(original?originalRecord(original):null);
    }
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
  const {directory,active,reviews=[]}=await get('projects');
  const state=new Map([[ACTIVE_SITE_KEY,active],[DIRECTORY_KEY,directory?JSON.stringify(directory):null]]);
  return {
    user,server:true,siteKey:site=>site.id,directoryKey:'server.'+user+'.directory',
    reviews:reviews.map(row=>({...row,detail:()=>get('reviews/'+encodeURIComponent(row.id))})),
    storage:{getItem:key=>state.get(key),setItem:(key,value)=>state.set(key,value)},
    async updateDirectory(rows){
      await get('projects','PUT',JSON.stringify({directory:rows}));
    },
    read:key=>get('projects/'+encodeURIComponent(key)),
    write:(key,text)=>get('projects/'+encodeURIComponent(key),'PUT',text),
    remove:key=>get('projects/'+encodeURIComponent(key),'DELETE')
  };
}

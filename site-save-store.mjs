// Retain the previous local save until the replacement transaction has committed.
// Archived intervals and inventory snapshots are immutable. Large sites write
// each block once, together with a small index and the current simulation state.
const pointer='@fraktsiya.site.v1';
const dbName='fraktsiya-workspaces';
const unique=()=>globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const localArchiveLimit=1300000,localCiphertextLimit=900000;

function historyBytes(calendar){
  if(!calendar)return 0;
  let length=0;
  const count=block=>{length+=block?.lz?.length??block?.patch?.length??block?.json?.length??0;};
  for(const rows of Object.values(calendar.closed))for(const r of rows)count(r.packed);
  for(const block of Object.values(calendar.snapshots))count(block);
  return length;
}
function mapArchive(record,convert){
  const world=record.world,book=world?.periodLedger,c=book?.calendar;
  if(!c)return record;
  const closed=Object.fromEntries(Object.entries(c.closed).map(([k,rows])=>[k,rows.map(r=>({...r,packed:convert(r.packed)}))]));
  const snapshots=Object.fromEntries(Object.entries(c.snapshots).map(([t,box])=>[t,convert(box)]));
  return {...record,world:{...world,periodLedger:{...book,calendar:{...c,closed,snapshots}}}};
}
export function siteStore(storage,indexedDB){
  let database;
  const queued=new Map(),references=new WeakMap();
  function open(){
    if(!database)database=new Promise((resolve,reject)=>{
      if(!indexedDB){reject(new Error('IndexedDB недоступна'));return;}
      const request=indexedDB.open(dbName,2);
      request.onupgradeneeded=()=>{
        for(const store of ['sites','history'])if(!request.result.objectStoreNames.contains(store))request.result.createObjectStore(store);
      };
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();database=null;};resolve(db);};
    }).catch(error=>{database=null;throw error;});
    return database;
  }
  async function transact(mode,make){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['sites','history'],mode);
      const result=make(tx.objectStore('sites'),tx.objectStore('history'));
      tx.oncomplete=()=>resolve(result?.result);tx.onerror=tx.onabort=()=>reject(tx.error??new Error('Не удалось сохранить площадку'));
    });
  }
  function queue(key,work){
    const next=(queued.get(key)??Promise.resolve()).catch(()=>{}).then(work);
    queued.set(key,next);
    const clear=()=>{if(queued.get(key)===next)queued.delete(key);};
    next.then(clear,clear);
    return next;
  }
  async function readDisk(key){
    const saved=await transact('readonly',s=>s.get(key));
    if(!saved)return null;
    if(typeof saved==='string')return JSON.parse(saved);
    const refs=new Map();
    const record=JSON.parse(saved.core);
    mapArchive(record,id=>{refs.set(id,null);return id;});
    if(!refs.size)return record;
    await transact('readonly',(_,history)=>{
      for(const id of refs.keys()){
        const get=history.get([key,id]);
        get.onsuccess=()=>{
          if(!get.result)return;
          refs.set(id,get.result);references.set(get.result,{key,id,written:true});
        };
      }
    });
    return mapArchive(record,id=>{
      const packed=refs.get(id);
      if(!packed)throw new Error('В сохранении отсутствует блок архива площадки.');
      return packed;
    });
  }
  return {
    async read(key){
      if(queued.has(key))await queued.get(key).catch(()=>{});
      let raw;
      try{raw=storage?.getItem(key);}catch{}
      if(raw===pointer)return readDisk(key);
      if(raw==null){
        try{await open();}catch{return null;}
        return readDisk(key);
      }
      return JSON.parse(raw);
    },
    write(key,record){
      // Encryption hides the archive. Large refinery copies should not take
      // up the synchronous storage quota shared by all five local accounts.
      const encrypted=!!indexedDB&&typeof record.iv==='string'&&record.data?.length>localCiphertextLimit;
      const large=encrypted||historyBytes(record.world?.periodLedger?.calendar)>localArchiveLimit;
      try{
        if(!large&&!queued.has(key)&&storage&&storage.getItem(key)!==pointer){
          storage.setItem(key,JSON.stringify(record));
          return Promise.resolve();
        }
      }catch{ /* The localStorage quota is shared by all refineries on this origin. */ }
      const blocks=new Map();
      const core=JSON.stringify(mapArchive(record,packed=>{
        let ref=references.get(packed);
        if(!ref||ref.key!==key){ref={key,id:unique(),written:false};references.set(packed,ref);}
        if(!ref.written)blocks.set(ref,packed);
        return ref.id;
      }));
      return queue(key,async()=>{
        try{
          await transact('readwrite',(sites,history)=>{
            for(const [ref,box] of blocks)if(!ref.written)history.put(box,[key,ref.id]);
            return sites.put({core},key);
          });
        }catch(error){
          // Some private browsing contexts expose IndexedDB but reject open.
          if(!encrypted||!storage||storage.getItem(key)===pointer)throw error;
          storage.setItem(key,core);
          return;
        }
        for(const ref of blocks.keys())ref.written=true;
        if(storage)storage.setItem(key,pointer);
      });
    },
    remove(key){
      let backup=false;
      try{backup=storage?.getItem(key)===pointer;}catch{backup=true;}
      if(!queued.has(key)&&!backup&&storage){storage.removeItem(key);return Promise.resolve();}
      return queue(key,async()=>{
        await transact('readwrite',(sites,history)=>{
          history.delete(IDBKeyRange.bound([key],[key,[]]));
          return sites.delete(key);
        });
        storage?.removeItem(key);
      });
    }
  };
}

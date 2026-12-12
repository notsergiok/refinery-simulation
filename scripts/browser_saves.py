"""Inspect a simulator save inside the test browser, keeping credentials in that browser."""


def read_browser_save(page, key, *, legacy=False):
    """Read the signed-in user's project. Opt in explicitly for anonymous pre-profile saves."""
    return page.evaluate("""async ({key,legacy})=>{
      if(!legacy && document.querySelector('meta[name="refinery-api"]')){
        const scenario=key.slice('fraktsiya.world.'.length);
        const id={'urals-dual-avt-5mt-v1':'demo','empty-layout-v1':'empty'}[scenario]??scenario;
        const user=document.querySelector('#account-name').textContent;
        const response=await fetch('/api/projects/'+encodeURIComponent(id),{headers:{'X-Refinery-User':user}});
        if(!response.ok)throw Error('Project read failed: '+response.status);
        return response.json();
      }
      const session=legacy?null:JSON.parse(sessionStorage.getItem('fraktsiya.access.'+location.pathname));
      if(session)key='fraktsiya.user.'+session.user+'.'+key;
      if(!legacy&&!session&&document.querySelector('#login-form'))throw Error('Sign in before reading projects');

      async function fromDisk(){
        const get=r=>new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
        const db=await get(indexedDB.open('fraktsiya-workspaces'));
        try{
          if(!db.objectStoreNames.contains('sites'))return null;
          const entry=await get(db.transaction('sites').objectStore('sites').get(key));
          if(!entry)return null;
          if(typeof entry==='string')return JSON.parse(entry);
          const record=JSON.parse(entry.core),c=record.world?.periodLedger?.calendar;
          if(!c)return record;
          const history=db.transaction('history').objectStore('history');
          const jobs=[];
          function fill(holder,field){
            jobs.push(get(history.get([key,holder[field]])).then(v=>{if(!v)throw Error('Missing archived record');holder[field]=v;}));
          }
          for(const t in c.snapshots)fill(c.snapshots,t);
          for(const rows of Object.values(c.closed))for(const row of rows)fill(row,'packed');
          await Promise.all(jobs);
          return record;
        }finally{db.close();}
      }
      const raw=localStorage.getItem(key);
      const record=!raw||raw==='@fraktsiya.site.v1'?await fromDisk():JSON.parse(raw);
      if(!session||!record)return record;
      const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
      const secret=await crypto.subtle.importKey('raw',bytes(session.key),'AES-GCM',false,['decrypt']);
      const options={name:'AES-GCM',iv:bytes(record.iv),additionalData:new TextEncoder().encode(key)};
      const decoded=await crypto.subtle.decrypt(options,secret,bytes(record.data));
      return JSON.parse(new TextDecoder().decode(decoded));
    }""", {'key': key, 'legacy': legacy})

"""Read the same saved project from localStorage or its indexed archive in a browser test."""
def read_browser_save(page, key):
    return page.evaluate("""async key=>{
      const raw=localStorage.getItem(key);
      if(!raw||raw[0]==='{')return raw?JSON.parse(raw):null;
      const db=await new Promise((ok,fail)=>{
        const r=indexedDB.open('fraktsiya-workspaces');r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);
      });
      const get=r=>new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
      try{
        const entry=await get(db.transaction('sites').objectStore('sites').get(key));
        if(typeof entry==='string')return JSON.parse(entry);
        const record=JSON.parse(entry.core),c=record.world.periodLedger?.calendar;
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
    }""",key)

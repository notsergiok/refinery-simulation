import {DatabaseSync} from 'node:sqlite';
import {isDeepStrictEqual} from 'node:util';
import {chmodSync} from 'node:fs';
import {loadDirectory,validSite} from '../site-directory.mjs';
import {readSavedWorld} from '../saved-world.mjs';

const defaults=loadDirectory(null);

// Only externally supplied site fields are persisted. User identity always
// comes from the session, independently of anything in the request body.
export function openProjects(filename){
  const db=new DatabaseSync(filename);
  if(filename!==':memory:')chmodSync(filename,0o600);
  db.exec(`
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS accounts(
      owner TEXT PRIMARY KEY, directory TEXT, active TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS projects(
      owner TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY(owner,id)
    ) STRICT;
  `);
  const lookup=db.prepare('SELECT directory,active FROM accounts WHERE owner=?');
  const read=db.prepare('SELECT payload FROM projects WHERE owner=? AND id=?');
  const store=db.prepare(`INSERT INTO projects(owner,id,payload) VALUES(?,?,?)
    ON CONFLICT(owner,id) DO UPDATE SET payload=excluded.payload`);
  const setActive=db.prepare(`INSERT INTO accounts(owner,active) VALUES(?,?)
    ON CONFLICT(owner) DO UPDATE SET active=excluded.active`);
  const clearActive=db.prepare('UPDATE accounts SET active=NULL WHERE owner=? AND active=?');
  const setRows=db.prepare(`INSERT INTO accounts(owner,directory,active) VALUES(?,?,?)
    ON CONFLICT(owner) DO UPDATE SET directory=excluded.directory,active=excluded.active`);
  const remove=db.prepare('DELETE FROM projects WHERE owner=? AND id=?');

  function transaction(write){
    db.exec('BEGIN IMMEDIATE');
    try{write();db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
  }
  function list(owner){
    const row=lookup.get(owner);
    return {directory:row?.directory?JSON.parse(row.directory):null,active:row?.active??null};
  }
  function update(owner,directory,previous){
    if(!Array.isArray(directory)||!directory.length ||
      !directory.every(r=>validSite(r)&&r.label.length<=80&&r.id.length<=128))return 400;
    const ids=new Set(directory.map(r=>r.id));
    if(ids.size!==directory.length)return 400;
    const rows=directory.map(({id,label,scenario,template,referenceVersion})=>({
      id,label,scenario,template,...(referenceVersion!=null?{referenceVersion}:{})
    }));
    transaction(()=>{
      const {active,directory:before}=list(owner);
      // Opening a template in a stale tab must not erase newer projects.
      if(previous!==undefined&&!isDeepStrictEqual(previous,before))throw 409;
      for(const row of before??defaults)if(!ids.has(row.id))remove.run(owner,row.id);
      setRows.run(owner,JSON.stringify(rows),ids.has(active)?active:null);
    });
    return 200;
  }
  function save(owner,id,payload){
    const site=(list(owner).directory??defaults).find(row=>row.id===id);
    if(!site)return 409; // A stale tab must not recreate a removed project.
    try{
      if(!readSavedWorld(JSON.parse(payload),site.scenario))return 400;
    }catch{return 400;}
    transaction(()=>{
      store.run(owner,id,payload);
      setActive.run(owner,id);
    });
    return 200;
  }
  function erase(owner,id){
    transaction(()=>{remove.run(owner,id);clearActive.run(owner,id);});
  }
  return {list,update,save,erase,read:(owner,id)=>read.get(owner,id)?.payload??'null',close:()=>db.close()};
}

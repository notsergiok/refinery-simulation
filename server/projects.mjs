import {DatabaseSync} from 'node:sqlite';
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
  // A null payload is an untouched template. Keep its compressed design and
  // reference data in the authenticated collection, outside the project DB.
  // A removed row must never be silently reseeded at the next login.
  function seed(owner,sites){
    if(list(owner).directory)return;
    transaction(()=>{
      setRows.run(owner,JSON.stringify(sites),null);
      for(const {id} of sites)store.run(owner,id,'null');
    });
  }
  function update(owner,directory){
    if(!Array.isArray(directory)||!directory.length ||
      !directory.every(r=>validSite(r)&&r.label.length<=80&&r.id.length<=128))return 400;
    const ids=new Set(directory.map(r=>r.id));
    if(ids.size!==directory.length)return 400;
    const rows=directory.map(({id,label,scenario,template})=>({id,label,scenario,template}));
    transaction(()=>{
      const {active,directory:before}=list(owner);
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
  function project(owner,id,template){
    const row=read.get(owner,id);
    return row?.payload==='null'&&template?JSON.stringify(template.record()):row?.payload??'null';
  }
  const present=db.prepare('SELECT 1 FROM projects WHERE owner=? AND id=?');
  return {list,update,save,erase,seed,read:project,has:(owner,id)=>!!present.get(owner,id),close:()=>db.close()};
}

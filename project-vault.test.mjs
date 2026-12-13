import test from 'node:test';
import assert from 'node:assert/strict';
import {profiles} from './local-profiles.mjs';
import {readAccounts} from './server/accounts.mjs';
import {localVault,orderedVault,unlock,serverVault} from './project-vault.mjs';
import {ACTIVE_SITE_KEY,DIRECTORY_KEY,loadDirectory,referenceSites} from './site-directory.mjs';

const users=['test1','tes2','test3','test4','test5'];
test('browser and local server have exactly the same five accounts and no per-user catalogue settings',()=>{
  const accounts=readAccounts(new URL('./server/demo-accounts.json',import.meta.url));
  assert.deepEqual(Object.keys(profiles).sort(),[...users].sort());
  assert.deepEqual([...accounts.keys()].sort(),[...users].sort());
  for(const profile of Object.values(profiles))assert.deepEqual(Object.keys(profile).sort(),['salt','verifier']);
});

test('the same reference key is independent for each owner across save, logout and reload',async()=>{
  const records=new Map();
  const storage={getItem:key=>records.get(key)??null,setItem:(key,value)=>records.set(key,value)};
  const vault=async session=>orderedVault(await localVault(session,storage));
  const sessions=[];
  const sample=referenceSites[0];
  const initial=loadDirectory(null);
  for(const name of users){
    const session=await unlock(name,name);
    sessions.push(session);
    const account=await vault(session),key=account.siteKey(sample);
    assert.deepEqual(loadDirectory(account.storage),initial);
    assert.equal(await account.read(key),null);
    account.storage.setItem(DIRECTORY_KEY,JSON.stringify([...initial,{...sample,label:name}]));
    account.storage.setItem(ACTIVE_SITE_KEY,sample.id);
    const edits=[1,2,3].map(version=>account.write(key,{name,version}));
    await account.flush();
    await Promise.all(edits);
    assert.ok(!storage.getItem(key).includes('"version"'));
  }
  const first=await vault(sessions[0]);
  for(const session of sessions){
    const account=await vault(session);
    const key=account.siteKey(sample);
    assert.equal(loadDirectory(account.storage).at(-1).label,session.user);
    assert.equal(account.storage.getItem(ACTIVE_SITE_KEY),sample.id);
    assert.deepEqual(await account.read(key),{name:session.user,version:3});
    if(session.user!==first.user)await assert.rejects(first.read(key),/другой учётной записи/);
  }
  await assert.rejects(vault({...sessions[0],user:'removed-user'}),/логин и пароль/);
  await assert.rejects(vault({...sessions[0],expires:0}),/Сеанс завершён/);
});

test('opening the second reference on a server preserves sites added by another tab',async()=>{
  let directory=null;
  const request=async(path,method,body,user)=>{
    assert.equal(path,'projects');
    assert.equal(user,'north');
    if(method==='GET')return {directory,active:null};
    assert.equal(method,'PUT');
    const payload=JSON.parse(body);
    assert.deepEqual(payload.previous,directory);
    directory=payload.directory;
  };
  const a=orderedVault(await serverVault('north',request)),b=orderedVault(await serverVault('north',request));
  const initial=loadDirectory(a.storage);
  await a.updateDirectory([...initial,referenceSites[0]]);
  await b.refreshDirectory();
  await b.updateDirectory([...loadDirectory(b.storage),referenceSites[1]]);
  assert.deepEqual(directory,[...initial,...referenceSites]);
  assert.deepEqual(loadDirectory(b.storage),directory);
});

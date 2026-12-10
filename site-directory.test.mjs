import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDirectory,newSite,withoutSite,siteSaveKey,DIRECTORY_KEY} from './site-directory.mjs';

test('legacy saves keep both original storage keys and custom sites keep stable independent IDs',()=>{
  const storage=new Map(),api={getItem:k=>storage.get(k)??null};
  const original=loadDirectory(api);
  assert.deepEqual(original.map(siteSaveKey),['fraktsiya.world.urals-dual-avt-5mt-v1','fraktsiya.world.empty-layout-v1']);
  const a=newSite('  Моя площадка  '),b=newSite('Моя площадка','demo');
  assert.equal(a.label,'Моя площадка');
  assert.notEqual(a.id,b.id);assert.notEqual(siteSaveKey(a),siteSaveKey(b));
  storage.set(DIRECTORY_KEY,JSON.stringify([b,a]));
  assert.deepEqual(loadDirectory(api),[b,a]);
  assert.deepEqual(withoutSite([a,b],a.id),[b]);
  const fresh=withoutSite([a],a.id);
  assert.equal(fresh.length,1);assert.equal(fresh[0].template,'empty');assert.notEqual(fresh[0].id,a.id);
});

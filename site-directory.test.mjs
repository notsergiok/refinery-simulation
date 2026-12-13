import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDirectory,newSite,withoutSite,siteSaveKey,DIRECTORY_KEY,referenceSites,referenceFor,withReference,validSite} from './site-directory.mjs';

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

test('both publicly available references are editable without overwriting an existing directory',()=>{
  const legacy=[newSite('Мой НПЗ')];
  let sites=legacy;
  assert.deepEqual(referenceSites.map(r=>r.template),['island','grid']);
  for(const ref of referenceSites){
    assert.equal(referenceFor(ref.template),ref);
    assert.ok(validSite(ref));
    const rows=withReference(sites,ref.id);
    assert.equal(withReference(rows,ref.id),rows);
    assert.equal(rows.length,sites.length+1);
    assert.notEqual(rows.at(-1),ref);
    assert.equal(siteSaveKey(rows.at(-1)),siteSaveKey(ref));
    const copy=newSite(ref.label,ref.template);
    assert.ok(validSite(copy));
    assert.notEqual(siteSaveKey(copy),siteSaveKey(ref));
    sites=[...rows,copy];
  }
  const saved=JSON.stringify(sites);
  assert.deepEqual(loadDirectory({getItem:()=>saved}),sites);
  assert.equal(legacy.length,1);
  assert.equal(new Set(sites.map(siteSaveKey)).size,5);
  const ref=referenceSites[0];
  const without=withoutSite(sites,ref.id);
  assert.equal(without.length,4);
  assert.ok(without.some(s=>s.template===ref.template));
  assert.deepEqual(withReference(without,ref.id).at(-1),ref);
  assert.throws(()=>withReference(sites,'unknown'));
  assert.throws(()=>newSite('Test','unknown'));
  assert.equal(validSite({...ref,template:'grid'}),false);
});

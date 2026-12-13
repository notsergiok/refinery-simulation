import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {createEmptyWorld} from './engine.mjs';
import {SAVE_VERSION} from './saved-world.mjs';
import {openProjects} from './server/projects.mjs';
import {referenceSites,newSite,validSite,isArchivedReference,latestReference,withUpgrade,withoutSite,siteSaveKey} from './site-directory.mjs';
import {copyReferenceSettings} from './reference-upgrade.mjs';

test('v1 templates and manually named copies upgrade once to separate keys and keep their originals',()=>{
  const other=newSite('Другой проект');
  for(const current of referenceSites){
    const {template,label}=current;
    const legacy='site-reference-'+template;
    for(const id of [legacy,'site-copy']){
      const source={id,scenario:id,template,label:id===legacy?label:'Свой НПЗ'};
      const prior=[other,source],rows=withUpgrade(prior,source);
      assert.equal(prior.length,2);
      assert.deepEqual(rows.slice(0,2),prior);
      const next=rows[2];
      assert.equal(next.label,source.label);
      assert.equal(isArchivedReference(source),true);
      assert.equal(isArchivedReference(next),false);
      assert.equal(next.referenceVersion,2);
      assert.equal(next.id===current.id,id===legacy);
      assert.ok(rows.every(validSite));
      assert.notEqual(siteSaveKey(next),siteSaveKey(source));
      assert.deepEqual(latestReference(source),next);
      assert.equal(withUpgrade(rows,source),rows);
      const remaining=withoutSite([source,next],next.id);
      assert.ok(remaining.includes(source));
      assert.ok(!isArchivedReference(remaining[0]));
    }
    assert.ok(!isArchivedReference(newSite('Свежий проект',template)));
  }
});

test('the server retains both versions per owner and does not expose archives across accounts',()=>{
  const db=openProjects(':memory:');
  try{
    const id='site-custom';
    const source={id,scenario:id,label:'Проект',template:'grid'};
    const payload=(scenario,version)=>JSON.stringify({scenario,version:SAVE_VERSION,
      world:{...createEmptyWorld(),reference:{mode:'grid',version},cash:version*1250}});
    const original=payload(id,1);
    assert.equal(db.update('user',[source],null),200);
    assert.equal(db.save('user',id,original),200);
    const rows=withUpgrade([source],source),next=rows[1];
    assert.equal(db.update('user',rows,[source]),200);
    const updated=payload(next.id,2);
    assert.equal(db.save('user',next.id,updated),200);
    assert.deepEqual(db.list('user'),{directory:rows,active:next.id});
    assert.equal(db.read('user',next.id),updated);
    assert.equal(db.read('user',id),original);
    assert.equal(db.read('other',id),'null');
    assert.equal(db.update('user',[next],rows),200);
    assert.equal(db.read('user',next.id),updated);
    assert.equal(db.read('user',id),'null');
  }finally{db.close();}
});

test('settings move by compatible streams and unique units, without reusing v1 actuator positions',()=>{
  const old={reference:{mode:'grid',version:1},prices:{'buy:crude':31415},investment:{term:17},
    groups:[{id:'before',type:'train:atm0'},{id:'other',type:'train:dup'},{id:'twin',type:'train:dup'}],
    programSettings:{objective:'throughput',loads:{before:{max:.9},other:{max:.3}},
      purchases:{[M.crude]:{maxT:27e6}},sales:{[M.gasoline]:{minT:1e6},[M.diesel]:{minT:1e6}}},
    programLimits:{before:{target:.12}},programUndo:{}};
  const snapshot=structuredClone(old);
  const groups=[{id:'after',type:'train:atm0'},{id:'ambiguous',type:'train:dup'}];
  const world={reference:{mode:'grid',version:2},groups,nodes:[
    ...groups.map(g=>({type:g.type,key:'unit',groupId:g.id,recipe:{inputs:[[M.crude,1]]},nominalRate:.15,setting:1})),
    {process:'source',outputs:[M.crude]},{process:'sale',inputs:[M.gasoline]}]};
  copyReferenceSettings(world,old);
  assert.deepEqual(old,snapshot);
  assert.deepEqual(world.prices,old.prices);
  assert.equal(world.investment.term,17);
  assert.equal(world.programSettings.objective,'throughput');
  assert.deepEqual(world.programSettings.loads,{after:{max:.9}});
  assert.deepEqual(world.programSettings.purchases,old.programSettings.purchases);
  assert.deepEqual(world.programSettings.sales,{[M.gasoline]:{minT:1e6}});
  assert.equal(world.programLimits,undefined);
  assert.equal(world.programUndo,undefined);
  assert.equal(world.nodes[0].setting,1);
  const wrongMode={reference:{mode:'island',version:2}};
  copyReferenceSettings(wrongMode,old);
  assert.equal(wrongMode.prices,undefined);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {buildGroup,createEmptyWorld,validReceiptMapping} from '../engine.mjs';
import {M} from '../scenario-data.mjs';
import {planHookup,applyHookup} from '../hookup-plan.mjs';
import {optimizeNetwork} from '../production-network.mjs';
import {connectAlkylation} from './c4-recovery.mjs';

for(const ether of [false,true]){
  test('C4 recovery closes on site LPG and '+(ether?'ether raffinate':'direct FCC olefins'),()=>{
    const w=Object.assign(createEmptyWorld(),{engineeringMode:true});
    const types=['avt','gasoline','card:4.01','card:3.05'];
    if(ether)types.push('card:3.06');
    const mapping={units:types.map((type,i)=>({type,groupId:buildGroup(w,type,i*3000,0).id}))};
    const services=[M.crude,M.water,M.hydrogen,M.air,M.steam,M.deminWater];
    applyHookup(w,planHookup(w,null,{allowedImports:services}));
    connectAlkylation(w,mapping,[]);
    const before=[w.groups.length,w.edges.length];
    connectAlkylation(w,mapping,[]);
    assert.deepEqual([w.groups.length,w.edges.length],before);
    const byId=id=>w.nodes.find(n=>n.id===id);
    const stabilizer=w.edges.find(e=>e.receivedAs?.[M.naphtha]===M.unstableNaphtha);
    const from=byId(stabilizer.from),to=byId(stabilizer.to);
    assert.equal(from.type,'avt');
    assert(validReceiptMapping(stabilizer,from,to));
    assert(!validReceiptMapping(stabilizer,from,{...to,stabilizerFeed:false}));
    const plan=optimizeNetwork(w,{sales:{alkylate:{minT:10}}});
    assert.equal(plan.status,'optimal',plan.reason);
    assert(Math.abs(plan.residualT)<1e-5);
    for(const purchase of plan.purchases)
      assert([...services,M.methanol,M.acidMakeup].includes(purchase.material));
    const type=ether?'card:3.05:raffinate':'card:3.05';
    const intake=m=>plan.edges.filter(e=>byId(e.to).type===type&&byId(e.from).type!==type&&e.material===m)
      .reduce((q,e)=>q+e.tonnes,0);
    const iso=intake(M.iButane),olefins=intake(ether?M.c4Raffinate:M.c4OlefinCut);
    assert(iso>0&&olefins>0);
    assert(Math.abs(iso*56/58-olefins*(ether?36/86:.5))<1e-5);
    assert.equal(intake(ether?M.c4OlefinCut:M.c4Raffinate),0);
  });
}

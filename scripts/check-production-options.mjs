// Slower whole-site check. Add each catalogue variant to an independent copy
// of the warm demo and replay every proposed on-site supply alternative.
import assert from 'node:assert/strict';
import {buildGroup,createWorld} from '../engine.mjs';
import {planHookup,productionAlternatives,applyHookup} from '../hookup-plan.mjs';
import {PROCESS_TYPES} from '../process-catalog.mjs';

const initial=createWorld();
initial.engineeringMode=true;
const types=Object.keys(PROCESS_TYPES);
let count=0,covered=0;
for(const type of types){
  const world=structuredClone(initial);
  const group=buildGroup(world,type,12000,0);
  const base=planHookup(world,group.id);
  const proposals=productionAlternatives(world,base);
  const producers=proposals.map(p=>p.plan.options.producer.type);
  assert.equal(new Set(producers).size,producers.length,type);
  if(proposals.length)covered++;
  for(const {plan,supply} of proposals){
    const copy=structuredClone(world);
    const result=applyHookup(copy,JSON.parse(JSON.stringify(plan)));
    assert.equal(result.status,'ready',type);
    assert.ok(supply.length>0,type);
    for(const r of supply){
      assert.equal(r.toGroup,group.id,type);
      assert.equal(r.fromGroup,result.addedGroups[0],type);
      assert.ok(r.rateTph>0&&result.addedEdges.includes(r.edgeId),type);
    }
    count++;
  }
  console.log(type,producers.join(' '));
}
console.log('Исполнений',types.length,'· С альтернативами',covered,'· Проверено планов',count);

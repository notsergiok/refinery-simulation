// Cost of the visual particle integrator alone; Canvas rasterization is excluded.
import { performance } from 'node:perf_hooks';
import { sampleCutaway } from '../cutaway-particles.mjs';
import { MATERIALS, M } from '../scenario-data.mjs';

const seedStock = MATERIALS.map((_,i)=>i===M.naphtha?10:i===M.reformate?2:0);
const recipe={inputs:[[M.naphtha,1]],outputs:[[M.reformate,.85],[M.fuelGas,.15]]};
const fleet=Array.from({length:400},(_,i)=>({id:'B-'+i, equipmentType:i%2?'reactor':'column',
  process:'react', capacity:20, stock:seedStock.slice(), travel:0, travelRate:1, rate:1, recipe}));
for(const visible of [1,12,100,400]){
  const batch=fleet.slice(0,visible);
  for(const n of batch){n.travel=0;sampleCutaway(n,0,{time:0});}
  const elapsed=[];
  let checksum=0;
  for(let i=0;i<180;i++){
    const t=i/30, options={time:t}, start=performance.now();
    for(const n of batch){
      n.travel=Math.ceil(t);
      const s=sampleCutaway(n,t%1 || 1,options);
      checksum+=s.x[0];
    }
    if(i>30)elapsed.push(performance.now()-start);
  }
  elapsed.sort((a,b)=>a-b);
  console.log({visible,visualParcels:visible*36,p50Ms:+elapsed[Math.floor(elapsed.length*.5)].toFixed(3),
    p95Ms:+elapsed[Math.floor(elapsed.length*.95)].toFixed(3),checksum:+checksum.toFixed(1)});
}

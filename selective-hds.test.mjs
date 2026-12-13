import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {createEmptyWorld,buildGroup,inventoryQuality,setOperatingMode,step,totals} from './engine.mjs';
import {planHookup,applyHookup} from './hookup-plan.mjs';
import {optimizeNetwork} from './production-network.mjs';
import {calculateGameProcess} from './game-process.mjs';
import {sourceControl,operatingControls,operatingReadout} from './game-inspection.mjs';
import {makeStream,mixStreams} from './model/quality.mjs';
import {mixedAssay,sameAssay,changingAssay} from './game-transport.mjs';
import {assayBasis,addAssay,readAssay} from './game-history-assay.mjs';

const close=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} ≠ ${b}`);
test('LP, physical shipment and inspector use the same selective FCC gasoline HDS recipe',()=>{
  const w=createEmptyWorld();
  w.engineeringMode=true;
  buildGroup(w,'card:2.02',0,0);
  applyHookup(w,planHookup(w));
  const g=w.groups[0],nodes=w.nodes.filter(n=>n.groupId===g.id);
  const inlet=w.nodes.find(n=>n.process==='source'&&n.outputs[0]===M.fccNaphtha);
  const rack=w.nodes.find(n=>n.process==='sale'&&n.inputs.includes(M.sweetFccNaphtha));
  assert.equal(sourceControl([inlet]).match(/name="olefinsVolPct"/g)?.length,1);
  for(const mode of ['low','normal','high']){
    setOperatingMode(w,g.id,mode);
    const run=calculateGameProcess(g.type,null,{},mode),h=run.hydrotreating;
    assert.ok(operatingControls(g,nodes).includes('цель '+h.targetSulfurMgKg+' мг/кг'));
    const plan=optimizeNetwork(w,{objective:'throughput',loads:{[g.id]:{min:.6}}});
    assert.equal(plan.status,'optimal',plan.reason);assert.ok(plan.converged);
    close(plan.residualT,0);
    const charge=plan.purchases.find(s=>s.material===M.fccNaphtha).tonnes;
    const hydrogen=plan.purchases.find(s=>s.material===M.hydrogen).tonnes;
    const product=plan.sales.find(s=>s.material===M.sweetFccNaphtha);
    close(hydrogen/charge,h.hydrogenKgPerT/1000);
    close(product.tonnes/charge,run.outputQuality[M.sweetFccNaphtha].tph);
    close(product.quality.sulfurWtPct*10000,h.productSulfurMgKg);
    close(product.quality.ron,h.productRon);
    close(product.quality.olefinsVolPct,h.productOlefinsVolPct);
    assert.ok(plan.groups[0].load<=h.maxLoadFraction+1e-8);
    step(w,1600);
    close(totals(w).error,0);
    assert.ok(rack.rate>0);
    const q=inventoryQuality(rack,M.sweetFccNaphtha);
    close(q.olefinsVolPct,h.productOlefinsVolPct);
    close(q.ron,h.productRon);
    close(q.sulfurWtPct*10000,h.productSulfurMgKg);
    const text=operatingReadout(w,g,nodes);
    assert.match(text,/Потеря ИОЧ/);assert.match(text,/H₂S в газе/);
  }
});

test('olefins follow the reference volume in process, tank and history without inventing missing analyses',()=>{
  const a=makeStream('fccNaphtha',7,{densityKgM3:700,olefinsVolPct:30});
  const b=makeStream('fccNaphtha',8,{densityKgM3:800,olefinsVolPct:10});
  assert.ok(!sameAssay(a,{...a,olefinsVolPct:25}));
  assert.ok(changingAssay(a,{...a,olefinsVolPct:25}));
  close(mixStreams([a,b]).olefinsVolPct,20);
  close(mixedAssay(a,7,b,8).olefinsVolPct,20);
  const bucket=addAssay(addAssay(null,assayBasis(a),7),assayBasis(b),8);
  close(readAssay(JSON.parse(JSON.stringify(bucket))).olefinsVolPct,20);
  const old=assayBasis({...b,olefinsVolPct:undefined});
  assert.equal(readAssay(addAssay(bucket,old)).olefinsVolPct,undefined);
  assert.equal(readAssay(addAssay(addAssay(null,old),assayBasis(a))).olefinsVolPct,undefined);
});

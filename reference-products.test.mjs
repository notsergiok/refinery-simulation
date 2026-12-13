import test from 'node:test';
import assert from 'node:assert/strict';
import {referenceProducts,componentAssays,mixReferenceGrade,referenceGrade,gradeDeviations} from './reference-products.mjs';
import {screenFuel} from './model/fuel-classes.mjs';
import {assessSpecification} from './model/product-standards.mjs';
import {quoteSale} from './game-market.mjs';
import {M} from './scenario-data.mjs';
import {createEmptyWorld} from './engine.mjs';
import {DAY_SECONDS,beginLedger,recordTransaction,periodReport} from './game-ledger.mjs';
import {fuelClassBreakdown} from './game-fuel-classes.mjs';
import {meterSale,sampledSales} from './game-transport-sample.mjs';

const stock={isomerate:3500,reformate:3900,alkylate:600,sweetFccNaphtha:700,mtbe:180,
  aromaticRaffinate:600,sweetDiesel:5500,diesel:2200,hydroDiesel:1800,deSulfurResidue:115,sweetGasOil:103};
const products=referenceProducts(stock);
const amount=p=>Object.values(p.inputs).reduce((a,b)=>a+b,0);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b);
const profiles={ai92:'ai-92',ai95:'ai-95',ai98:'ai-98',summer:'diesel-C',winter:'diesel-class-2',
  arctic:'diesel-class-4',vlsfo:'imo-global',ulsfo:'imo-eca'};

test('all ten grades draw only their own component resources, conserving mass, sulfur and reference volume',()=>{
  const left={...stock};
  let marine=0;
  assert.deepEqual(products.map(p=>p.id),['ai80','ai92','ai95','ai98','ai100','summer','winter','arctic','vlsfo','ulsfo']);
  for(const p of products){
    const target=referenceGrade(p.id),q=p.quality,t=amount(p);
    assert.ok(t>0&&Object.keys(p.inputs).length>=2);
    let sulfur=0,volume=0;
    for(const [name,used] of Object.entries(p.inputs)){
      left[name]-=used;
      assert.ok(left[name]>=-1e-9&&used>0);
      sulfur+=componentAssays[name].sulfurWtPct*used;
      volume+=used/componentAssays[name].densityKgM3;
    }
    close(sulfur,q.sulfurWtPct*t);
    close(t/volume,q.densityKgM3);
    assert.equal(q.productGrade,p.id);
    assert.deepEqual(gradeDeviations(target,q),[]);
    assert.deepEqual(mixReferenceGrade(p.id,p.inputs,componentAssays),q);
    const offer=quoteSale(p.material,q);
    assert.ok(offer.eligible);assert.equal(offer.channel,p.label);
    if(profiles[p.id])assert.equal(assessSpecification(profiles[p.id],q).status,'screened');
    if(target.product){
      assert.equal(screenFuel(target.product,q,{season:target.season}).classes.K5.status,'pass');
      if(target.ron)assert.ok(q.ron>=target.ron&&q.ron<target.ron+1);
    }else marine+=t;
  }
  for(const key in left)if(key!=='deSulfurResidue')close(left[key],0);
  assert.ok(marine<=180);
  close(marine,180);
  assert.ok(products.find(p=>p.id==='ai100').inputs.mtbe>0);
});

test('supply loss changes the feasible slate, rather than inventing MTBE or low-temperature properties',()=>{
  const reduced=referenceProducts({...stock,mtbe:0,diesel:0});
  assert.ok(!reduced.some(p=>['ai100','arctic','winter'].includes(p.id)));
  assert.ok(reduced.some(p=>p.id==='summer')&&reduced.some(p=>p.id==='ai95'));
  const arctic=products.find(p=>p.id==='arctic');
  const altered={...componentAssays,diesel:{...componentAssays.diesel,cfppC:-30}};
  const q=mixReferenceGrade('arctic',arctic.inputs,altered);
  assert.ok(q.cfppC>-44);
  assert.equal(quoteSale('finishedDiesel',q).marketId,'industrialDistillate');
  const invalid={...products[0].quality,mon:null};
  assert.equal(quoteSale('gasoline',invalid).marketId,'industrialGasoline');
  assert.equal(quoteSale('gasoline',{...products[4].quality,benzeneVolPct:2}).eligible,false);
  assert.equal(quoteSale('bunkerFuel',{...products.at(-1).quality,flashClosedC:49}).eligible,false);
  assert.throws(()=>referenceProducts({...stock,mtbe:-1}));
  assert.throws(()=>mixReferenceGrade('winter',{isomerate:1}));
  assert.throws(()=>mixReferenceGrade('vlsfo',{}));
});

test('named receipts on a common terminal retain their grading, chemistry and season through campaign and ledger rollup',()=>{
  const w=createEmptyWorld(),node={id:'meter',label:'Один терминал'};
  const terminal={};
  const result=products.filter(p=>p.material==='gasoline'||p.material==='finishedDiesel');
  for(const p of result){
    for(const tonnes of [3,7]){
      const q={...p.quality,material:p.material};
      meterSale(terminal,M[p.material],tonnes,q,quoteSale(p.material,q));
    }
  }
  for(let day=0;day<2;day++){
    for(const m of [M.gasoline,M.finishedDiesel]){
      const parts=sampledSales(terminal,m);
      assert.equal(parts.length,m===M.gasoline?5:3);
      for(const {batch,offer,fuelClasses} of parts){
        assert.ok(batch.productGrade);
        recordTransaction(w,'sold',m,10,10*offer.pricePerTonne,node,offer,batch,fuelClasses);
      }
    }
    w.time+=DAY_SECONDS;beginLedger(w);
  }
  const r=periodReport(JSON.parse(JSON.stringify(w)),'year',0);
  assert.equal(r.sales.length,8);
  for(const lot of r.sales){
    const p=result.find(p=>p.id===lot.quality.productGrade);
    assert.equal(lot.tonnes,20);
    assert.equal(lot.channel,p.label);
    for(const k in p.quality)if(k!=='productGrade')close(lot.quality[k],p.quality[k]);
  }
  const {gasoline,diesel}=fuelClassBreakdown(r.sales);
  assert.equal(gasoline.indicative.K5,100);
  assert.equal(diesel.indicative.K5,60);
  assert.equal(gasoline.partialT+diesel.partialT,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {aviationAssay,referenceProducts,componentAssays,mixReferenceGrade,referenceGrade,gradeDeviations} from './reference-products.mjs';
import {screenFuel} from './model/fuel-classes.mjs';
import {assessSpecification} from './model/product-standards.mjs';
import {quoteSale} from './game-market.mjs';
import {M,MATERIALS} from './scenario-data.mjs';
import {qualityReadout} from './game-inspection.mjs';
import {createEmptyWorld} from './engine.mjs';
import {DAY_SECONDS,beginLedger,recordTransaction,periodReport} from './game-ledger.mjs';
import {fuelClassBreakdown} from './game-fuel-classes.mjs';
import {meterSale,sampledSales} from './game-transport-sample.mjs';

const stock={isomerate:3500,reformate:3900,alkylate:600,sweetFccNaphtha:700,mtbe:180,
  aromaticRaffinate:600,sweetDiesel:5500,diesel:2200,hydroDiesel:1800,deSulfurResidue:115,sweetGasOil:103};
const products=referenceProducts(stock);
const amount=p=>Object.values(p.inputs).reduce((a,b)=>a+b,0);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b);
const profiles={ai92:'ai-92',ai95:'ai-95',ai100:'ai-100',summer:'diesel-C',winter:'diesel-class-2',
  arctic:'diesel-class-4',vlsfo:'imo-global',ulsfo:'imo-eca'};

test('all eight blend grades draw only their own component resources, conserving mass, sulfur and reference volume',()=>{
  const left={...stock};
  let marine=0;
  assert.deepEqual(products.map(p=>p.id),['ai92','ai95','ai100','summer','winter','arctic','vlsfo','ulsfo']);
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
  assert.equal(quoteSale('gasoline',{...products.find(p=>p.id==='ai100').quality,benzeneVolPct:2}).eligible,false);
  assert.equal(quoteSale('bunkerFuel',{...products.at(-1).quality,flashClosedC:49}).eligible,false);
  assert.throws(()=>referenceProducts({...stock,mtbe:-1}));
  assert.throws(()=>mixReferenceGrade('winter',{isomerate:1}));
  assert.throws(()=>mixReferenceGrade('vlsfo',{}));
});

const jetFeeds={
  ts1:{densityKgM3:793,sulfurWtPct:.0016,tbpFractions:[0,.30,.70,0,0,0]},
  jetA1:{densityKgM3:805,sulfurWtPct:.0027,tbpFractions:[0,0,.81,.19,0,0]}
};
const jets=Object.entries(jetFeeds).map(([id,feed])=>({id,material:id,label:referenceGrade(id).label,
  quality:aviationAssay(id,feed)}));

test('ТС-1 и Jet A-1 проходят контроль по разным погонам и отдельным требованиям к качеству',()=>{
  for(const {id,quality:q,label} of jets){
    const grade=referenceGrade(id),sale=quoteSale(M[id],q);
    assert.equal(q.sulfurWtPct,jetFeeds[id].sulfurWtPct);
    assert.equal(q.densityKgM3,jetFeeds[id].densityKgM3);
    assert.equal(q.productGrade,id);
    assert.deepEqual(gradeDeviations(grade,q),[]);
    assert.equal(assessSpecification(grade.standard,q).status,'screened');
    assert.equal(sale.marketId,'aviation');
    assert.equal(sale.channel,label);
    assert.equal(sale.grade,'aviation');
    assert.equal(sale.pricePerTonne,sale.basePricePerTonne);
    assert.equal(quoteSale(id,null).marketId,'industrialKerosene');
    assert.throws(()=>mixReferenceGrade(id,{sweetKerosene:1}));
  }
  const [ts,jet]=jets.map(j=>j.quality);
  close(ts.t10VolC,160);
  close(ts.t50VolC,180+50*2/7);
  close(ts.t90VolC,180+50*6/7);
  close(jet.t10VolC,180+60*10/81);
  assert.equal(jet.finalBoilingC,290);
  assert.throws(()=>aviationAssay('ai92',jetFeeds.ts1));
  assert.equal(quoteSale('ts1',jet).eligible,false);
});

test('Качество авиакеросина остаётся доступным в запасах без отгрузочного терминала',()=>{
  const w=createEmptyWorld();
  for(const {id,quality} of jets){
    const m=M[id],stock=Array(MATERIALS.length).fill(0);
    stock[m]=10;
    const n={id,inputs:[m],outputs:[m],stock,quality:{[m]:quality}};
    w.nodes.push(n);
    assert.match(qualityReadout(n),id==='ts1'?/Начало кристаллизации/:/Температура замерзания/);
  }
  const r=periodReport(w,'day');
  assert.equal(r.sales.length,0);
  for(const {id} of jets){
    const row=r.materials.find(s=>s.material===M[id]);
    assert.equal(row.quality.productGrade,id);
    assert.deepEqual(gradeDeviations(referenceGrade(id),row.quality),[]);
  }
});

test('При изменении фракций, неполном анализе или выходе за пределы марки керосин продаётся промышленным потребителям',()=>{
  for(const [id,change] of [['ts1',{tbpFractions:jetFeeds.jetA1.tbpFractions}],
    ['ts1',{sulfurWtPct:null}],['ts1',{sulfurWtPct:.21}],['ts1',{t90VolC:185}],['ts1',{crystallizationC:-59}],
    ['jetA1',{tbpFractions:jetFeeds.ts1.tbpFractions}],['jetA1',{freezingPointC:-46}],['jetA1',{flashClosedC:37}],['jetA1',{tbpFractions:null}],
    ['jetA1',{mercaptanSulfurMgKg:30}],['jetA1',{densityKgM3:841}]]){
    const q=aviationAssay(id,{...jetFeeds[id],...change}),sale=quoteSale(id,q);
    assert.equal(sale.eligible,false,JSON.stringify(q));
    assert.equal(sale.marketId,'industrialKerosene');
    assert.equal(sale.grade,'off-spec');
    close(sale.pricePerTonne,sale.basePricePerTonne*.8);
    assert.doesNotMatch(sale.reason,/[a-z]{3}/);
  }
  assert.equal(quoteSale('jetA1',aviationAssay('jetA1',{...jetFeeds.jetA1,freezingPointC:-47})).eligible,true);
});

test('named receipts on a common terminal retain their grading, chemistry and season through campaign and ledger rollup',()=>{
  const w=createEmptyWorld(),node={id:'meter',label:'Один терминал'};
  const terminal={};
  const result=products.filter(p=>p.material==='gasoline'||p.material==='finishedDiesel').concat(jets);
  for(const p of result){
    for(const tonnes of [3,7]){
      const q={...p.quality,material:p.material};
      meterSale(terminal,M[p.material],tonnes,q,quoteSale(p.material,q));
    }
  }
  for(let day=0;day<2;day++){
    for(const m of [M.gasoline,M.finishedDiesel,M.ts1,M.jetA1]){
      const parts=sampledSales(terminal,m);
      assert.equal(parts.length,result.filter(p=>M[p.material]===m).length);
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
  assert.equal(gasoline.indicative.K5,60);
  assert.equal(diesel.indicative.K5,60);
  assert.equal(gasoline.partialT+diesel.partialT,0);
});

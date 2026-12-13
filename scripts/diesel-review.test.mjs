import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from '../scenario-data.mjs';
import {recordFuelSale} from '../game-fuel-classes.mjs';
import {dieselReview} from './diesel-review.mjs';

const group={type:'diesel',label:'ДТ',id:'h'};
const world={nodes:[{id:'oil',assayName:'Смесь'}],groups:[group]};
const flow=(direction,material,tonnes,ppm,density=840,cetane=47)=>({
  direction,material,tonnes,nodeId:material===M.crude?'oil':null,groupId:group.id,
  quality:{sulfurMgKg:ppm,densityKgM3:density,cetane}
});

test('one report separates measured HDS and dewaxing outlets, sums H₂ once and excludes pipe transfers',()=>{
  const report={streams:[
    flow('received',M.crude,400,6000),flow('incoming',M.crude,400,3500),
    flow('incoming',M.distillate,101,3600),flow('consumed',M.distillate,100,4100),
    flow('consumed',M.hydrogen,.5,0),flow('produced',M.sweetDiesel,99,7.8,831,52),
    flow('consumed',M.hydrogen,.1,0),flow('consumed',M.sweetDiesel,98,7.8,831,52),
    flow('produced',M.diesel,96,7.9,831,52)],sales:[]};
  const {crudePpm,crudeSource,units:[r]}=dieselReview(world,report);
  assert.equal(crudePpm,6000);assert.equal(crudeSource,'Смесь');
  assert.equal(r.feedT,100);assert.equal(r.feedPpm,4100);
  assert(Math.abs(r.hdsPpm-7.8)<1e-8);assert.equal(r.h2KgT,6);
  assert.equal(r.productT,96);assert(Math.abs(r.productPpm-7.9)<1e-8);
  assert.equal(r.targetPpm,8);
});

test('joint HDS uses actual liquid feed, preserves missing samples and treats zero operation explicitly',()=>{
  const w={...world,groups:[{...group,type:'card:2.05',operatingMode:'low'},{...group,id:'spare'}]};
  const {units:[r,idle],crudePpm}=dieselReview(w,{streams:[
    flow('consumed',M.distillate,90,6000),flow('consumed',M.kerosene,10,1000),
    flow('consumed',M.hydrogen,.4,0),flow('produced',M.sweetDiesel,90,48,840,49)
  ],sales:[]});
  assert.equal(crudePpm,null);
  assert.equal(r.feedPpm,5500);assert.equal(r.h2KgT,4);assert.equal(r.targetPpm,50);
  assert.match(r.diagnosis,/режим компонента/);assert.match(r.diagnosis,/Цетановое/);
  assert.equal(idle.productPpm,null);assert.equal(idle.h2KgT,null);assert.equal(idle.productT,0);
});

test('a dense sulfurous feed can exceed the contact limit, diagnosis does not cap modeled sulfur',()=>{
  const {units:[r]}=dieselReview(world,{streams:[
    flow('consumed',M.distillate,90,26000,980,44),flow('produced',M.sweetDiesel,85,50,972,50),
    flow('produced',M.diesel,81,51,972,50)
  ],sales:[]});
  assert.equal(r.productPpm,51);
  assert.match(r.diagnosis,/минимальной подаче/);assert.match(r.diagnosis,/паспорт нефти/);
});

test('annual fuel averages cannot hide a sulfur excursion and component receipts stay separate',()=>{
  const lot=flow('sold',M.diesel,100,8,832,53);
  recordFuelSale(lot,M.diesel,{sulfurWtPct:.0005,densityKgM3:832,cetane:53},80);
  recordFuelSale(lot,M.diesel,{sulfurWtPct:.002,densityKgM3:832,cetane:53},20);
  const {sales}=dieselReview(world,{streams:[],sales:[lot,
    flow('sold',M.sweetDiesel,7,null),flow('sold',M.sweetDiesel,9,20),flow('sold',M.sweetDiesel,18,4),
    flow('sold',M.gasoline,155,55)]});
  assert.equal(sales.length,2);
  const fuel=sales.find(r=>r.material===M.diesel),component=sales.find(r=>r.material===M.sweetDiesel);
  assert.equal(fuel.over10T,20);assert.equal(fuel.sulfurPpm,8);
  assert.equal(component.over10T,9);assert.equal(component.sulfurPpm,null);assert.equal(component.unknownT,7);
});

test('component screening keeps monthly lots separate and excludes missing analyses and raw cuts',()=>{
  const sale=(material,t,ppm,density=837)=>flow('sold',material,t,ppm,density,52);
  const report={streams:[],sales:[sale(M.sweetDiesel,20,6),sale(M.sweetDiesel,20,12),
    sale(M.sweetDiesel,40,null),sale(M.sweetDiesel,10,7,815),sale(M.distillate,30,7)]};
  const d=dieselReview(world,report);
  assert.equal(d.sales.find(x=>x.material===M.sweetDiesel).screenedT,20);
  assert.equal(d.sales.find(x=>x.material===M.distillate).screenedT,null);
});

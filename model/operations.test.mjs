import test from 'node:test';
import assert from 'node:assert/strict';
import {processes,sizeEquipment as catalogueSize} from './catalog.mjs';
import {sizeEquipment,createOperations,advanceOperations,setUnitOnline,setEquipmentOnline,scheduleMaintenance,
  scheduleTurnaround,setOperatingMode,operationsReport,operationExample} from './operations.mjs';

const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
const p=processes['card:1.04'],feed=p.primary,product=Object.keys(p.outputs)[0];
const maintenance={runHours:1e6,plannedHours:3,restartHours:2,shutdownHours:1};
function config(unit={},extras={}){
  return {stepHours:.25,tanks:Object.fromEntries([...Object.keys(p.inputs),...Object.keys(p.outputs)].map(material=>
    [material,{material,capacityT:100000,stockT:material===feed?30000:0}])),
    units:[{id:'unit',process:p.id,initialPhase:'running',maintenance,...unit}],...extras};
}
const unit=s=>s.units[0];
function closed(s){
  const r=operationsReport(s);
  near(r.balance.massResidualT,0,1e-7);near(r.balance.sulfurResidualT,0);
  for(const t of Object.values(s.tanks))assert.ok(t.stockT>=-1e-9&&t.stockT<=t.capacityT+1e-8);
  return r;
}

test('discrete sizes use the common catalogue, plus a whole duty/standby pump bank when specified',()=>{
  const sizes=sizeEquipment(p.id,p.nominalTph,{auxiliaries:[{id:'pump',unitCapacityTph:50,standbyPerTrain:1}]});
  const pump=sizes.banks.find(b=>b.group==='pump');
  assert.equal(pump.required,3);assert.equal(pump.installed,4);
  const design=catalogueSize(p.id,800);
  const big=sizeEquipment(p,800);
  assert.equal(big.trainCount,design.trainCount);assert.equal(big.installedTph,design.installedTph);
  assert.equal(sizeEquipment('card:1.01',60).sizingMethod,'standardDesalter');
  assert.equal(sizeEquipment('card:4.05',500).sizingMethod,'nameplateCopies');
});

test('one campaign accumulates real stock, starts and ramps, then stops at turndown with no mass loss',()=>{
  const c=config({initialPhase:'stopped',campaignHours:2,rampHours:2});
  c.tanks[feed].stockT=0;c.deliveries=[{tank:feed,tph:p.nominalTph*.25,endHour:8}];
  const s=createOperations(c);
  advanceOperations(s,7.75);assert.equal(unit(s).starts,0);assert.equal(unit(s).processedT,0);
  advanceOperations(s,.25);assert.equal(unit(s).phase,'startup');
  advanceOperations(s,1.75);assert.equal(unit(s).processedT,0);
  advanceOperations(s,.25);assert.equal(unit(s).phase,'ramp');assert.ok(unit(s).actualTph<p.nominalTph);
  assert.ok(unit(s).actualTph>=p.nominalTph*p.modes.normal.minLoad);
  advanceOperations(s,12);assert.equal(unit(s).phase,'stopped');assert.equal(unit(s).starts,1);
  assert.ok(unit(s).processedT>0);assert.ok(s.tanks[feed].stockT<p.nominalTph*.25);
  closed(s);
});

test('operator shutdown, planned turnaround and restart consume time and preserve isolated stock',()=>{
  const s=createOperations(config());
  advanceOperations(s,1);setUnitOnline(s,'unit',false);advanceOperations(s,2);
  assert.equal(unit(s).phase,'stopped');const mass=unit(s).processedT;
  scheduleTurnaround(s,'unit');advanceOperations(s,2);assert.equal(unit(s).phase,'repair');
  advanceOperations(s,1.25);assert.equal(unit(s).turnarounds,1);near(unit(s).processedT,mass);
  setUnitOnline(s,'unit',true);advanceOperations(s,2);near(unit(s).processedT,mass);
  advanceOperations(s,1);assert.ok(unit(s).processedT>mass);closed(s);
});

test('duty pumps accumulate their own hours; standby preserves operation through a complete repair',()=>{
  const aux={id:'pumps',type:'pump',unitCapacityTph:80,standbyPerTrain:1,maintenance};
  const s=createOperations(config({sizing:{auxiliaries:[aux]}}));
  advanceOperations(s,1);
  let pumps=unit(s).equipment.filter(m=>m.group==='pumps');
  assert.deepEqual(pumps.map(m=>m.totalRunHours),[1,1,0]);
  scheduleMaintenance(s,'unit',pumps[0].id);advanceOperations(s,2);
  pumps=unit(s).equipment.filter(m=>m.group==='pumps');
  assert.equal(pumps[0].status,'repair');near(unit(s).actualTph,130);near(pumps[2].totalRunHours,2);
  advanceOperations(s,4);assert.equal(unit(s).equipment.find(m=>m.id===pumps[0].id).repairs,1);
  closed(s);
});

test('parallel train capacity requires a complete serial path; an independent train can run alone above its turndown',()=>{
  const s=createOperations(config({capacityTph:310})),u=unit(s);
  assert.equal(u.trainCount,2);
  const a=u.equipment.find(m=>m.train===0),b=u.equipment.find(m=>m.train===1&&m.group!==a.group);
  setEquipmentOnline(s,'unit',a.id,false);advanceOperations(s,.25);
  assert.ok(unit(s).actualTph>0&&unit(s).actualTph<310);
  assert.ok(unit(s).lastDuty.every(id=>id.startsWith('2/')));
  setEquipmentOnline(s,'unit',b.id,false);advanceOperations(s,.25);
  near(unit(s).availableTph,0);near(unit(s).actualTph,0);assert.equal(unit(s).reason,'equipment');closed(s);
});

test('continuous coking requires both alternating drums, counted as one duty position',()=>{
  const coker=processes['card:4.07'];
  const tanks=Object.fromEntries([...new Set([...Object.keys(coker.inputs),...Object.keys(coker.outputs)])].map(material=>
    [material,{material,capacityT:30000,stockT:own(coker.inputs,material)?10000:0}]));
  function own(o,k){return Object.hasOwn(o,k);}
  const s=createOperations({tanks,units:[{id:'coke',process:coker.id,initialPhase:'running',drumCycleHours:1}]});
  advanceOperations(s,1);const drums=unit(s).equipment.filter(m=>m.group==='cokeDrums');
  assert.equal(drums.length,2);near(drums[0].totalRunHours,1);near(drums[1].totalRunHours,0);
  advanceOperations(s,1);near(unit(s).equipment.find(m=>m.id===drums[1].id).totalRunHours,1);
  setEquipmentOnline(s,'coke',drums[0].id,false);advanceOperations(s,.25);
  assert.equal(unit(s).reason,'equipment');near(unit(s).actualTph,0);closed(s);
});

test('utility equipment can take the entire train offline; reserves and finite product storage constrain throughput',()=>{
  const c=config({}, {services:[{id:'grid',resource:'electricityMW',unitCapacityMW:10,count:1,maintenance}]});
  c.tanks[product].capacityT=1;
  const s=createOperations(c);advanceOperations(s,.25);assert.equal(unit(s).reason,'storage');near(unit(s).processedT,0);
  const grid=createOperations(config({}, {services:c.services}));
  setEquipmentOnline(grid,'grid','1',false);advanceOperations(grid,.25);
  assert.equal(unit(grid).reason,'utilities');near(grid.services[0].suppliedMWh,0);
  setEquipmentOnline(grid,'grid','1',true);advanceOperations(grid,10);
  assert.ok(grid.services[0].suppliedMWh>0);
  near(grid.services[0].suppliedMWh,grid.ledger.energyMWh.electricityMWh);closed(grid);
});

test('windowed deliveries, bounded stock, denied shipments and exact resume from JSON',()=>{
  const s=createOperations({stepHours:.25,tanks:{oil:{material:'crude',stockT:0,capacityT:4}},
    deliveries:[{tank:'oil',tph:10,startHour:.1,endHour:.9}],
    shipments:[{tank:'oil',tph:12,startHour:1,endHour:1.5}]});
  advanceOperations(s,.47);const copy=JSON.parse(JSON.stringify(s));
  advanceOperations(s,2.03);advanceOperations(copy,.04);advanceOperations(copy,1.99);
  near(s.elapsedHours,2.5);near(s.tanks.oil.stockT,0);near(s.ledger.receivedT.crude,4);
  near(s.ledger.refusedT.crude,4);near(s.ledger.unfilledT.crude,2);near(s.ledger.shippedT.crude,4);
  assert.deepEqual(s.ledger,copy.ledger);closed(s);closed(copy);
});

test('operating modes affect utilities, failed commands and an impossible feed assay leave the active state untouched',()=>{
  const s=createOperations(config());const old=JSON.stringify(s);
  assert.throws(()=>setOperatingMode(s,'unit','invalid',1));assert.equal(JSON.stringify(s),old);
  advanceOperations(s,.25);const energy=s.ledger.energyMWh.heatingMWh;
  setOperatingMode(s,'unit','high',1);advanceOperations(s,.25);
  assert.notEqual(s.ledger.energyMWh.heatingMWh-energy,energy);
  s.tanks[feed].quality.densityKgM3=-1;
  const snapshot=JSON.stringify(s);
  assert.throws(()=>advanceOperations(s,1));assert.equal(JSON.stringify(s),snapshot);
});

test('week-long worked example closes sulfur and mass through repeated campaigns and repairs',()=>{
  const r=operationExample();near(r.elapsedHours,168);near(r.balance.massResidualT,0);near(r.balance.sulfurResidualT,0);
  assert.ok(r.units[0].starts>=3&&r.units[0].repairs>0&&r.ledger.shippedT.lightNaphtha>1000);
  near(Object.values(r.units[0].phaseHours).reduce((a,b)=>a+b),168);
});

test('a stopped downstream train fills interstage storage, throttles its supplier, and later resumes shipment',()=>{
  const reformer=processes['card:3.01'];
  const keys=new Set([...Object.keys(p.inputs),...Object.keys(p.outputs),...Object.keys(reformer.inputs),...Object.keys(reformer.outputs)]);
  const tanks=Object.fromEntries([...keys].map(m=>[m,{material:m,stockT:m===feed?5000:0,capacityT:m==='heavyNaphtha'?120:12000}]));
  const s=createOperations({tanks,units:[{id:'split',process:p.id,initialPhase:'running',maintenance},
    {id:'reform',process:reformer.id,initialPhase:'stopped',online:false,maintenance}],shipments:[{tank:'reformate',tph:200}]});
  advanceOperations(s,5);assert.equal(s.units[0].actualTph,0);assert.equal(s.units[0].reason,'storage');near(s.ledger.shippedT.reformate,0);
  setUnitOnline(s,'reform',true);advanceOperations(s,24);
  assert.ok(s.ledger.shippedT.reformate>50);assert.ok(s.units[0].starts>=1);closed(s);
});

test('each catalogue passport runs with its cofeeds and closes both cumulative inventories',()=>{
  for(const item of Object.values(processes)){
    const grades=new Set([...Object.keys(item.inputs),...Object.keys(item.outputs)]);
    const tanks=Object.fromEntries([...grades].map(m=>[m,{material:m,capacityT:Math.max(1e6,item.nominalTph*10000),stockT:(item.inputs[m]??0)*item.nominalTph*8}]));
    const s=createOperations({tanks,units:[{id:'unit',process:item.id,initialPhase:'running'}]});
    advanceOperations(s,1);assert.ok(unit(s).actualTph>0,item.id);closed(s);
  }
});

test('a later delivery in the same nominal time step cannot satisfy a closed dispatch contract',()=>{
  const s=createOperations({stepHours:.25,tanks:{oil:{material:'crude',capacityT:50}},
    shipments:[{tank:'oil',tph:100,startHour:0,endHour:.05}],
    deliveries:[{tank:'oil',tph:100,startHour:.20,endHour:.25}]});
  advanceOperations(s,.25);
  near(s.ledger.shippedT.crude,0);near(s.ledger.unfilledT.crude,5);
  near(s.ledger.receivedT.crude,5);near(s.tanks.oil.stockT,5);closed(s);
});

test('fractional warmup and ramp finish at their event times within a reporting tick',()=>{
  const c=config({initialPhase:'stopped',maintenance:{...maintenance,restartHours:.08},rampHours:.06});
  const s=createOperations(c);
  advanceOperations(s,.25);
  near(unit(s).phaseHours.startup,.08);
  near(unit(s).phaseHours.ramp,.06);
  near(unit(s).phaseHours.running,.11);
  assert.ok(unit(s).processedT>.11*p.nominalTph&&unit(s).processedT<.17*p.nominalTph);closed(s);
});

test('actual generation supplies local consumers with a closed grid, including a consumer listed before the generator',()=>{
  const power=processes['card:5.05'];
  const keys=new Set([...Object.keys(p.inputs),...Object.keys(p.outputs),...Object.keys(power.inputs),...Object.keys(power.outputs)]);
  const tanks=Object.fromEntries([...keys].map(m=>[m,{material:m,stockT:(p.inputs[m]??0)*500+(power.inputs[m]??0)*200,capacityT:10000}]));
  const s=createOperations({tanks,utilities:{electricityMW:0},units:[{id:'one',process:p.id,initialPhase:'running'},{id:'gen',process:power.id,initialPhase:'running'}]});
  advanceOperations(s,.25);
  near(s.units[0].actualTph,130);near(s.units[1].actualTph,22);
  const e=s.ledger.energyMWh;
  near(e.electricityMWh,0);assert.ok(e.localElectricityMWh>0);
  near(e.grossElectricityMWh,e.localElectricityMWh);near(e.exportElectricityMWh+e.localElectricityMWh,e.generatedMWh);
  setUnitOnline(s,'gen',false);advanceOperations(s,.25);
  near(s.units[0].actualTph,0);assert.equal(s.units[0].reason,'utilities');closed(s);
});

test('switches issued between reporting ticks do not cancel operation before the command',()=>{
  const s=createOperations(config());
  advanceOperations(s,.10);near(s.pendingHours,.1);
  setUnitOnline(s,'unit',false);near(s.elapsedHours,.1);near(s.pendingHours,0);
  near(unit(s).processedT,13);
  advanceOperations(s,.15);near(s.elapsedHours,.25);near(unit(s).processedT,13);
  advanceOperations(s,.25);near(s.elapsedHours,.5);near(unit(s).processedT,13);closed(s);
});

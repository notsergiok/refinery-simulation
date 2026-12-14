import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {createEmptyWorld,buildGroup,advanceTime} from './engine.mjs';
import {applyProcessRoutes} from './process-routing.mjs';
import {advanceLedgerTime,recordTransaction,recordProcessing,recordPipeFlow,periodReport,YEAR_SECONDS} from './game-ledger.mjs';
import {energyFields} from './game-energy-ledger.mjs';
import {quoteSale} from './game-market.mjs';
import {studyReport} from './annual-study.mjs';
import {sankeyGraph,annualSankey,traceChain} from './sankey.mjs';
import {sankeyLayout} from './sankey-layout.mjs';

function scene(types){
  const world={nodes:[],groups:[],edges:[]};
  for(const [id,type] of Object.entries(types)){
    world.groups.push({id,type,label:id});
    world.nodes.push({id:'part'+id,type,label:id,inputs:[],outputs:[],groupId:id});
  }
  const report={index:0,kind:'year',start:0,end:YEAR_SECONDS,closed:true,scope:{id:'plant'},streams:[],materials:[]};
  function link(from,to,m,sent,received=sent,accepted=m){
    const pipe={from:'part'+from,to:'part'+to,material:m,acceptedMaterial:accepted,edgeId:'L'+world.edges.length};
    world.edges.push({...pipe,materials:[m]});
    if(sent)report.streams.push({...pipe,direction:'outgoing',tonnes:sent});
    if(received)report.streams.push({...pipe,direction:'incoming',tonnes:received});
  }
  return {world,report,link};
}

test('Sankey requires a closed 360-day plant report and tolerates an empty site',()=>{
  const {world,report}=scene({});
  assert.deepEqual(sankeyLayout(sankeyGraph(world,report)).stages,[]);
  for(const change of [{closed:false},{index:1},{partial:true},{end:360},{kind:'month'},{scope:{id:'group:x'}}])
    assert.throws(()=>sankeyGraph(world,{...report,...change}),/360/);
});

test('injected and delivered mass use one ribbon per physical line, retaining substitution and hold-up',()=>{
  const {world,report,link}=scene({a:'avt',b:'diesel'});
  link('a','b',M.lightGasOil,100,95,M.distillate);
  link('a','b',M.lightGasOil,45,46,M.distillate);
  link('a','b',M.lightGasOil,6,0,M.distillate);
  link('a','b',M.lightGasOil,0,4,M.distillate);
  link('a','a',M.crude,15);
  const {nodes,links}=sankeyGraph(world,report);
  assert.equal(links.length,4);
  assert.deepEqual(links.map(l=>l.sent-l.delivered),[5,-1,6,-4]);
  assert.ok(links.every(l=>l.material===M.lightGasOil&&l.accepted===M.distillate));
  assert.equal(nodes.find(n=>n.id==='a').outgoing,151);
  assert.equal(nodes.find(n=>n.id==='b').incoming,145);
});

test('hydrocarbon scope includes petroleum coke and fuel, excludes external water, H₂ and acid gas',()=>{
  const {world,report,link}=scene({a:'avt',b:'tank'});
  for(const m of [M.water,M.hydrogen,M.acidGas,M.coke,M.fuelGas,M.vgo,M.richGas]){
    link('a','b',m,7);
    report.materials.push({material:m,received:7,sold:6,opening:3,closing:4});
  }
  const cut=sankeyGraph(world,report),full=sankeyGraph(world,report,{all:true});
  assert.deepEqual(cut.grades,[M.coke,M.fuelGas,M.vgo,M.richGas]);
  assert.equal(full.grades.length,7);
  assert.equal(cut.totals.received,28);assert.equal(full.totals.received,49);
  assert.equal(cut.totals.change,4);assert.equal(full.totals.change,7);
});

test('a common tank park and rail group preserve independent product lanes and chains',()=>{
  const {world,report,link}=scene({a:'avt',b:'tank',c:'market'});
  for(const m of [M.vgo,M.gasoline]){
    link('a','b',m,9);
    link('b','c',m,8);
    report.streams.push({direction:'sold',material:m,nodeId:'partc',tonnes:7});
  }
  const graph=sankeyGraph(world,report);
  assert.equal(graph.nodes.length,5);
  const node=graph.nodes.find(n=>n.level===6&&n.material===M.vgo);
  assert.equal(node.tonnes,7);
  assert.deepEqual([...traceChain(graph,{node})],['L1|'+M.vgo,'L0|'+M.vgo]);
  assert.deepEqual([...traceChain(graph,{link:graph.links[0]})],['L0|'+M.vgo,'L1|'+M.vgo]);
});

test('cyclic networks retain direction, have finite paths, and keep labels clear at every stage',()=>{
  const {world,report,link}=scene({a:'avt',b:'intermediate',c:'coker',d:'diesel',e:'gasoline',f:'tank',g:'market'});
  link('a','b',M.vacuumResidue,100);
  link('a','f',M.vgo,300);
  link('b','c',M.vacuumResidue,100);
  link('c','b',M.distillate,65);
  link('b','d',M.distillate,65);
  link('d','e',M.naphtha,1);
  link('e','d',M.distillate,.2);
  link('d','f',M.diesel,64);
  link('f','g',M.diesel,64);
  link('f','g',M.vgo,300);
  const graph=sankeyGraph(world,report);
  assert.ok(traceChain(graph,{node:graph.nodes.find(n=>n.id==='d')}).size>4);
  const chart=sankeyLayout(graph,{width:330,height:240});
  assert.deepEqual(chart,sankeyLayout(graph,{width:330,height:240}));
  assert.equal(chart.links.length,10);
  assert.equal(chart.links.filter(l=>l.reverse).length,2);
  for(const l of chart.links){
    assert.doesNotMatch(l.path,/NaN|undefined|Infinity/);
    assert.ok(l.path.startsWith('M')&&l.path.endsWith('Z'));
    assert.ok(l.arrows.length);
  }
  for(const n of chart.nodes){
    assert.ok(n.y>=20&&n.y<=chart.height-20);
    for(const other of chart.nodes)if(n!==other&&n.col===other.col)
      assert.ok(Math.abs(n.y-other.y)>=40);
  }
});

test('annual study uses the compressed ledger with independent terminal and sale totals',()=>{
  const world=createEmptyWorld();
  world.engineeringMode=true;
  for(const [i,type] of ['import:sweetNaphtha','card:1.04','dispatch:lightNaphtha','dispatch:heavyNaphtha'].entries())
    buildGroup(world,type,i*1500,0);
  assert.equal(applyProcessRoutes(world).added.length,3);
  advanceTime(world,YEAR_SECONDS);
  const report=periodReport(world,'year',0),forecast=JSON.parse(JSON.stringify(studyReport(world)));
  const graph=annualSankey(world,forecast);
  assert.equal(graph.links.length,3);assert.equal(graph.nodes.length,4);
  assert.ok(graph.totals.received>0&&graph.totals.sold>0);
  assert.equal(graph.totals.received,report.balance.received);
  assert.equal(graph.totals.sold,report.balance.sold);
  const holdUp=graph.links.reduce((t,l)=>t+l.sent-l.delivered,0);
  const inventory=graph.nodes.reduce((t,n)=>t+n.closing-n.opening,0);
  assert.ok(Math.abs(holdUp+inventory-graph.totals.change)<.001);
});

test('annual Sankey follows net pool sales, utility purchases and steam return through journal-only meters',()=>{
  // One production day. The other 359 verify archive rollover and recovery.
  const world=Object.assign(createEmptyWorld(),scene({c:'source',s:'import:steam',p:'avt',d:'market'}).world,
    {engineeringMode:true,sitePolicy:{mode:'chp',pools:true}});
  const [oil,steam,process,terminal]=world.nodes;
  const products=[
    [M.sweetFccNaphtha,90,{densityKgM3:740,sulfurWtPct:.0006,ron:94,olefinsVolPct:20}],
    [M.mtbe,20,{densityKgM3:740,sulfurWtPct:0,ron:116,olefinsVolPct:0}],
    [M.sweetKerosene,10,{densityKgM3:796,sulfurWtPct:.0026}],
    [M.kerosene,20,{densityKgM3:800,sulfurWtPct:.18}],
    [M.lpg,1,{densityKgM3:560,sulfurWtPct:0}]
  ];
  process.recipe={inputs:[[M.crude,141],[M.steam,5]],outputs:[...products.map(([m,t])=>[m,t]),[M.reactionWater,5]]};
  const duties=Object.fromEntries(energyFields.map(k=>[k,0]));
  duties.fuelKWh=duties.furnaceLossKWh=18000;
  function transfer(from,to,material,t,q){
    const edge={id:'L'+material,from:from.id,to:to.id};
    for(const side of ['in','out'])recordPipeFlow(world,edge,from,to,material,t,q,side);
  }
  advanceLedgerTime(world,YEAR_SECONDS,h=>{
    if(!world.time){
      recordTransaction(world,'received',M.crude,141,0,oil);
      recordTransaction(world,'received',M.steam,5,0,steam);
      transfer(oil,process,M.crude,141);
      transfer(steam,process,M.steam,5);
      recordProcessing(world,process,1,duties);
      recordTransaction(world,'offsite',M.reactionWater,5,0,process);
      for(const [m,t,q] of products){
        transfer(process,terminal,m,t,q);
        const offer=quoteSale(m,q);
        recordTransaction(world,'sold',m,t,t*offer.pricePerTonne,terminal,offer,q);
      }
    }
    world.time+=h;
  });
  const forecast=JSON.parse(JSON.stringify(studyReport(world)));
  const report=periodReport(forecast,'year',0);
  const cut=annualSankey(world,forecast),all=annualSankey(world,forecast,true);
  assert.equal(world.edges.length,0);
  assert.equal(all.totals.sold,140); // one tonne of LPG diverted to the utility system
  assert.equal(cut.totals.sold,130); // ten tonnes of unblended MTBE omitted
  assert.equal(all.totals.sold,report.sales.reduce((t,s)=>t+s.tonnes,0));
  for(const g of [cut,all]){
    for(const key of ['received','sold','offsite'])
      assert.ok(Math.abs(g.nodes.reduce((t,n)=>t+n[key],0)-g.totals[key])<1e-8);
    assert.ok(g.links.every(l=>l.sent===l.delivered));
    const gasoline=g.nodes.find(n=>n.id==='site-gate-gasoline-meter');
    assert.equal(gasoline.sold,100);
    assert.equal(gasoline.fuelSales.length,1);
    assert.match(gasoline.fuelSales[0].label,/^АИ-95/);
    assert.equal(gasoline.fuelSales[0].tonnes,100);
    assert.equal(g.fuelSales.length,1);
    assert.equal(g.shipments.reduce((t,s)=>t+s.tonnes,0),g.totals.sold);
    assert.equal(gasoline.material,M.gasoline);
    assert.equal(gasoline.incoming,g.all?100:90);
    assert.equal(g.grades.includes(M.mtbe),g.all);
    assert.ok(g.grades.includes(M.gasoline));
    const kerosene=g.nodes.find(n=>n.id==='site-gate-kerosene-meter');
    assert.equal(kerosene.sold,20);
    assert.equal(kerosene.links.length,2);
    const direct=g.nodes.find(n=>n.material===M.kerosene);
    assert.equal(direct.sold,10);
    assert.equal(direct.allocated,10);
    assert.equal(direct.tonnes,20);
    const chain=traceChain(g,{node:kerosene});
    assert.ok(kerosene.links.every(l=>chain.has(l.id)));
    const energy=g.nodes.find(n=>n.id==='site-gate-energy-meter');
    assert.equal(energy.consumed,energy.incoming);
    assert.ok(energy.links.some(l=>l.material===M.lpg&&l.delivered===1));
    assert.ok(energy.links.some(l=>l.material===M.methane&&l.delivered>0));
    for(const m of [M.air,M.flueGas,M.deminWater,M.steam])assert.equal(g.grades.includes(m),g.all);
  }
  const steamSource=all.nodes.find(n=>n.material===M.steam);
  assert.equal(steamSource.received,0);
  assert.equal(steamSource.tonnes,5);
  const layout=sankeyLayout(all);
  assert.ok(layout.links.some(l=>l.target===steamSource.id&&l.reverse&&l.delivered===5));
  assert.ok(layout.links.every(l=>!/(NaN|undefined|Infinity)/.test(l.path)));
});

test('Sankey bands tile each block face exactly, including recycles, small flows and unequal meter readings',()=>{
  const {world,report,link}=scene({a:'avt',b:'intermediate',c:'coker',d:'diesel',e:'market'});
  link('a','b',M.distillate,1300,1250);
  link('b','d',M.distillate,490,489);
  link('a','c',M.vacuumResidue,110,108);
  link('c','b',M.distillate,26,23);
  link('c','b',M.distillate,0,.01);
  link('c','e',M.coke,5,0);
  link('d','e',M.diesel,470,470);
  link('a','e',M.kerosene,.004);
  const graph=sankeyGraph(world,report);
  for(const [width,height] of [[320,420],[1373,615],[2440,1040]]){
    const {nodes,links,scale}=sankeyLayout(graph,{width,height});
    const byId=new Map(nodes.map(n=>[n.id,n])),faces=new Map();
    function endpoint(id,side,top,bottom,tonnes){
      const n=byId.get(id);
      assert.equal(top[0],n[side+'X']);
      assert.equal(bottom[0],n[side+'X']);
      assert.ok(Math.abs(bottom[1]-top[1]-Math.max(1,tonnes*scale))<.011);
      const key=id+side;
      if(!faces.has(key))faces.set(key,{n,side,bands:[]});
      faces.get(key).bands.push([top[1],bottom[1]]);
    }
    for(const l of links){
      // Read the actual SVG outline, which traverses the upper contour
      // from left to right and returns along the bottom contour.
      const pts=l.path.match(/[\d.]+,[\d.]+/g).map(xy=>xy.split(',').map(Number));
      const mid=pts.length/2;
      endpoint(l.reverse?l.target:l.source,'right',pts[0],pts.at(-1),l.reverse?l.delivered:l.sent);
      endpoint(l.reverse?l.source:l.target,'left',pts[mid-1],pts[mid],l.reverse?l.sent:l.delivered);
    }
    for(const {n,side,bands} of faces.values()){
      let next=n[side+'Top'];
      for(const [top,bottom] of bands.sort((a,b)=>a[0]-b[0])){
        assert.equal(top,next);
        next=bottom;
      }
      assert.equal(next,n[side+'Bottom']);
      assert.ok(n.path.startsWith('M'+n.leftX+','+n.leftTop+'C'));
      assert.ok(n.path.includes(' '+n.rightX+','+n.rightTop+'V'+n.rightBottom+'C'));
      assert.ok(n.path.endsWith(' '+n.leftX+','+n.leftBottom+'Z'));
    }
    const buffer=nodes.find(n=>n.type==='intermediate');
    assert.ok(buffer.leftSpan>buffer.rightSpan*2);
    assert.ok(links.some(l=>l.reverse));
  }
});

test('parallel crude assays, distillation, blend, product tank and sale have distinct stages and labels',()=>{
  const {world,report,link}=scene({a:'source',b:'source',c:'train:atm0',d:'train:blend-ai95',
    park:'dispatch:gasoline',rack:'dispatch:gasoline'});
  for(const [i,assayName] of ['urals','eagleFordCondensate'].entries())
    Object.assign(world.nodes[i],{process:'source',outputs:[M.crude],assayName});
  world.groups[3].label='Смешение · АИ-95-К5';
  world.groups[4].productLabel='АИ-95-К5';
  world.nodes[4].key='buffer';
  Object.assign(world.nodes[5],{groupId:'park',process:'sale',inputs:[M.gasoline]});
  link('a','c',M.crude,10);
  link('b','c',M.crude,12);
  link('c','d',M.naphtha,8);
  link('d','park',M.gasoline,6);
  link('park','rack',M.gasoline,5);
  report.streams.push({direction:'sold',material:M.gasoline,nodeId:'partrack',tonnes:5});
  const graph=sankeyGraph(world,report);
  assert.deepEqual(graph.nodes.filter(n=>n.level===0).map(n=>n.short.split(' ')[0]),['Urals','Eagle']);
  assert.equal(graph.nodes.find(n=>n.group==='c').level,1);
  assert.deepEqual(graph.nodes.filter(n=>n.short==='АИ-95-К5').map(n=>n.level),[4,5,6]);
  assert.equal(graph.nodes.find(n=>n.level===6).sold,5);
  assert.equal(sankeyLayout(graph).links.length,5);
});

test('aviation polishing, dedicated tank and rail sale remain distinct even on a manually built terminal',()=>{
  for(const [key,grade] of [['ts1','ТС-1'],['jetA1','Jet A-1']]){
    const m=M[key];
    const {world,report,link}=scene({treat:'train:jet0-'+key,prepare:'train:blend-'+key,
      park:'dispatch:'+key,rack:'dispatch:'+key});
    world.groups[1].label='Подготовка · '+grade;
    Object.assign(world.nodes[2],{key:'buffer',inputs:[m],outputs:[m],equipmentType:'productTank'});
    Object.assign(world.nodes[3],{groupId:'park',process:'sale',inputs:[m]});
    link('treat','prepare',M.sweetKerosene,12);
    link('prepare','park',m,12);
    link('park','rack',m,11);
    report.streams.push({direction:'sold',material:m,nodeId:'partrack',tonnes:11});
    const graph=sankeyGraph(world,report);
    assert.deepEqual(graph.nodes.filter(n=>n.short===grade).map(n=>n.level),[4,5,6]);
    assert.equal(graph.nodes.find(n=>n.level===5).tanks.length,1);
    assert.equal(graph.nodes.find(n=>n.level===6).sold,11);
    assert.equal(graph.links.filter(l=>l.family==='aviation').length,2);
  }
});

test('shared rack exposes net commercial fuel grades without duplicating pipes, blending an annual octane or selling a failed grade',()=>{
  const {world,report,link}=scene({a:'blend',b:'market',d:'diesel'});
  link('a','b',M.gasoline,100);
  link('d','b',M.diesel,80);
  report.sales=[];
  const sale=(material,tonnes,quality,marketId)=>report.sales.push({terminalId:'partb',material,tonnes,quality,marketId});
  for(const [material,tonnes] of [[M.gasoline,100],[M.diesel,80]]){
    report.materials.push({material,sold:tonnes});
    report.streams.push({direction:'sold',material,nodeId:'partb',tonnes});
  }
  const gasoline={sulfurMgKg:5,ron:96,densityKgM3:750};
  sale(M.gasoline,10,{...gasoline,ron:93},'roadGasoline');
  sale(M.gasoline,25,gasoline,'roadGasoline');
  sale(M.gasoline,20,{...gasoline,sulfurMgKg:6,ron:97},'roadGasoline');
  sale(M.gasoline,25,{...gasoline,productGrade:'ai92'},'roadGasoline');
  sale(M.gasoline,15,{...gasoline,productGrade:'ai100',ron:101,sulfurMgKg:48},'industrialGasoline');
  sale(M.gasoline,5,null,'roadGasoline');
  const diesel={sulfurMgKg:7,cetane:52,densityKgM3:825};
  for(const [productGrade,cfppC] of [['summer',-7],['winter',-34],['arctic',-47]])
    sale(M.diesel,20,{...diesel,productGrade,cfppC},'roadDiesel');
  sale(M.diesel,20,{...diesel,productGrade:'winter',sulfurMgKg:120},'industrialDistillate');
  const graph=sankeyGraph(world,report);
  assert.equal(graph.links.length,2);
  assert.equal(graph.totals.sold,180);
  assert.equal(graph.fuelSales.reduce((a,s)=>a+s.tonnes,0),180);
  const fuel=graph.nodes.find(n=>n.material===M.gasoline&&n.sold);
  const sums=Object.fromEntries(fuel.fuelSales.map(s=>[s.label,s.tonnes]));
  assert.deepEqual(sums,{'АИ-92-К5 · расч.':10,'АИ-95-К5 · расч.':45,'АИ-92-К5':25,'Пром. бензин':15,'Бензин без марки':5});
  const estimate=fuel.fuelSales.find(s=>s.tonnes===45);
  assert.ok(Math.abs(estimate.sulfurMgKg-(25*5+20*6)/45)<1e-8);
  assert.ok(Math.abs(estimate.ron-(25*96+20*97)/45)<1e-8);
  const middle=graph.nodes.find(n=>n.material===M.diesel&&n.sold);
  for(const label of ['ДТ-Л-К5','ДТ-З-К5','ДТ-А-К5','Пром. дистиллят'])assert.ok(middle.short.includes(label));
  for(const n of [fuel,middle])assert.equal(n.displayRows.reduce((a,s)=>a+s.tonnes,0),n.sold);
  const layout=sankeyLayout(graph,{width:320,height:240});
  const [a,b]=layout.nodes.filter(n=>n.fuelSales).sort((a,b)=>a.y-b.y);
  assert.ok(b.y-a.y>(a.displayRows.length+b.displayRows.length)*16);
  assert.ok(layout.links.every(l=>!/(NaN|undefined|Infinity)/.test(l.path)));
});

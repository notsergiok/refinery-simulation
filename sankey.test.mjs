import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from './scenario-data.mjs';
import {createEmptyWorld,buildGroup,advanceTime} from './engine.mjs';
import {applyProcessRoutes} from './process-routing.mjs';
import {periodReport,YEAR_SECONDS} from './game-ledger.mjs';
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

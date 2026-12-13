import test from 'node:test';
import assert from 'node:assert/strict';
import {createReferenceWorld} from './reference-refinery.mjs';
import {referenceCenterlines} from './reference-layout.mjs';
import {applySchemeLayout,optimizeScheme} from './scheme-optimizer.mjs';
import {layoutPipes} from './pipe-routing.mjs';
import {measureLayout} from './layout-quality.mjs';
import {offsiteAssignments,offsiteFrames} from './offsite-layout.mjs';
import {applyHookup,planHookup} from './hookup-plan.mjs';
import {currentPortDuties,planProcessRoutes} from './process-routing.mjs';
import {removeEdge} from './engine.mjs';

function checkedLayout(w){
  assert.equal(referenceCenterlines(w)?.size,w.edges.length);
  const stats=measureLayout(w,layoutPipes(w));
  for(const k of ['intrusions','overlaps','nodeOverlaps','groupOverlaps','outsideGroups','unroutedEdges'])
    assert.ok(stats[k]<1e-6,k+' '+stats[k]);
  return stats;
}

for(const mode of ['island','grid']){
  test(mode+' · cached drawing, grouping and restoration preserve physical lines and operating positions',async()=>{
    const w=createReferenceWorld(mode),before=structuredClone(w);
    assert.ok(w.groups.every(g=>g.shortLabel&&g.label));
    const base=createReferenceWorld(mode,{layout:false});
    const stats=checkedLayout(w);
    assert.ok(stats.crossings<measureLayout(base,layoutPipes(base)).crossings);
    assert.deepEqual(w.edges,base.edges);
    assert.equal(await optimizeScheme(w),null);
    const grouping=await optimizeScheme(w,{offsites:true});
    applySchemeLayout(w,grouping.layout);
    checkedLayout(w);
    assert.deepEqual(w.edges,before.edges);
    assert.equal(offsiteFrames(w).length,new Set(offsiteAssignments(w).values()).size);
    assert.equal(await optimizeScheme(w,{offsites:true}),null);
    const restored=await optimizeScheme(w);
    applySchemeLayout(w,restored.layout);
    assert.deepEqual(w,before);
    w.nodes[0].x++;
    assert.equal(referenceCenterlines(w),null);
  });

  test(mode+' · design reserve never mixes crude trains and one missing feed gets exactly one replacement',()=>{
    const w=createReferenceWorld(mode);
    const ports=currentPortDuties(w);
    assert.ok([...ports.inlets,...ports.outlets].every(p=>p.free<1e-8));
    assert.deepEqual(planProcessRoutes(w).routes,[]);
    const byId=new Map(w.nodes.map(n=>[n.id,n]));
    const edge=w.edges.find(e=>!e.groupId&&byId.get(e.from).type==='source');
    removeEdge(w,edge.id);
    assert.equal(referenceCenterlines(w),null);
    const p=planHookup(w);
    assert.deepEqual(p.issues,[]);
    assert.deepEqual(p.builds,[]);
    assert.deepEqual(p.routes.map(r=>[r.from,r.to]),[[edge.from,edge.to]]);
    applyHookup(w,p);
    assert.equal(planHookup(w).status,'complete');
  });
}

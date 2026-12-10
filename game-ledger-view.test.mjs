import test from 'node:test';
import assert from 'node:assert/strict';
import {streamEntries} from './game-ledger-stream-view.mjs';

test('one material from separate suppliers stays in separate rows when the stream table is filtered',()=>{
  const flows=[
    {direction:'incoming',edgeId:'L1',from:'s1',to:'t',material:0,tonnes:40},
    {direction:'incoming',edgeId:'L1',from:'s1',to:'t',material:1,tonnes:10},
    {direction:'incoming',edgeId:'L2',from:'s2',to:'t',material:0,tonnes:60},
    {direction:'outgoing',edgeId:'L1',from:'s1',to:'t',material:0,tonnes:52},
    {direction:'consumed',nodeId:'t',material:0,tonnes:80}
  ];
  const entries=streamEntries(flows,'in','0');
  assert.deepEqual(entries.map(row=>[row.stream.edgeId,row.share]),[['L2',1],['L1',.8]]);
  assert.equal(streamEntries(flows,'lines').length,4);
  assert.equal(streamEntries(flows,'reaction')[0].stream.nodeId,'t');
  assert.equal(streamEntries(flows,'external').length,0);
});

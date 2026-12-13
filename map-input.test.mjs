import test from 'node:test';
import assert from 'node:assert/strict';
import {bindMapInput} from './map-input.mjs';

function fixture(native=false){
  const window=new EventTarget(),document=new EventTarget();
  document.defaultView=window;
  if(native)window.ontouchstart=null;
  const canvas=new EventTarget(),events=[];
  canvas.ownerDocument=document;
  canvas.getBoundingClientRect=()=>({left:10,top:15});
  canvas.setPointerCapture=()=>{};
  const record=name=>(...args)=>events.push([name,...args]);
  const actions=['start','end','cancel','move','beginPinch','pinch','resumePan','doubleClick','wheel'];
  bindMapInput(canvas,Object.fromEntries(actions.map(name=>[name,record(name)])));
  function send(type,fields={}){
    const e=Object.assign(new Event(type,{cancelable:true}),fields);
    canvas.dispatchEvent(e);
    return e;
  }
  const pointer=(type,id,x,fields={})=>send(type,{pointerType:'touch',pointerId:id,clientX:x,clientY:45,...fields});
  return {window,document,pointer,send,events,names:()=>events.map(([name])=>name)};
}

test('a new primary finger after a lost up starts a pan, even with unrelated pointer events',()=>{
  const {pointer,names}=fixture();
  pointer('pointerdown',2,55,{isPrimary:true});
  pointer('pointerdown',3,60,{isPrimary:true});
  pointer('pointermove',2,70);
  pointer('pointermove',1,71,{pointerType:'mouse'});
  pointer('pointermove',3,73);
  pointer('pointerup',3,73);
  assert.deepEqual(names(),['start','cancel','start','move','end']);
});

test('losing capture during a pinch resumes pan, and leaving the page drops pending contacts',()=>{
  const {window,document,pointer,events,names}=fixture();
  pointer('pointerdown',1,70);
  pointer('pointerdown',2,110);
  pointer('pointermove',1,65);
  pointer('lostpointercapture',2,110);
  pointer('pointermove',1,80);
  window.dispatchEvent(new Event('blur'));
  pointer('pointerup',1,80);
  pointer('pointerdown',3,100);
  document.hidden=true;
  document.dispatchEvent(new Event('visibilitychange'));
  pointer('pointerup',3,100);
  assert.deepEqual(names(),['start','beginPinch','pinch','resumePan','move','cancel','start','cancel']);
  assert.deepEqual(events[3][1],{x:55,y:30});
});

test('native touch snapshots supersede pointer events and stale fingers without emulated zoom',()=>{
  const {pointer,send,names}=fixture(true);
  const a={identifier:5,clientX:70,clientY:50}, b={...a,identifier:6,clientX:130};
  pointer('pointerdown',1,70);
  send('touchstart',{targetTouches:[a]});
  send('touchstart',{targetTouches:[a,b]});
  send('touchmove',{targetTouches:[b]});
  send('touchmove',{targetTouches:[{...b,clientX:140}]});
  assert.equal(send('wheel').defaultPrevented,true);
  assert.equal(send('gesturechange').defaultPrevented,true);
  send('touchend',{targetTouches:[],changedTouches:[b]});
  pointer('pointerdown',7,130,{pointerType:'mouse',button:0,sourceCapabilities:{firesTouchEvents:true}});
  send('dblclick');
  assert.deepEqual(names(),['start','beginPinch','resumePan','move','end']);
  pointer('pointerdown',7,60,{pointerType:'mouse',button:0});
  pointer('pointerup',7,60,{pointerType:'mouse'});
  send('dblclick');
  send('wheel');
  assert.deepEqual(names().slice(-4),['start','end','doubleClick','wheel']);
});

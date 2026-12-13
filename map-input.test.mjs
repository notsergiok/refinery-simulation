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
  const reset=bindMapInput(canvas,Object.fromEntries(actions.map(name=>[name,record(name)])));
  function send(type,fields={}){
    const e=Object.assign(new Event(type,{cancelable:true}),fields);
    canvas.dispatchEvent(e);
    return e;
  }
  const pointer=(type,id,x,fields={})=>send(type,{pointerType:'touch',pointerId:id,clientX:x,clientY:45,...fields});
  return {window,document,pointer,send,events,canvas,reset,names:()=>events.map(([name])=>name)};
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

test('touches on different SVG children form one pinch without including other controls',()=>{
  const {canvas,send,names,events}=fixture(true);
  const left={},right={},toolbar={};
  canvas.childElementCount=1;
  canvas.contains=target=>[left,right].includes(target);
  const a={identifier:1,clientX:40,clientY:20,target:left};
  const b={...a,identifier:2,clientX:160,target:right};
  const c={...b,identifier:3,target:toolbar};
  send('touchstart',{targetTouches:[a],touches:[a,c]});
  send('touchstart',{targetTouches:[b],touches:[a,b,c]});
  send('touchmove',{targetTouches:[a],touches:[{...a,clientX:36},b,c]});
  send('touchend',{targetTouches:[],touches:[b,c],changedTouches:[a]});
  send('touchend',{targetTouches:[],touches:[c],changedTouches:[b]});
  assert.deepEqual(names(),['start','beginPinch','pinch','resumePan','end']);
  assert.deepEqual(events[2].slice(1),[{x:26,y:5},{x:150,y:5}]);
});

test('disposing a diagram removes local, window and visibility listeners',()=>{
  const {window,document,pointer,send,names,reset}=fixture();
  pointer('pointerdown',4,60);
  reset.dispose();
  window.dispatchEvent(new Event('blur'));
  document.hidden=true;
  document.dispatchEvent(new Event('visibilitychange'));
  pointer('pointerdown',5,70);
  assert.equal(send('wheel').defaultPrevented,false);
  assert.deepEqual(names(),['start','cancel']);
});

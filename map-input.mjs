// Use one source per gesture. Safari can deliver a pointer event, a touch
// event and an emulated mouse event for the same contact.
export function bindMapInput(canvas,actions){
  const document=canvas.ownerDocument,window=document.defaultView;
  const remove=[];
  function on(target,...args){
    target.addEventListener(...args);
    remove.push(()=>target.removeEventListener(...args));
  }
  const nativeTouch='ontouchstart' in window;
  let touches=new Map(),pointer=null,lastWasTouch=false;
  const local=(e,box=canvas.getBoundingClientRect())=>({x:e.clientX-box.left,y:e.clientY-box.top});
  const suppress=e=>{if(e.cancelable)e.preventDefault();};

  function reset(){
    touches.clear();
    pointer=null;
    actions.cancel();
  }
  function update(next,phase,end){
    const previous=touches;
    if(!previous.size&&phase!=='down')return;
    if(pointer!==null){pointer=null;actions.cancel();}
    lastWasTouch=true;
    touches=next;
    const [a,b]=next.values();
    if(!next.size){
      if(phase==='up'&&previous.size===1&&end)actions.end(end);
      else actions.cancel();
      return;
    }
    // Never substitute a different finger in an existing zoom calculation.
    // Suspend camera movement if a third finger rests on the display.
    if(next.size>2){actions.cancel();return;}
    const same=phase==='move'&&next.size===previous.size&&Array.from(next.keys()).every(id=>previous.has(id));
    if(next.size===2){
      if(same)actions.pinch(a,b);
      else actions.beginPinch(a,b);
    }else if(same)actions.move(a);
    else if(phase==='down')actions.start(a,0,false);
    else actions.resumePan(a);
  }

  if(nativeTouch){
    for(const [type,phase] of [['touchstart','down'],['touchmove','move'],['touchend','up'],['touchcancel','cancel']]){
      on(canvas,type,e=>{
        suppress(e);
        const box=canvas.getBoundingClientRect(),next=new Map();
        // Two fingers can start on different SVG nodes. targetTouches
        // then omits the other finger, while touches also includes fingers
        // outside the map (e.g. resting on the toolbar).
        const contacts=canvas.childElementCount&&e.touches?e.touches:e.targetTouches;
        for(const t of contacts){
          if(!t.target||canvas.contains(t.target))next.set(t.identifier,local(t,box));
        }
        const end=phase==='up'&&!next.size&&Array.from(e.changedTouches).find(t=>touches.has(t.identifier));
        update(next,phase,end&&local(end,box));
      },{passive:false});
    }
  }
  // On touch screens WebKit can also try to scale the page itself.
  for(const type of ['gesturestart','gesturechange','gestureend'])
    on(canvas,type,suppress,{passive:false});

  on(canvas,'pointerdown',e=>{
    const finger=e.pointerType==='touch';
    if(finger&&nativeTouch)return;
    if(!finger&&(touches.size||e.sourceCapabilities?.firesTouchEvents||e.button<0||e.button>2))return;
    // The first contact starts a new sequence even if the previous one
    // never sent a pointerup (e.g. on leaving the browser).
    if(finger&&e.isPrimary&&touches.size)reset();
    try{canvas.setPointerCapture(e.pointerId);}catch{/* Capture may already have been lost. */}
    const p=local(e);
    if(finger)update(new Map(touches).set(e.pointerId,p),'down');
    else {
      lastWasTouch=false;
      pointer=e.pointerId;
      actions.start(p,e.button,e.shiftKey);
    }
  });
  on(canvas,'pointermove',e=>{
    if(e.pointerType==='touch'){
      if(!nativeTouch&&touches.has(e.pointerId))update(new Map(touches).set(e.pointerId,local(e)),'move');
    }else if(!touches.size&&(pointer===null||pointer===e.pointerId))actions.move(local(e));
  });
  function release(e,fire){
    if(e.pointerType==='touch'){
      if(nativeTouch||!touches.has(e.pointerId))return;
      const next=new Map(touches);
      next.delete(e.pointerId);
      update(next,fire?'up':'cancel',fire&&local(e));
    }else if(pointer===e.pointerId){
      pointer=null;
      if(fire)actions.end(local(e));
      else actions.cancel();
    }
  }
  on(canvas,'pointerup',e=>release(e,true));
  on(canvas,'pointercancel',e=>release(e,false));
  on(canvas,'lostpointercapture',e=>release(e,false));
  on(canvas,'pointerleave',e=>{
    if(!canvas.hasPointerCapture(e.pointerId))release(e,false);
    if(!touches.size&&pointer===null)actions.leave();
  });
  on(canvas,'dblclick',e=>{
    if(!lastWasTouch&&!e.sourceCapabilities?.firesTouchEvents)actions.doubleClick(local(e));
  });
  on(canvas,'wheel',e=>{
    suppress(e);
    if(!touches.size&&!e.sourceCapabilities?.firesTouchEvents)actions.wheel(local(e),e);
  },{passive:false});
  on(window,'blur',reset);
  on(window,'pagehide',reset);
  on(document,'visibilitychange',()=>{if(document.hidden)reset();});
  reset.dispose=()=>{
    for(const off of remove)off();
    reset();
  };
  return reset;
}

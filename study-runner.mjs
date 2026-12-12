import {unpackHistory} from './game-history-archive.mjs';
import {copyDesign,calculateStudy,horizons,studyReport} from './annual-study.mjs';

// A change to the design cancels the old worker and every outstanding update.
// The standalone file includes its own script so the same study runs offline.
export function runStudy(design,onUpdate,initialDemo=false){
  let worker,url,timer,cancelled=false;
  function release(){
    worker?.terminate();
    if(url)URL.revokeObjectURL(url);
    worker=url=null;
  }
  function cancel(){
    cancelled=true;clearTimeout(timer);release();
  }
  function deliver(data){
    if(cancelled)return;
    if(data.error||data.day===horizons.year)release();
    if(data.world)data.world={...design,...data.world};
    onUpdate(data);
  }
  function local(){
    release();
    const study=calculateStudy(copyDesign(design));
    function next(){
      if(cancelled)return;
      let update;
      try{update=study.next();}
      catch(error){deliver({error:error.message});return;}
      if(update.done)return;
      if(update.value.world)update.value.world=studyReport(update.value.world);
      deliver(update.value);
      timer=setTimeout(next,0);
    }
    timer=setTimeout(next,0);
  }
  function launch(){
    if(cancelled)return;
    if(typeof Worker==='undefined'){local();return;}
    try{
      if(typeof __REFINERY_STUDY_WORKER__==='string'){
        url=URL.createObjectURL(new Blob([__REFINERY_STUDY_WORKER__],{type:'text/javascript'}));
        worker=new Worker(url);
      }else worker=new Worker(new URL('study-worker.mjs',document.baseURI),{type:'module'});
      worker.onmessage=event=>deliver(event.data);
      worker.onerror=event=>{event.preventDefault();if(!cancelled)local();};
      worker.postMessage(copyDesign(design));
    }catch{local();}
  }
  if(initialDemo && typeof __REFINERY_DEMO_STUDY__==='string'){
    const {states,frames,world}=unpackHistory(JSON.parse(__REFINERY_DEMO_STUDY__));
    for(const frame of frames)frame.state=states[frame.state];
    deliver({frames,world,day:horizons.year});
  }else timer=setTimeout(launch,150);
  return cancel;
}

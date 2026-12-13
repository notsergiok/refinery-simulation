import {copyDesign} from './annual-study.mjs';
import {commissionJob} from './pr-commission.mjs';
import {productionJob} from './production-job.mjs';

// The annual study worker is bundled for file:// use. Each optimization has
// its own worker instance, cancellable independently of the site's forecast.
export function runProduction(world,request,receive){
  return runJob('production',world,request,receive);
}
export function runCommission(world,request,receive){
  return runJob('commission',world,request,receive);
}
function runJob(job,world,request,receive){
  const design=copyDesign(world);
  let worker,url,timer,cancelled=false;
  function stop(){
    worker?.terminate();
    if(url)URL.revokeObjectURL(url);
    worker=url=null;
    clearTimeout(timer);
  }
  function deliver(message){
    if(cancelled)return;
    if(message.error||message.done)stop();
    receive(message);
  }
  function local(){
    stop();
    const it=(job==='commission'?commissionJob:productionJob)(design,request);
    function step(){
      if(cancelled)return;
      let message;
      try{message=it.next();}catch(e){deliver({error:e.message});return;}
      deliver(message);
      if(!message.done)timer=setTimeout(step,0);
    }
    timer=setTimeout(step,0);
  }
  try{
    if(typeof __REFINERY_STUDY_WORKER__==='string'){
      url=URL.createObjectURL(new Blob([__REFINERY_STUDY_WORKER__],{type:'text/javascript'}));
      worker=new Worker(url);
    }else worker=new Worker(new URL('study-worker.mjs',document.baseURI),{type:'module'});
    worker.onmessage=e=>deliver(e.data);
    worker.onerror=e=>{e.preventDefault();if(!cancelled)local();};
    worker.postMessage({job,design,request});
  }catch{local();}
  return ()=>{cancelled=true;stop();};
}

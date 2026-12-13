import './browser-compat.mjs';
import {calculateStudy,studyReport} from './annual-study.mjs';

import {productionJob} from './production-job.mjs';

self.onmessage=event=>{
  try{
    if(event.data.job==='production'){
      const it=productionJob(event.data.design,event.data.request);
      for(;;){
        const next=it.next();
        self.postMessage(next);
        if(next.done)return;
      }
    }
    for(const update of calculateStudy(event.data)){
      if(update.world)update.world=studyReport(update.world);
      self.postMessage(update);
    }
  }catch(error){
    self.postMessage({error:error.message});
  }
};

import './browser-compat.mjs';
import {calculateStudy,studyReport} from './annual-study.mjs';

import {commissionJob} from './pr-commission.mjs';
import {productionJob} from './production-job.mjs';

self.onmessage=event=>{
  try{
    const {job,design,request}=event.data;
    if(job==='production'||job==='commission'){
      const it=(job==='commission'?commissionJob:productionJob)(design,request);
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

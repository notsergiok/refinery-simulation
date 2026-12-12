import './browser-compat.mjs';
import {calculateStudy,studyReport} from './annual-study.mjs';

self.onmessage=event=>{
  try{
    for(const update of calculateStudy(event.data)){
      if(update.world)update.world=studyReport(update.world);
      self.postMessage(update);
    }
  }catch(error){
    self.postMessage({error:error.message});
  }
};

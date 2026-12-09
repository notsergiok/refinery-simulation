import {searchLayouts} from './scheme-layout-search.mjs';

self.onmessage=async ({data})=>{
  try {
    const result=await searchLayouts(data,{onProgress:(done,total)=>self.postMessage({done,total})});
    self.postMessage({result});
  } catch(error) {
    self.postMessage({error:error.message});
  }
};

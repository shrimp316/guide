import { optimize } from './index.js';
self.onmessage=async ({data})=>{
  const result=await optimize(data,event=>self.postMessage(event));
  self.postMessage({type:'result',result});
};

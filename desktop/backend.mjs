import {setVerificationBrowserFactory} from '../tradingview-auth.mjs';
import {randomUUID} from 'node:crypto';
const pending=new Map();
process.parentPort.on('message',event=>{const message=event.data;if(message?.type!=='verification-result')return;const request=pending.get(message.id);if(!request)return;pending.delete(message.id);clearTimeout(request.timer);message.error?request.reject(Error(message.error)):request.resolve(message.result);});
function call(action,input={}){return new Promise((resolve,reject)=>{const id=randomUUID(),timer=setTimeout(()=>{pending.delete(id);reject(Error('验证窗口响应超时'));},20000);pending.set(id,{resolve,reject,timer});process.parentPort.postMessage({type:'verification',id,action,input});});}
setVerificationBrowserFactory(async({cookies,factor,signal})=>{
  const {handle}=await call('open',{cookies,factor});let closed=false,version=0;
  const close=async()=>{if(closed)return;closed=true;signal.removeEventListener('abort',abort);await call('close',{handle});};
  const abort=()=>void close().catch(()=>{});signal.addEventListener('abort',abort,{once:true});if(signal.aborted){await close();signal.throwIfAborted();}
  return {close,focus:()=>call('focus',{handle}),isClosed:()=>closed,verificationVersion:()=>version,async cookies(){const result=await call('cookies',{handle});closed=result.closed;version=result.version;return result.cookies;}};
});
await import('../server.mjs');

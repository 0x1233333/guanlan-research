export async function readWebSession(){
  try{const response=await fetch('/api/web-auth/status',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('无法核验网页登录状态');const value=await response.json();
    if(value.enabled){localStorage.setItem('guanlan-web-enabled','true');if(!value.authenticated){location.replace('/login');return {blocked:true};}}
    return value;
  }catch(error){if(localStorage.getItem('guanlan-web-enabled')==='true'){if(localStorage.getItem('guanlan-web-logged-out')==='true'){location.replace('/login');return {blocked:true};}return {enabled:true,offline:true};}return {enabled:false};}
}
export function mountWebSession({session,save,client,notify}){
  const button=document.querySelector('#web-logout');if(!session.enabled||!button)return;button.hidden=false;button.textContent=session.username?`${session.username} · 退出`:'退出登录';
  button.onclick=async()=>{button.disabled=true;try{if(!await save())throw Error('资料尚未保存，请保存后再退出');const response=await fetch('/api/web-auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:'{}'});if(!response.ok)throw Error('退出失败，请联网后重试');client.stop();localStorage.setItem('guanlan-web-logged-out','true');location.replace('/login');}catch(error){notify(error.message);button.disabled=false;}};
}

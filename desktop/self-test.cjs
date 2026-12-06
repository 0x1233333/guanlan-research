// Only called with --self-test, using an isolated --data-dir supplied by the
// packaging checks. A second launch must bypass the deliberately stale page
// while retaining both DOM storage and IndexedDB.
async function checkUpgradeStorage(window){
  return window.webContents.executeJavaScript(`(async()=>{
    const marker='desktop-upgrade-check',oldCache='desktop-upgrade-old-page';
    const hadMarker=localStorage.getItem(marker)==='saved';
    const keys=await caches.keys();
    if(keys.includes(oldCache))throw Error('旧页面 Cache Storage 未清除');
    const registrations=await navigator.serviceWorker.getRegistrations();
    if(registrations.some(r=>r.active?.scriptURL.includes('desktop-upgrade-check')))
      throw Error('旧 Service Worker 未注销');
    const {openLocalStore}=await import('./local-store.js');
    const store=await openLocalStore(marker);
    const note=await store.read('entities','note'),drawing=await store.read('entities','drawing');
    if(hadMarker&&(note?.body!=='保留笔记'||drawing?.points?.[0]?.price!==123))
      throw Error('启动缓存清理丢失 IndexedDB 资料');
    if(!hadMarker&&(note||drawing))throw Error('启动缓存清理丢失 localStorage');
    await store.write([
      {store:'entities',key:'note',value:{body:'保留笔记'}},
      {store:'entities',key:'drawing',value:{points:[{time:1700000000,price:123}]}}
    ]);store.close();localStorage.setItem(marker,'saved');
    await navigator.serviceWorker.ready;
    const registration=await navigator.serviceWorker.register('/sw.js?desktop-upgrade-check=old',{scope:'/'});
    const worker=registration.installing||registration.waiting||registration.active;
    if(worker.state!=='activated')await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('测试 Service Worker 激活超时')),20000);
      const activate=()=>{if(worker.state==='installed')worker.postMessage({type:'ACTIVATE'});
        if(worker.state==='activated'){clearTimeout(timer);worker.removeEventListener('statechange',activate);resolve();}
        if(worker.state==='redundant'){clearTimeout(timer);reject(Error('测试 Service Worker 被替换'));}};
      worker.addEventListener('statechange',activate);activate();
    });
    const stale=new Response('<html><body>Old desktop page: must never load again</body></html>',{headers:{'Content-Type':'text/html'}});
    for(const name of await caches.keys())if(name.startsWith('guanlan-app-'))
      await (await caches.open(name)).put('https://guanlan.invalid/index.html',stale.clone());
    await (await caches.open(oldCache)).put('https://guanlan.invalid/old-page',stale.clone());
    return {oldPageCacheCleared:true,oldWorkerCleared:true,localStorageRestored:hadMarker,indexedDBRestored:!!note&&!!drawing,stalePageSeeded:true};
  })()`);
}
module.exports={checkUpgradeStorage};

const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
export async function openLocalStore(name='guanlan-personal-v1',factory=globalThis.indexedDB){
  if(!factory)throw Error('此环境不支持 IndexedDB，无法保存离线资料');
  const opening=factory.open(name,1);
  opening.onupgradeneeded=()=>{for(const key of ['entities','outbox','conflicts','meta','market'])opening.result.createObjectStore(key);};
  const db=await request(opening);db.onversionchange=()=>db.close();
  return {
    async read(store,key){return request(db.transaction(store).objectStore(store).get(key));},
    async all(store){return request(db.transaction(store).objectStore(store).getAll());},
    write(changes){return new Promise((resolve,reject)=>{
      const names=[...new Set(changes.map(c=>c.store))];if(!names.length){resolve();return;}
      const tx=db.transaction(names,'readwrite');
      tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||Error('本地存储事务失败'));tx.onerror=()=>{};
      for(const c of changes){const s=tx.objectStore(c.store);if(c.clear)s.clear();else if(c.remove)s.delete(c.key);else s.put(c.value,c.key);}
    });},close(){db.close();}
  };
}

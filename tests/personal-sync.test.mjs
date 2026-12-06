import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {IDBFactory} from 'fake-indexeddb';
import {createSyncService} from '../sync-service.mjs';
import {openLocalStore} from '../prototype/local-store.js';
import {PersonalSync,normalizeSyncURL} from '../prototype/personal-sync.js';
import {drawingScope,drawingEntity} from '../prototype/sync-protocol.js';
async function fixture(t){
  const directory=await mkdtemp(path.join(os.tmpdir(),'guanlan-sync-'));let service=await createSyncService({directory});
  const server=http.createServer((req,res)=>void service.handle(req,res,new URL(req.url,'http://localhost')));await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url=`http://127.0.0.1:${server.address().port}`,{token}=JSON.parse(await readFile(path.join(directory,'access.json'),'utf8'));
  const clients=[];t.after(async()=>{for(const c of clients)await c.close().catch(()=>{});await new Promise(r=>server.close(r));service.close();await rm(directory,{recursive:true,force:true});});
  return {url,token,service:()=>service,restart(){service.close();},async reopen(){service=await createSyncService({directory});},async client(factory=new IDBFactory(),fetcher){const c=await new PersonalSync({store:await openLocalStore('test',factory),fetcher}).open();clients.push(c);return c;},async connect(c){await c.connect({url,token,deviceName:'test device'});assert.equal(c.error,'');}};
}
const note=(body,id='shared-note-1')=>({id,title:'测试笔记',body,kind:'manual',updatedAt:Date.now()});
test('two device stores: initial sync, offline persisted restart, reconnect and server restart',async t=>{
  const f=await fixture(t),factory=new IDBFactory();let online=true;
  const a=await f.client(),b=await f.client(factory,(...args)=>online?fetch(...args):Promise.reject(Error('offline')));await f.connect(a);await f.connect(b);
  await a.putNote(note('first'));await a.sync();await b.sync();assert.equal(b.list('note')[0].body,'first');
  online=false;await b.putNote(note('offline edit'));assert.equal(await b.sync(),false);assert.equal(b.status().pending,1);await b.close();
  const resumed=await f.client(factory,(...args)=>online?fetch(...args):Promise.reject(Error('offline')));assert.equal(resumed.list('note')[0].body,'offline edit');assert.equal(resumed.status().pending,1);
  f.restart();await f.reopen();online=true;await resumed.sync();await a.sync();assert.equal(a.list('note')[0].body,'offline edit');assert.equal(resumed.status().pending,0);
});
test('concurrent note edits are retained and both versions can be kept',async t=>{
  const f=await fixture(t),a=await f.client(),b=await f.client();await f.connect(a);await f.connect(b);await a.putNote(note('base'));await a.sync();await b.sync();
  await a.putNote(note('server edit'));await b.putNote(note('offline edit'));await a.sync();await b.sync();assert.equal(b.conflicts.size,1);assert.equal(b.list('note')[0].body,'server edit');assert.equal([...b.conflicts.values()][0].local.value.body,'offline edit');
  await b.resolve([...b.conflicts.keys()][0],'both');await a.sync();assert.deepEqual(a.list('note').map(n=>n.body).sort(),['offline edit','server edit']);assert.equal(a.conflicts.size,0);assert.equal(new Set(a.list('note').map(n=>n.id)).size,2);
});
test('delete/edit conflict preserves deletion intent; local resolution propagates tombstone',async t=>{
  const f=await fixture(t),a=await f.client(),b=await f.client();await f.connect(a);await f.connect(b);await a.putNote(note('base'));await a.sync();await b.sync();await a.putNote(note('changed'));await b.removeNote('shared-note-1');await a.sync();await b.sync();assert.equal([...b.conflicts.values()][0].local.deleted,true);await b.resolve([...b.conflicts.keys()][0],'local');await a.sync();assert.equal(a.list('note').length,0);assert.equal(b.list('note').length,0);
});
test('edit made while request is in flight rebases after acknowledgement without losing edit',async t=>{
  const f=await fixture(t);let release,started,hold=false;const startedPromise=new Promise(r=>started=r);
  const a=await f.client(undefined,async(...args)=>{const response=await fetch(...args);if(hold&&String(args[0]).endsWith('exchange')){hold=false;started();await new Promise(r=>release=r);}return response;});await f.connect(a);await a.putNote(note('A'));hold=true;const sync=a.sync();await startedPromise;await a.putNote(note('B'));release();await sync;const b=await f.client();await f.connect(b);assert.equal(b.list('note')[0].body,'B');assert.equal(a.status().pending,0);assert.equal(a.conflicts.size,0);
});
test('dropped response retry is idempotent',async t=>{
  const f=await fixture(t);let drop=false;const a=await f.client(undefined,async(...args)=>{const response=await fetch(...args);if(drop){drop=false;throw Error('response lost');}return response;});await f.connect(a);await a.putNote(note('once'));drop=true;await a.sync();assert.equal(a.status().pending,1);await a.sync();assert.equal(a.status().pending,0);assert.equal(a.conflicts.size,0);assert.equal(a.entities.get('note:shared-note-1').rev,1);
});
test('a stale open editor still conflicts even after background pull',async t=>{
  const f=await fixture(t),a=await f.client(),b=await f.client();await f.connect(a);await f.connect(b);await a.putNote(note('base'));await a.sync();await b.sync();const baseRev=b.entities.get('note:shared-note-1').rev;await a.putNote(note('new remote'));await a.sync();await b.sync();await b.putNote(note('old draft'),{baseRev});await b.sync();assert.equal(b.conflicts.size,1);assert.equal(b.list('note')[0].body,'new remote');
});
test('drawings merge per object and scope; unseen remote additions are not deleted',async t=>{
  const f=await fixture(t),a=await f.client(),b=await f.client();await f.connect(a);await f.connect(b);const scope=drawingScope('btc','1h','binance'),d1={id:'draw-1',type:'trendline',anchors:[{time:1780000000000,price:10},{time:1780003600000,price:20}]},d2={...d1,id:'draw-2',type:'arc'};
  await a.setDrawings(scope,{drawings:[d1]});await a.sync();await b.sync();const before=b.drawings(scope),baseRevs=b.revisions(scope);await a.setDrawings(scope,{drawings:[d1,d2]});await a.sync();await b.sync();await b.setDrawings(scope,{drawings:[{...d1,style:{color:'#ff0000'}}]},{previous:before,baseRevs});await b.sync();await a.sync();assert.equal(a.drawings(scope).drawings.length,2);assert.equal(a.drawings(drawingScope('btc','4h','binance')).drawings.length,2);assert.deepEqual(a.drawings(scope).drawings.find(d=>d.id==='draw-1').anchors,d1.anchors);
});
test('migration deduplicates same drawings across panel layouts without losing conflicting copies',async t=>{
  const f=await fixture(t),c=await f.client(),d={id:'line-one',type:'arc',anchors:[{time:1,price:3}]};await c.migrate({notes:[{title:'old',body:'old'}],drawings:{'global:0:btc:1h:auto':{drawings:[d]},'compare:0:btc:1h:auto':{drawings:[d]},'global:2:btc:1h:auto':{drawings:[{...d,anchors:[{time:1,price:7}]}]}}});assert.equal(c.list('drawing').length,2);assert.equal(c.list('note').length,1);await c.migrate({notes:[note('duplicate')]});assert.equal(c.list('note').length,1);
});
test('rejected transaction rolls back every operation; API bearer auth required',async t=>{
  const f=await fixture(t);const no=await fetch(`${f.url}/api/sync/status`);assert.equal(no.status,401);const a=await f.client();await f.connect(a);const payload={version:1,deviceId:a.meta.deviceId,cursor:0,operations:[{...drawingEntity('btc:1h:auto',{id:'x',type:'arc',anchors:[]}),opId:'operation-one',baseRev:0},{id:'invalid',opId:'operation-two',baseRev:0}]};const r=await fetch(`${f.url}/api/sync/exchange`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${f.token}`},body:JSON.stringify(payload)});assert.equal(r.status,400);await a.sync();assert.equal(a.list('drawing').length,0);
});
test('server identity mismatch preserves unsent local data',async t=>{
  const f=await fixture(t),a=await f.client();await f.connect(a);a.meta.config.serverId='changed-server';await a.putNote(note('keep'));assert.equal(await a.sync(),false);assert.equal(a.list('note')[0].body,'keep');assert.equal(a.status().pending,1);assert.match(a.error,/身份/);
});
test('sync URL policy allows localhost and explicit private LAN HTTP',()=>{assert.equal(normalizeSyncURL('http://127.0.0.1:4173/'),'http://127.0.0.1:4173');assert.throws(()=>normalizeSyncURL('http://example.com'));assert.throws(()=>normalizeSyncURL('http://192.168.1.10'));assert.equal(normalizeSyncURL('http://192.168.1.10',{allowHTTP:true}),'http://192.168.1.10');assert.throws(()=>normalizeSyncURL('https://user:password@example.com'));});
test('local quota/write failure is visible and retried before upload',async t=>{
  const f=await fixture(t),a=await f.client();await f.connect(a);const original=a.store.write;let fail=true;a.store.write=changes=>fail?Promise.reject(Error('quota exceeded')):original(changes);await assert.rejects(a.putNote(note('retry me')),/quota/);assert.match(a.status().error,/本地保存失败/);assert.equal(await a.sync(),false);fail=false;await a.sync();assert.equal(a.status().pending,0);assert.equal(a.status().error,'');const b=await f.client();await f.connect(b);assert.equal(b.list('note')[0].body,'retry me');
});
test('stale drawing gesture conflicts after background remote edit',async t=>{
  const f=await fixture(t),a=await f.client(),b=await f.client();await f.connect(a);await f.connect(b);const scope=drawingScope('gold','1h'),d={id:'arc-conflict',type:'arc',anchors:[{time:1780000000000,price:1}]};await a.setDrawings(scope,{drawings:[d]});await a.sync();await b.sync();const previous=b.drawings(scope),baseRevs=b.revisions(scope);await a.setDrawings(scope,{drawings:[{...d,anchors:[{time:1780000000000,price:2}]}]});await a.sync();await b.sync();await b.setDrawings(scope,{drawings:[{...d,anchors:[{time:1780000000000,price:3}]}]},{previous,baseRevs});await b.sync();assert.equal(b.conflicts.size,1);assert.equal(b.drawings(scope).drawings[0].anchors[0].price,2);await b.resolve([...b.conflicts.keys()][0],'remote');assert.equal(b.conflicts.size,0);
});
test('conflict resolution rejects a changed server revision without overwriting it',async t=>{
  const f=await fixture(t),a=await f.client(),b=await f.client();await f.connect(a);await f.connect(b);await a.putNote(note('base'));await a.sync();await b.sync();await a.putNote(note('remote'));await b.putNote(note('local'));await a.sync();await b.sync();const conflictId=[...b.conflicts.keys()][0],expectedRev=b.entities.get('note:shared-note-1').rev;await a.putNote(note('newest'));await a.sync();await assert.rejects(b.request('resolve',{conflictId,expectedRev,choice:'local',deviceId:b.meta.deviceId}),/又有更新/);await b.sync();assert.equal(b.list('note')[0].body,'newest');assert.equal(b.conflicts.size,1);
});
test('disconnect and reconnect to same server keeps base revisions and avoids false conflicts',async t=>{const f=await fixture(t),a=await f.client();await f.connect(a);await a.putNote(note('before'));await a.sync();await a.disconnect();await a.putNote(note('while disconnected'));await f.connect(a);assert.equal(a.conflicts.size,0);assert.equal(a.list('note')[0].body,'while disconnected');assert.equal(a.status().pending,0);});
test('conflicting drawing copies have independent IDs and preserve images / styles',async t=>{const f=await fixture(t),a=await f.client(),b=await f.client();await f.connect(a);await f.connect(b);const scope=drawingScope('btc','1h'),d={id:'image-one',type:'image',anchors:[],props:{src:'data:image/png;base64,dGVzdA=='},style:{lineColor:'#00ff00'}};await a.setDrawings(scope,{drawings:[d]});await a.sync();await b.sync();await a.setDrawings(scope,{drawings:[{...d,visible:false}]});await b.setDrawings(scope,{drawings:[{...d,locked:true}]});await a.sync();await b.sync();await b.resolve([...b.conflicts.keys()][0],'both');await a.sync();const values=a.drawings(scope).drawings;assert.equal(values.length,2);assert.equal(new Set(values.map(d=>d.id)).size,2);assert.ok(values.every(v=>v.props.src===d.props.src&&v.style.lineColor==='#00ff00'));});

test('old period records remain shared without copying; deletion survives reload and two-device sync',async t=>{
 const f=await fixture(t),factory=new IDBFactory(),a=await f.client(factory),b=await f.client();await f.connect(a);await f.connect(b);
 const old='btc:1h:binance',scope=drawingScope('btc','1d','binance'),d={id:'legacy-line',type:'trendline',anchors:[{time:1780000000000,price:5}]};
 await a.set(drawingEntity(old,d));await a.sync();await b.sync();assert.equal(b.drawings(scope).drawings.length,1);
 const before=b.drawings(scope);await b.setDrawings(scope,{drawings:[]},{previous:before});await b.sync();await a.sync();assert.equal(a.drawings(scope).drawings.length,0);assert.equal(a.entities.get(drawingEntity(old,d).id).deleted,true);
 await a.close();const reopened=await f.client(factory);assert.equal(reopened.drawings(scope).drawings.length,0);await reopened.migrate({drawings:{'global:0:btc:1h:binance':{drawings:[d]}}});
 // New-format users have already migrated legacy localStorage. A repeated migration
 // must not overwrite a synced tombstone even for older installations.
 assert.equal(reopened.drawings(scope).drawings.length,0);
});
test('conflicting legacy period drawing IDs keep both variants and stable aliases after deletion',async t=>{
 const f=await fixture(t),a=await f.client(),d={id:'same-id',type:'arc',anchors:[{time:10,price:1}]};await a.set(drawingEntity('btc:1h:auto',d));await a.set(drawingEntity('btc:1d:auto',{...d,anchors:[{time:10,price:2}]}));const scope=drawingScope('btc','1w'),doc=a.drawings(scope);assert.equal(doc.drawings.length,2);assert.notEqual(doc.drawings[0].id,doc.drawings[1].id);
 await a.setDrawings(scope,{drawings:[doc.drawings[1]]},{previous:doc});assert.deepEqual(a.drawings(scope).drawings,[doc.drawings[1]]);
});
test('unsupported watchlist upload does not block drawings/notes on an older server',async t=>{
 const f=await fixture(t),a=await f.client();await f.connect(a);a.meta.supportedKinds=['drawing','note'];let sent=[];
 const request=a.request.bind(a);a.request=async(p,b,...rest)=>{if(p==='exchange')sent.push(...b.operations);const result=await request(p,b,...rest);delete result.supportedKinds;return result;};
 await a.set({id:'watchlist:state',kind:'watchlist',scope:'watchlist',value:{updatedAt:1,groups:['A']},deleted:false});await a.putNote(note('kept moving'));await a.sync();assert.equal(a.error,'');assert.equal(a.outbox.size,1);assert.equal(sent.some(o=>o.kind==='watchlist'),false);assert.equal(sent.some(o=>o.kind==='note'),true);
});
test('watchlist conflict preserves both payloads until a deliberate resolution',async t=>{
 const f=await fixture(t),a=await f.client(),b=await f.client();await f.connect(a);await f.connect(b);const e=value=>({id:'watchlist:state',kind:'watchlist',scope:'watchlist',deleted:false,value});await a.set(e({groups:['base']}));await a.sync();await b.sync();await a.set(e({groups:['A']}));await b.set(e({groups:['B']}));await a.sync();await b.sync();assert.equal(b.conflicts.size,1);assert.deepEqual([...b.conflicts.values()][0].local.value.groups,['B']);await b.resolve([...b.conflicts.keys()][0],'local');await a.sync();assert.deepEqual(a.list('watchlist')[0].groups,['B']);
});

test('local pairing can use an explicit target file; app CORS still requires a bearer',async t=>{
 const directory=await mkdtemp(path.join(os.tmpdir(),'guanlan-pair-')),pairingFile=path.join(directory,'target.json'),token='test-token-for-personal-server-123456';await writeFile(pairingFile,JSON.stringify({url:'https://personal.example',token}));
 const service=await createSyncService({directory,allowLocalPairing:true,pairingFile}),server=http.createServer((req,res)=>void service.handle(req,res,new URL(req.url,'http://localhost')));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>server.close(r));service.close();await rm(directory,{recursive:true,force:true});});const url=`http://127.0.0.1:${server.address().port}`;
 const pair=await fetch(url+'/api/sync/pairing',{method:'POST',headers:{'Content-Type':'application/json',Origin:url},body:'{}'});assert.equal(pair.status,200);assert.deepEqual(await pair.json(),{ok:true,url:'https://personal.example',token});
 const cross=await fetch(url+'/api/sync/pairing',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://other.example'},body:'{}'});assert.equal(cross.status,403);
 const forbidden=await fetch(url+'/api/sync/status',{headers:{Origin:'guanlan://app'}});assert.equal(forbidden.status,401);assert.equal(forbidden.headers.get('Access-Control-Allow-Origin'),'guanlan://app');
 await writeFile(pairingFile,JSON.stringify({url:'https://user:password@personal.example',token}));assert.equal((await fetch(url+'/api/sync/pairing',{method:'POST',headers:{'Content-Type':'application/json',Origin:url},body:'{}'})).status,500);
});

test('legacy drawing aliases preserve alert and AI parent references without rewriting stored IDs',async t=>{
 const f=await fixture(t),c=await f.client(),scope=drawingScope('btc','1h','auto');for(const period of ['1h','1d']){await c.set(drawingEntity(`btc:${period}:auto`,{id:'same',type:'pricealert',props:{alertDrawingId:'same',aiResearch:{drawingId:'same'}}}));await c.set(drawingEntity(`btc:${period}:auto`,{id:'event-'+period,type:'ainews',props:{event:{drawingId:'same'}}}));}
 const before=c.drawings(scope),alert=before.drawings.find(d=>d.id.endsWith('btc%3A1h%3Aauto')),event=before.drawings.find(d=>d.id==='event-1h');assert.equal(alert.props.alertDrawingId,alert.id);assert.equal(event.props.event.drawingId,alert.id);
 alert.props.status='changed';await c.setDrawings(scope,before);const raw=c.entities.get(drawingEntity('btc:1h:auto',{id:'same'}).id);assert.equal(raw.value.id,'same');assert.equal(raw.value.props.alertDrawingId,'same');assert.equal(raw.value.props.aiResearch.drawingId,'same');
});

import {DatabaseSync} from 'node:sqlite';
import {mkdir,readFile,writeFile,chmod} from 'node:fs/promises';
import {randomBytes,randomUUID,timingSafeEqual,createHash} from 'node:crypto';
import path from 'node:path';
import {validEntity,SYNC_VERSION,stableJSON} from './prototype/sync-protocol.js';

const fail=(message,status=400)=>Object.assign(Error(message),{status});
const exact=(a,b)=>{const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&timingSafeEqual(x,y);};
export async function createSyncService({directory=path.resolve('data/personal-sync'),allowLocalPairing=false,pairingFile=process.env.GUANLAN_PAIRING_FILE,authorizeSession=()=>false}={}){
  await mkdir(directory,{recursive:true,mode:0o700});await chmod(directory,0o700);
  const authPath=path.join(directory,'access.json');let auth;
  try{auth=JSON.parse(await readFile(authPath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw Error('同步服务配置无法读取');auth={serverId:randomUUID(),token:randomBytes(32).toString('base64url')};await writeFile(authPath,JSON.stringify(auth),{flag:'wx',mode:0o600});}
  if(!auth.serverId||!auth.token)throw Error('同步服务配置无效');await chmod(authPath,0o600);
  const db=new DatabaseSync(path.join(directory,'workspace.sqlite'));await chmod(path.join(directory,'workspace.sqlite'),0o600);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS clock(id INTEGER PRIMARY KEY CHECK(id=1),seq INTEGER NOT NULL);
    INSERT OR IGNORE INTO clock VALUES(1,0);
    CREATE TABLE IF NOT EXISTS entities(id TEXT PRIMARY KEY,kind TEXT NOT NULL,scope TEXT NOT NULL,value TEXT,deleted INTEGER NOT NULL,rev INTEGER NOT NULL,device TEXT NOT NULL,updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS entities_rev ON entities(rev);
    CREATE TABLE IF NOT EXISTS receipts(op TEXT PRIMARY KEY,device TEXT NOT NULL,result TEXT NOT NULL,digest TEXT);
    CREATE TABLE IF NOT EXISTS conflicts(id TEXT PRIMARY KEY,entity TEXT NOT NULL,local TEXT NOT NULL,remote TEXT,device TEXT NOT NULL,created INTEGER NOT NULL,resolved INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,name TEXT NOT NULL,lastSeen INTEGER NOT NULL);`);
  if(!db.prepare('PRAGMA table_info(receipts)').all().some(c=>c.name==='digest'))db.exec('ALTER TABLE receipts ADD COLUMN digest TEXT');
  const get=id=>unpack(db.prepare('SELECT * FROM entities WHERE id=?').get(id));
  const next=()=>{db.exec('UPDATE clock SET seq=seq+1 WHERE id=1');return Number(db.prepare('SELECT seq FROM clock WHERE id=1').get().seq);};
  const unpack=r=>r?{id:r.id,kind:r.kind,scope:r.scope,value:r.value?JSON.parse(r.value):null,deleted:!!r.deleted,rev:Number(r.rev),deviceId:r.device,updatedAt:Number(r.updated)}:null;
  function write(entity,device){const rev=next(),updatedAt=Date.now();db.prepare('INSERT OR REPLACE INTO entities VALUES(?,?,?,?,?,?,?,?)').run(entity.id,entity.kind,entity.scope,entity.deleted?null:JSON.stringify(entity.value),Number(entity.deleted),rev,device,updatedAt);return {id:entity.id,kind:entity.kind,scope:entity.scope,deleted:entity.deleted,value:entity.deleted?null:entity.value,rev,deviceId:device,updatedAt};}
  function unresolved(){return db.prepare('SELECT * FROM conflicts WHERE resolved=0 ORDER BY created').all().map(r=>({id:r.id,entityId:r.entity,local:JSON.parse(r.local),remote:r.remote?JSON.parse(r.remote):null,deviceId:r.device,createdAt:r.created}));}
  function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}
  function exchange(input){
    if(input.version!==SYNC_VERSION||typeof input.deviceId!=='string'||!/^[\w-]{8,100}$/.test(input.deviceId)||!Number.isSafeInteger(input.cursor)||input.cursor<0||!Array.isArray(input.operations)||input.operations.length>100)throw fail('同步请求格式无效');
    if(input.serverId&&input.serverId!==auth.serverId)throw fail('服务器身份已改变，请重新连接并合并资料',409);
    return transaction(()=>{
      db.prepare('INSERT OR REPLACE INTO devices VALUES(?,?,?)').run(input.deviceId,String(input.deviceName||'未命名设备').slice(0,100),Date.now());
      const acknowledgements=[];
      for(const op of input.operations){
        if(!/^[\w-]{8,100}$/.test(op.opId)||!Number.isSafeInteger(op.baseRev)||op.baseRev<0)throw fail('操作编号或版本无效');validEntity(op);
        const digest=createHash('sha256').update(stableJSON(op)).digest('hex');
        const old=db.prepare('SELECT device,result,digest FROM receipts WHERE op=?').get(op.opId);
        if(old){if(old.device!==input.deviceId||old.digest&&old.digest!==digest)throw fail('操作编号冲突',409);acknowledgements.push(JSON.parse(old.result));continue;}
        const current=get(op.id);if(current&&(current.kind!==op.kind||current.scope!==op.scope))throw fail('记录归属不能改变');
        let answer;
        if((current?.rev||0)!==op.baseRev){
          const local={id:op.id,kind:op.kind,scope:op.scope,value:op.value,deleted:op.deleted};
          db.prepare('INSERT INTO conflicts(id,entity,local,remote,device,created) VALUES(?,?,?,?,?,?)').run(op.opId,op.id,JSON.stringify(local),JSON.stringify(current),input.deviceId,Date.now());
          next();answer={opId:op.opId,status:'conflict',record:current,conflictId:op.opId};
        }else answer={opId:op.opId,status:'accepted',record:write(op,input.deviceId)};
        db.prepare('INSERT INTO receipts(op,device,result,digest) VALUES(?,?,?,?)').run(op.opId,input.deviceId,JSON.stringify(answer),digest);acknowledgements.push(answer);
      }
      const rows=db.prepare('SELECT * FROM entities WHERE rev>? ORDER BY rev LIMIT 501').all(input.cursor),hasMore=rows.length>500;
      const changes=rows.slice(0,500).map(unpack),cursor=hasMore?changes.at(-1).rev:Number(db.prepare('SELECT seq FROM clock WHERE id=1').get().seq);
      return {ok:true,version:SYNC_VERSION,supportedKinds:['drawing','note','watchlist'],serverId:auth.serverId,acknowledgements,changes,cursor,hasMore,conflicts:unresolved()};
    });
  }
  function resolve(input){
    if(!['local','remote','both'].includes(input.choice)||typeof input.conflictId!=='string'||typeof input.deviceId!=='string')throw fail('冲突处理请求无效');
    return transaction(()=>{
      const conflict=db.prepare('SELECT * FROM conflicts WHERE id=? AND resolved=0').get(input.conflictId);if(!conflict)throw fail('冲突已处理，请刷新',409);
      const current=get(conflict.entity),local=JSON.parse(conflict.local);
      if((current?.rev||0)!==input.expectedRev)throw fail('服务器内容又有更新，请先同步后重新选择',409);
      let record=null;
      if(input.choice==='local')record=write(local,input.deviceId);
      if(input.choice==='both'){
        if(local.kind==='watchlist')throw fail('自选列表冲突请选择本机或服务器版本');
        if(local.deleted)throw fail('删除操作不能另存副本，请选择保留服务器内容或确认删除');
        const suffix=randomUUID(),value=structuredClone(local.value);value.id=suffix;
        if(local.kind==='note')value.title=`${value.title||'笔记'}（冲突副本）`;
        record=write({...local,id:local.kind==='note'?`note:${suffix}`:`drawing:${encodeURIComponent(local.scope)}:${suffix}`,value},input.deviceId);
      }
      db.prepare('UPDATE conflicts SET resolved=1 WHERE id=?').run(input.conflictId);next();return {ok:true,record};
    });
  }
  async function handle(req,res,url){
    if(!url.pathname.startsWith('/api/sync/'))return false;
    const origin=req.headers.origin;
    const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};
    // Pairing uses an explicit bearer token; browsers never send cookies here.
    if(origin&&(/^https?:\/\//.test(origin)||origin==='guanlan://app'))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, POST, OPTIONS'});
    const send=(status,value)=>{res.writeHead(status,headers);res.end(JSON.stringify(value));};
    try{
      if(req.method==='OPTIONS'){send(204,{});return true;}
      if(url.pathname==='/api/sync/pairing'){
        const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress)&&/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host||'');
        if(!allowLocalPairing||!local||req.method!=='POST'||req.headers['sec-fetch-site']==='cross-site'||origin&&origin!==`http://${req.headers.host}`)throw fail('配对信息只能在本机工作台读取',403);
        if(!/^application\/json/.test(req.headers['content-type']||''))throw fail('需要 JSON 请求',415);
        if(pairingFile){
          let target;try{target=JSON.parse(await readFile(path.resolve(pairingFile),'utf8'));const u=new URL(target.url);if(u.username||u.password||u.search||u.hash||!['','/'].includes(u.pathname)||!(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))||typeof target.token!=='string'||target.token.length<20)throw Error();target.url=u.origin;}catch{throw fail('预配置的同步服务器配对文件无效',500);}
          send(200,{ok:true,url:target.url,token:target.token});
        }else send(200,{ok:true,serverId:auth.serverId,token:auth.token});return true;
      }
      if(!exact(req.headers.authorization,`Bearer ${auth.token}`)&&!authorizeSession(req))throw fail('同步密钥无效或尚未配置',401);
      if(req.method==='GET'&&url.pathname==='/api/sync/status'){send(200,{ok:true,version:1,supportedKinds:['drawing','note','watchlist'],serverId:auth.serverId,devices:db.prepare('SELECT id,name,lastSeen FROM devices').all(),conflicts:unresolved().length});return true;}
      if(req.method!=='POST'||!/^application\/json/.test(req.headers['content-type']||''))throw fail('需要 JSON POST 请求',405);
      let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>12_000_000)throw fail('同步批次超过 12 MB',413);}
      const input=JSON.parse(body);
      if(url.pathname==='/api/sync/exchange')send(200,exchange(input));else if(url.pathname==='/api/sync/resolve')send(200,resolve(input));else throw fail('同步接口不存在',404);
    }catch(e){send(e.status||400,{ok:false,error:{message:e.status?e.message:'同步请求或记录格式无效'}});}return true;
  }
  return {handle,exchange,resolve,authorizeBearer:req=>exact(req.headers.authorization,`Bearer ${auth.token}`),info:()=>({serverId:auth.serverId}),close(){db.close();}};
}


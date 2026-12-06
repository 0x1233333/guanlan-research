import { isWorkspaceOrigin } from '../request-access.mjs';
import {readFile,writeFile,mkdir,rename,chmod} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {MarketError,nowSeconds} from './common.mjs';
import {normalizeCustomConfig,fetchCustomProvider} from './custom-provider.mjs';
import {fetchCustomSearch,filterCustomSearch} from './custom-search.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dataRoot=process.env.GUANLAN_DATA_DIR||path.join(root,'data');
export function createCustomSourceService({storagePath=path.join(dataRoot,'custom-sources.json'),keyPath=path.join(dataRoot,'custom-sources.key'),fetcher=fetch,onChange=()=>{}}={}){
  let records=[],key,initPromise,chain=Promise.resolve();const listeners=new Set([onChange]),searchCache=new Map(),searchPending=new Map();
  async function init(){if(!initPromise)initPromise=(async()=>{
    try{const value=JSON.parse(await readFile(storagePath,'utf8'));if(value.version!==1||!Array.isArray(value.sources))throw Error();records=value.sources;for(const r of records){const normalized=normalizeCustomConfig(r,r.id);r.timeframes=normalized.timeframes;}}catch(e){if(e.code!=='ENOENT')throw new MarketError('CUSTOM_STORAGE','第三方配置文件无法读取；未覆盖已有文件');}
    try{key=await readFile(keyPath);if(key.length!==32)throw Error();}catch(e){if(e.code!=='ENOENT')throw new MarketError('CUSTOM_STORAGE','本机密钥文件无效');if(records.some(r=>r.sealedSecret))throw new MarketError('CUSTOM_STORAGE','本机加密密钥缺失，不能解密已有来源');}
  })();return initPromise;}
  async function ensureKey(){if(key)return key;await mkdir(path.dirname(keyPath),{recursive:true,mode:0o700});const value=randomBytes(32);try{await writeFile(keyPath,value,{flag:'wx',mode:0o600});key=value;}catch(e){if(e.code!=='EEXIST')throw e;key=await readFile(keyPath);if(key.length!==32)throw new MarketError('CUSTOM_STORAGE','本机密钥文件无效');}return key;}
  async function seal(secret){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',await ensureKey(),iv),encrypted=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);return {iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:encrypted.toString('base64')};}
  function unseal(record){if(!record.sealedSecret)return '';try{const d=createDecipheriv('aes-256-gcm',key,Buffer.from(record.sealedSecret.iv,'base64'));d.setAuthTag(Buffer.from(record.sealedSecret.tag,'base64'));return Buffer.concat([d.update(Buffer.from(record.sealedSecret.data,'base64')),d.final()]).toString('utf8');}catch{throw new MarketError('CUSTOM_STORAGE','无法解密此来源密钥，请重新输入');}}
  function publicRecord(r){const {sealedSecret,...rest}=r;return {...structuredClone(rest),auth:{...r.auth,hasSecret:Boolean(sealedSecret)}};}
  async function persist(next){await mkdir(path.dirname(storagePath),{recursive:true,mode:0o700});const temp=`${storagePath}.${randomBytes(5).toString('hex')}.tmp`;await writeFile(temp,JSON.stringify({version:1,sources:next},null,2),{mode:0o600});await rename(temp,storagePath);await chmod(storagePath,0o600);records=next;searchCache.clear();for(const listener of listeners)listener();}
  function mutate(fn){const op=chain.catch(()=>{}).then(async()=>{await init();return fn();});chain=op.catch(()=>{});return op;}
  const find=id=>{const r=records.find(s=>s.id===id);if(!r)throw new MarketError('CUSTOM_NOT_FOUND','第三方来源不存在',404);return r;};
  async function list(){await init();return records.map(publicRecord);}
  async function save(input,id){return mutate(async()=>{
    const previous=id?find(id):null;if(!previous&&records.length>=24)throw new MarketError('CUSTOM_LIMIT','最多保存 24 个第三方来源',400);
    id||=`custom_${randomBytes(8).toString('hex')}`;const config=normalizeCustomConfig(input,id);
    if(previous?.sealedSecret&&config.baseURL!==previous.baseURL&&input.auth?.secret===undefined&&config.auth.type!=='none')throw new MarketError('CUSTOM_ORIGIN_CHANGED','目标主机已改变；请重新输入密钥，或明确清除认证',400);
    let sealedSecret=previous?.sealedSecret||null;
    if(config.auth.type==='none'||input.auth?.secret===null)sealedSecret=null;
    else if(input.auth?.secret!==undefined)sealedSecret=input.auth.secret?await seal(input.auth.secret):sealedSecret;
    if(config.auth.type!=='none'&&!sealedSecret&&config.enabled)throw new MarketError('CUSTOM_AUTH_MISSING','启用此认证方式需要密钥；清除密钥时请先停用或改为无认证',400);
    const record={...config,sealedSecret,revision:(previous?.revision||0)+1,createdAt:previous?.createdAt||nowSeconds(),updatedAt:nowSeconds(),lastCheck:null};
    await persist(previous?records.map(r=>r.id===id?record:r):[...records,record]);return publicRecord(record);
  });}
  async function remove(id){return mutate(async()=>{find(id);await persist(records.filter(r=>r.id!==id));return {ok:true};});}
  async function test(id,{assetId,timeframe,signal}={}){
    await init();const r=structuredClone(find(id));assetId||=r.mappings[0].assetId;timeframe||=r.timeframes.includes('1h')?'1h':r.timeframes[0];let result,check;
    try{result=await fetchCustomProvider(r,{asset:assetId,timeframe,limit:10,secret:unseal(r),fetcher,signal});check={ok:true,time:nowSeconds(),assetId,timeframe,bars:result.bars.length,from:result.bars[0].time,to:result.bars.at(-1).time,price:result.quote.price,delay:result.delay,volumeKind:result.metadata.volumeKind??null};}
    catch(e){if(signal?.aborted)throw new MarketError('CUSTOM_CANCELLED','连接验证已取消；保留原验证状态',499);check={ok:false,time:nowSeconds(),assetId,timeframe,error:{code:e.code||'CUSTOM_FAILURE',message:e instanceof MarketError?e.message:'第三方连接验证失败'}};}
    if(check.ok&&r.search?.enabled){
      try{const found=filterCustomSearch(await fetchCustomSearch(r,{query:r.search.testQuery,secret:unseal(r),fetcher,signal}),r,r.search.testQuery);
        check.search={ok:found.results.length>0,query:r.search.testQuery,count:found.results.length,skipped:found.skipped,samples:found.results.slice(0,5).map(({asset})=>({symbol:asset.symbol,name:asset.name,exchange:asset.exchange})),...(!found.results.length?{error:{code:'CUSTOM_SEARCH_EMPTY',message:'搜索验证没有匹配结果，请修改验证关键词、字段映射或过滤条件'}}:{})};
      }catch(e){if(signal?.aborted)throw new MarketError('CUSTOM_CANCELLED','连接验证已取消；保留原验证状态',499);check.search={ok:false,error:{code:e.code||'CUSTOM_SEARCH_FAILURE',message:e instanceof MarketError?e.message:'搜索验证失败'}};}
    }
    await mutate(async()=>{const current=records.find(s=>s.id===id);if(!current||current.revision!==r.revision)throw new MarketError('CUSTOM_CHANGED','验证期间配置已修改或删除，请重新验证',409);await persist(records.map(s=>s.id===id?{...s,lastCheck:check}:s));});
    return {ok:check.ok,source:publicRecord(find(id)),result:check};
  }
  async function enabled(){await init();return records.filter(r=>r.enabled&&r.lastCheck?.ok).map(publicRecord);}
  async function fetchBars(id,options){await init();const r=structuredClone(find(id));if(!r.enabled||!r.lastCheck?.ok)throw new MarketError('CUSTOM_DISABLED','第三方来源未启用或尚未通过连接验证',400);return fetchCustomProvider(r,{...options,secret:unseal(r),fetcher});}
  async function search(id,{query}={}){
    await init();const r=structuredClone(find(id));
    if(!r.enabled||!r.lastCheck?.ok||!r.search?.enabled||!r.lastCheck.search?.ok)throw new MarketError('CUSTOM_SEARCH_DISABLED','第三方搜索未启用或尚未通过验证',400);
    if(typeof query!=='string'||!query.trim()||query.length>80||/[\x00-\x1f\x7f]/.test(query))throw new MarketError('INVALID_SEARCH','搜索内容须为 1–80 个字符',400);
    const cacheKey=JSON.stringify([id,r.revision,r.search.mode==='catalog'?'':query]),cached=searchCache.get(cacheKey),ttl=r.search.mode==='catalog'?300000:60000;
    let value=cached&&Date.now()-cached.fetchedAt<ttl?cached:null;
    if(!value){
      let task=searchPending.get(cacheKey);
      if(!task){task=fetchCustomSearch(r,{query,secret:unseal(r),fetcher});searchPending.set(cacheKey,task);}
      try{value=await task;}finally{if(searchPending.get(cacheKey)===task)searchPending.delete(cacheKey);}
    }
    const current=records.find(s=>s.id===id);
    if(!current||current.revision!==r.revision||!current.enabled||!current.lastCheck?.search?.ok)throw new MarketError('CUSTOM_CHANGED','搜索期间配置已修改、停用或删除，请重新搜索',409);
    searchCache.set(cacheKey,value);if(searchCache.size>64)searchCache.delete(searchCache.keys().next().value);
    return structuredClone(filterCustomSearch(value,r,query));
  }
  async function handle(req,res,url){
    if(url.pathname!=='/api/data-sources'&&!url.pathname.startsWith('/api/data-sources/'))return false;
    const reply=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
    try{
      const parts=url.pathname.split('/').filter(Boolean),id=parts[2],action=parts[3];if(parts.length>4||(id&&!/^custom_[a-f0-9]{16}$/.test(id)))throw new MarketError('CUSTOM_ROUTE','无效数据源地址',404);
      if(req.method==='GET'&&!action){const items=await list();const source=id?items.find(r=>r.id===id):null;if(id&&!source)throw new MarketError('CUSTOM_NOT_FOUND','来源不存在',404);reply(200,id?{ok:true,source}:{ok:true,sources:items});return true;}
      if(!isWorkspaceOrigin(req)||!String(req.headers['content-type']||'').startsWith('application/json'))throw new MarketError('CUSTOM_ORIGIN','配置操作仅接受当前工作台的 JSON 请求',403);
      let text='';for await(const chunk of req){text+=chunk;if(text.length>64000)throw new MarketError('CUSTOM_SIZE','配置请求过大',413);}let body;try{body=JSON.parse(text||'{}');}catch{throw new MarketError('CUSTOM_CONFIG','请求不是有效 JSON',400);}
      if(req.method==='POST'&&!id){reply(201,{ok:true,source:await save(body)});return true;}
      if(req.method==='PUT'&&id&&!action){reply(200,{ok:true,source:await save(body,id)});return true;}
      if(req.method==='DELETE'&&id&&!action){reply(200,await remove(id));return true;}
      if(req.method==='POST'&&id&&action==='test'){const controller=new AbortController();const abort=()=>{if(!res.writableEnded)controller.abort();};res.on('close',abort);try{reply(200,await test(id,{...body,signal:controller.signal}));}finally{res.off('close',abort);}return true;}
      throw new MarketError('METHOD_NOT_ALLOWED','不支持此操作',405);
    }catch(error){reply(error.status||500,{ok:false,error:{code:error.code||'CUSTOM_STORAGE',message:error instanceof MarketError?error.message:'第三方配置操作失败，未返回内部路径或上游敏感正文'}});}return true;
  }
  return {init,list,save,remove,test,enabled,fetchBars,search,handle,onChange(fn){listeners.add(fn);return()=>listeners.delete(fn);}};
}
export const customSources=createCustomSourceService();
export const handleDataSourceRequest=(req,res,url)=>customSources.handle(req,res,url);

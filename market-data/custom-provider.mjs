import { MarketError, finite, validateBars, quoteFromBars, nowSeconds } from './common.mjs';
import { TIMEFRAMES, ASSETS } from './catalog.mjs';
import {isIP} from 'node:net';

const field=(value,max=120)=>typeof value==='string'&&!/[\x00-\x1f]/.test(value)&&value.length<=max?value.trim():'';
const fail=message=>{throw new MarketError('CUSTOM_CONFIG',message,400);};
const localHost=h=>h==='localhost'||h==='[::1]'||(isIP(h)===4&&(/^127\./.test(h)||/^10\./.test(h)||/^192\.168\./.test(h)||/^172\.(1[6-9]|2\d|3[01])\./.test(h)))||(isIP(h.replace(/^\[|\]$/g,''))===6&&/^\[(?:fc|fd)/i.test(h))||h.endsWith('.local');
export function normalizeCustomConfig(input,id){
  if(!input||typeof input!=='object'||Array.isArray(input))fail('配置必须是 JSON 对象');
  const name=field(input.name,80);if(!name)fail('请输入数据源名称');
  let base;try{base=new URL(input.baseURL);}catch{fail('baseURL 必须是完整 HTTP(S) 地址');}
  if(!['http:','https:'].includes(base.protocol)||base.username||base.password||base.search||base.hash||base.pathname!=='/')fail('baseURL 只能包含协议、主机与端口；路径另填，禁止 URL 内含密钥');
  if(/^169\.254\./.test(base.hostname)||base.hostname==='metadata.google.internal'||base.hostname==='[::]')fail('不支持此主机');
  if(base.protocol==='http:'&&!(input.allowInsecureLocal===true&&localHost(base.hostname)))fail('远端接口必须 HTTPS；本机/私有局域网 HTTP 需明确勾选允许');
  const route=field(input.path,300);if(!route.startsWith('/')||route.startsWith('//')||/[?#\\]/.test(route)||/^[a-z]+:/i.test(route))fail('path 必须是同一主机下的绝对路径，不含查询或片段');
  const endpoint=new URL(route,base);if(endpoint.origin!==base.origin)fail('接口路径不得更改主机');
  const format=input.format||'standard-v1';if(!['standard-v1','binance-klines-v1'].includes(format))fail('仅支持标准 JSON 或 Binance Klines 格式');
  const authType=input.auth?.type||'none';if(!['none','bearer','header'].includes(authType))fail('认证仅支持无认证、Bearer 或自定义请求头');
  const headerName=authType==='bearer'?'Authorization':authType==='header'?field(input.auth?.headerName,80):'';
  if(authType==='header'&&(!/^[A-Za-z][A-Za-z0-9-]{0,79}$/.test(headerName)||/^(host|cookie|origin|referer|connection|content-length|transfer-encoding|proxy-.*|sec-.*)$/i.test(headerName)))fail('此认证请求头名称不受支持');
  const secret=input.auth?.secret;if(secret!==undefined&&secret!==null&&(typeof secret!=='string'||secret.length>8192||/[\r\n\x00]/.test(secret)))fail('密钥格式无效');
  const timeoutMs=Number(input.timeoutMs??12000),maxBars=Number(input.maxBars??1000);if(!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>30000)fail('超时须为 1000–30000 毫秒');if(!Number.isInteger(maxBars)||maxBars<2||maxBars>1000)fail('单次最大柱数须为 2–1000');
  const timeframes=input.timeframes??TIMEFRAMES;if(!Array.isArray(timeframes)||!timeframes.length||timeframes.some(t=>!TIMEFRAMES.includes(t)))fail('请选择受支持的周期');
  const timeframeMap={};for(const t of timeframes){const v=field(input.timeframeMap?.[t]??t,30);if(!v)fail('周期映射必须是短字符串');timeframeMap[t]=v;}
  if(format==='binance-klines-v1'&&timeframes.some(t=>timeframeMap[t]!==t))fail('Binance 格式的周期必须保持规范名称，避免把其他周期错误标注为当前周期');
  if(input.query!==undefined&&(!input.query||typeof input.query!=='object'||Array.isArray(input.query)))fail('query 必须是 JSON 对象');
  if(input.timeframeMap!==undefined&&(!input.timeframeMap||typeof input.timeframeMap!=='object'||Array.isArray(input.timeframeMap)))fail('timeframeMap 必须是 JSON 对象');
  const query={symbol:'symbol',timeframe:format==='binance-klines-v1'?'interval':'timeframe',limit:'limit',from:'from',to:'to',...input.query};
  for(const key of Object.keys(query)){if(!['symbol','timeframe','limit','from','to'].includes(key)||!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(query[key]))fail('query 只能映射 symbol/timeframe/limit/from/to 参数名');}
  if(new Set(Object.values(query)).size!==5)fail('查询参数名不能重复');
  if(!Array.isArray(input.mappings)||!input.mappings.length||input.mappings.length>32)fail('需要 1–32 条标的映射');
  const seen=new Set(),mappings=input.mappings.map(m=>{
    let assetId=field(m.assetId,100);const symbol=field(m.symbol,100);if(!symbol||!assetId)fail('每条映射需要 assetId 与 symbol');
    const known=ASSETS.find(a=>a.id===assetId);let asset=null;
    if(!known){
      if(assetId.startsWith('new:')){const slug=assetId.slice(4);if(!/^[a-z0-9][a-z0-9_-]{0,30}$/.test(slug))fail('新资产格式为 new:小写字母数字短名');assetId=`${id}_${slug}`;}
      if(!assetId.startsWith(id+'_')||!/^[a-z0-9_-]+$/.test(assetId))fail('未知资产必须使用 new:短名，或当前源已保存的资产 ID');
      const d=m.asset||{},name=field(d.name,80),displaySymbol=field(d.symbol||symbol,40),decimals=Number(d.decimals??2);
      if(!name||!displaySymbol||!Number.isInteger(decimals)||decimals<0||decimals>10)fail('新资产需要名称、显示符号与 0–10 位小数');
      asset={id:assetId,name,symbol:displaySymbol,market:field(d.market||'custom',30),exchange:field(d.exchange||'自定义',40),color:/^#[a-f\d]{6}$/i.test(d.color||'')?d.color:'#6fa8ff',decimals,currency:field(d.currency||'',12)};
    }
    if(seen.has(assetId))fail('一个源不能重复映射同一资产');seen.add(assetId);return {assetId,symbol,asset};
  });
  return {id,name,baseURL:base.origin,path:endpoint.pathname,format,auth:{type:authType,headerName},timeoutMs,maxBars,timeframes:[...new Set(timeframes)],timeframeMap,query,mappings,enabled:input.enabled!==false,allowInsecureLocal:input.allowInsecureLocal===true,supportsRange:format==='standard-v1'&&input.supportsRange===true};
}
async function boundedJSON(response){
  if(Number(response.headers.get('content-length'))>4_000_000)throw new MarketError('CUSTOM_SIZE','第三方响应超出 4MB 限制');
  const reader=response.body?.getReader();if(!reader)throw new MarketError('CUSTOM_FORMAT','第三方没有返回 JSON 正文');let size=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4_000_000){await reader.cancel();throw new MarketError('CUSTOM_SIZE','第三方响应超出 4MB 限制');}chunks.push(value);}}catch(e){if(e instanceof MarketError)throw e;throw new MarketError('CUSTOM_NETWORK','第三方响应中断或超时');}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new MarketError('CUSTOM_FORMAT','第三方没有返回有效 JSON');}
}
export async function fetchCustomProvider(config,{asset,timeframe,limit,from,to,signal,secret='',fetcher=fetch}={}){
  const mapping=config.mappings.find(m=>m.assetId===asset);if(!mapping)throw new MarketError('SOURCE_UNSUPPORTED','此第三方来源没有该标的映射',400);
  if(!config.timeframes.includes(timeframe))throw new MarketError('SOURCE_TIMEFRAME','此第三方来源未配置该周期',400);
  const url=new URL(config.path,config.baseURL),parameters=config.query,requestLimit=Math.min(limit,config.maxBars);
  url.searchParams.set(parameters.symbol,mapping.symbol);url.searchParams.set(parameters.timeframe,config.timeframeMap[timeframe]);url.searchParams.set(parameters.limit,String(requestLimit));
  if(config.supportsRange){for(const [key,value]of Object.entries({from,to})){if(value!==undefined){if(!Number.isFinite(Number(value))||Number(value)<0)throw new MarketError('INVALID_RANGE','范围必须为 Unix 秒',400);url.searchParams.set(parameters[key],String(Number(value)));}}}
  if(config.supportsRange&&from!==undefined&&to!==undefined&&Number(to)<=Number(from))throw new MarketError('INVALID_RANGE','范围结束时间必须大于开始时间',400);
  const headers={Accept:'application/json'};if(config.auth.type!=='none'){if(!secret)throw new MarketError('CUSTOM_AUTH_MISSING','此来源尚未设置认证密钥',400);headers[config.auth.headerName]=config.auth.type==='bearer'?`Bearer ${secret}`:secret;}
  const timeout=AbortSignal.timeout(config.timeoutMs),requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
  let response;try{response=await fetcher(url,{method:'GET',headers,redirect:'manual',signal:requestSignal});}catch{throw new MarketError(requestSignal.aborted?'CUSTOM_TIMEOUT':'CUSTOM_NETWORK',requestSignal.aborted?'第三方请求超时或已取消':'第三方连接失败，未返回上游错误正文');}
  if(response.status>=300&&response.status<400)throw new MarketError('CUSTOM_REDIRECT','第三方接口重定向被拒绝；请配置最终地址，密钥不会发送到新地址');
  if(!response.ok)throw new MarketError('CUSTOM_HTTP',`第三方接口返回 HTTP ${response.status}；请检查地址、权限和配额`);
  const payload=await boundedJSON(response);let inputBars,quote=null,delay={status:'unknown',seconds:null,label:'第三方来源 · 未声明延迟'},metadata={};
  if(config.format==='binance-klines-v1'){
    if(!Array.isArray(payload))throw new MarketError('CUSTOM_SCHEMA','Binance Klines 格式必须是数组');
    const duration={'1m':60000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000}[timeframe];
    if(payload.some(r=>!Array.isArray(r)||r.length<7||finite(r[0])===null||finite(r[6])===null||Math.abs(Number(r[6])-Number(r[0])+1-duration)>1))throw new MarketError('CUSTOM_SCHEMA','Binance 柱的开闭时间与所请求周期不符，未错误重标周期');
    inputBars=payload.map(r=>({time:Array.isArray(r)?finite(r[0])/1000:null,open:r?.[1],high:r?.[2],low:r?.[3],close:r?.[4],volume:r?.[5]??null}));
    metadata={volumeKind:null};
    if(new URL(config.baseURL).hostname==='data-api.binance.vision')metadata={timezone:'Etc/UTC',session:'24x7',sessionFormat:'hours',sessionDays:'1,2,3,4,5,6,7',volumeKind:'real'};
  }else{
    if(!payload||payload.symbol!==mapping.symbol||payload.timeframe!==timeframe||!Array.isArray(payload.bars))throw new MarketError('CUSTOM_SCHEMA','标准响应必须回显正确 symbol、规范 timeframe 和 bars 数组');
    inputBars=payload.bars;
    const q=payload.quote;if(q&&finite(q.price)!==null&&finite(q.time)>0&&finite(q.time)<=nowSeconds()+300)quote={price:finite(q.price),time:Math.floor(finite(q.time)),change:finite(q.change),changePercent:finite(q.changePercent),timeMeaning:'source_update',basis:'第三方接口声明的报价及时间，未独立验证逐笔语义'};
    if(['realtime','delayed','unknown'].includes(payload.delay?.status)){const seconds=finite(payload.delay.seconds);delay={status:payload.delay.status,seconds:seconds!==null&&seconds>=0?seconds:null,label:`第三方声明${payload.delay.status==='realtime'?'实时':payload.delay.status==='delayed'?'延迟':'延迟未知'}${seconds>0?` ${seconds} 秒`:''}`};}
    const meta=payload.metadata||{};for(const key of ['timezone','session','sessionFormat','sessionDays','volumeUnit'])if(field(meta[key],200)&&(!secret||!String(meta[key]).includes(secret)))metadata[key]=field(meta[key],200);
    metadata.volumeKind=['real','tick','none'].includes(meta.volumeKind)?meta.volumeKind:null;
    if(metadata.timezone){try{new Intl.DateTimeFormat('en',{timeZone:metadata.timezone});}catch{delete metadata.timezone;}}
  }
  const checked=validateBars(inputBars);if(!checked.bars.length)throw new MarketError('CUSTOM_EMPTY','第三方没有返回有效、秒时间的真实 OHLC；未生成替代数据');
  const inRange=config.supportsRange?checked.bars.filter(b=>(from===undefined||b.time>=Number(from))&&(to===undefined||b.time<Number(to))):checked.bars;
  if(!inRange.length)throw new MarketError('CUSTOM_EMPTY','第三方没有返回请求范围内有效的真实 OHLC');
  const bars=inRange.slice(-requestLimit),warnings=['第三方标的与数据口径由配置者确认；系统只验证接口结构和基本 OHLC 完整性。'];
  if(inRange.length!==checked.bars.length)warnings.push('第三方返回了请求范围外的数据；已按 from 包含、to 不包含过滤。');
  if(checked.rejected)warnings.push(`剔除 ${checked.rejected} 条无效 OHLC；未补线。`);
  if(requestLimit<limit)warnings.push(`此来源单次上限 ${config.maxBars} 根；未满足超出上限的历史请求。`);
  if(config.allowInsecureLocal&&config.auth.type!=='none')warnings.push('该来源使用用户明确允许的局域网 HTTP；认证头在该连接上不加密。');
  return {bars,quote:quote||quoteFromBars(bars),delay,metadata:{...metadata,customRevision:config.revision??null},warnings,symbol:mapping.symbol,sourceName:config.name,url:config.baseURL+config.path,instrument:mapping.asset?.name||mapping.symbol,access:config.auth.type==='none'?'public':'custom-key',rangeRequestSupported:config.supportsRange,limits:{maxBars:config.maxBars,history:'第三方实际 coverage；未合成或补齐缺口',refreshSeconds:30}};
}

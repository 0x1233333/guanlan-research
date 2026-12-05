import {publicAsset} from '../prototype/market-symbols.js';
import {SEARCH_CATEGORIES,symbolMatchScore} from '../prototype/symbol-matching.js';
import {fetchJSON,MarketError} from './common.mjs';

const names={tradingview:'TradingView',binance:'Binance',yahoo:'Yahoo Finance'};
const plain=value=>String(value??'').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').trim().slice(0,160);
const types={stock:'stock',dr:'stock',equity:'stock',index:'index',fund:'fund',etf:'fund',mutualfund:'fund',futures:'futures',future:'futures',commodity:'futures',cfd:'futures',forex:'forex',currency:'forex',crypto:'crypto',spot:'crypto',cryptocurrency:'crypto'};
function candidate(provider,symbol,row={}){
  try{
    const asset=publicAsset(provider,plain(symbol)),rawType=String(row.type||'').toLowerCase(),type=Object.hasOwn(types,rawType)?types[rawType]:'other';
    Object.assign(asset,{name:plain(row.name)||asset.symbol,exchange:plain(row.exchange)||names[provider],market:SEARCH_CATEGORIES[type],type,currency:plain(row.currency).slice(0,20)});
    if(provider==='binance')asset.baseAsset=plain(row.baseAsset);
    return {asset,provider,providerName:names[provider],primary:row.primary===true};
  }catch{return null;}
}
export function parseTradingViewSearch(body){
  if(!Array.isArray(body?.symbols))throw new MarketError('SEARCH_FORMAT','TradingView 搜索响应格式无效');
  const result=[];
  for(const family of body.symbols.slice(0,100)){
    const rows=Array.isArray(family.contracts)?family.contracts.slice(0,100).map(c=>({...family,...c,description:c.description?`${family.description||family.symbol} · ${c.description}`:family.description})):[family];
    for(const row of rows){
      const exchange=plain(row.prefix??row.source_id??row.exchange).toUpperCase();
      const item=candidate('tradingview',`${exchange}:${plain(row.symbol)}`,{name:row.description,exchange,type:row.typespecs?.includes('crypto')?'crypto':row.type,currency:row.currency_code,primary:row.is_primary_listing});if(item)result.push(item);
    }
  }
  return {results:result,upstreamMore:Number(body.symbols_remaining)>0};
}
export function parseYahooSearch(body){
  if(!Array.isArray(body?.quotes))throw new MarketError('SEARCH_FORMAT','Yahoo 搜索响应格式无效');
  return {results:body.quotes.slice(0,100).filter(row=>row.isYahooFinance===true).map(row=>candidate('yahoo',row.symbol,{name:row.longname||row.shortname,exchange:row.exchDisp||row.exchange,type:row.quoteType})).filter(Boolean),upstreamMore:false};
}

export function createSymbolSearchService({request=fetchJSON,now=Date.now}={}){
  const cache=new Map(),pending=new Map();let binanceIndex=null,binancePending=null,active=0;
  const queue=[];
  async function bounded(fn){
    if(active>=4){if(queue.length>=24)throw new MarketError('SEARCH_BUSY','搜索请求较多，请稍后重试',429);await new Promise(resolve=>queue.push(resolve));}
    active++;try{return await fn();}finally{active--;queue.shift()?.();}
  }
  async function binance(){
    if(binanceIndex&&now()-binanceIndex.fetchedAt<900000)return binanceIndex;
    if(binancePending)return binancePending;
    binancePending=(async()=>{
      const body=await request('https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT&showPermissionSets=false',{timeout:12000});
      if(!Array.isArray(body?.symbols))throw new MarketError('SEARCH_FORMAT','Binance 交易对目录格式无效');
      const results=body.symbols.filter(r=>r.status==='TRADING'&&r.isSpotTradingAllowed===true).map(r=>candidate('binance',r.symbol,{name:`${r.baseAsset} / ${r.quoteAsset}`,exchange:'Binance',type:'crypto',currency:r.quoteAsset,baseAsset:r.baseAsset})).filter(Boolean);
      binanceIndex={results,fetchedAt:now()};return binanceIndex;
    })();try{return await binancePending;}finally{binancePending=null;}
  }
  async function providerSearch(provider,query){
    const key=JSON.stringify([provider,query.toLowerCase()]),saved=cache.get(key);
    if(saved&&now()-saved.fetchedAt<60000)return saved;
    if(pending.has(key))return pending.get(key);
    const work=bounded(async()=>{
      let value;
      if(provider==='tradingview'){
        const split=/^([A-Za-z0-9_]{1,24}):(.+)$/.exec(query);
        const params=new URLSearchParams({text:split?split[2]:query,exchange:split?split[1].toUpperCase():'',hl:'0',lang:'zh',search_type:'undefined',domain:'production',sort_by_country:'US'});
        value=parseTradingViewSearch(await request(`https://symbol-search.tradingview.com/symbol_search/v3/?${params}`,{timeout:8000,headers:{'User-Agent':'Mozilla/5.0',Accept:'application/json',Origin:'https://www.tradingview.com',Referer:'https://www.tradingview.com/'}}));
      }else if(provider==='yahoo'){
        value=parseYahooSearch(await request(`https://query1.finance.yahoo.com/v1/finance/search?${new URLSearchParams({q:query,quotesCount:'50',newsCount:'0',enableFuzzyQuery:'true'})}`,{timeout:8000}));
      }else{const index=await binance();value={results:index.results.filter(r=>Number.isFinite(symbolMatchScore(r.asset,query))),upstreamMore:false,fetchedAt:index.fetchedAt};}
      const result={...value,fetchedAt:value.fetchedAt??now()};cache.set(key,result);if(cache.size>128)cache.delete(cache.keys().next().value);return result;
    });
    pending.set(key,work);try{return await work;}finally{pending.delete(key);}
  }
  async function search({query='',source='all',category='all',limit=50}={}){
    if(typeof query!=='string'||query.length>80||/[\u0000-\u001f\u007f]/.test(query))throw new MarketError('INVALID_SEARCH','搜索内容须为 1–80 个字符',400);
    query=query.normalize('NFKC').trim();limit=Number(limit);
    if(!query||!['all',...Object.keys(names)].includes(source)||!Object.hasOwn(SEARCH_CATEGORIES,category)||!Number.isInteger(limit)||limit<1||limit>100)throw new MarketError('INVALID_SEARCH','搜索内容、来源、类别或数量无效',400);
    const providers=source==='all'?Object.keys(names):[source];
    const values=await Promise.all(providers.map(async provider=>{try{return {provider,state:'ok',...await providerSearch(provider,query)};}catch(error){return {provider,state:'error',results:[],error:{code:error.code||'SEARCH_ERROR',message:error.message||'数据源搜索失败'}};}}));
    const results=[...new Map(values.flatMap(v=>v.results).filter(r=>category==='all'||r.asset.type===category).map(r=>[r.asset.id,r])).values()];
    const sourceOrder=new Map(values.flatMap(v=>v.results.map((r,index)=>[r.asset.id,index])));
    results.sort((a,b)=>{const sa=symbolMatchScore(a.asset,query),sb=symbolMatchScore(b.asset,query);return (Number.isFinite(sa)?sa:80)-(Number.isFinite(sb)?sb:80)||Number(b.primary)-Number(a.primary)||sourceOrder.get(a.asset.id)-sourceOrder.get(b.asset.id);});
    return {ok:true,query,results:results.slice(0,limit),limited:results.length>limit||values.some(v=>v.upstreamMore),partial:values.some(v=>v.state==='error'),sources:values.map(v=>({id:v.provider,name:names[v.provider],state:v.state,count:v.results.length,...(v.error?{error:v.error}:{fetchedAt:Math.floor(v.fetchedAt/1000)})}))};
  }
  return {search};
}
export const symbolSearch=createSymbolSearchService();

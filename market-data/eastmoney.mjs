import { fetchJSON, finite, MarketError, validateBars } from './common.mjs';

const KLINE='https://push2his.eastmoney.com/api/qt/stock/kline/get';
const QUOTE='https://push2.eastmoney.com/api/qt/stock/get';
const MINUTES={'1m':1,'5m':5,'15m':15,'30m':30,'1h':60};
const KLT={'1m':'1','5m':'5','15m':'15','30m':'30','1h':'60','4h':'60','1d':'101','1w':'102'};
const headers={'User-Agent':'Mozilla/5.0',Accept:'application/json',Referer:'https://quote.eastmoney.com/'};

async function fetchQuote(query){
  let endpoint=new URL(`${QUOTE}?${query}`),delayed=false;
  for(let hops=0;hops<3;hops++){
    let response;try{response=await fetch(endpoint,{headers,redirect:'manual',signal:AbortSignal.timeout(10000)});}catch{throw new MarketError('EASTMONEY_QUOTE_NETWORK','Eastmoney 报价请求失败或超时');}
    if([301,302,303,307,308].includes(response.status)){
      const target=new URL(response.headers.get('location')||'',endpoint);
      if(target.protocol!=='https:'||!['push2.eastmoney.com','push2delay.eastmoney.com'].includes(target.hostname)||target.pathname!=='/api/qt/stock/get'||target.username||target.password||target.port)throw new MarketError('EASTMONEY_QUOTE_REDIRECT','Eastmoney 报价重定向不在已验证来源内');
      delayed ||= target.hostname==='push2delay.eastmoney.com';target.search=query.toString();endpoint=target;continue;
    }
    if(!response.ok)throw new MarketError('EASTMONEY_QUOTE_HTTP',`Eastmoney 报价返回 HTTP ${response.status}`);
    const text=await response.text();if(text.length>1000000)throw new MarketError('EASTMONEY_QUOTE_SIZE','Eastmoney 报价响应过大');
    try{return {value:JSON.parse(text),delayed};}catch{throw new MarketError('EASTMONEY_QUOTE_FORMAT','Eastmoney 报价数据格式无效');}
  }
  throw new MarketError('EASTMONEY_QUOTE_REDIRECT','Eastmoney 报价重定向过多');
}

// Eastmoney minute labels mark the interval end. Interpret in Shanghai time,
// never in the host computer's timezone. Date-only bars use a period key.
export function eastmoneyBarTime(label,timeframe){
  const m=/^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?$/.exec(String(label));
  if(!m)return null;
  const clock=m[2]||'09:30',stamp=Date.parse(`${m[1]}T${clock}:00+08:00`);
  if(!Number.isFinite(stamp)||new Date(stamp+8*3600000).toISOString().slice(0,16)!==`${m[1]}T${clock}`)return null;
  if(MINUTES[timeframe]){
    if(!m[2])return null;
    const [hour,minute]=m[2].split(':').map(Number),end=hour*60+minute;
    const start=end>570&&end<=690?570:end>780&&end<=900?780:null;
    if(start===null||(end-start)%MINUTES[timeframe]!==0)return null;
    return stamp/1000-MINUTES[timeframe]*60;
  }
  if(m[2])return null;
  if(timeframe==='1d')return stamp/1000;
  if(timeframe==='1w'){const weekday=new Date(stamp+8*3600000).getUTCDay();return stamp/1000-((weekday+6)%7)*86400;}
  return null;
}
export function parseEastmoneyRows(rows,timeframe){
  return (Array.isArray(rows)?rows:[]).map(line=>{
    const f=String(line).split(',');return {time:eastmoneyBarTime(f[0],timeframe),open:finite(f[1]),close:finite(f[2]),high:finite(f[3]),low:finite(f[4]),volume:finite(f[5])};
  });
}
// CSI 300 has four regular trading hours per day, separated by lunch. A 4h
// trading-session candle is formed solely from that day's observed hour bars.
export function aggregateChinaTradingDay(bars){
  const groups=new Map();
  for(const b of bars){
    const key=new Date((b.time+8*3600)*1000).toISOString().slice(0,10);
    let g=groups.get(key);
    if(!g){g={bar:{...b},observations:1};groups.set(key,g);}
    else {g.bar.high=Math.max(g.bar.high,b.high);g.bar.low=Math.min(g.bar.low,b.low);g.bar.close=b.close;g.bar.volume=g.bar.volume===null||b.volume===null?null:g.bar.volume+b.volume;g.observations++;}
  }
  return {bars:[...groups.values()].map(g=>g.bar),partialBuckets:[...groups.values()].filter(g=>g.observations<4).length};
}
export async function fetchEastmoney({mapping,timeframe,limit,from,to}){
  if(mapping.symbol!=='1.000300')throw new MarketError('SOURCE_UNSUPPORTED','Eastmoney 当前只适配沪深 300 指数',400);
  const requestLimit=timeframe==='4h'?Math.min(4000,limit*4+3):limit;
  const query=new URLSearchParams({secid:mapping.symbol,klt:KLT[timeframe],fqt:'0',lmt:String(requestLimit),end:to===undefined?'20500101':new Date(to*1000+8*3600000).toISOString().slice(0,19).replace(/[-T:]/g,''),fields1:'f1,f2,f3,f4,f5,f6',fields2:'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61'});
  const qquery=new URLSearchParams({secid:mapping.symbol,fields:'f43,f57,f58,f60,f86,f169,f170',fltt:'2',invt:'2'});
  const [history,quoteResult]=await Promise.all([
    fetchJSON(`${KLINE}?${query}`,{headers}),
    fetchQuote(qquery).catch(error=>({error})),
  ]);
  if(history.rc!==0||!history.data||history.data.code!=='000300'||history.data.market!==1||!Array.isArray(history.data.klines))throw new MarketError('EASTMONEY_NO_DATA','Eastmoney 未返回预期的沪深 300 K 线，未用其他指数替换');
  const parsed=parseEastmoneyRows(history.data.klines,timeframe==='4h'?'1h':timeframe),validated=validateBars(parsed);
  let bars=validated.bars;
  const warnings=['Eastmoney 指数 volume 原始单位/构成未确认；保留源值，不能当作已确认的集中市场成交量。','Eastmoney 公开接口未声明具体延迟，不以最新抓取时间冒充实时行情。'];
  if(validated.rejected)warnings.push(`Eastmoney 剔除 ${validated.rejected} 条无效 OHLC/时间；未补线。`);
  if(timeframe==='4h'){
    const aggregated=aggregateChinaTradingDay(bars);bars=aggregated.bars;
    warnings.push('4h 为沪深市场 4 个交易小时的聚合（09:30–11:30、13:00–15:00），由实际 1h 柱按交易日合并；跨午休，不是连续 4 个钟表小时。');
    if(aggregated.partialBuckets)warnings.push(`${aggregated.partialBuckets} 个聚合桶不足 4 根小时柱（范围截断/当前未完成）；只使用实际返回数据。`);
  }
  if(timeframe==='1m')warnings.push('Eastmoney 1m 实测仅返回最近一个交易日，可能忽略请求 lmt；只截取实际返回的最近柱，无法补齐更早历史。');
  if(timeframe==='1w')warnings.push('周线以供应商周末日期对应周的周一 09:30 作为周期键；不表示该周周一一定开市，未生成额外行情。');
  const q=quoteResult.value?.data,price=finite(q?.f43),time=finite(q?.f86);
  let quote=null;
  if(q?.f57==='000300'&&price!==null&&time!==null&&time>0)quote={price,change:finite(q.f169),changePercent:finite(q.f170),time:Math.floor(time),timeMeaning:'source_update',basis:'Eastmoney 报价 f43/f169/f170；f86 为源更新时间，非逐笔成交时间'};
  else warnings.push('Eastmoney 报价接口没有可验证的价格与源时间；使用最后一根真实 K 线及柱开盘时间，不虚构当前报价。');
  if(quoteResult.delayed)warnings.push('Eastmoney 将报价请求重定向至其 push2delay 延迟行情域；没有提供确切延迟秒数。');
  return {rangeRequestSupported:timeframe!=='1m',bars,quote,warnings,url:'https://quote.eastmoney.com/zs000300.html',instrument:'沪深 300 指数 · Eastmoney',
    delay:{status:quoteResult.delayed?'delayed':'unknown',seconds:null,label:quoteResult.delayed?'Eastmoney · 报价经延迟行情域（秒数未知）':'Eastmoney · 来源未声明具体延迟'},
    limits:{maxBars:1000,history:timeframe==='1m'?'最近一个交易日；实际以 coverage 为准':timeframe==='4h'?'请求最多 4000 根原生小时柱聚合；历史深度以实际 coverage 为准':'最近 limit 根；分钟/日周线历史深度由 Eastmoney 决定，暂不支持 from/to 分页',refreshSeconds:30},
    metadata:{timezone:'Asia/Shanghai',session:'09:30-11:30,13:00-15:00',sessionFormat:'hours',sessionDays:'1,2,3,4,5',sessionDaysConvention:'ISO weekday Monday=1',sessionCalendar:'交易日仍以供应商返回为准；未内置假日表',volumeKind:null,volumeUnit:'unknown',barTimeMeaning:'period_start',barTimePolicy:timeframe==='1w'?'week_monday_0930':timeframe==='1d'?'trading_day_0930':timeframe==='4h'?'first_observed_hour_in_trading_day':'vendor_period_end_minus_interval'},
  };
}

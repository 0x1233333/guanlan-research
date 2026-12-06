import {SOURCE_TIMEFRAMES,TIMEFRAME_SECONDS,unsupportedTimeframeMessage} from '../prototype/timeframes.js';
import { MarketError, fetchJSON, finite, aggregateFourHours, aggregateYearlyBars, validateBars } from './common.mjs';
export async function fetchYahoo({ mapping, timeframe, limit=1000, from, to }) {
  if(!SOURCE_TIMEFRAMES.yahoo.includes(timeframe))throw new MarketError('SOURCE_TIMEFRAME',unsupportedTimeframeMessage('yahoo',timeframe),400);
  const interval = {'1m':'1m','5m':'5m','15m':'15m','30m':'30m','1h':'60m','4h':'60m','1d':'1d','1w':'1wk','1mo':'1mo','3mo':'3mo','1y':'1mo'}[timeframe];
  const range = {'1m':'5d','5m':'1mo','15m':'1mo','30m':'1mo','1h':'3mo','4h':'6mo','1d':'5y','1w':'10y','1mo':'max','3mo':'max','1y':'max'}[timeframe];
  const result = await fetchJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(mapping.symbol)}?${new URLSearchParams({interval,...(from!==undefined||to!==undefined?{period1:String(Math.floor(from??Math.max(0,to-limit*TIMEFRAME_SECONDS[timeframe]*4))),period2:String(Math.floor(to??Date.now()/1000))}:{range}),includePrePost:'false'})}`);
  const data=result.chart?.result?.[0];
  if (!data) throw new Error(result.chart?.error?.description || 'Yahoo 没有返回该标的数据');
  const meta=data.meta||{}, q=data.indicators?.quote?.[0]||{};
  let bars=(data.timestamp||[]).map((time,i)=>({time,open:q.open?.[i],high:q.high?.[i],low:q.low?.[i],close:q.close?.[i],volume:q.volume?.[i]}));
  const warnings=['Yahoo 免费行情可能存在交易所延迟；当前响应未提供可独立确认的实时授权。', '使用原始 OHLC；未采用 adjusted close，也未补齐缺失交易时段。'];
  if (timeframe==='4h') {const valid=validateBars(bars);bars=aggregateFourHours(valid.bars);warnings.push('4 小时柱由真实 1 小时柱按 UTC 4 小时桶聚合；以桶中首条真实时间为柱时间，交易时段与供应商原生 4 小时柱可能不同。');if(valid.rejected)warnings.push(`聚合前剔除 ${valid.rejected} 条不完整 OHLC。`);}
  if(timeframe==='1y'){bars=aggregateYearlyBars(validateBars(bars).bars);warnings.push('年线由实际月线按 UTC 自然年聚合；首尾年份可能不完整。');}
  const price=finite(meta.regularMarketPrice), previous=finite(meta.previousClose);
  const seconds=finite(meta.exchangeDataDelayedBy);
  const quote=price!==null && finite(meta.regularMarketTime)!==null ? {price,change:previous!==null?price-previous:null,changePercent:previous?((price-previous)/previous)*100:null,time:meta.regularMarketTime,timeMeaning:'quote',basis:previous!==null?'Yahoo previousClose':'Yahoo regularMarketPrice；无可靠前收盘，涨跌幅留空'}:null;
  // Meta usually omits exchange delay. Do not infer real-time from a fresh timestamp.
  return { rangeRequestSupported:true,bars, quote, delay:{status:seconds===0?'realtime':seconds>0?'delayed':'unknown',seconds:seconds===null?null:seconds*60,label:seconds===0?'Yahoo 源声明实时 · 轮询':seconds>0?`Yahoo 源声明延迟 ${seconds} 分钟`:'Yahoo · 交易所延迟未确认'},
    limits:{maxBars:1000,history:timeframe==='1m'?'近 5 天；Yahoo 1 分钟历史窗口很短':timeframe.endsWith('m')?'近 1 个月；Yahoo 分钟级历史有窗口限制':timeframe==='1h'?'近 3 个月':timeframe==='4h'?'近 6 个月（由小时聚合）':timeframe==='1d'?'近 5 年':'近 10 年',refreshSeconds:60},
    warnings, url:`https://finance.yahoo.com/quote/${encodeURIComponent(mapping.symbol)}/`, instrument:meta.longName||meta.shortName||mapping.instrument,
    metadata:{timezone:meta.exchangeTimezoneName||null,session:null,sessionDays:null,sessionFormat:'unknown',volumeKind:meta.instrumentType==='CRYPTOCURRENCY'||meta.instrumentType==='FUTURE'?'real':null,currentTradingPeriod:meta.currentTradingPeriod?.regular||null},
  };
}

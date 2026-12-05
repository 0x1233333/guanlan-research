import { fetchJSON, finite } from './common.mjs';
export async function fetchBinance({ mapping, timeframe, limit, from, to }) {
  const base = 'https://data-api.binance.vision/api/v3/';
  const [rows, ticker] = await Promise.all([
    fetchJSON(`${base}klines?${new URLSearchParams({symbol:mapping.symbol,interval:timeframe==='1w'?'1w':timeframe,limit:String(limit),...(from!==undefined?{startTime:String(Math.floor(from*1000))}:{}),...(to!==undefined?{endTime:String(Math.floor(to*1000)-1)}:{})})}`),
    fetchJSON(`${base}ticker/24hr?${new URLSearchParams({symbol:mapping.symbol})}`),
  ]);
  if (!Array.isArray(rows)) throw new Error('Binance K 线响应无效');
  return { rangeRequestSupported:true, bars: rows.map(r => ({time:r[0]/1000,open:r[1],high:r[2],low:r[3],close:r[4],volume:r[5]})),
    quote: { price:finite(ticker.lastPrice), change:finite(ticker.priceChange), changePercent:finite(ticker.priceChangePercent),time:Math.floor(finite(ticker.closeTime)/1000),timeMeaning:'quote',basis:'Binance 24 小时滚动统计（不是日线涨跌幅）' },
    delay:{status:'realtime',seconds:0,label:'Binance 官方现货市场数据 · 轮询'},
    limits:{maxBars:1000,history:'单次最多 1000 根；接口权重与速率受 Binance 限制',refreshSeconds:30},
    warnings:['报价币种以交易对为准；涨跌幅为 24 小时滚动统计，不是交易日涨跌幅。'],
    url:`https://www.binance.com/en/trade/${mapping.symbol.replace('USDT','_USDT')}?type=spot`,
    metadata:{timezone:'Etc/UTC',session:'24x7',sessionFormat:'hours',sessionDays:'1,2,3,4,5,6,7',volumeKind:'real'},
  };
}

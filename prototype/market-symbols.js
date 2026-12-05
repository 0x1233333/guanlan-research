/** Portable identities: the code contains no credentials and can be restored on another device. */
export function publicAsset(provider,symbol){
  symbol=String(symbol||'').trim().toUpperCase();
  const patterns={tradingview:/^[A-Z0-9_]{1,24}:[A-Z0-9_.!\/-]{1,40}$/,binance:/^[A-Z0-9]{4,30}$/,yahoo:/^[A-Z0-9^][A-Z0-9.^=\-]{0,39}$/};
  if(symbol.includes('://')||!patterns[provider]?.test(symbol)||symbol.length>48)throw Error('请输入有效行情代码：TradingView 如 NASDAQ:AAPL，Binance 如 SOLUSDT，Yahoo 如 MSFT 或 0700.HK');
  let hash=0;for(const c of symbol)hash=(hash*31+c.charCodeAt(0))>>>0;
  const id=`sym_${provider}_${[...symbol].map(c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('')}`;
  return {id,symbol,name:symbol,market:'自选标的',exchange:provider,color:['#80a4e8','#d8b570','#65c8b2','#d593ad','#ecac67','#aea1e7','#85b8cd'][hash%7],decimals:provider==='binance'?6:/^(FX|FX_IDC|OANDA):[A-Z]{6}$/.test(symbol)?5:2,currency:'',sources:[{id:provider,name:provider,symbol,instrument:symbol,proxy:false}]};
}
export function assetFromId(id){try{const m=/^sym_(tradingview|binance|yahoo)_([a-f0-9]{2,96})$/.exec(id);if(!m||m[2].length%2)return null;const asset=publicAsset(m[1],m[2].match(/../g).map(x=>String.fromCharCode(parseInt(x,16))).join(''));return asset.id===id?asset:null;}catch{return null;}}

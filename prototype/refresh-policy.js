const key='guanlan.marketRefresh.v1';
export const REFRESH_DEFAULTS={binance:10,tradingview:10,eastmoney:60,yahoo:60,custom:30};
export function refreshSeconds(source,declared=0){let saved={};try{saved=JSON.parse(localStorage.getItem(key)||'{}');}catch{}const type=source?.startsWith('custom_')?'custom':source;
 const floor=type==='yahoo'?60:type==='eastmoney'?30:type==='custom'?Math.max(5,Number(declared)||5):5;
 return Math.max(floor,Math.min(300,Number(saved[type])||REFRESH_DEFAULTS[type]||10));}
export function saveRefreshSettings(values){const clean={};for(const id of Object.keys(REFRESH_DEFAULTS))clean[id]=Math.max(id==='yahoo'?60:id==='eastmoney'?30:5,Math.min(300,Number(values[id])||REFRESH_DEFAULTS[id]));localStorage.setItem(key,JSON.stringify(clean));return clean;}
const proxyKey='guanlan.acceptedProxyMappings.v1';
export function proxyAccepted(asset,source){try{return JSON.parse(localStorage.getItem(proxyKey)||'[]').includes(`${asset}:${source}`);}catch{return false;}}
export function acceptProxy(asset,source){let items=[];try{items=JSON.parse(localStorage.getItem(proxyKey)||'[]');}catch{}localStorage.setItem(proxyKey,JSON.stringify([...new Set([...items,`${asset}:${source}`])]));}

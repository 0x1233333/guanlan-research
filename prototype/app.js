import {publicAsset,assetFromId} from './market-symbols.js';
import {ensureAsset,loadOlderBars,rememberSearchAsset} from './data.js';
import {mountSymbolSearch} from './symbol-search.js';
import {rangeResearchContext} from './range-research.js';
import { ASSETS, restoreMarketCache, MARKET_SOURCES, refreshMarketCatalog, applyMarketCatalog, invalidateMarketData, getBars, getSnapshot, fetchBars, formatPrice, formatTime } from './data.js';
import { ChartSurface } from './vela-adapter.js';
import { TOOL_CATALOG as CORE_CATALOG } from './tool-catalog.js';
import { WorkspaceLayout } from './layout.js';
import { generateResearch } from './research.js';
import { mountDataSourceSettings } from './data-source-settings.js';
import { mountAISettings } from './ai-settings.js';
import { mountAIResearch } from './ai-research.js';
import { mountTVAccount, getTVAccountStatus } from './tv-account.js';
import { ThemeController, mountThemeSettings } from './theme.js';

import { PersonalSync } from './personal-sync.js';
import { drawingScope, stableJSON } from './sync-protocol.js';
import { mountSyncSettings } from './sync-settings.js';
import { readWebSession, mountWebSession } from './web-session.js';

let personalSync=null,appReady=false,applyingShared=false,pointerBusy=false,sharedPending=false;
const TOOL_CATALOG=[...CORE_CATALOG,...(globalThis.VelaExtras?.catalog||[]).map(t=>({...t,groupZh:CORE_CATALOG.find(c=>c.group===t.group)?.groupZh||t.group}))];
const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
  brand: '<path d="M4 16V9m5 11V4m6 12V8m5 10V3" stroke-width="2.2"/>',
  terminal: '<path d="M4 4v16h16M7 14l4-5 4 3 5-7"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z"/>',
  spark: '<path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3ZM20 2v4m-2-2h4"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  settings: '<path d="m10 3-1 3-3 1-3 3v4l3 1 1 3 3 3h4l1-3 3-1 3-3v-4l-3-1-1-3-3-3Z"/><circle cx="12" cy="12" r="3"/>',
  chevron: '<path d="m8 10 4 4 4-4"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2Z"/><path d="M7 3v6h9V3M7 21v-8h10v8"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  pluscircle: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  indicator: '<path d="M3 19h18M5 15V9m5 6V5m5 9v-3m5 4V3M3 15l5-3 5 1 8-8"/>',
  link: '<path d="m10 13 4-4m-5 7-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2-3 2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 1) scale(.92)"/>',
  square: '<rect x="4" y="4" width="16" height="16" rx="1"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M12 4v16"/>',
  cursor: '<path d="m5 3 3 17 4-6 7-3-14-8Z"/>',
  trend: '<path d="m5 19 14-14"/><circle cx="4" cy="20" r="2"/><circle cx="20" cy="4" r="2"/>',
  horizontal: '<path d="M3 12h18"/><circle cx="8" cy="12" r="2" fill="currentColor"/>',
  ruler: '<path d="m3 16 13-13 5 5L8 21l-5-5Zm5-5 2 2m2-6 2 2m2-6 2 2"/>',
  magnet: '<path d="M4 4v10a8 8 0 0 0 16 0V4h-5v10a3 3 0 0 1-6 0V4H4Zm0 5h5m6 0h5"/>',
  undo: '<path d="M3 10h12a6 6 0 0 1 0 12M3 10l5-5M3 10l5 5" transform="translate(0 -2)"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 2-2.5 2-2.5 4M12 17h.01"/>',
  activity: '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  book: '<path d="M3 3h7l2 2 2-2h7v17h-7l-2 1-2-1H3V3Zm9 2v16"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
  expand: '<path d="M14 3h7v7M10 21H3v-7M14 10l7-7M3 21l7-7"/>',
  refresh: '<path d="M20 6v5h-5M4 18v-5h5M5 8a8 8 0 0 1 14-2M19 16A8 8 0 0 1 5 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  paperclip: '<path d="m8 13 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l10-10m-5 11 6-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  check: '<path d="m5 12 4 4L19 6"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.activity}</svg>`;
function hydrateIcons(scope = document) { $$('[data-icon]', scope).forEach(el => { el.innerHTML = icon(el.dataset.icon); }); }
const assetById = id => ensureAsset(id) || ASSETS[0];
const sign = n => Number.isFinite(n)?`${n >= 0 ? '+' : ''}${n.toFixed(2)}%`:'—';
const tone = n => n >= 0 ? 'positive' : 'negative';
const assetMark = a => ({spx:'S',gold:'Au',btc:'₿',hsi:'恒',sh:'沪',oil:'O',dxy:'$',eth:'Ξ'}[a.id] || a.symbol[0]);
const assetIcon = a => `<span class="asset-icon" style="--asset-color:${a.color}">${escapeHTML(assetMark(a))}</span>`;
const STORAGE_KEY = 'research.terminal.live.v2';
const TIMEFRAMES = new Set(['1m','5m','15m','30m','1h','4h','1d','1w']);
const TIMEFRAME_SECONDS = {'1m':60,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400,'1d':86400,'1w':604800};
const RANGE_SECONDS = {'1D':86400,'5D':5*86400,'1M':30*86400,'3M':90*86400};
const MIN_VISIBLE_BARS = 16;
const defaultChart = id => ({ assetId:id, source:'auto', timeframe:'1h', comparisons:[],showMA:false });
const defaults = () => ({version:1,workspace:'global',layout:4,active:0,sync:true,global:['spx','gold','btc','hsi'].map(defaultChart),compare:[{...defaultChart('spx'),comparisons:['gold','btc','dxy']}],drawings:{},notes:[],alerts:[]});
let state=defaults(),saved=false;
try {
  const stored=JSON.parse(localStorage.getItem(STORAGE_KEY));
  if(stored?.version===1 && Array.isArray(stored.global) && stored.global.length===4){
    for(const c of [...stored.global,...(stored.compare||[])])for(const id of [c?.assetId,...(c?.comparisons||[])])ensureAsset(id);
    const validConfig=c=>ASSETS.some(a=>a.id===c?.assetId)&&TIMEFRAMES.has(c.timeframe)&&Array.isArray(c.comparisons)&&c.comparisons.every(id=>ASSETS.some(a=>a.id===id));
    if(stored.global.every(validConfig)&&stored.compare?.length===1&&stored.compare.every(validConfig)) {
      state={...state,...stored,layout:[1,2,4].includes(stored.layout)?stored.layout:4,active:Number.isInteger(stored.active)&&stored.active>=0&&stored.active<4?stored.active:0,workspace:stored.workspace==='compare'?'compare':'global',notes:Array.isArray(stored.notes)?stored.notes:[],alerts:Array.isArray(stored.alerts)?stored.alerts:[],drawings:stored.drawings&&typeof stored.drawings==='object'?stored.drawings:{}};
      saved=true;
    }
  }
}catch{}
let chartInstances=[],focusIndex=null,workspaceLayout=null,autoSaveTimer;
let aiResearch=null;
const themeController=new ThemeController({onChange:()=>{chartInstances.forEach(chart=>chart.applyTheme());}});
function ensurePanel(id){if(workspaceLayout&&!workspaceLayout.getState().layouts[state.workspace].panels[id])workspaceLayout.togglePanel(id);}
let tool='cursor', magnet=false, bottomTab='notes', toastTimer, researchRequest=0, currentResearch=null, currentQuestion='', currentContext=null;
const configs=()=>state.workspace==='compare'?state.compare:state.global;
const visibleIndices=()=>state.workspace==='compare'?[0]:focusIndex===null?Array.from({length:state.layout},(_,index)=>index):[focusIndex];
const activeConfig=()=>configs()[state.active]||configs()[0];
const drawingKey=(index)=>`${state.workspace}:${index}:${configs()[index].assetId}:${configs()[index].timeframe}:${configs()[index].source||'auto'}`;
const visibleAssets=()=>[...new Set(visibleIndices().flatMap(index=>{const c=configs()[index];return [c.assetId,...c.comparisons];}))].map(assetById);
function rangeOption(range){
  const bars=chartInstances[state.active]?.bars||[],total=bars.length;
  if(range==='ALL')return {count:'all',disabled:false,title:`显示全部 ${total} 根 K 线`};
  const duration=RANGE_SECONDS[range]*1000,end=bars.at(-1)?.time,start=end-duration;
  if(!total||!Number.isFinite(duration))return {count:0,disabled:true,title:'等待行情'};
  if(bars[0].time>start)return {count:total,disabled:true,title:'已加载历史不足此日历范围；可选择“全部”或更长 K 线周期'};
  const count=bars.filter(b=>b.time>start).length;
  return {count,disabled:count<2,title:`最近 ${RANGE_SECONDS[range]/86400} 个日历日，共 ${count} 根真实 K 线（不补齐休市时段）`};
}
function updateRangeControls(clearSelection=false){
  $$('[data-range]').forEach(button=>{const option=rangeOption(button.dataset.range);button.disabled=option.disabled;button.title=option.title;button.setAttribute('aria-disabled',String(option.disabled));if(clearSelection||option.disabled)button.classList.remove('active');});
}
function toast(message){$('#toast').textContent=message;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,3200);}
function dirty(){saved=false;$('#save-status').textContent='正在保存…';clearTimeout(autoSaveTimer);autoSaveTimer=setTimeout(()=>persist(true),350);}
async function persist(silent=false){
  if(!appReady)return false;
  chartInstances.forEach(chart=>chart.flushState?.());clearTimeout(autoSaveTimer);
  try{const device=structuredClone({...state,drawings:{},notes:[]});for(const snapshot of Object.values(device.nativeStates||{}))for(const chart of snapshot?.workspace?.charts||[])chart.drawings={version:1,drawings:[]};if(personalSync){await personalSync.flush();await personalSync.store.write([{store:'meta',key:'deviceWorkspace',value:device}]);}try{localStorage.setItem(STORAGE_KEY,JSON.stringify(device));}catch(e){if(!personalSync)throw e;}saved=true;$('#save-status').textContent='已保存到此设备';if(!silent)toast('工作区已保存');return true;}
  catch{saved=false;$('#save-status').textContent='保存失败 · 更改仅在内存中';if(!silent)toast('本地存储不可用，更改尚未保存');return false;}
}
function sparkline(asset){const b=(getBars(asset.id,'1d').length?getBars(asset.id,'1d'):getBars(asset.id,'1h')).slice(-28);if(b.length<2)return '';const v=b.map(x=>x.close),lo=Math.min(...v),hi=Math.max(...v);return `<svg class="tile-sparkline" viewBox="0 0 48 22" aria-hidden="true"><path d="${v.map((p,i)=>`${i?'L':'M'}${(i*48/(v.length-1)).toFixed(1)} ${(20-(p-lo)/(hi-lo||1)*18).toFixed(1)}`).join(' ')}" fill="none" stroke="${asset.change>=0?'var(--up)':'var(--red)'}" stroke-width="1.3"/></svg>`;}
function renderRibbon(){ $('#market-ribbon').innerHTML=['spx','hsi','sh','gold','btc','oil'].map(id=>{const a=assetById(id);return `<button class="market-tile" data-select-asset="${id}" title="切换当前图表为 ${escapeHTML(a.name)}"><div class="tile-top"><span>${escapeHTML(a.name)}</span><span class="tile-code">${escapeHTML(a.symbol)}</span></div><div class="tile-value">${formatPrice(a,a.price)}<span class="tile-change ${tone(a.change)}">${sign(a.change)}</span></div>${sparkline(a)}</button>`;}).join(''); }
function renderWatchlist(){ const count=$('#watch-count');if(count)count.textContent=ASSETS.filter(a=>!a.unavailable).length; $('#watchlist-rows').innerHTML=ASSETS.filter(a=>!a.unavailable||a.id===activeConfig().assetId).map(a=>`<button class="watch-row ${a.id===activeConfig().assetId?'active':''}" data-select-asset="${a.id}" title="在活动图查看 ${escapeHTML(a.name)}"><span class="watch-asset">${assetIcon(a)}<span><strong>${escapeHTML(a.name)}</strong><small>${escapeHTML(a.symbol)} · ${escapeHTML(a.market)}</small></span></span><span class="watch-price">${formatPrice(a,a.price)}</span><span class="watch-change ${tone(a.change)}">${sign(a.change)}</span></button>`).join(''); }
function renderSourceChoices(c){
  const sources=[...MARKET_SOURCES],id=c.source||'auto';
  if(!sources.some(s=>s.id===id))sources.push({id,name:`${id}（不可用）`});
  $('#active-source').innerHTML=sources.map(s=>`<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)}</option>`).join('');
}
function supportedTimeframes(c){
  const mappings=assetById(c.assetId).sources;if(!Array.isArray(mappings))return [...TIMEFRAMES];
  const source=c.source||'auto',valid=mappings.filter(s=>source==='auto'?!s.proxy:s.id===source);
  return [...TIMEFRAMES].filter(tf=>valid.some(s=>!s.timeframes||s.timeframes.includes(tf)));
}
function updateControls(clearRange=false){
  const c=activeConfig();renderSourceChoices(c);$('#active-source').value=c.source||'auto';$('#active-symbol').textContent=assetById(c.assetId).symbol;
  const supported=supportedTimeframes(c);
  $$('[data-timeframe]').forEach(b=>{b.classList.toggle('active',b.dataset.timeframe===c.timeframe);b.disabled=!supported.includes(b.dataset.timeframe);b.title=b.disabled?'此来源未配置该周期':'';});
  $('#indicator-toggle').classList.toggle('active',!!c.showMA);$('#indicator-toggle').setAttribute('aria-pressed',String(!!c.showMA));
  $('#layout-label').textContent=({1:'单图',2:'双图',4:'四图'}[visibleIndices().length]);
  $('#sync-toggle').classList.toggle('active',state.sync);$('#sync-toggle').setAttribute('aria-pressed',String(state.sync));
  const assets=visibleAssets();$('#ai-context-label').textContent=`基于当前 ${assets.length} 个市场 · ${c.timeframe.toUpperCase()}`;
  $$('[data-workspace]').forEach(b=>{const active=b.dataset.workspace===state.workspace;b.classList.toggle('active',active&&b.classList.contains('workspace-tab'));b.classList.toggle('selected',active&&b.classList.contains('workspace-nav'));if(b.getAttribute('role')==='tab')b.setAttribute('aria-selected',String(active));});
  document.body.classList.toggle('compare-workspace',state.workspace==='compare');$('#compare-heading').hidden=state.workspace!=='compare';
  renderWatchlist();updateRangeControls(clearRange);
}
function cardMarkup(c,index){const a=assetById(c.assetId);const comparisons=c.comparisons.map(assetById);return `<article class="chart-card ${index===state.active?'selected':''}" data-chart-index="${index}" aria-label="${escapeHTML(a.name)}图表${index===state.active?'，活动图':''}"><header class="chart-card-head">${assetIcon(a)}<button class="asset-title" data-card-symbol="${index}" title="更换品种"><strong>${escapeHTML(a.name)}<span class="muted"> / ${escapeHTML(a.symbol)}</span></strong><small>${escapeHTML(a.market)} · ${escapeHTML(a.exchange)}</small></button><div class="chart-head-right"><span class="chart-period">${c.timeframe.toUpperCase()}</span><button class="icon-button" data-card-compare="${index}" aria-label="为${escapeHTML(a.name)}添加比较" title="添加比较">${icon('pluscircle')}</button><button class="icon-button" data-focus-chart="${index}" aria-label="聚焦${escapeHTML(a.name)}图表" title="聚焦图表">${icon('expand')}</button></div></header><div class="chart-quote"><strong>${formatPrice(a,a.price)}</strong><span class="${tone(a.change)}">${sign(a.change)}</span><span class="source-label">等待行情</span></div>${comparisons.length||state.workspace==='compare'?`<div class="comparison-legend"><span class="legend-chip" style="--legend-color:${a.color}"><i></i>${escapeHTML(a.symbol)}</span>${comparisons.map(x=>`<span class="legend-chip" style="--legend-color:${x.color}"><i></i>${escapeHTML(x.symbol)}<button data-remove-comparison="${x.id}" data-card="${index}" aria-label="移除 ${escapeHTML(x.name)} 比较">×</button></span>`).join('')}<span class="legend-note">叠加线按可见首点相对变化缩放</span></div>`:''}<button class="card-data-detail" data-card-source="${index}">正在请求真实行情</button><div class="chart-surface" id="chart-surface-${index}"></div><button class="history-load-button" data-load-history="${index}">加载更早历史</button><button class="range-ai-button" data-range-ai="${index}">AI 区间分析</button><div class="chart-feed-message" data-feed-index="${index}">加载行情…</div></article>`;}
const intervalFromVela=value=>({'1':'1m','5':'5m','30':'30m','15':'15m','60':'1h','240':'4h','1D':'1d','D':'1d','1W':'1w','W':'1w'}[value]||value);
async function loadProviderBars(asset,tf,range={},source='auto'){
  const result=await fetchBars(asset,intervalFromVela(tf),{source,limit:Math.min(1000,range.limit||1000),from:range.from?range.from/1000:undefined,to:range.to?range.to/1000:undefined});
  return {...result,bars:result.bars.filter(b=>(range.from==null||b.time*1000>=range.from)&&(range.to==null||b.time*1000<range.to))};
}
function comparisonSource(id){
  return assetFromId(id)?.sources[0]?.id||'auto';
}
function comparisonSnapshot(id,timeframe){
  const mapping=assetFromId(id)?.sources[0];
  const current=getSnapshot(id,timeframe,mapping?.id||'auto');
  if(!mapping||current?.bars?.length)return current;
  // A previous auto snapshot is usable only for this exact provider and symbol.
  const legacy=getSnapshot(id,timeframe,'auto');
  if(legacy?.bars?.length&&legacy.source?.id===mapping.id&&legacy.source?.symbol===mapping.symbol&&!legacy.source?.proxy){
    return {...legacy,stale:true,error:current?.error||legacy.error};
  }
  return current;
}
function comparisonSeries(id,timeframe){
  const sourceData=comparisonSnapshot(id,timeframe);
  return {asset:assetById(id),bars:sourceData?.bars||[],sourceData};
}
function updateComparisonStatus(index,c,instance=chartInstances[index]){
  const note=$(`[data-chart-index="${index}"] .legend-note`);if(!note)return;
  const failures=c.comparisons.map(id=>({id,data:comparisonSnapshot(id,c.timeframe)})).filter(x=>!x.data?.bars?.length||x.data.error);
  const comparison=instance?.getComparisonStatus?.();
  const reason={'missing-history':'等待全部品种的真实行情','no-common-range':'品种历史范围没有交集','outside-common-range':'当前视图超出共同历史范围，请点击全部','no-observations-in-view':'当前范围缺少实际交易数据','invalid-baseline':'没有有效比较基准','comparison-renderer-unavailable':'当前图表无法绘制比较','requested-range-unavailable':'该范围没有足够共同历史，请点击全部'}[comparison?.reason]||'当前范围无法比较';
  note.textContent=failures.length?failures.map(x=>`${assetById(x.id).symbol} ${x.data?.bars?.length?'缓存，刷新失败':'未显示，行情未取得'}`).join('；'):comparison?.active&&!comparison.comparable?reason:'主图保留价格与蜡烛 · 叠加线按基准等比例缩放';
  note.title=comparison?.bases?.length?`${comparison.timeAxisNote||''}；`+comparison.bases.map(base=>`${base.symbol} 基准 ${formatTime(base.time/1000)} · ${formatPrice(base.assetId,base.price)} · ${base.count} 个真实点`).join('；'):'各市场开市时段不同。点击来源可查看每个品种的实际历史范围和更新时间。';
}
function updateCardFeed(index,c){
  const card=$(`[data-chart-index="${index}"]`);if(!card)return;
  const r=getSnapshot(c.assetId,c.timeframe,c.source||'auto'),a=assetById(c.assetId),quote=r?.quote;
  $('.chart-quote strong',card).textContent=formatPrice(a,quote?.price);
  const change=$('.chart-quote>span',card);change.textContent=sign(quote?.changePercent);change.className=tone(quote?.changePercent);
  $('.source-label',card).textContent=r?.source?.name||'等待行情';
  const detail=$('.card-data-detail',card);detail.textContent=r?.source?`${r.source.symbol} · ${r.error?'刷新失败 · 历史缓存':r.delay?.label||'延迟未知'} · ${formatTime(r.asOf)}`:(r?.error||'正在请求真实行情');detail.title=[r?.source?.name,...(r?.warnings||[]),r?.error].filter(Boolean).join('；');
  updateComparisonStatus(index,c);
  const msg=$('.chart-feed-message',card);msg.hidden=Boolean(r?.bars?.length);if(!msg.hidden)msg.innerHTML=r?.error?`${escapeHTML(r.error)}<button data-retry-feed="${index}">重试</button>`:'加载真实行情…';
}
async function loadChartData(index,instance,c,force=false){
  if(!instance||instance.loadingData)return;instance.loadingData=true;
  try{
    const results=await Promise.allSettled([fetchBars(c.assetId,c.timeframe,{source:c.source||'auto',force}),...c.comparisons.map(id=>fetchBars(id,c.timeframe,{source:comparisonSource(id),force}))]);
    if(instance.destroyed||chartInstances[index]!==instance)return;
    const main=getSnapshot(c.assetId,c.timeframe,c.source||'auto');
    if(main?.bars?.length){instance.update({bars:main.bars,sourceData:main,comparisons:c.comparisons.map(id=>comparisonSeries(id,c.timeframe))});}
    updateCardFeed(index,c);updateRangeControls();renderRibbon();renderWatchlist();if(bottomTab==='sources')renderBottom();
    const failures=results.filter(r=>r.status==='rejected');$('.watchlist-foot>span:nth-child(2)').textContent=failures.length?'部分来源请求失败 · 查看数据来源':'真实报价 · 延迟依来源';
  }finally{instance.loadingData=false;}
}
async function refreshMarket(force=false){await Promise.allSettled(visibleIndices().map(index=>loadChartData(index,chartInstances[index],{...configs()[index],comparisons:[...configs()[index].comparisons]},force)));}
async function refreshWatchlist(){await Promise.allSettled(ASSETS.filter(a=>!a.unavailable).map(a=>fetchBars(a.id,'1d',{limit:64})));renderRibbon();renderWatchlist();}
function renderCharts(){
  if(!state.nativeStates||typeof state.nativeStates!=='object'||Array.isArray(state.nativeStates))state.nativeStates={};
  // Each outgoing instance saves through the key captured when it was created;
  // the outer workspace/asset may already have changed before this rebuild.
  chartInstances.forEach(c=>{c.flushState?.();c.destroy();});chartInstances=[];
  for(const c of configs()){const supported=supportedTimeframes(c);if(supported.length&&!supported.includes(c.timeframe))c.timeframe=supported[0];}
  const indices=visibleIndices(),count=indices.length;if(!indices.includes(state.active))state.active=indices[0];
  $('#chart-grid').className=`chart-grid layout-${count}`;
  $('#chart-grid').innerHTML=indices.map(index=>cardMarkup(configs()[index],index)).join('');
  indices.forEach(index=>{
    const c=configs()[index],key=drawingKey(index),workspaceName=state.workspace;
    const scope=drawingScope(c.assetId,c.timeframe,c.source||'auto');
    if(personalSync)state.drawings[key]=personalSync.drawings(scope);
    const storedNative=state.nativeStates[key];
    const nativeState=storedNative?.workspace?.charts?.length?JSON.parse(JSON.stringify(storedNative)):null;
    // The drawing callback writes this document synchronously. Prefer it when
    // migrating an older save whose debounced native snapshot lagged behind.
    if(nativeState&&state.drawings[key]?.version===1&&Array.isArray(state.drawings[key].drawings))nativeState.workspace.charts[0].drawings=state.drawings[key];
    const hasSavedViewport=Number.isFinite(nativeState?.visibleRange?.from)&&Number.isFinite(nativeState?.visibleRange?.to);
    const saveNative=(snapshot,{notify=true}={})=>{
      const changed=JSON.stringify(state.nativeStates[key])!==JSON.stringify(snapshot);
      state.nativeStates[key]=snapshot;
      const drawingDocument=snapshot?.workspace?.charts?.[0]?.drawings;
      if(drawingDocument)state.drawings[key]=drawingDocument;
      if(changed&&notify)dirty();
    };
    const instance=new ChartSurface($(`#chart-surface-${index}`),{asset:assetById(c.assetId),bars:getBars(c.assetId,c.timeframe,c.source||'auto'),sourceData:getSnapshot(c.assetId,c.timeframe,c.source||'auto'),loadBars:(id,tf,range)=>loadProviderBars(id,tf,range,id===c.assetId?(c.source||'auto'):comparisonSource(id)),comparisons:c.comparisons.map(id=>comparisonSeries(id,c.timeframe)),mode:state.workspace==='compare'?'compare':'candles',timeframe:c.timeframe,tool:index===state.active?tool:'cursor',magnet,showMA:c.showMA,nativeState,
      onCrosshair:(x,point)=>{if(state.sync)chartInstances.forEach((other,i)=>{if(i!==index){if(other.setCrosshairTime&&point?.time!=null)other.setCrosshairTime(point.time);else if(x===null)other.setCrosshair(null);else other.setCrosshair(x);}});},
      onDrawing:()=>{saveNative(instance.getNativeState(),{notify:false});const document=instance.getDrawings();state.drawings[key]=document;if(personalSync&&!applyingShared){void personalSync.setDrawings(scope,document,{previous:instance.syncDocument,baseRevs:instance.syncRevs}).catch(e=>toast(e.message));instance.syncDocument=structuredClone(document);sharedPending=true;if(!pointerBusy)queueMicrotask(applyShared);}dirty();},
      onStateChange:saveNative,
      onComparisonChange:()=>{if(workspaceName===state.workspace)updateComparisonStatus(index,c);},
      onViewportChange:()=>{if(workspaceName===state.workspace){maybeLoadHistory(index,instance,c);if(index===state.active)updateRangeControls(true);updateComparisonStatus(index,c);}},
      onReady:()=>{installChartAlerts(instance,c);installRangeAI(instance,c);},
      onSelect:()=>{}, onToolChange:name=>{if(workspaceName===state.workspace&&index===state.active){tool=name;$('#tool-hint').textContent=name==='cursor'?'滚轮缩放 · 拖动平移':(TOOL_CATALOG.find(t=>t.type===name)?.labelZh||name);}}
    });
    // A complete Vela state already owns drawings, native studies and viewport.
    if(!nativeState)instance.setDrawings(state.drawings[key]||[]);instance.sharedScope=scope;instance.sharedKey=key;instance.syncDocument=instance.getDrawings();instance.syncRevs=personalSync?.revisions(scope);chartInstances[index]=instance;
    if(!hasSavedViewport)instance.setVisibleBars('all');
    $(`[data-chart-index="${index}"]`).addEventListener('pointerdown',()=>{selectChart(index);instance.historyGesture=true;},{capture:true});
    instance.container?.addEventListener('wheel',()=>{instance.historyGesture=true;},{capture:true,passive:true});
    const focusButton=$(`[data-focus-chart="${index}"]`);
    focusButton.disabled=state.workspace==='compare'||(state.layout===1&&focusIndex===null);
    focusButton.setAttribute('aria-label',focusIndex===index?'退出聚焦，恢复原布局':`聚焦${assetById(c.assetId).name}图表`);
    focusButton.title=focusIndex===index?'退出聚焦，恢复原布局':'聚焦图表';
    const surface=$(`#chart-surface-${index}`);
    updateCardFeed(index,c);
    void loadChartData(index,instance,{...c,comparisons:[...c.comparisons]});
    surface.addEventListener('wheel',()=>{if(index===state.active)updateRangeControls(true);},{passive:true});
    surface.addEventListener('pointermove',()=>{if(index===state.active&&instance.drag?.kind==='pan'&&instance.drag.moved)updateRangeControls(true);});
  });
  updateControls(true);
  if(state.workspace==='compare'&&!state.nativeStates[drawingKey(0)])$('[data-range="ALL"]').classList.add('active');
  workspaceLayout?.onChartsRendered({workspace:state.workspace,indices});
  updateNativeToolbar();
}
function updateNativeToolbar(){chartInstances.forEach((chart,index)=>chart.setToolbarVisible?.(index===state.active&&(!workspaceLayout||workspaceLayout.getState().layouts[state.workspace].panels.drawingToolbar)));}
function selectChart(index){if(index===state.active)return;chartInstances[state.active]?.cancelDrawing?.();state.active=index;$$('[data-chart-index]').forEach(el=>{const i=Number(el.dataset.chartIndex);el.classList.toggle('selected',i===index);el.setAttribute('aria-label',`${assetById(configs()[i].assetId).name}图表${i===index?'，活动图':''}`);});chartInstances.forEach((c,i)=>c.update({tool:i===index?tool:'cursor'}));updateControls(true);updateNativeToolbar();dirty();}
function selectAsset(id){const c=activeConfig(),asset=assetById(id);if(c.source!=='auto'&&!asset.sources?.some(s=>s.id===c.source))c.source='auto';c.assetId=id;c.comparisons=c.comparisons.filter(x=>x!==id);dirty();renderCharts();closeDialog('symbol-dialog');}
function switchWorkspace(name){focusIndex=null;state.workspace=name;state.active=0;setTool('cursor');renderCharts();dirty();}
function toggleFocus(index){if(state.workspace!=='global'||(focusIndex===null&&state.layout===1))return;focusIndex=focusIndex===null?index:null;state.active=index;renderCharts();}
function setTool(name){tool=name;$$('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===tool));chartInstances.forEach((c,i)=>c.update({tool:i===state.active?tool:'cursor'}));$('#tool-hint').textContent=({cursor:'滚轮缩放 · 点击图表切换活动图',trend:'依次点击两个点绘制趋势线 · Esc 取消',horizontal:'点击价格位置绘制水平线 · Esc 取消',rect:'依次点击两个对角点绘制区域 · Esc 取消',measure:'依次点击起点与终点，测量涨跌幅'}[tool]||TOOL_CATALOG.find(t=>t.type===tool)?.labelZh||tool);}
function showDialog(id){$( `#${id}`).showModal();}
function closeDialog(id){$(`#${id}`).close();}
let symbolPicker=null,comparisonPicker=null;
function addComparisonAsset(item){
 if(item.id===activeConfig().assetId)throw Error('该品种已是主图');
 const existing=$('#compare-options input[value="'+item.id+'"]');
 if(existing)existing.checked=true;
 else $('#compare-options').insertAdjacentHTML('beforeend',`<label class="compare-option"><input type="checkbox" checked value="${item.id}"/><span>${escapeHTML(item.name)}<small>${escapeHTML(item.symbol)} · ${escapeHTML(item.exchange)}</small></span></label>`);
 updateComparisonCount();
}
async function chooseSearchAsset(result,{signal},comparison){
 const target=activeConfig(),dialog=$('#'+(comparison?'compare-dialog':'symbol-dialog'));let item=result.asset;
 if(result.provider!=='local'){
  await fetchBars(item.id,target.timeframe,{source:result.provider,limit:500});
  signal.throwIfAborted();if(!dialog.open||target!==activeConfig())return;
  item=rememberSearchAsset(item);
 }
 signal.throwIfAborted();if(!dialog.open||target!==activeConfig())return;
 if(comparison){addComparisonAsset(item);return '已加入待叠加列表，点击应用保存。';}
 selectAsset(item.id);
}
function openSymbols(){
 symbolPicker?.destroy();$('#symbol-dialog-title').textContent=`选择市场 · ${state.active+1} 号图表`;
 symbolPicker=mountSymbolSearch($('#symbol-search-panel'),{inputId:'symbol-search',getAssets:()=>ASSETS,onSelect:(result,context)=>chooseSearchAsset(result,context,false)});
 mountSymbolEntry($('#symbol-add-code'),false);showDialog('symbol-dialog');symbolPicker.focus();
}
function openComparison(){
 comparisonPicker?.destroy();const c=activeConfig(),a=assetById(c.assetId);$('#compare-base').textContent=`主图品种 ${a.name} · ${a.symbol}`;
 $('#compare-options').innerHTML=ASSETS.filter(x=>!x.unavailable&&x.id!==a.id).map(x=>`<label class="compare-option"><input type="checkbox" value="${x.id}" ${c.comparisons.includes(x.id)?'checked':''}/><span>${escapeHTML(x.name)}<small>${escapeHTML(x.symbol)} · ${escapeHTML(x.market)}</small></span></label>`).join('');
 comparisonPicker=mountSymbolSearch($('#compare-search-panel'),{inputId:'compare-search',getAssets:()=>ASSETS,exclude:()=>[a.id,...$$('#compare-options input:checked').map(i=>i.value)],onSelect:(result,context)=>chooseSearchAsset(result,context,true)});
 mountSymbolEntry($('#compare-add-symbol'),true);updateComparisonCount();showDialog('compare-dialog');comparisonPicker.focus();
}
function updateComparisonCount(){const count=$$('#compare-options input:checked').length;$('#comparison-count').textContent=`已选 ${count} 个比较品种`;}
function openAllTools(){
  const available=chartInstances[state.active].getToolCatalog();
  openUtility(`绘图工具 · ${available.length}`, '', '<input id="tool-search" class="tool-search" placeholder="搜索名称，例如斐波那契、ABC、圆弧" aria-label="搜索绘图工具"/><div class="tool-catalog" id="tool-catalog"></div>');
  const render=()=>{const q=$('#tool-search').value.trim().toLowerCase(),groups=new Map();for(const item of available){const meta=TOOL_CATALOG.find(t=>t.type===item.type)||{}, label=meta.labelZh||item.label, group=meta.groupZh||item.group;if(!`${item.type} ${label} ${item.label}`.toLowerCase().includes(q))continue;if(!groups.has(group))groups.set(group,[]);groups.get(group).push({...item,labelZh:label});}$('#tool-catalog').innerHTML=[...groups].map(([group,items])=>`<h3>${escapeHTML(group)}</h3><div class="tool-catalog-grid">${items.map(t=>`<button data-pick-tool="${escapeHTML(t.type)}"><span>${escapeHTML(t.labelZh)}</span><small>${escapeHTML(TOOL_CATALOG.find(x=>x.type===t.type)?.label||t.type)}</small></button>`).join('')}</div>`).join('')||'<p>无匹配工具</p>';};
  $('#tool-search').addEventListener('input',render);render();$('#tool-search').focus();
}
let utilityCleanup=()=>{};
function openUtility(title,eyebrow,html){utilityCleanup();utilityCleanup=()=>{};$('#utility-title').textContent=title;$('#utility-eyebrow').textContent=eyebrow;$('#utility-content').innerHTML=html;showDialog('utility-dialog');}
function renderBottom(){
  $$('[data-bottom]').forEach(b=>b.classList.toggle('active',b.dataset.bottom===bottomTab));
  $('#note-count').textContent=state.notes.length;$('#notes-tab-count').textContent=state.notes.length;
  if(bottomTab==='notes')$('#bottom-content').innerHTML=`<div class="note-list"><button class="note-card" id="new-note"><b>＋ 新建笔记</b></button>${state.notes.map((n,i)=>`<button class="note-card" data-note="${i}"><b>${escapeHTML(n.title)}</b><small>${escapeHTML(n.symbols)} · ${escapeHTML(n.time)}</small></button>`).join('')}</div>`;
  if(bottomTab==='sources'){
    const entries=new Map();for(const index of visibleIndices()){const c=configs()[index];for(const assetId of [c.assetId,...c.comparisons]){const comparison=assetId!==c.assetId;const source=comparison?comparisonSource(assetId):(c.source||'auto');entries.set(`${assetId}:${c.timeframe}:${source}`,{assetId,timeframe:c.timeframe,source,comparison});}}
    $('#bottom-content').innerHTML=`<div class="source-list">${[...entries.values()].map(c=>{const r=c.comparison?comparisonSnapshot(c.assetId,c.timeframe):getSnapshot(c.assetId,c.timeframe,c.source);return `<div class="source-item"><strong>${escapeHTML(assetById(c.assetId).name)} · ${escapeHTML(r?.source?.name||'未连接')}</strong>${escapeHTML(r?.source?.symbol||'')} · ${c.timeframe}<br>行情 ${formatTime(r?.asOf)} · 获取 ${formatTime(r?.fetchedAt)}<br>${r?.bars?.length?`${r.bars.length} 根 · ${formatTime(r.bars[0].time)} 至 ${formatTime(r.bars.at(-1).time)}<br>`:''}${escapeHTML(r?.error||r?.delay?.label||'等待响应')}${(r?.warnings||[]).map(w=>`<br>${escapeHTML(w)}`).join('')}</div>`;}).join('')}</div>`;
  }
}
function showBottom(tab){bottomTab=tab;ensurePanel('bottom');$('.bottom-panel').classList.remove('collapsed');$('#toggle-bottom').setAttribute('aria-label','收起观察面板');renderBottom();}
const prompts=[{label:'计算当前图表统计',prompt:'统计当前图表'},{label:'计算工作区全部品种',prompt:'统计当前工作区'}];
function resetResearch(){researchRequest++;currentResearch=null;$('#send-research').disabled=false;$('#ai-output').innerHTML=`<div class="ai-welcome"><p class="connection-state">本地行情统计</p><div class="prompt-list">${prompts.map((p,i)=>`<button class="prompt-chip" data-prompt="${i}">${p.label}</button>`).join('')}</div></div>`;}
async function runResearch(prompt){
  if(!prompt.trim())return;
  const request=++researchRequest,context={assets:visibleAssets(),timeframe:activeConfig().timeframe,activeAsset:assetById(activeConfig().assetId),workspace:state.workspace};
  if(/当前图表/.test(prompt))context.assets=[context.activeAsset];
  currentQuestion=prompt;currentContext=context;currentResearch=null;
  ensurePanel('ai');
  showResearchTab('statistics');
  $('#ai-input').value='';$('#send-research').disabled=true;
  $('#ai-output').textContent='计算中…';
  if(request!==researchRequest)return;
  try{
    const assets=/当前图表/.test(prompt)?[context.activeAsset]:context.assets;
    const data=await Promise.all(assets.map(async a=>{
      const c=configs().find(c=>c.assetId===a.id),source=c?(c.source||'auto'):comparisonSource(a.id);
      try{return [a.id,await fetchBars(a.id,context.timeframe,{source})];}
      catch{return [a.id,c?getSnapshot(a.id,context.timeframe,source):comparisonSnapshot(a.id,context.timeframe)];}
    }));
    if(request!==researchRequest)return;
    currentResearch=generateResearch({assets,timeframe:context.timeframe,snapshots:Object.fromEntries(data)});
    const r=currentResearch;
    $('#ai-output').innerHTML=`<article class="research-result"><div class="research-context">${escapeHTML(context.assets.map(a=>a.symbol).join(' · '))} / ${context.timeframe.toUpperCase()}</div><h3>${escapeHTML(r.title)}</h3><p>${escapeHTML(r.summary)}</p>${r.sections.map(s=>`<h4>${escapeHTML(s.heading)}</h4><p>${escapeHTML(s.text)}</p>`).join('')}<div class="research-source">${r.sources.map(s=>`<b>${escapeHTML(s.label)}</b> · ${escapeHTML(s.detail)}`).join('<br>')}</div><button class="research-save" id="save-research">${icon('book')}保存到研究笔记</button></article>`;
  }catch(error){ $('#ai-output').innerHTML=`<div class="ai-question">${escapeHTML(prompt)}</div><p class="utility-copy">${escapeHTML(error.message)}</p><button class="secondary-button" id="retry-research">重新计算</button>`; }
  $('#send-research').disabled=false;
}
async function saveResearch(){if(!currentResearch)return;const button=$('#save-research');button.disabled=true;try{const record={kind:'real-statistics',title:currentResearch.title,question:currentQuestion,body:[currentResearch.summary,...currentResearch.sections.map(s=>`${s.heading}\n${s.text}`)].join('\n\n'),symbols:currentContext.assets.map(a=>a.symbol).join(' / '),time:new Date().toLocaleString('zh-CN',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}),sources:currentResearch.sources};await saveSharedNote(record);const ok=await persist(true);showBottom('notes');$('#save-research').innerHTML=`${icon('check')}${ok?'已保存到研究笔记':'已加入笔记 · 尚未存盘'}`;$('#save-research').disabled=true;toast(ok?'研究笔记已保存':'本地保存失败，笔记仍在内存中');}catch(e){button.disabled=false;toast(e.message);}}
function openNote(index){const n=state.notes[index];if(!n)return;openUtility(n.title,n.kind==='ai-generated'?'AI 生成':n.kind==='manual'?'笔记':'本地统计',`<p class="research-context">${escapeHTML(n.symbols)} · ${escapeHTML(n.time)}${n.kind==='ai-generated'?`<br>${escapeHTML(n.provider)} · ${escapeHTML(n.model)}`:''}</p><div class="ai-question">${escapeHTML(n.question)}</div><div class="note-detail">${escapeHTML(n.body)}</div><div class="utility-actions"><button class="primary-button" id="edit-note" data-note-id="${escapeHTML(n.id)}">编辑笔记</button><button class="secondary-button" id="delete-note" data-note-id="${escapeHTML(n.id)}">删除此笔记</button></div>`);}

let alertRecords=[],alertEvents=[],seenAlerts=null,alertServiceError='',alertServiceAvailable=false,alertMonitorRunning=false,alertPollSequence=0;
function alertRuleStatus(record,{available=true,running=true}={}){
  if(!available)return '连接中断 · 状态未确认';
  if(!record)return '已删除';
  if(record.status==='paused')return '已暂停';
  if(record.status==='triggered')return '已触发';
  if(record.status!=='active')return '状态未知';
  if(!running)return '服务未监测';
  return record.error?'行情错误':record.waiting||'监测中';
}
function alertDrawingRule(d){return d?.type==='pricealert'&&d.props?.alertId&&(!d.props.alertDrawingId||d.props.alertDrawingId===d.id)?d.props.alertId:null;}
function updateAlertDrawing(instance,id,patch){instance.alertSyncing=true;try{instance.chart.drawings.update(id,patch);}finally{instance.alertSyncing=false;}}
function syncAlertDrawings(){
  for(const instance of chartInstances.filter(Boolean))for(const d of instance.getDrawingList?.()||[]){
    if(d.type!=='pricealert')continue;
    const ruleId=alertDrawingRule(d);
    if(!ruleId){if(d.props?.alertId)updateAlertDrawing(instance,d.id,{props:{...d.props,alertId:null,alertDrawingId:d.id,status:'未启用'}});continue;}
    const r=alertRecords.find(record=>record.id===ruleId),status=alertRuleStatus(r,{available:alertServiceAvailable,running:alertMonitorRunning});
    const patch={};
    if(d.props.status!==status||r&&d.props.condition!==r.condition)patch.props={...d.props,status,...(r?{condition:r.condition}:{})};
    if(alertServiceAvailable&&r&&Number.isFinite(r.price)&&d.anchors[0]&&d.anchors[0].price!==r.price&&!instance.alertPendingEdits?.has(d.id))patch.anchors=[{...d.anchors[0],price:r.price},...d.anchors.slice(1)];
    if(Object.keys(patch).length)updateAlertDrawing(instance,d.id,patch);
  }
}
async function alertRequest(path='',method='GET',body){const response=await fetch(`/api/alerts${path}`,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});const data=await response.json();if(!response.ok||!data.ok)throw new Error(data.error?.message||'告警请求失败');return data;}
async function pollAlerts(){
  const sequence=++alertPollSequence;
  try{const data=await alertRequest();if(sequence!==alertPollSequence)return false;alertRecords=data.records;alertEvents=data.events;alertServiceAvailable=true;alertServiceError='';alertMonitorRunning=data.monitor?.running!==false;$('#alert-count').textContent=alertRecords.filter(r=>r.status==='active').length;
    if(seenAlerts)for(const event of alertEvents)if(!seenAlerts.has(event.id))toast(`${assetById(event.asset).name} 告警触发：${formatPrice(event.asset,event.price)} · ${formatTime(event.quoteTime)}`);
    seenAlerts=new Set(alertEvents.map(e=>e.id));
    syncAlertDrawings();return true;
  }catch(error){if(sequence!==alertPollSequence)return false;alertServiceAvailable=false;alertServiceError=error.message;$('#alert-count').textContent='!';syncAlertDrawings();return false;}
}
function installChartAlerts(instance,config){
  const linked=new Map(),pending=new Map();instance.alertPendingEdits=pending;let placedAt=0;
  const refreshLinks=()=>{linked.clear();for(const d of instance.getDrawingList()||[]){const rule=alertDrawingRule(d);if(rule){linked.set(d.id,rule);if(!d.props.alertDrawingId)updateAlertDrawing(instance,d.id,{props:{...d.props,alertDrawingId:d.id}});}}};
  refreshLinks();
  const capture=()=>{placedAt=instance.chart.drawings.getTool?.()==='pricealert'?Date.now():0;};
  instance.container.addEventListener('pointerdown',capture,true);
  instance.unsubs.push(()=>{instance.container.removeEventListener('pointerdown',capture,true);for(const entry of pending.values())clearTimeout(entry.timer);pending.clear();});
  instance.unsubs.push(instance.chart.on('drawing:created',({id})=>{
    const d=instance.getDrawingList().find(x=>x.id===id);if(d?.type!=='pricealert')return;
    const interactive=placedAt>0&&Date.now()-placedAt<1000;placedAt=0;linked.delete(id);
    // A copied line has no authority to edit its original server rule.
    updateAlertDrawing(instance,id,{props:{...d.props,alertId:null,alertDrawingId:id,status:'未启用'}});
    if(interactive)queueMicrotask(()=>{if(!instance.destroyed){const current=instance.getDrawingList().find(x=>x.id===id);if(current&&!alertDrawingRule(current))void configurePriceAlert(instance,current,{...config});}});
  }));
  const edited=({id})=>{
    if(instance.alertSyncing||instance.destroyed)return;
    const d=instance.getDrawingList().find(x=>x.id===id),rule=alertDrawingRule(d);
    if(!rule){linked.delete(id);clearTimeout(pending.get(id)?.timer);pending.delete(id);return;}
    linked.set(id,rule);const r=alertRecords.find(x=>x.id===rule),price=d.anchors[0]?.price;
    if(!r||!Number.isFinite(price)||price===r.price){clearTimeout(pending.get(id)?.timer);pending.delete(id);return;}
    clearTimeout(pending.get(id)?.timer);
    const entry={price,timer:setTimeout(async()=>{
      if(instance.destroyed)return;
      const current=instance.getDrawingList().find(x=>x.id===id);
      if(alertDrawingRule(current)!==rule){pending.delete(id);return;}
      try{const response=await alertRequest(`/${rule}`,'PATCH',{price});alertRecords=alertRecords.map(record=>record.id===rule?response.record:record);}
      catch(error){toast(error.message);}
      finally{if(pending.get(id)===entry)pending.delete(id);if(!instance.destroyed)await pollAlerts();}
    },400)};pending.set(id,entry);
  };
  instance.unsubs.push(instance.chart.on('drawing:edited',edited));
  const reconcile=()=>{
    const present=new Set(instance.getDrawingList().map(d=>d.id));
    for(const [id,rule]of linked)if(!present.has(id)){linked.delete(id);clearTimeout(pending.get(id)?.timer);pending.delete(id);void alertRequest(`/${rule}`,'PATCH',{status:'paused'}).then(pollAlerts).catch(e=>toast(e.message));}
  };
  instance.unsubs.push(instance.chart.on('drawing:removed',reconcile));
  instance.unsubs.push(instance.chart.on('drawing:history',()=>{reconcile();for(const d of instance.getDrawingList())edited({id:d.id});syncAlertDrawings();}));
  instance.unsubs.push(instance.chart.on('drawing:replaced',()=>{for(const entry of pending.values())clearTimeout(entry.timer);pending.clear();refreshLinks();syncAlertDrawings();}));
}
async function configurePriceAlert(instance,d,config){
  const price=d.anchors[0]?.price;if(!Number.isFinite(price))return;
  openUtility('价格告警','',`<p class="utility-copy">${escapeHTML(assetById(config.assetId).name)} · 本机服务运行时每 30 秒检查。使用启用后的新报价，触发一次后停止。行情延迟遵循数据源。</p><label class="field-label">价格</label><input class="field-input" id="rule-price" type="number" step="any" value="${price}"/><label class="field-label">条件</label><select class="field-input" id="rule-condition"><option value="cross">价格穿越</option><option value="above">达到或高于</option><option value="below">达到或低于</option></select><p class="utility-copy" id="rule-status"></p><div class="utility-actions"><button class="primary-button" id="activate-price-rule">启用告警</button></div>`);
  const button=$('#activate-price-rule'),priceInput=$('#rule-price'),conditionInput=$('#rule-condition'),status=$('#rule-status'),dialog=$('#utility-dialog');
  let cancelled=false;const onClose=()=>{cancelled=true;};dialog.addEventListener('close',onClose,{once:true});
  button.onclick=async()=>{
    const value=Number(priceInput.value),condition=conditionInput.value;
    if(!Number.isFinite(value)||value<=0){status.textContent='请输入有效价格';return;}
    button.disabled=true;
    try{
      const response=await alertRequest('','POST',{asset:config.assetId,source:config.source||'auto',price:value,condition});
      const current=instance.destroyed?null:instance.getDrawingList().find(x=>x.id===d.id);
      const attach=current&&!cancelled&&button.isConnected;
      if(attach){alertRecords=alertRecords.filter(record=>record.id!==response.record.id).concat(response.record);instance.chart.drawings.update(d.id,{anchors:[{...current.anchors[0],price:value}],props:{...current.props,alertId:response.record.id,alertDrawingId:d.id,status:'监测中',condition}});}
      else await alertRequest(`/${response.record.id}`,'PATCH',{status:'paused'});
      await pollAlerts();if(button.isConnected&&!cancelled)closeDialog('utility-dialog');toast(attach?'告警已启用':'操作已取消，新建告警已暂停');
    }catch(error){if(status.isConnected)status.textContent=error.message;button.disabled=false;}
    finally{dialog.removeEventListener('close',onClose);}
  };
}
function editAlertRule(record){
  openUtility('修改告警','',`<p class="utility-copy">${escapeHTML(assetById(record.asset).name)} · 修改监测中的规则会从现在重新开始。已暂停或已触发的规则不会自动重新启用。</p><label class="field-label" for="edit-alert-price">价格</label><input class="field-input" id="edit-alert-price" type="number" step="any" value="${record.price}"/><label class="field-label" for="edit-alert-condition">条件</label><select class="field-input" id="edit-alert-condition"><option value="cross">价格穿越</option><option value="above">达到或高于</option><option value="below">达到或低于</option></select><p class="utility-copy" id="edit-alert-status" role="status"></p><div class="utility-actions"><button class="primary-button" id="save-alert-rule">保存修改</button><button class="secondary-button" id="back-to-alerts">返回告警列表</button></div>`);
  const priceInput=$('#edit-alert-price'),conditionInput=$('#edit-alert-condition'),status=$('#edit-alert-status'),button=$('#save-alert-rule');conditionInput.value=record.condition;
  $('#back-to-alerts').onclick=()=>void openAlerts();
  button.onclick=async()=>{
    const price=Number(priceInput.value),condition=conditionInput.value;
    if(!Number.isFinite(price)||price<=0){status.textContent='请输入大于 0 的有效价格';return;}
    button.disabled=true;
    try{
      const response=await alertRequest(`/${record.id}`,'PATCH',{price,condition});
      alertRecords=alertRecords.map(item=>item.id===record.id?response.record:item);syncAlertDrawings();
      if(button.isConnected)await openAlerts();toast('告警价格与条件已保存');
    }catch(error){if(status.isConnected)status.textContent=error.message;button.disabled=false;}
  };
}
async function openAlerts(){
  await pollAlerts();const disabled=alertServiceAvailable?'':' disabled';
  openUtility('价格告警','',`<p class="utility-copy">本机服务运行时每30秒检查；仅使用启用后的新报价。选择绘图工具“价格告警”，在图上点击价格可新建。关闭浏览器后服务仍可监测；停止本机服务则停止。</p>${alertServiceAvailable?'':`<p class="utility-copy" role="alert">无法连接告警服务：${escapeHTML(alertServiceError)}。下面只保留上次记录，当前状态未确认。</p>`}<div class="alert-log">${alertRecords.map(r=>`<div class="alert-record"><b>${escapeHTML(assetById(r.asset).name)} · ${formatPrice(r.asset,r.price)} · ${escapeHTML(alertRuleStatus(r,{available:alertServiceAvailable,running:alertMonitorRunning}))}</b><small>${escapeHTML(({cross:'价格穿越',above:'达到或高于',below:'达到或低于'})[r.condition]||'')} · ${escapeHTML((r.status==='active'?(r.error||r.waiting):'')||r.delayLabel||'')} · 最近检查 ${r.checkedAt?formatTime(r.checkedAt/1000):'—'}</small><button data-alert-action="edit" data-alert-id="${r.id}"${disabled}>修改价格/条件</button><button data-alert-action="${r.status==='active'?'pause':'resume'}" data-alert-id="${r.id}"${disabled}>${r.status==='active'?'暂停':'重新启用'}</button><button data-alert-action="delete" data-alert-id="${r.id}"${disabled}>删除</button></div>`).join('')||`<p>${alertServiceAvailable?'暂无告警。':'尚未读取到告警记录。'}</p>`}</div><div class="alert-log">${alertEvents.slice(0,20).map(e=>`<p>${escapeHTML(assetById(e.asset).name)} ${formatPrice(e.asset,e.price)}<small> · ${formatTime(e.quoteTime)} · ${escapeHTML(e.source||'')}</small></p>`).join('')}</div>`);
  $$('[data-alert-action]').forEach(b=>b.onclick=async()=>{
    const action=b.dataset.alertAction,record=alertRecords.find(r=>r.id===b.dataset.alertId);
    if(action==='edit'){if(record)editAlertRule(record);return;}
    b.disabled=true;try{await alertRequest(`/${b.dataset.alertId}`,action==='delete'?'DELETE':'PATCH',action==='delete'?undefined:{status:action==='pause'?'paused':'active'});await openAlerts();}catch(e){b.disabled=false;toast(e.message);}
  });
}

let lastTVIdentity='';
function updateTVStatus(data){
  const identity=data.connected?`${data.username}:${data.expiresAt||''}`:'public';
  $('#tv-account').textContent=data.connected?'TV 已登录':'TV 账户';
  if(lastTVIdentity&&identity!==lastTVIdentity){invalidateMarketData();void refreshMarket(true);}
  lastTVIdentity=identity;
}
async function pollTVStatus(){try{updateTVStatus(await getTVAccountStatus());}catch{$('#tv-account').textContent='TV 状态未知';}}
function openTradingViewAccount(){
  openUtility('TradingView 账户','',`<div id="tv-account-settings"></div>`);
  const symbol=assetById(activeConfig().assetId).sources?.find(s=>s.id==='tradingview')?.symbol||'NASDAQ:AAPL';
  const mounted=mountTVAccount($('#tv-account-settings'),{symbol,onChanged:updateTVStatus});utilityCleanup=()=>mounted.destroy();
}

function openSettings(section='appearance'){
  openUtility('工作台设置','',`<div class="settings-tabs" role="tablist"><button data-settings-tab="appearance" role="tab">外观</button><button data-settings-tab="data" role="tab">数据源</button><button data-settings-tab="ai" role="tab">AI 接入</button><button data-settings-tab="sync" role="tab">个人同步</button><button data-settings-tab="workspace" role="tab">工作区</button></div><div id="settings-section" class="settings-section"></div>`);
  let settingsCleanup=()=>{};utilityCleanup=()=>settingsCleanup();
  const mount=tab=>{
    settingsCleanup();settingsCleanup=()=>{};
    $$('#utility-content [data-settings-tab]').forEach(button=>button.setAttribute('aria-selected',String(button.dataset.settingsTab===tab)));
    const container=$('#settings-section');
    if(tab==='appearance')mountThemeSettings(container,themeController);
    else if(tab==='sync'){if(personalSync){const mounted=mountSyncSettings(container,personalSync);settingsCleanup=()=>mounted.destroy();}else container.textContent='本地存储尚未就绪';}
    else if(tab==='workspace')container.innerHTML=`<p class="settings-hint">绘图与笔记保存在本机 IndexedDB，可在“个人同步”中连接服务器。面板布局保留在此设备。</p><div class="utility-actions"><button class="secondary-button" id="reset-layout">恢复默认图表布局</button><button class="primary-button" id="settings-save">保存工作区</button></div>`;
    else if(tab==='data'){const mounted=mountDataSourceSettings(container,{onChanged:catalog=>{applyMarketCatalog(catalog);invalidateMarketData();renderCharts();void refreshWatchlist();},onError:error=>toast(error.message)});settingsCleanup=()=>mounted.destroy();}
    else if(tab==='ai'){const mounted=mountAISettings(container,{onSaved:()=>{void aiResearch?.refresh().catch(error=>toast(error.message));},onClose:()=>closeDialog('utility-dialog')});settingsCleanup=()=>mounted.destroy();}
    else container.textContent='加载设置…';
  };
  $$('#utility-content [data-settings-tab]').forEach(button=>button.onclick=()=>mount(button.dataset.settingsTab));mount(section);
}
function showResearchTab(tab){
  $('#ai-live-panel').hidden=tab!=='ai';$('#ai-statistics-panel').hidden=tab!=='statistics';
  $$('[data-research-tab]').forEach(button=>button.setAttribute('aria-selected',String(button.dataset.researchTab===tab)));
}
async function getAIContext({signal}={}){
  signal?.throwIfAborted();
  const requests=visibleIndices().flatMap(index=>{const c=configs()[index];return [{asset:c.assetId,timeframe:c.timeframe,source:c.source||'auto'},...c.comparisons.map(asset=>({asset,timeframe:c.timeframe,source:comparisonSource(asset),comparison:true}))];});
  const distinct=[...new Map(requests.map(r=>[`${r.source}:${r.asset}:${r.timeframe}`,r])).values()];
  const pending=Promise.all(distinct.map(async r=>{
    const asset=assetById(r.asset);let data,error;
    try{data=await fetchBars(r.asset,r.timeframe,{source:r.source,force:true,limit:160});}catch(e){error=e.message;data=r.comparison?comparisonSnapshot(r.asset,r.timeframe):getSnapshot(r.asset,r.timeframe,r.source);}
    if(!data?.bars?.length)return {asset:asset.name,symbol:asset.symbol,timeframe:r.timeframe,error:error||'没有行情'};
    return {asset:asset.name,symbol:asset.symbol,timeframe:r.timeframe,source:data.source,quote:data.quote,asOf:data.asOf,fetchedAt:data.fetchedAt,delay:data.delay,warnings:data.warnings,error:error||data.error||null,bars:data.bars.slice(-120)};
  }));
  let cancel;
  const observations=await (signal?Promise.race([pending,new Promise((_,reject)=>{cancel=()=>reject(signal.reason||new DOMException('Aborted','AbortError'));signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();})]).finally(()=>signal.removeEventListener('abort',cancel)):pending);
  if(!observations.some(item=>item.bars?.length))throw new Error('当前图表没有可用真实行情，无法发起研究');
  return {capturedAt:new Date().toISOString(),timeZone:'Asia/Taipei',observations,sources:observations.map(o=>({label:o.source?.name||o.asset,symbol:o.source?.symbol||o.symbol,timeframe:o.timeframe,asOf:o.asOf,delay:o.delay?.label,error:o.error})),rules:'仅使用每个品种列出的真实K线。时间为UTC epoch秒；市场交易时段、报价币种及覆盖范围各异；缺失数据未填补。不得将K线开盘时间称为最新成交时间，不把tick量视为集中成交量。'};
}
async function saveAIResearch(result){
  await saveSharedNote({...result,title:result.question.slice(0,80),symbols:result.sources.map(s=>s.symbol||s.label).join(' / '),time:new Date(result.generatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Taipei'}),kind:'ai-generated'});
  const ok=await persist(true);showBottom('notes');if(!ok)throw new Error('笔记已在内存中，但本地保存失败');toast('AI 研究已保存');
}
function openNewWorkspace(){openUtility('切换工作区','',`<div class="settings-list"><button class="symbol-result" data-new-template="global">${icon('grid')}<span><b>全球市场</b><small>四图并列 · 独立品种与周期</small></span></button><button class="symbol-result" data-new-template="compare">${icon('layers')}<span><b>跨资产比较</b><small>主图蜡烛 · 多标的折线叠加</small></span></button></div>`);}

document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.dataset.close)closeDialog(b.dataset.close);
  if(b.dataset.selectAsset)selectAsset(b.dataset.selectAsset);
  if(b.dataset.workspace)switchWorkspace(b.dataset.workspace);
  if(b.dataset.timeframe){activeConfig().timeframe=b.dataset.timeframe;dirty();renderCharts();}
  if(b.dataset.tool)setTool(b.dataset.tool);
  if(b.dataset.pickTool){closeDialog('utility-dialog');setTool(b.dataset.pickTool);}
  if(b.dataset.layout){if(state.workspace==='compare')switchWorkspace('global');focusIndex=null;state.layout=Number(b.dataset.layout);state.active=0;$('#layout-menu').hidden=true;$('#layout-button').setAttribute('aria-expanded','false');dirty();renderCharts();}
  if(b.dataset.cardSource!=null){selectChart(Number(b.dataset.cardSource));showBottom('sources');}
  if(b.dataset.retryFeed!=null)void loadChartData(Number(b.dataset.retryFeed),chartInstances[Number(b.dataset.retryFeed)],configs()[Number(b.dataset.retryFeed)],true);
  if(b.dataset.cardSymbol!=null){selectChart(Number(b.dataset.cardSymbol));openSymbols();}
  if(b.dataset.cardCompare!=null){selectChart(Number(b.dataset.cardCompare));openComparison();}
  if(b.dataset.focusChart!=null)toggleFocus(Number(b.dataset.focusChart));
  if(b.dataset.loadHistory!=null){const i=Number(b.dataset.loadHistory);void loadChartHistory(i,chartInstances[i],configs()[i]);}
  if(b.dataset.rangeAi!=null){const i=Number(b.dataset.rangeAi);selectChart(i);setTool('airange');toast('在图上依次点击区间起点和终点，完成后自动分析；Esc 取消');}
  if(b.dataset.removeComparison){const c=configs()[Number(b.dataset.card)];c.comparisons=c.comparisons.filter(id=>id!==b.dataset.removeComparison);dirty();renderCharts();}
  if(b.dataset.bottom)showBottom(b.dataset.bottom);
  if(b.dataset.prompt!=null)runResearch(prompts[Number(b.dataset.prompt)].prompt);
  if(b.dataset.note!=null)openNote(Number(b.dataset.note));
  if(b.dataset.nav){if(b.dataset.nav==='terminal'){switchWorkspace('global');}if(b.dataset.nav==='markets')openSymbols();if(b.dataset.nav==='research')showBottom('notes');if(b.dataset.nav==='alerts')void openAlerts();}
  if(b.dataset.newTemplate){switchWorkspace(b.dataset.newTemplate);closeDialog('utility-dialog');}
  if(b.dataset.range){const option=rangeOption(b.dataset.range);if(!option.disabled){chartInstances[state.active]?.setVisibleBars?.(option.count);$$('[data-range]').forEach(x=>x.classList.toggle('active',x===b));}}

  const handlers={
    'open-symbol':openSymbols,'watch-add':openSymbols,'view-all-markets':openSymbols,'open-comparison':openComparison,
    'refresh-market':()=>void refreshMarket(true),'tv-account':()=>void openTradingViewAccount(),'save-workspace':()=>persist(),'settings':openSettings,'new-workspace':openNewWorkspace,'add-workspace-tab':openNewWorkspace,
    'toggle-right':()=>{workspaceLayout?.togglePanel('ai');},
    'layout-button':()=>{$('#layout-menu').hidden=!$('#layout-menu').hidden;b.setAttribute('aria-expanded',String(!$('#layout-menu').hidden));},
    'indicator-toggle':()=>{const c=activeConfig();c.showMA=!c.showMA;chartInstances[state.active].update({showMA:c.showMA});updateControls();dirty();},
    'sync-toggle':()=>{state.sync=!state.sync;chartInstances.forEach(c=>c.setCrosshair(null));updateControls();dirty();},
    'magnet-toggle':()=>{magnet=!magnet;b.classList.toggle('active',magnet);b.setAttribute('aria-pressed',String(magnet));chartInstances.forEach(c=>c.update({magnet}));toast(magnet?'磁吸已开启：绘图吸附到开、高、低、收价格':'磁吸已关闭');},
    'undo-drawing':()=>chartInstances[state.active]?.undo(),'clear-drawing':()=>{chartInstances[state.active]?.clearDrawings();toast('已清空当前图绘图，可使用撤销恢复');},
    'all-drawing-tools':openAllTools,'drawing-objects':()=>chartInstances[state.active]?.openObjectTree(),
    'drawing-help':()=>openUtility('绘图操作','',`<div class="shortcut-list"><div>取消绘制<kbd>Esc</kbd></div><div>线段按 45° 对齐<kbd>按住 Shift</kbd></div><div>临时强磁吸（放置锚点）<kbd>Ctrl / ⌘</kbd></div><div>多选绘图<kbd>Shift + 点击</kbd></div><div>克隆并拖动<kbd>Ctrl / ⌘ + 拖动</kbd></div><div>撤销 / 重做<kbd>⌘Z / ⌘⇧Z</kbd></div><div>删除选中绘图<kbd>Delete</kbd></div></div><p class="utility-copy">双击绘图打开设置。绘图对象面板可选择、锁定、隐藏和删除对象。磁吸支持关闭、弱、强三档。</p>`),
    'toggle-bottom':()=>{workspaceLayout?.togglePanel('bottom');},
    'apply-comparison':()=>{activeConfig().comparisons=$$('#compare-options input:checked').map(i=>i.value);closeDialog('compare-dialog');dirty();renderCharts();toast(activeConfig().comparisons.length?'已加入折线叠加 · 主图保留蜡烛与价格轴':'已移除所有比较品种');},
    'clear-research':resetResearch,'save-research':saveResearch,'retry-research':()=>runResearch(currentQuestion),'start-first-research':()=>runResearch(prompts[0].prompt),
    'settings-save':async()=>{if(await persist())closeDialog('utility-dialog');},'sync-status':()=>openSettings('sync'),'new-note':()=>editNote(),'edit-note':()=>editNote(b.dataset.noteId),
    'reset-layout':()=>{const d=defaults();focusIndex=null;state.global=d.global;state.compare=d.compare;state.workspace='global';state.layout=4;state.active=0;dirty();renderCharts();closeDialog('utility-dialog');toast('已恢复默认图表；笔记保留');},

    'delete-note':async()=>{await personalSync.removeNote(b.dataset.noteId);applyShared();await persist(true);closeDialog('utility-dialog');toast('已删除笔记');}
  };
  Promise.resolve(handlers[b.id]?.()).catch(e=>toast(e.message));
  if(b.dataset.researchTab)showResearchTab(b.dataset.researchTab);
});
document.addEventListener('click',e=>{if(!e.target.closest('.layout-picker')){$('#layout-menu').hidden=true;$('#layout-button').setAttribute('aria-expanded','false');}});
$('#symbol-dialog').addEventListener('close',()=>{symbolPicker?.destroy();symbolPicker=null;});
$('#compare-dialog').addEventListener('close',()=>{comparisonPicker?.destroy();comparisonPicker=null;});
$('#compare-options').addEventListener('change',updateComparisonCount);
$('#ai-form').addEventListener('submit',e=>{e.preventDefault();runResearch('统计当前工作区');});
$('#ai-input').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(!$('#send-research').disabled)runResearch(e.target.value);}});
$$('dialog').forEach(dialog=>dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}}));
document.addEventListener('keydown',e=>{
  if(e.target.matches('input,textarea,select')||document.querySelector('dialog[open]'))return;
  if(e.key==='Escape'){setTool('cursor');chartInstances.forEach(c=>c.cancelDrawing?.());}
  if(!e.metaKey&&!e.ctrlKey&&!e.altKey){const tools={t:'trend',h:'horizontal',r:'rect',m:'measure'};if(tools[e.key.toLowerCase()]){e.preventDefault();setTool(tools[e.key.toLowerCase()]);}if(e.key==='/'){e.preventDefault();openSymbols();}}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();persist();}
});
addEventListener('pagehide',()=>persist(true));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')persist(true);});
$('#active-source').addEventListener('change',e=>{activeConfig().source=e.target.value;dirty();renderCharts();});
function updateSyncStatus(status){const el=$('#sync-status');if(el)el.textContent=status.error?`${status.pending} 项待传 · ${navigator.onLine===false?'离线':status.error}`:status.busy?'同步中…':status.conflicts?`${status.conflicts} 项冲突`:status.pending?`${status.pending} 项待传`:status.config?'已同步':'仅本机保存';}
function applyShared(){
  if(!personalSync)return;
  state.notes=personalSync.list('note').sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  if(!appReady)return;
  if(pointerBusy){sharedPending=true;return;}
  applyingShared=true;
  try{for(const instance of chartInstances){if(!instance)continue;const document=personalSync.drawings(instance.sharedScope);if(stableJSON(instance.getDrawings())!==stableJSON(document)){instance.setDrawings(document);state.drawings[instance.sharedKey]=document;state.nativeStates[instance.sharedKey]=instance.getNativeState();}instance.syncDocument=instance.getDrawings();instance.syncRevs=personalSync.revisions(instance.sharedScope);}renderBottom();}
  finally{applyingShared=false;sharedPending=false;}
}
async function saveSharedNote(note){await personalSync.putNote({...note,id:note.id||crypto.randomUUID(),updatedAt:Date.now()});applyShared();}
function editNote(id){
  const original=id?personalSync.list('note').find(n=>n.id===id):null;if(id&&!original)return;
  const baseRev=id?personalSync.entities.get(`note:${id}`)?.rev:0;
  openUtility(original?'编辑笔记':'新建笔记','',`<label class="field-label" for="note-title">标题</label><input class="field-input" id="note-title" value="${escapeHTML(original?.title||'')}"/><label class="field-label" for="note-body">内容</label><textarea class="field-input note-editor" id="note-body">${escapeHTML(original?.body||'')}</textarea><p id="note-save-error" role="status"></p><div class="utility-actions"><button class="primary-button" id="note-save">保存笔记</button></div>`);
  $('#note-save').onclick=async()=>{const button=$('#note-save');button.disabled=true;try{const title=$('#note-title').value.trim(),body=$('#note-body').value;if(!title)throw Error('请填写标题');await personalSync.putNote({...original,id:id||crypto.randomUUID(),kind:original?.kind||'manual',title,body,symbols:original?.symbols||visibleAssets().map(a=>a.symbol).join(' / '),time:new Date().toLocaleString('zh-CN'),updatedAt:Date.now()},{baseRev});applyShared();await persist(true);closeDialog('utility-dialog');showBottom('notes');toast('笔记已保存到此设备');}catch(e){$('#note-save-error').textContent=e.message;button.disabled=false;}};
}
document.addEventListener('pointerdown',e=>{if(e.target.closest('.chart-surface'))pointerBusy=true;},true);
for(const event of ['pointerup','pointercancel'])document.addEventListener(event,()=>{pointerBusy=false;if(sharedPending)queueMicrotask(applyShared);});
async function initializeWorkspace(){
const webSession=await readWebSession();if(webSession.blocked)return;
try{
  if(navigator.locks){const acquired=await new Promise((resolve,reject)=>{navigator.locks.request('guanlan-workspace-writer',{ifAvailable:true},lock=>{resolve(!!lock);return lock?new Promise(()=>{}):undefined;}).catch(reject);});if(!acquired)throw Error('同一浏览器已打开此工作区。请关闭旧页面后刷新，避免两个页面同时覆盖本机资料。');}
  personalSync=await new PersonalSync({onChange:()=>applyShared(),onStatus:updateSyncStatus}).open();
  const previous=await personalSync.store.read('meta','deviceWorkspace');if(previous)state={...state,...previous};
  if(!personalSync.meta.migrated){await personalSync.store.write([{store:'meta',key:'legacyBackup',value:structuredClone(state)}]);await personalSync.migrate(state);}
  state.notes=personalSync.list('note').sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  await restoreMarketCache(personalSync.store);
  if(webSession.enabled&&!webSession.offline&&(!personalSync.meta.config||personalSync.meta.config.url===location.origin))await personalSync.connect({url:location.origin,session:true,deviceName:personalSync.meta.deviceName});
}catch(e){$('#save-status').textContent='本地存储初始化失败';toast(e.message);return;}
try{await refreshMarketCatalog();}catch(error){toast(error.message);}
hydrateIcons();renderRibbon();renderCharts();renderBottom();resetResearch();
aiResearch=mountAIResearch($('#ai-live-panel'),{getContext:getAIContext,onSettings:()=>openSettings('ai'),onSave:saveAIResearch});
workspaceLayout=new WorkspaceLayout({state:state.panelLayout,onChange:next=>{state.panelLayout=next;updateNativeToolbar();persist(true);}});
workspaceLayout.onChartsRendered({workspace:state.workspace,indices:visibleIndices()});
updateNativeToolbar();$('#save-status').textContent=saved?'已恢复此设备工作区':'尚未保存';

appReady=true;window.dispatchEvent(new CustomEvent('guanlan-ready',{detail:{charts:chartInstances.filter(Boolean).length,notes:state.notes.length}}));updateSyncStatus(personalSync.status());personalSync.start();
mountWebSession({session:webSession,save:()=>persist(true),client:personalSync,notify:toast});
if('serviceWorker' in navigator&&location.protocol!=='file:')void navigator.serviceWorker.register('./sw.js').then(registration=>{const offer=()=>{if(registration.waiting&&navigator.serviceWorker.controller){const button=$('#offline-update');button.hidden=false;button.onclick=async()=>{if(await persist(true)){navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});registration.waiting.postMessage({type:'ACTIVATE'});}};}};offer();registration.addEventListener('updatefound',()=>{registration.installing?.addEventListener('statechange',offer);});}).catch(e=>toast(`离线页面缓存失败：${e.message}`));
void navigator.storage?.persist?.();
void refreshWatchlist();void pollAlerts();void pollTVStatus();
}
void initializeWorkspace();
setInterval(()=>{if(document.visibilityState==='visible'){void refreshMarket();void refreshWatchlist();void pollAlerts();void pollTVStatus();}},30000);

$('#utility-dialog').addEventListener('close',()=>{utilityCleanup();utilityCleanup=()=>{};});

function mountSymbolEntry(container,comparison){
 container.className='settings-form symbol-code-entry';container.innerHTML=`<label>行情来源<select data-code-source><option value="tradingview">TradingView</option><option value="binance">Binance</option><option value="yahoo">Yahoo Finance</option></select></label><label>行情代码<input data-code-symbol placeholder="NASDAQ:AAPL / SOLUSDT / 0700.HK" aria-label="添加行情代码" /></label><button class="secondary-button" data-code-add>${comparison?'添加到叠加列表':'添加并切换主图'}</button><span data-code-status role="status"></span>`;
 const button=container.querySelector('[data-code-add]');button.onclick=async()=>{
  button.disabled=true;const status=container.querySelector('[data-code-status]'),dialog=container.closest('dialog'),controller=new AbortController(),cancel=()=>controller.abort();dialog.addEventListener('close',cancel,{once:true});
  try{const provider=container.querySelector('[data-code-source]').value,item=publicAsset(provider,container.querySelector('[data-code-symbol]').value);status.textContent='正在核验真实行情…';const message=await chooseSearchAsset({asset:item,provider},{signal:controller.signal},comparison);if(!controller.signal.aborted)status.textContent=message||'已添加。';}
  catch(e){if(!controller.signal.aborted)status.textContent=e.message;}finally{dialog.removeEventListener('close',cancel);button.disabled=false;}
 };
}
function maybeLoadHistory(index,instance,c){
 if(!instance?.historyGesture||instance.historyBusy||instance.historyStopped)return;
 const range=instance.chart.getVisibleRange(),bars=instance.bars;
 if(range&&bars?.length&&range.from<=bars[Math.min(30,bars.length-1)].time){instance.historyGesture=false;void loadChartHistory(index,instance,c);}
}
async function loadChartHistory(index,instance,c){
 if(!instance||instance.destroyed||instance.historyBusy)return;instance.historyBusy=true;const button=$(`[data-load-history="${index}"]`);if(button){button.disabled=true;button.textContent='加载历史中…';}
 try{const data=await loadOlderBars(c.assetId,c.timeframe,{source:c.source||'auto'});if(instance.destroyed)return;
 const overlays=await Promise.all(c.comparisons.map(async id=>{
  const current=comparisonSeries(id,c.timeframe);
  if(!current.bars.length||current.bars[0].time<=data.bars[0].time)return current;
  try{
    const snapshot=await loadOlderBars(id,c.timeframe,{source:comparisonSource(id)});
    return {...current,bars:snapshot.bars,sourceData:snapshot};
  }catch{return current;}
 }));
 if(instance.destroyed)return;instance.update({bars:data.bars,sourceData:data,comparisons:overlays});instance.historyStopped=false;if(button)button.textContent=`已补载 ${data.historyAdded} 根 · 继续加载`;
 }catch(e){instance.historyStopped=true;if(button){button.textContent='历史未补载 · 点击重试';button.title=e.message;}toast(e.message);}finally{instance.historyBusy=false;if(button)button.disabled=false;}
}
function installRangeAI(instance,c){
 let placed=false;const capture=()=>{placed=instance.chart.drawings.getTool?.()==='airange';};instance.container.addEventListener('pointerdown',capture,true);instance.unsubs.push(()=>instance.container.removeEventListener('pointerdown',capture,true));
 instance.unsubs.push(instance.chart.on('drawing:created',({id})=>{const d=instance.getDrawingList().find(x=>x.id===id);if(!placed||d?.type!=='airange')return;placed=false;queueMicrotask(async()=>{if(instance.destroyed)return;try{const context=rangeResearchContext({asset:assetById(c.assetId),timeframe:c.timeframe,bars:instance.options.bars,sourceData:instance.options.sourceData,anchors:d.anchors,drawingId:id,comparisons:instance.options.comparisons});showResearchTab('ai');if(workspaceLayout&&!workspaceLayout.getState().layouts[state.workspace].panels.ai)workspaceLayout.togglePanel('ai');await aiResearch.runSelection(context);}catch(e){toast(e.message);}});}));
}

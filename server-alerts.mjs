import {TIMEFRAMES} from './prototype/timeframes.js';
import {assetFromId} from './prototype/market-symbols.js';
import { isWorkspaceOrigin } from './request-access.mjs';
import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function alertReached(rule, price, previous) {
  if (!Number.isFinite(price) || !Number.isFinite(rule.price)) return false;
  if (rule.condition === 'above') return price >= rule.price;
  if (rule.condition === 'below') return price <= rule.price;
  return rule.condition === 'cross' && Number.isFinite(previous) && ((previous < rule.price && price >= rule.price) || (previous > rule.price && price <= rule.price));
}

function alertTimeframe(catalog,asset,source){
  if(!catalog)return '15m';
  const portable=assetFromId(asset);if(portable&&!catalog.assets.some(a=>a.id===asset)){const mapped=portable.sources.map(s=>({...s,timeframes:catalog.sources.find(p=>p.id===s.id)?.timeframes||TIMEFRAMES}));catalog={...catalog,assets:[...catalog.assets,{...portable,sources:mapped}]};}
  const mappings=catalog.assets.find(a=>a.id===asset)?.sources?.filter(s=>(source==='auto'&&!s.proxy)||s.id===source)||[];
  const frames=new Set(mappings.flatMap(s=>s.timeframes||[]));
  const chosen=['15m',...TIMEFRAMES.filter(t=>t!=='15m')].find(frame=>frames.has(frame));
  if(!chosen)throw new Error('所选来源没有此品种的可用告警周期');
  return chosen;
}

export function createAlertService({ fetchMarketBars, getMarketCatalog, authorizeBearer=()=>false, storagePath = path.resolve(process.env.GUANLAN_DATA_DIR||'data','alerts.json'), intervalMs = 10000, fetchTimeoutMs = 20000 }) {
  let records = [], events = [], timer = null, pollTask = null, pollAbort = null, lastPoll = null, saveChain = Promise.resolve(), generation = 0, stopped = false;
  const ready = readFile(storagePath, 'utf8').then(t => {
    const saved = JSON.parse(t);
    records = Array.isArray(saved.records) ? saved.records.filter(r => r.status !== 'deleted') : [];
    events = Array.isArray(saved.events) ? saved.events.slice(0, 200) : [];
  }).catch(e => { if (e.code !== 'ENOENT') throw e; });
  const save = () => {
    const body = JSON.stringify({ version: 1, records, events });
    saveChain = saveChain.catch(() => {}).then(async () => {
      await mkdir(path.dirname(storagePath), { recursive: true, mode: 0o700 });
      const tempPath = `${storagePath}.${randomUUID()}.tmp`;
      try { await writeFile(tempPath, body, { mode: 0o600, flag: 'wx' }); await rename(tempPath, storagePath); }
      finally { await rm(tempPath, { force: true }).catch(() => {}); }
    });
    return saveChain;
  };
  async function fetchQuote(asset, source, parentSignal) {
    const controller = new AbortController();
    let rejectAbort;
    const aborted = new Promise((_, reject) => { rejectAbort = reject; });
    const onAbort = () => { controller.abort(); rejectAbort(new Error('行情轮询已停止')); };
    parentSignal.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => { controller.abort(); rejectAbort(new Error('行情请求超时')); }, fetchTimeoutMs);
    try {
      if (parentSignal.aborted) onAbort();
      return await Promise.race([aborted, Promise.resolve().then(async () => { const catalog=getMarketCatalog?await getMarketCatalog():null;controller.signal.throwIfAborted(); return fetchMarketBars({ asset, timeframe:alertTimeframe(catalog,asset,source), limit: 2, source, signal: controller.signal }); })]);
    } finally { clearTimeout(timeout); parentSignal.removeEventListener('abort', onAbort); }
  }
  async function runPoll(runGeneration, signal) {
    // Each copy identifies the exact armed revision. A pause, delete, rearm, or edit
    // while the feed is pending must not be undone by that older feed response.
    const active = records.filter(r => r.status === 'active').map(r => ({ ...r }));
    const results = new Map();
    await Promise.all([...new Set(active.map(r => `${r.asset}\0${r.source}`))].map(async key => {
      const [asset, source] = key.split('\0');
      try { results.set(key, { data: await fetchQuote(asset, source, signal) }); }
      catch (error) { results.set(key, { error: error.message }); }
    }));
    if (stopped || runGeneration !== generation || signal.aborted) return;
    const now = Date.now(); lastPoll = now;
    let changed = false;
    for (const snapshot of active) {
      const r = records.find(record => record.id === snapshot.id);
      if (!r || r.status !== 'active' || r.armedAt !== snapshot.armedAt || (r.revision || 0) !== (snapshot.revision || 0)) continue;
      const result = results.get(`${r.asset}\0${r.source}`); r.checkedAt = now; changed = true;
      if (!result || result.error) { r.error = result?.error || '行情获取失败'; continue; }
      const data = result.data, q = data?.quote;
      r.sourceName = data?.source?.name; r.delayLabel = data?.delay?.label;
      if (!q || !Number.isFinite(q.price) || !Number.isFinite(q.time) || q.time <= 0) { r.error = '数据源没有可验证时间的报价'; continue; }
      r.error = null; r.lastPrice = q.price; r.quoteTime = q.time;
      if (q.time * 1000 < r.armedAt) { r.waiting = '等待启用后的新报价'; continue; }
      r.waiting = null;
      if (q.time <= Number(r.evaluatedTime || 0)) continue;
      const reached = alertReached(r, q.price, r.previousPrice);
      r.previousPrice = q.price; r.evaluatedTime = q.time;
      if (reached) {
        r.status = 'triggered'; r.triggeredAt = now;
        events.unshift({ id: randomUUID(), alertId: r.id, asset: r.asset, price: q.price, target: r.price, condition: r.condition, quoteTime: q.time, time: now, source: r.sourceName, delay: r.delayLabel });
        events = events.slice(0, 200);
      }
    }
    if (changed) await save();
  }
  async function poll() {
    const beforeReady = generation;
    await ready;
    if (stopped || beforeReady !== generation) return;
    if (pollTask) return pollTask;
    const controller = new AbortController(); pollAbort = controller;
    const task = runPoll(generation, controller.signal); pollTask = task;
    try { await task; }
    finally { if (pollTask === task) { pollTask = null; pollAbort = null; } }
  }
  const reply = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
  async function body(req) { let s = ''; for await (const chunk of req) { s += chunk; if (Buffer.byteLength(s) > 16384) throw new Error('请求过大'); } const parsed = JSON.parse(s || '{}'); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('请求 JSON 无效'); return parsed; }
  async function valid(rule) {
    const catalog=getMarketCatalog?await getMarketCatalog():null;
    const assets=catalog?.assets?.map(a=>a.id)||['spx', 'gold', 'btc', 'hsi', 'sh', 'oil', 'dxy', 'eth'];
    const sources=catalog?.sources?.map(s=>s.id)||['auto', 'yahoo', 'binance', 'tradingview', 'eastmoney', 'tencent', 'stooq'];
    if (!assets.includes(rule.asset)&&!assetFromId(rule.asset)) throw new Error('不支持的品种');
    if (!sources.includes(rule.source)) throw new Error('不支持的数据源');
    alertTimeframe(catalog,rule.asset,rule.source);
    if (!Number.isFinite(rule.price) || rule.price <= 0) throw new Error('告警价格必须大于0');
    if (!['above', 'below', 'cross'].includes(rule.condition)) throw new Error('无效的告警条件');
  }
  async function handle(req, res, url) {
    if (!/^\/api\/alerts(?:\/|$)/.test(url.pathname)) return false;
    const bearer=authorizeBearer(req);if(bearer&&req.headers.origin)res.setHeader('Access-Control-Allow-Origin',req.headers.origin);
    try {
      await ready;
      const route = /^\/api\/alerts(?:\/([^/]+))?$/.exec(url.pathname);
      if (!route) { reply(res, 404, { ok: false, error: { message: '告警接口不存在' } }); return true; }
      if (req.method !== 'GET') {
        if (!bearer&&!isWorkspaceOrigin(req)) { reply(res, 403, { ok: false, error: { message: '仅接受当前工作台操作' } }); return true; }
        if (['POST', 'PATCH'].includes(req.method) && !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) { reply(res, 415, { ok: false, error: { message: '请求必须为 JSON' } }); return true; }
      }
      const id = route[1];
      if (req.method === 'GET') { reply(res, 200, { ok: true, records, events, monitor: { running: Boolean(timer), intervalSeconds: intervalMs / 1000, lastPoll, scope: '本机服务运行期间；单次触发；延迟遵循数据源' } }); return true; }
      if (req.method === 'POST' && !id) {
        const b = await body(req);
        if (records.length >= 256) throw new Error('最多256条告警');
        const r = { id: randomUUID(), asset: b.asset, source: b.source || 'auto', price: Number(b.price), condition: b.condition || 'cross', label: String(b.label || '').slice(0, 100), status: 'active', createdAt: Date.now(), armedAt: Date.now(), revision: 0 };
        await valid(r); records.push(r); await save(); reply(res, 201, { ok: true, record: r }); void poll().catch(() => {}); return true;
      }
      const index = records.findIndex(r => r.id === id), r = records[index];
      if (!r) { reply(res, 404, { ok: false, error: { message: '告警不存在' } }); return true; }
      if (req.method === 'DELETE') { records.splice(index, 1); await save(); reply(res, 200, { ok: true }); return true; }
      if (req.method === 'PATCH') {
        const b = await body(req), next = { ...r };
        if (b.price !== undefined) next.price = Number(b.price);
        if (b.condition !== undefined) next.condition = b.condition;
        if (b.status !== undefined) { if (!['active', 'paused'].includes(b.status)) throw new Error('无效状态'); next.status = b.status; }
        // Stopping an existing rule must remain possible after its source is disabled or removed.
        if(!(b.status==='paused'&&b.price===undefined&&b.condition===undefined))await valid(next);
        next.revision = (r.revision || 0) + 1;
        if (next.status === 'active') { next.armedAt = Date.now(); delete next.previousPrice; delete next.evaluatedTime; delete next.triggeredAt; delete next.waiting; delete next.error; }
        // Request-body reads yield; a concurrent delete must remain a delete.
        const currentIndex = records.findIndex(record => record === r);
        if (currentIndex < 0) { reply(res, 409, { ok: false, error: { message: '告警已发生变化，请刷新后重试' } }); return true; }
        records[currentIndex] = next; await save(); reply(res, 200, { ok: true, record: next }); return true;
      }
      reply(res, 405, { ok: false, error: { message: '不支持此操作' } });
    } catch (error) { reply(res, 400, { ok: false, error: { message: error.message } }); }
    return true;
  }
  return {
    handle, poll, ready,
    start() { if (!timer) { stopped = false; timer = setInterval(() => void poll().catch(() => {}), intervalMs); timer.unref(); void poll().catch(() => {}); } },
    async stop() { stopped = true; generation++; clearInterval(timer); timer = null; pollAbort?.abort(); await pollTask?.catch(() => {}); await saveChain; },
  };
}

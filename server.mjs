import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleMarketRequest, handleDataSourceRequest, getMarketCatalog, fetchMarketBars, setTradingViewSessionProvider, clearMarketCache, liveQuoteHub, setGlobalRefreshGetter, setCapturedMarketStore } from './market-data.mjs';
import { createCapturedMarketStore } from './market-data/captured-store.mjs';
import { parseStartupCliOptions, createRefreshController } from './refresh-config.mjs';
import { createAlertService } from './server-alerts.mjs';
import { tradingViewAuth, getTradingViewSession, onTradingViewSessionChange } from './tradingview-auth.mjs';
import { createAIService } from './ai-service.mjs';
import { createConfiguredSyncService } from './sync-service.mjs';
import { createWebAuth } from './web-auth.mjs';
import { markWebSession } from './request-access.mjs';

const root = process.env.GUANLAN_STATIC_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'prototype');
const cliStartup = parseStartupCliOptions();
const port = cliStartup.port;
const refreshController = createRefreshController({ initialSeconds: cliStartup.refreshSeconds });
setGlobalRefreshGetter(() => refreshController.get());
const capturedStore = createCapturedMarketStore();
setCapturedMarketStore(capturedStore);
liveQuoteHub.setTickRecorder(q => capturedStore.recordTick(q));
const types = {'.webmanifest':'application/manifest+json','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
const ai=createAIService();
const webAuth=await createWebAuth();
const personalSync=await createConfiguredSyncService({directory:process.env.SYNC_DATA_DIR,allowLocalPairing:!webAuth.enabled,authorizeSession:webAuth.authorizeSync});
const alerts=createAlertService({fetchMarketBars,getMarketCatalog,authorizeBearer:personalSync.authorizeBearer});
setTradingViewSessionProvider(getTradingViewSession);
onTradingViewSessionChange(()=>{clearMarketCache();liveQuoteHub.resetTV();});
// Begin restoring before serving chart requests. Authentication methods share
// this task, so no request can silently use anonymous data while it is pending.
void tradingViewAuth.restore().catch(()=>{});
const server = http.createServer(async (req,res) => {
  try {
    if(process.env.GUANLAN_DESKTOP_TOKEN&&req.headers['x-guanlan-desktop']!==process.env.GUANLAN_DESKTOP_TOKEN){res.writeHead(403);res.end('Private desktop service');return;}
    if(!webAuth.enabled&&!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(req.headers.host||'')){res.writeHead(403);res.end('Localhost only');return;}
    const url = new URL(req.url, 'http://localhost');
    const alertRoute=/^\/api\/alerts(?:\/|$)/.test(url.pathname),bearerAlert=alertRoute&&personalSync.authorizeBearer(req);
    if(alertRoute&&req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':req.headers.origin||'*','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, POST, PATCH, DELETE, OPTIONS','Vary':'Origin'});res.end();return;}
    if(!bearerAlert&&await webAuth.handle(req,res,url))return;
    if(webAuth.enabled&&webAuth.authenticated(req))markWebSession(req,webAuth.origin);
    if(!webAuth.enabled&&url.pathname==='/api/web-auth/status'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({ok:true,enabled:false}));return;}
    if(await personalSync.handle(req,res,url))return;
    if(!webAuth.enabled&&!bearerAlert&&url.pathname.startsWith('/api/')&&!['GET','HEAD'].includes(req.method)){
      const origin=req.headers.origin;
      if((origin&&origin!==`http://${req.headers.host}`)||req.headers['sec-fetch-site']==='cross-site'||['POST','PUT','PATCH'].includes(req.method)&&!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')){res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,error:{message:'仅接受本机工作台的 JSON 请求'}}));return;}
    }
    if(url.pathname==='/api/health'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({ok:true,app:'guanlan-research-terminal',version:4,refreshSeconds:refreshController.get()}));return;}
    if(await refreshController.handle(req,res,url))return;
    if(await capturedStore.handle(req,res,url))return;
    if(url.pathname.startsWith('/api/tradingview/auth/')){if(await tradingViewAuth.handle(req,res,url))return;}
    if(await handleMarketRequest(req,res,url))return;
    if(await handleDataSourceRequest(req,res,url))return;
    if(await ai.handle(req,res,url))return;
    if(await alerts.handle(req,res,url))return;
    const pathname = url.pathname==='/login'?'/web-login.html':decodeURIComponent(url.pathname);
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end('Forbidden'); return; }
    const info = await stat(file);
    if (!info.isFile()) { res.writeHead(404);res.end('Not found');return; }
    const body = await readFile(file);
    res.writeHead(200, {'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https: http:; object-src 'none'; base-uri 'self'"});
    res.end(req.method==='HEAD'?undefined:body);
  } catch {res.writeHead(404);res.end('Not found');}
});
server.listen(port,'127.0.0.1',()=>{alerts.start();const actualPort=server.address().port;console.log(`观澜服务已启动： http://127.0.0.1:${actualPort}`);process.parentPort?.postMessage({type:'ready',port:actualPort});});
let closing=false;
async function shutdown(){if(closing)return;closing=true;liveQuoteHub.close();capturedStore.close();server.close();await Promise.allSettled([alerts.stop(),tradingViewAuth.close(),ai.close()]);personalSync.close();webAuth.close();process.exit(0);}
process.parentPort?.on('message',event=>{if(event.data?.type==='shutdown')void shutdown();});
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);

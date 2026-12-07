const {app,BrowserWindow,protocol,net,utilityProcess,ipcMain,Menu,dialog,shell,screen,session}=require('electron');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomBytes}=require('node:crypto');
const {createVerificationWindows}=require('./verification.cjs');
protocol.registerSchemesAsPrivileged([{scheme:'guanlan',privileges:{standard:true,secure:true,supportFetchAPI:true,allowServiceWorkers:true,stream:true}}]);
app.setName('Guanlan Research');
const argument=name=>process.argv.find(v=>v.startsWith(`--${name}=`))?.slice(name.length+3);
const customData=argument('data-dir');if(customData){if(!path.isAbsolute(customData))throw Error('data-dir must be absolute');app.setPath('userData',customData);}
const selfTest=argument('self-test');
let mainWindow,backend,backendOrigin,quitting=false,shutdownComplete=false,restarting=false;
const privateToken=randomBytes(32).toString('hex'),origin='guanlan://app',root=path.dirname(__dirname);
const verification=createVerificationWindows(()=>mainWindow);
const report={version:app.getVersion(),platform:process.platform,arch:process.arch,versions:process.versions,checks:{},errors:[]};
const log=message=>void fs.appendFile(path.join(app.getPath('userData'),'desktop.log'),`${new Date().toISOString()} ${message}\n`).catch(()=>{});
function focus(){if(!mainWindow)return;if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus();}
if(!app.requestSingleInstanceLock()){app.quit();}else{
app.on('second-instance',focus);
app.whenReady().then(start).catch(async error=>{log(`startup: ${error.message}`);if(selfTest){report.errors.push(error.message);await writeReport();app.exit(1);}else{dialog.showErrorBox('观澜启动失败',`${error.message}\n日志：${path.join(app.getPath('userData'),'desktop.log')}`);app.quit();}});
}
async function startBackend(){
  const directory=app.getPath('userData');await fs.mkdir(path.join(directory,'data'),{recursive:true});
  const environment={...process.env,PORT:'0',GUANLAN_STATIC_DIR:path.join(root,'prototype'),GUANLAN_DESKTOP_TOKEN:privateToken,GUANLAN_DATA_DIR:path.join(directory,'data'),SYNC_DATA_DIR:path.join(directory,'data','personal-sync'),GUANLAN_AI_CONFIG:path.join(directory,'data','ai.json'),GUANLAN_TV_DIR:path.join(directory,'data','tradingview')};
  // GUI-launched macOS apps don't inherit a shell's developer-tool PATH.
  if(process.platform==='darwin')environment.PATH=[environment.PATH,'/opt/homebrew/bin','/usr/local/bin',path.join(app.getPath('home'),'.local','bin'),path.join(app.getPath('home'),'.hermes','node','bin')].filter(Boolean).join(path.delimiter);
  const child=utilityProcess.fork(path.join(root,'backend.mjs'),[],{cwd:directory,env:environment,stdio:'pipe',serviceName:'Guanlan local service'});backend=child;
  child.stdout?.on('data',data=>log(String(data).trim()));child.stderr?.on('data',data=>log(String(data).trim()));
  child.on('message',async message=>{if(message?.type==='verification'){try{const result=await verification.handle(message.action,message.input);child.postMessage({type:'verification-result',id:message.id,result});}catch{child.postMessage({type:'verification-result',id:message.id,error:'验证窗口操作失败，请重试登录或重新显示窗口'});}}});
  await new Promise((resolve,reject)=>{let ready=false;const timer=setTimeout(()=>reject(Error('本地服务启动超时')),20000);child.on('message',message=>{if(message?.type==='ready'&&Number.isInteger(message.port)){ready=true;clearTimeout(timer);backendOrigin=`http://127.0.0.1:${message.port}`;report.checks.embeddedBackend=true;resolve();}});child.once('exit',code=>{clearTimeout(timer);if(!ready)reject(Error(`本地服务启动失败（${code}）`));else if(!quitting&&!restarting){log(`service exited: ${code}`);void dialog.showMessageBox(mainWindow,{type:'error',message:'本地服务已停止',detail:'绘图和笔记保留在本机。可重新启动服务恢复行情与同步。',buttons:['重新启动服务','退出'],defaultId:0}).then(({response})=>response===0?restartBackend():app.quit());}});});
}
async function stopBackend(){const child=backend;backend=null;backendOrigin=null;if(!child)return;await new Promise(resolve=>{const timer=setTimeout(()=>{child.kill();resolve();},5000);child.once('exit',()=>{clearTimeout(timer);resolve();});try{child.postMessage({type:'shutdown'});}catch{clearTimeout(timer);resolve();}});}
async function restartBackend(){if(restarting)return;restarting=true;try{await verification.closeAll();await stopBackend();await startBackend();mainWindow?.reload();}catch(e){dialog.showErrorBox('服务重启失败',e.message);}finally{restarting=false;}}
async function start(){
  await fs.mkdir(app.getPath('userData'),{recursive:true});
  // Complete before the first navigation: an old worker may otherwise serve the
  // previous app bundle. Do not clear IndexedDB, localStorage, cookies or files.
  await session.defaultSession.clearStorageData({origin,storages:['serviceworkers','cachestorage']});
  report.checks.pageCachesCleared=true;
  await startBackend();
  protocol.handle('guanlan',async request=>{
    const url=new URL(request.url);if(url.hostname!=='app'||!backendOrigin)return new Response('Service unavailable',{status:503});
    const headers=new Headers(request.headers);for(const name of ['host','origin','referer','cookie','connection','content-length','sec-fetch-site'])headers.delete(name);headers.set('origin',backendOrigin);headers.set('x-guanlan-desktop',privateToken);
    try{return await net.fetch(`${backendOrigin}${url.pathname}${url.search}`,{method:request.method,headers,...(!['GET','HEAD'].includes(request.method)?{body:await request.arrayBuffer()}:{}),bypassCustomProtocolHandlers:true});}catch{return new Response(JSON.stringify({ok:false,error:{message:'本地服务连接中断，请从应用菜单重启服务'}}),{status:503,headers:{'Content-Type':'application/json'}});}
  });
  let bounds;try{bounds=JSON.parse(await fs.readFile(path.join(app.getPath('userData'),'window.json'),'utf8'));}catch{}
  const display=screen.getPrimaryDisplay().workAreaSize;
  mainWindow=new BrowserWindow({title:'观澜研究终端',width:Math.min(bounds?.width||1440,display.width),height:Math.min(bounds?.height||940,display.height),minWidth:860,minHeight:600,show:false,backgroundColor:'#101820',icon:path.join(root,'icon.png'),webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
  mainWindow.once('ready-to-show',()=>{mainWindow.maximize();mainWindow.show();});
  mainWindow.webContents.session.setPermissionRequestHandler((_wc,permission,callback)=>callback(permission==='persistent-storage'));
  mainWindow.webContents.setWindowOpenHandler(({url})=>{void external(url);return {action:'deny'};});
  mainWindow.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith(`${origin}/`)){event.preventDefault();void external(url);}});
  mainWindow.webContents.on('render-process-gone',(_event,details)=>{log(`renderer stopped: ${details.reason}`);if(!quitting&&!selfTest)void dialog.showMessageBox(mainWindow,{type:'error',message:'图表窗口已停止响应',buttons:['重新打开'],detail:'已保存到本机的资料会在重新打开后恢复。'}).then(()=>mainWindow?.reload());});
  mainWindow.on('close',()=>{void fs.writeFile(path.join(app.getPath('userData'),'window.json'),JSON.stringify(mainWindow.getNormalBounds()));});
  ipcMain.on('workspace-ready',(event,details)=>{if(event.sender!==mainWindow?.webContents||!event.senderFrame?.url.startsWith(`${origin}/`))return;report.checks.rendererInitialized=true;report.checks.charts=details.charts;report.checks.notes=details.notes;if(selfTest)void runSelfTest();});
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform==='darwin'?[{label:'观澜',submenu:[{role:'about'},{type:'separator'},{role:'quit',label:'退出观澜'}]}]:[]),
    {label:'文件',submenu:[{label:'打开资料目录',click:()=>void shell.openPath(app.getPath('userData'))},{label:'重新启动本地服务',click:()=>void restartBackend()},{type:'separator'},{role:'close',label:'关闭窗口'}]},
    {label:'编辑',submenu:[{role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},{role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'}]},
    {label:'显示',submenu:[{role:'reload',label:'重新加载'},{role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},{role:'zoomOut',label:'缩小'},{role:'togglefullscreen',label:'全屏'}]},
    {label:'帮助',submenu:[{label:'版本与运行环境',click:()=>void dialog.showMessageBox(mainWindow,{message:`观澜 ${app.getVersion()}`,detail:`Electron ${process.versions.electron}\nNode ${process.versions.node}\n${process.platform} ${process.arch}\n运行环境随应用提供。`})}]}
  ]));
  if(selfTest)setTimeout(async()=>{if(!report.finished){report.errors.push('renderer/self-test timed out');await writeReport();app.quit();}},90000).unref();
  await mainWindow.loadURL(`${origin}/`);report.checks.windowLoaded=true;
}
async function external(value){try{const url=new URL(value);if(url.protocol==='https:'&&!url.username&&!url.password)await shell.openExternal(url.href);}catch{}}
async function backendJSON(route,body,token){const response=await fetch(`${backendOrigin}${route}`,{method:body?'POST':'GET',headers:{'x-guanlan-desktop':privateToken,...(token?{Authorization:`Bearer ${token}`}:{ }),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(45000)});const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error?.message||`HTTP ${response.status}`);return result;}
let testing=false;
async function runSelfTest(){if(testing)return;testing=true;try{
  const tv=await backendJSON('/api/tradingview/auth/status');report.checks.cleanTVAccount=!tv.connected&&!tv.username&&!tv.persistence?.saved;
  const health=await backendJSON('/api/health');report.checks.health=health.app==='guanlan-research-terminal';
  const catalog=await backendJSON('/api/market/catalog');report.checks.marketCount=catalog.assets.length;
  const bars=await backendJSON('/api/market/bars?asset=btc&timeframe=1h&source=binance&limit=20');report.checks.realMarket={source:bars.source?.name,bars:bars.bars.length,asOf:bars.asOf,lastClose:bars.bars.at(-1)?.close};
  const {token}=JSON.parse(await fs.readFile(path.join(app.getPath('userData'),'data/personal-sync/access.json'),'utf8'));
  const first=await backendJSON('/api/sync/exchange',{version:1,deviceId:'desktop-self-test',cursor:0,operations:[]},token);report.checks.sqliteRestored=first.changes.some(c=>c.id==='note:desktop-smoke');
  if(!report.checks.sqliteRestored)await backendJSON('/api/sync/exchange',{version:1,deviceId:'desktop-self-test',cursor:first.cursor,operations:[{id:'note:desktop-smoke',kind:'note',scope:'notes',value:{id:'desktop-smoke',title:'桌面启动自检',body:'仅供打包验证'},deleted:false,baseRev:0,opId:'desktop-smoke-operation'}]},token);
  report.checks.sqliteWrite=true;
  const denied=await fetch(`${backendOrigin}/api/health`);report.checks.privateBackend=denied.status===403;
  report.checks.windowMaximized=mainWindow.isMaximized();report.checks.windowNotFullscreen=!mainWindow.isFullScreen();
  if(!report.checks.windowMaximized||!report.checks.windowNotFullscreen)throw Error('启动窗口未处于最大化普通窗口状态');
  report.checks.settingsNavigation=await require('./self-test.cjs').checkSettingsNavigation(mainWindow);
  report.checks.upgradeStorage=await require('./self-test.cjs').checkUpgradeStorage(mainWindow);
  mainWindow.webContents.session.flushStorageData();
}catch(error){report.errors.push(error.message);}finally{report.finished=true;await writeReport();app.quit();}}
async function writeReport(){await fs.mkdir(path.dirname(selfTest),{recursive:true});await fs.writeFile(selfTest,JSON.stringify({...report,verifiedAt:new Date().toISOString()},null,2));}
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',event=>{if(shutdownComplete)return;event.preventDefault();if(quitting)return;quitting=true;void Promise.allSettled([verification.closeAll(),stopBackend()]).then(()=>{shutdownComplete=true;app.quit();});});

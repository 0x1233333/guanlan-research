import http from 'node:http';
import {createConfiguredSyncService} from './sync-service.mjs';
const service=await createConfiguredSyncService({directory:process.env.SYNC_DATA_DIR||'data/personal-sync'});
const server=http.createServer(async(req,res)=>{try{if(await service.handle(req,res,new URL(req.url,'http://sync.local')))return;}catch{}res.writeHead(404);res.end();});
server.listen(Number(process.env.SYNC_PORT||4174),process.env.SYNC_HOST||'127.0.0.1',()=>console.log('个人同步服务已启动；配对密钥位于数据目录 access.json。'));
let closing=false;function close(){if(closing)return;closing=true;server.close(()=>{service.close();process.exit(0);});}process.on('SIGTERM',close);process.on('SIGINT',close);

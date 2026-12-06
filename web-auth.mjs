import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createHash,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {mkdir,readFile,writeFile,chmod,rename} from 'node:fs/promises';
import path from 'node:path';
const scrypt=promisify(scryptCallback),digest=value=>createHash('sha256').update(value).digest('hex');
const equal=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
const derive=(password,salt)=>scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
export async function configureWebAccount({directory,username,password}){
  if(!/^[a-zA-Z0-9_.@-]{1,64}$/.test(username))throw Error('账户名须为 1–64 位字母、数字或 _ . @ -');
  if(typeof password!=='string'||password.length<14||password.length>256)throw Error('密码须为 14–256 个字符');
  await mkdir(directory,{recursive:true,mode:0o700});await chmod(directory,0o700);
  const salt=randomBytes(24).toString('base64url'),hash=(await derive(password,salt)).toString('hex');
  const file=path.join(directory,'web-account.json'),temporary=`${file}.${randomBytes(8).toString('hex')}.tmp`;
  await writeFile(temporary,JSON.stringify({username,salt,hash,revision:randomBytes(24).toString('hex')}),{mode:0o600,flag:'wx'});await rename(temporary,file);
}
export async function createWebAuth({origin=process.env.GUANLAN_WEB_ORIGIN,directory=process.env.GUANLAN_DATA_DIR||'data',now=Date.now,maxAttempts=10}={}){
  if(!origin)return {enabled:false,handle:async()=>false,authenticated:()=>false,authorizeSync:()=>false,close(){}};
  const site=new URL(origin);
  if(site.origin!==origin||site.username||site.password||site.protocol!=='https:'&&!(site.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(site.hostname)))throw Error('GUANLAN_WEB_ORIGIN 必须是 HTTPS 来源地址；只有本机测试可用 HTTP');
  await mkdir(directory,{recursive:true,mode:0o700});
  const account=JSON.parse(await readFile(path.join(directory,'web-account.json'),'utf8').catch(()=>{throw Error('请先运行 web:account 设置个人网页账户');}));
  if(!account.username||!/^[a-f0-9]{128}$/.test(account.hash)||!account.salt||!account.revision)throw Error('网页账户配置无效');
  const filename=path.join(directory,'web-sessions.sqlite'),db=new DatabaseSync(filename);await chmod(filename,0o600);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, revision TEXT NOT NULL, expires INTEGER NOT NULL);');
  db.prepare('DELETE FROM sessions WHERE expires<? OR revision<>?').run(now(),account.revision);
  const secure=site.protocol==='https:',cookieName=secure?'__Host-guanlan-session':'guanlan-session',ttl=14*86400_000,attempts=new Map();let activeLogins=0;
  const cookie=req=>{const values=(req.headers.cookie||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(`${cookieName}=`));const value=values.length===1?values[0].slice(cookieName.length+1):'';return /^[A-Za-z0-9_-]{43}$/.test(value)?value:'';};
  const authenticated=req=>{const value=cookie(req);return !!value&&!!db.prepare('SELECT 1 FROM sessions WHERE hash=? AND revision=? AND expires>?').get(digest(value),account.revision,now());};
  const sameOrigin=req=>req.headers.origin===origin&&req.headers['sec-fetch-site']!=='cross-site';
  const jsonRequest=req=>sameOrigin(req)&&/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'');
  const authorizeSync=req=>authenticated(req)&&(['GET','HEAD'].includes(req.method)||jsonRequest(req));
  const setCookie=(value,age)=>`${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure?'; Secure':''}`;
  function send(res,status,value,headers={}){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});res.end(JSON.stringify(value));}
  async function body(req){let bytes=0,text='';for await(const chunk of req){bytes+=chunk.length;if(bytes>4096)throw Error('请求过大');text+=chunk;}return JSON.parse(text);}
  async function handle(req,res,url){
    if(req.headers.host!==site.host){send(res,403,{ok:false,error:{message:'访问地址不匹配'}});return true;}
    const route=url.pathname;
    if(route==='/api/web-auth/status'&&req.method==='GET'){const signedIn=authenticated(req);send(res,200,{ok:true,enabled:true,authenticated:signedIn,...(signedIn?{username:account.username}:{})});return true;}
    if(route==='/api/web-auth/login'&&req.method==='POST'){
      if(!jsonRequest(req)){send(res,403,{ok:false,error:{message:'请从本站登录页面提交'}});return true;}
      const ip=String(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',').at(-1).trim();
      for(const [key,item]of attempts)if(item.reset<=now())attempts.delete(key);
      const rate=attempts.get(ip)||{count:0,reset:now()+600_000};
      if(rate.count>=maxAttempts||activeLogins>=2){send(res,429,{ok:false,error:{message:'尝试次数过多，请稍后重试'}},{'Retry-After':'600'});return true;}
      rate.count++;if(attempts.size<10000||attempts.has(ip))attempts.set(ip,rate);activeLogins++;
      try{const input=await body(req);if(typeof input.password!=='string'||input.password.length>256||typeof input.username!=='string')throw Error('invalid');
        const hash=(await derive(input.password,account.salt)).toString('hex');if(!equal(hash,account.hash)||!equal(input.username,account.username)){send(res,401,{ok:false,error:{message:'账户或密码不正确'}});return true;}
        const token=randomBytes(32).toString('base64url');db.prepare('DELETE FROM sessions WHERE expires<?').run(now());
        const old=cookie(req);if(old)db.prepare('DELETE FROM sessions WHERE hash=?').run(digest(old));
        db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),account.revision,now()+ttl);attempts.delete(ip);
        send(res,200,{ok:true,username:account.username},{'Set-Cookie':setCookie(token,ttl/1000)});
      }catch{send(res,400,{ok:false,error:{message:'登录请求格式无效'}});}finally{activeLogins--;}
      return true;
    }
    if(route==='/api/web-auth/logout'&&req.method==='POST'){
      if(!jsonRequest(req)){send(res,403,{ok:false,error:{message:'请从本站退出账户'}});return true;}
      const token=cookie(req);if(token)db.prepare('DELETE FROM sessions WHERE hash=?').run(digest(token));
      send(res,200,{ok:true},{'Set-Cookie':setCookie('',0)});return true;
    }
    if(['/login','/web-login.js','/web-login.css','/manifest.webmanifest','/apple-touch-icon.png'].includes(route)&&['GET','HEAD'].includes(req.method))return false;
    // Device tokens only grant the existing sync API, never market/AI/account access.
    if(['/api/sync/status','/api/sync/exchange','/api/sync/resolve'].includes(route)&&(req.headers.authorization||req.method==='OPTIONS'))return false;
    if(!authenticated(req)){
      if(route.startsWith('/api/'))send(res,401,{ok:false,error:{code:'WEB_LOGIN_REQUIRED',message:'请登录个人账户'}});
      else{res.writeHead(303,{'Location':'/login','Cache-Control':'no-store'});res.end();}return true;
    }
    if(!['GET','HEAD','OPTIONS'].includes(req.method)&&!jsonRequest(req)){send(res,403,{ok:false,error:{message:'仅接受本站 JSON 请求'}});return true;}
    return false;
  }
  return {enabled:true,origin,handle,authenticated,authorizeSync,close(){db.close();}};
}

import {configureWebAccount} from '../web-auth.mjs';
import path from 'node:path';
const username=process.argv.find(v=>v.startsWith('--username='))?.slice(11)||'owner';
let password='';for await(const chunk of process.stdin){password+=chunk;if(password.length>1024)throw Error('输入过长');}
await configureWebAccount({directory:path.resolve(process.env.GUANLAN_DATA_DIR||'data'),username,password:password.replace(/\r?\n$/,'')});
console.log('个人网页账户已保存。重启服务后生效，旧登录会话将失效。');

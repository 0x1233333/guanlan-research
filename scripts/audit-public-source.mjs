import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createTradingViewSessionStore} from '../tradingview-session-store.mjs';
import path from 'node:path';
import os from 'node:os';
const needles=[];
function secret(label,value){if(typeof value==='string'&&value.length>=8)needles.push({label,bytes:Buffer.from(value)});}
const record=await createTradingViewSessionStore().load();if(record){secret('TradingView account',record.username);for(const cookie of record.cookies)secret('TradingView cookie',cookie.value);}
for(const file of ['data/deployment/web-access.json','data/personal-sync/access.json',path.join(os.homedir(),'.guanlan-research/ai.json')]){try{const value=JSON.parse(await readFile(file,'utf8'));secret('personal web password',value.password);secret('personal sync token',value.token);secret('AI API key',value.api?.apiKey);}catch(error){if(error.code!=='ENOENT')throw error;}}
secret('developer home path',os.homedir());
const files=execFileSync('git',['diff','--cached','--name-only','--diff-filter=ACMR','-z'],{encoding:'utf8'}).split('\0').filter(Boolean),failures=[];
if(!files.length)throw Error('No staged files to inspect');
for(const file of files){
  if(/^(?:data|dist|release|node_modules)\/|(?:^|\/)(?:\.env(?:\..*)?|.*\.(?:key|pem|sqlite(?:-wal|-shm)?|enc\.json))$/.test(file)&&!file.endsWith('.example'))failures.push({file,reason:'private/generated path'});
  const bytes=execFileSync('git',['show',`:${file}`],{maxBuffer:30*1024*1024});
  for(const needle of needles)if(bytes.includes(needle.bytes))failures.push({file,reason:needle.label});
  if(/-----BEGIN (?:OPENSSH |RSA |EC |DSA )?PRIVATE KEY-----|\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/.test(bytes.toString()))failures.push({file,reason:'credential pattern'});
}
const report={checkedAt:new Date().toISOString(),files:files.length,knownValuesChecked:needles.length,failures};await mkdir('data/deployment',{recursive:true});await writeFile('data/deployment/public-source-audit.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));if(failures.length)process.exit(1);

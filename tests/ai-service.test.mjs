import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,stat,rm,access} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {Readable} from 'node:stream';
import {AIError,createAIService,parseCodexResult,parseAntigravityResult,runAIProcess} from '../ai-service.mjs';

const codexOutput=text=>[JSON.stringify({type:'item.completed',item:{type:'agent_message',text}}),JSON.stringify({type:'turn.completed',usage:{input_tokens:3,output_tokens:2}})].join('\n');
const agyOutput=text=>JSON.stringify({event:'result',result:{status:'SUCCESS',response:text,usage:{input_tokens:3,output_tokens:2},denied_actions:[]}});
async function fixture(t,options={}){const dir=await mkdtemp(path.join(os.tmpdir(),'guanlan-ai-test-'));const storagePath=path.join(dir,'private','settings.json');const service=createAIService({storagePath,enableAntigravityWeb:async()=>{},resolveCommand:async provider=>`/test/${provider}`,runProcess:async()=>({code:0,stdout:codexOutput('test response'),stderr:''}),...options});t.after(async()=>{await service.close();await rm(dir,{recursive:true,force:true});});return {service,storagePath};}
async function http(service,{method='GET',pathname='/api/ai/settings',body,headers={}}={}){const req=Readable.from(body===undefined?[]:[typeof body==='string'?body:JSON.stringify(body)]);req.method=method;req.headers={host:'127.0.0.1:4173',...(body!==undefined?{'content-type':'application/json'}:{}),...headers};let response='';const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(value){response=value;}};const handled=await service.handle(req,res,new URL(pathname,'http://127.0.0.1:4173'));return {handled,status:res.status,headers:res.headers,body:response?JSON.parse(response):null};}

test('API secrets are write-only, owner-readable on disk, retained on blank edits and explicitly removable',async t=>{
  const {service,storagePath}=await fixture(t);const key='test-private-secret';
  const saved=await service.save({provider:'api',api:{apiKey:key,model:'test-model'}});
  assert.equal(saved.api.hasKey,true);assert.ok(!JSON.stringify(saved).includes(key));assert.equal(saved.api.apiKey,undefined);
  assert.equal(JSON.parse(await readFile(storagePath,'utf8')).api.apiKey,key);if(process.platform!=='win32')assert.equal((await stat(storagePath)).mode&0o777,0o600);
  await service.save({api:{apiKey:'',model:'edited'}});assert.equal(JSON.parse(await readFile(storagePath,'utf8')).api.apiKey,key);
  const response=await http(service);assert.ok(!JSON.stringify(response).includes(key));assert.equal(response.body.settings.api.hasKey,true);
  await service.save({api:{clearKey:true}});assert.equal((await service.settings()).api.hasKey,false);
});

test('serialized concurrent settings edits preserve both updates and reject unsafe endpoint formats',async t=>{
  const {service}=await fixture(t);await Promise.all([service.save({codex:{model:'model-a'}}),service.save({timeoutSeconds:30})]);
  assert.equal((await service.settings()).codex.model,'model-a');assert.equal((await service.settings()).timeoutSeconds,30);
  for(const baseUrl of ['http://remote.example/v1','https://user:pass@api.example/v1','https://api.example/v1?key=secret','ftp://example/v1'])await assert.rejects(service.save({api:{baseUrl}}),e=>e.code==='INVALID_URL');
  await assert.rejects(service.save({codex:{command:'codex --dangerous'}}),e=>e.code==='INVALID_COMMAND');
  await service.save({api:{baseUrl:'http://127.0.0.1:9000/v1'}});assert.equal((await service.settings()).api.baseUrl,'http://127.0.0.1:9000/v1');
});

test('Codex parsing requires a completed turn and excludes tool outputs from the answer',()=>{
  const raw=JSON.stringify({type:'item.completed',item:{type:'command_execution',aggregated_output:'private tool output'}})+'\n'+codexOutput('real answer');
  assert.equal(parseCodexResult(raw).text,'real answer');
  const preface=JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'I will search the news'}})+'\n'+codexOutput('{"summary":"Final JSON","events":[]}');assert.equal(parseCodexResult(preface,0,{finalOnly:true}).text,'{"summary":"Final JSON","events":[]}');
  assert.throws(()=>parseCodexResult(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'partial'}})),e=>e.code==='INCOMPLETE_RESPONSE');
  assert.throws(()=>parseCodexResult(codexOutput('partial')+'\n'+JSON.stringify({type:'turn.failed'})),e=>e.code==='CLI_REQUEST_FAILED');
});

test('Antigravity requires a successful final response and refuses incomplete denied-tool answers',()=>{
  assert.equal(parseAntigravityResult(agyOutput('actual output')).text,'actual output');
  assert.throws(()=>parseAntigravityResult(agyOutput('partial'),1),e=>e.code==='CLI_REQUEST_FAILED');
  assert.throws(()=>parseAntigravityResult(JSON.stringify({event:'result',result:{status:'SUCCESS',response:'partial',denied_actions:[{action:'write'}]}})),e=>e.code==='TOOLS_DENIED');
});

test('native discovery uses formal CLI status and real model lists, not a fabricated catalog',async t=>{
  const calls=[];const {service}=await fixture(t,{runProcess:async(command,args)=>{calls.push([command,args]);return args[0]==='login'?{code:0,stdout:'',stderr:'Logged in using ChatGPT'}:{code:0,stdout:'Fetching...\ngemini-test-low\tGemini Test (Low)\ngemini-test-high\tGemini Test (High)\n',stderr:''};},discoverCodex:async()=>[{id:'verified-model',name:'Verified Model'}]});
  const codex=await service.status('codex');assert.equal(codex.authenticated,true);assert.equal(codex.models[0].id,'verified-model');
  const agy=await service.status('antigravity');assert.equal(agy.authenticated,true);assert.deepEqual(agy.models,[{id:'gemini-test',name:'Gemini Test',efforts:['low','high']}]);
  assert.deepEqual(calls[0][1],['login','status']);assert.deepEqual(calls[1][1],['models']);
});

test('missing or signed-out CLI status remains unavailable rather than implying a working connection',async t=>{
  const {service}=await fixture(t,{runProcess:async()=>({code:1,stdout:'',stderr:'Not logged in'})});const status=await service.status('codex');assert.equal(status.authenticated,false);assert.deepEqual(status.models,[]);
  const {service:missing}=await fixture(t,{resolveCommand:async()=>{throw new AIError('CLI_NOT_FOUND','missing',503);}});assert.equal((await missing.status('antigravity')).available,false);
});

test('Codex requests use stdin, isolated temporary cwd, explicit model and read-only native policy',async t=>{
  let call;const {service}=await fixture(t,{runProcess:async(command,args,options)=>{call={command,args,options};return {code:0,stdout:codexOutput('calculated response'),stderr:''};}});
  const job=await service.start({provider:'codex',model:'real-model',prompt:'Analyse provided prices',context:{source:'test-only',bars:[{close:10},{close:12}]}});const result=await service.wait(job.id);
  assert.equal(result.state,'completed');assert.equal(result.result.text,'calculated response');assert.equal(result.result.kind,'ai-generated');
  assert.ok(call.options.input.includes('Analyse provided prices'));assert.ok(call.options.input.includes('test-only'));
  assert.ok(!call.args.some(arg=>arg.includes('Analyse provided prices')));assert.ok(call.args.includes('read-only'));assert.ok(call.args.includes('--ignore-user-config'));assert.ok(call.args.includes('features.shell_tool=false'));assert.ok(call.args.includes('real-model'));
  await assert.rejects(access(call.options.cwd));
});

test('Antigravity uses official stream-json stdin, sandbox and no permission bypass or config mutation',async t=>{
  let call;const {service}=await fixture(t,{runProcess:async(command,args,options)=>{call={command,args,options};return {code:0,stdout:agyOutput('antigravity answer'),stderr:''};}});
  const job=await service.start({provider:'antigravity',model:'gemini-test',prompt:'Question'});const done=await service.wait(job.id);
  assert.equal(done.result.text,'antigravity answer');assert.equal(JSON.parse(call.options.input).event,'user');
  assert.ok(call.args.includes('--sandbox'));assert.ok(!call.args.includes('--dangerously-skip-permissions'));assert.equal(call.options.env.AGY_CLI_DISABLE_AUTO_UPDATE,'true');await assert.rejects(access(call.options.cwd));
});

test('model-initiated tools are rejected instead of presenting a partial research answer',async t=>{
  const {service}=await fixture(t,{runProcess:async(command,args,options)=>{options.onLine(JSON.stringify({type:'item.started',item:{type:'command_execution'}}));return {code:0,stdout:codexOutput('should not return')};}});
  const job=await service.start({provider:'codex',prompt:'Question'});const done=await service.wait(job.id);assert.equal(done.state,'failed');assert.equal(done.error.code,'TOOLS_BLOCKED');assert.equal(done.result,null);
});

test('Responses API sends stored secret only as a request header and returns actual output',async t=>{
  let call;const {service}=await fixture(t,{fetcher:async(url,options)=>{call={url,options};return new Response(JSON.stringify({model:'resolved-model',output:[{type:'message',content:[{type:'output_text',text:'server answer'}]}],usage:{input_tokens:5}}));}});
  await service.save({provider:'api',api:{apiKey:'private-key',model:'configured-model'}});const job=await service.start({prompt:'Question'});const done=await service.wait(job.id);
  assert.equal(call.url,'https://api.openai.com/v1/responses');assert.equal(call.options.headers.authorization,'Bearer private-key');assert.equal(call.options.redirect,'error');assert.equal(JSON.parse(call.options.body).store,false);
  assert.equal(done.result.text,'server answer');assert.equal(done.result.model,'resolved-model');assert.ok(!JSON.stringify(done).includes('private-key'));
});

test('OpenAI-compatible chat and model discovery use their declared endpoints',async t=>{
  const calls=[];const {service}=await fixture(t,{fetcher:async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(url.endsWith('/models')?{data:[{id:'local-model'}]}:{choices:[{message:{content:'local answer'}}]}));}});
  await service.save({provider:'api',api:{baseUrl:'http://127.0.0.1:9000/v1',format:'chat-completions',model:'local-model'}});
  assert.deepEqual(await service.modelsAPI(),[{id:'local-model',name:'local-model'}]);const job=await service.start({prompt:'Question'});assert.equal((await service.wait(job.id)).result.text,'local answer');assert.equal(calls[1].url,'http://127.0.0.1:9000/v1/chat/completions');assert.equal(JSON.parse(calls[1].options.body).messages[0].role,'user');
});

test('upstream errors never reflect raw server bodies or secrets into the browser',async t=>{
  const {service}=await fixture(t,{fetcher:async()=>new Response('Authorization: Bearer private-key upstream stack',{status:401})});await service.save({provider:'api',api:{apiKey:'private-key',model:'m'}});const job=await service.start({prompt:'Question'}),done=await service.wait(job.id);assert.equal(done.error.code,'API_AUTH_FAILED');assert.ok(!JSON.stringify(done).includes('private-key'));assert.ok(!JSON.stringify(done).includes('stack'));
});

test('cancellation and concurrency limits apply to real in-flight requests',async t=>{
  const {service}=await fixture(t,{maxConcurrent:1,fetcher:async(url,{signal})=>new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>reject(signal.reason),{once:true});if(signal.aborted)reject(signal.reason);})});await service.save({provider:'api',api:{model:'m'}});const job=await service.start({prompt:'Question'});await assert.rejects(service.start({prompt:'Second'}),e=>e.code==='BUSY');const cancelled=await service.cancel(job.id);assert.equal(cancelled.state,'cancelled');assert.equal(cancelled.error.code,'CANCELLED');assert.equal(cancelled.result,null);
});

test('native process runner enforces timeout and does not execute stdin as shell code',async()=>{
  const output=await runAIProcess(process.execPath,['-e','process.stdin.on("data", x=>process.stdout.write(x))'],{input:'$(touch /not-executed); `not-a-command`',timeoutMs:1000});assert.equal(output.stdout,'$(touch /not-executed); `not-a-command`');
  await assert.rejects(runAIProcess(process.execPath,['-e','setInterval(()=>{},1000)'],{timeoutMs:30}),e=>e.code==='TIMEOUT');
});

test('login launch opens only the selected formal CLI flow and does not claim authentication',async t=>{
  let command;const {service}=await fixture(t,{openLoginTerminal:async value=>{command=value;return {started:true,message:'opened'};}});
  const result=await http(service,{method:'POST',pathname:'/api/ai/login',body:{provider:'codex'}});assert.equal(result.status,200);assert.equal(result.body.login.started,true);assert.equal(result.body.login.authenticated,undefined);assert.match(command,/login --device-auth$/);
  const agy=await service.startLogin('antigravity');assert.match(agy.command,/-p \/usage$/);
});

test('HTTP boundary blocks remote origins and non-JSON mutations before calling providers',async t=>{
  let calls=0;const {service}=await fixture(t,{openLoginTerminal:async()=>{calls++;return {};}});
  const external=await http(service,{method:'POST',pathname:'/api/ai/login',body:{provider:'codex'},headers:{origin:'https://evil.example'}});assert.equal(external.status,403);assert.equal(calls,0);
  const form=await http(service,{method:'POST',pathname:'/api/ai/jobs',body:'prompt=x',headers:{'content-type':'application/x-www-form-urlencoded'}});assert.equal(form.status,415);
  assert.equal((await http(service,{headers:{host:'evil.example'}})).status,403);
  assert.equal((await http(service,{pathname:'/api/health'})).handled,false);
});

test('HTTP lifecycle exposes real results and cancellation endpoints without storing prompts in jobs',async t=>{
  const {service}=await fixture(t);const created=await http(service,{method:'POST',pathname:'/api/ai/jobs',body:{provider:'codex',prompt:'private question'}});assert.equal(created.status,202);const id=created.body.job.id;await service.wait(id);const response=await http(service,{pathname:`/api/ai/jobs/${id}`});assert.equal(response.body.job.result.text,'test response');assert.ok(!JSON.stringify(response.body).includes('private question'));assert.equal((await http(service,{pathname:'/api/ai/jobs/0000'})).status,404);
});

test('invalid prompts and oversized context are rejected before any CLI call',async t=>{
  let calls=0;const {service}=await fixture(t,{runProcess:async()=>{calls++;return {};}});await assert.rejects(service.start({prompt:''}),e=>e.code==='INVALID_PROMPT');await assert.rejects(service.start({prompt:'Q',context:'x'.repeat(250001)}),e=>e.code==='CONTEXT_LIMIT');assert.equal(calls,0);
});

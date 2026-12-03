import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {initDatabase,closeDatabase,dbAll,dbGet,dbRun,lockDatabaseWrites,exportDatabaseSnapshot,replaceDatabaseSnapshot} from '../src/main/db/client';
import {tasksService} from '../src/main/application/tasks.service';
import {executeOperation} from '../src/main/application/operation-receipts';
import {executeTool,validateTool} from '../src/main/agent/tools';
import {previewBatch,applyPending} from '../src/main/agent/policy';
import {getAgentSettings,saveAgentSettings,getWebhook,saveWebhook,secret} from '../src/main/agent/settings';
import {parseReply,modelBody,readResponse,requestModel} from '../src/main/agent/providers';
import {feishuSign,sendFeishu,truncateUtf8,validateWebhookUrl} from '../src/main/notifications/feishu-webhook';
import {queueDeliveries,deliveryRecords,stopDispatcher,startDispatcher,invalidateDeliveries,dispatchDueDeliveries} from '../src/main/notifications/dispatcher';
import {runAgent,getAgentState,clearAgent,stopAgent,retryHistorySave} from '../src/main/agent/runtime';
import {initPomodoro,pomodoroCommand,pomodoroState,pomodoroDue} from '../src/main/services/pomodoro';
import { beginHistoryEntry, updateHistoryEntry, getConversations, getConversationEntries, deleteConversation, recoverConversationHistory, estimateCost, redactHistory, historyResults } from '../src/main/agent/history';
import { todoSystemPrompt } from '../src/main/agent/prompt';
import { MarkdownMessage } from '../src/renderer/agent/MarkdownMessage';
import { renderToStaticMarkup } from 'react-dom/server';
import { exportBackup, inspectBackup } from '../src/main/backup/service';
import { openDatabaseSnapshot } from '../src/main/db/client';
import { gzipSync, gunzipSync } from 'node:zlib';
import {MODEL_PRESETS,presetProfile} from '../types/model-presets';
import {authHeaders,endpoint} from '../src/main/agent/providers';
const directory=(globalThis as any).__AGENT_DATA__;
before(async()=>{await initDatabase(directory);});
after(()=>{stopDispatcher();closeDatabase();});
const webhook='https://open.feishu.cn/open-apis/bot/v2/hook/test-hook';
const response=(body:unknown,status=200)=>new Response(typeof body==='string'?body:JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
test('操作收据：提交与收据原子化、参数冲突、重启重试和写锁',async()=>{
  const action=()=>({task:tasksService.create({title:'receipt',listId:'inbox'})});
  const first=executeOperation('test:create',{title:'receipt'},action);
  assert.equal(executeOperation('test:create',{title:'receipt'},action).task.id,first.task.id);
  assert.throws(()=>executeOperation('test:create',{title:'other'},action));
  assert.throws(()=>executeOperation('test:rollback',{},()=>{tasksService.create({title:'rollback-marker',listId:'inbox'});throw new Error('failure');}));
  assert.equal(tasksService.query({search:'rollback-marker'}).total,0);
  assert.equal(dbGet("SELECT 1 FROM agent_operations WHERE operation_id='test:rollback'"),null);
  const unlock=lockDatabaseWrites();assert.throws(()=>executeOperation('test:locked',{},action));unlock();
  closeDatabase();await initDatabase(directory);
  assert.equal(executeOperation('test:create',{title:'receipt'},action).task.id,first.task.id);
});
test('查询有界、真实分页、标题转义、未知工具与恶意参数',()=>{
  for(let i=0;i<55;i++)tasksService.create({title:'page-'+i,listId:'inbox'});
  const one=tasksService.query({search:'page-',limit:20}),two=tasksService.query({search:'page-',cursor:one.nextCursor!,limit:20});
  assert.equal(one.total,55);assert.equal(two.items.length,20);assert.equal(new Set([...one.items,...two.items].map(t=>t.id)).size,40);
  assert.throws(()=>tasksService.query({limit:51}));assert.equal(tasksService.query({search:'%'}).total,0);
  assert.throws(()=>validateTool('executeSql',{sql:'DELETE FROM tasks'}));
  assert.throws(()=>validateTool('tasks_update',{id:'x',attachments:[{sourcePath:'C:/secret'}]}));
  assert.throws(()=>validateTool('tasks_create',{title:'x',dueDate:'2026-12-04T15:00:00'}));
  assert.throws(()=>executeTool('tasks_update',{id:one.items[0].id,title:'bad'},'denied',new Set(),new Set()));
  assert.ok(one.items.every(t=>!Object.hasOwn(t,'notes')&&!Object.hasOwn(t,'attachments')));
});
test('100 条参数指令集：类型、优先级、时间和工具白名单',()=>{
  for(let i=0;i<100;i++){
    if(i%4===0)assert.doesNotThrow(()=>validateTool('tasks_create',{title:'指令 '+i,priority:i%4,plannedDate:'2026-12-04'}));
    else if(i%4===1)assert.throws(()=>validateTool('tasks_update',{id:'known',status:'root'}));
    else if(i%4===2)assert.throws(()=>validateTool('tasks_create',{title:'指令',plannedDate:'2026-02-30'}));
    else assert.throws(()=>validateTool('runShell',{command:'example'}));
  }
});
test('单任务修改与撤销使用同一服务，不能覆盖之后的内容',()=>{
  const task=tasksService.create({title:'before',listId:'inbox'}),known=new Set([task.id]),undo=new Set<string>();
  const result=executeTool('tasks_update',{id:task.id,title:'after'},'test:update',known,undo);
  assert.ok(result.undoToken);assert.equal(tasksService.undo(result.undoToken!).find(t=>t.id===task.id)?.title,'before');
  const next=tasksService.update(task.id,{title:'again'});tasksService.update(task.id,{title:'newer'});
  assert.throws(()=>tasksService.undo(next.undo!.token));
  const atomic=tasksService.create({title:'atomic-undo',listId:'inbox'});
  const previous=tasksService.update(atomic.id,{priority:1});
  assert.throws(()=>executeOperation('undo:rollback',{},()=>{tasksService.update(atomic.id,{priority:2});throw new Error('receipt failure');}));
  assert.equal(tasksService.undo(previous.undo!.token)[0].priority,0);
});
test('批量预览固定范围，修改冲突、过期、重复确认均不能执行',()=>{
  const task=tasksService.create({title:'batch',listId:'inbox'});
  const preview=previewBatch({ids:[task.id],changes:{plannedDate:'2026-12-07'}});
  assert.equal(tasksService.query({search:'batch'}).items[0].plannedDate,null);
  tasksService.update(task.id,{priority:2});assert.throws(()=>applyPending(preview.token));
  const expired=previewBatch({ids:[task.id],changes:{priority:3}});dbRun('UPDATE agent_pending_actions SET expires_at=0 WHERE token=?',[expired.token]);assert.throws(()=>applyPending(expired.token));
  const ready=previewBatch({ids:[task.id],changes:{priority:3}});assert.equal(applyPending(ready.token).data.count,1);assert.throws(()=>applyPending(ready.token));
});
test('模型档案默认 DeepSeek，掩码、删除当前模型和 HTTP 显式许可',()=>{
  const config=getAgentSettings();assert.equal(config.providers[0].baseUrl,'https://api.deepseek.com');
  config.providers[0].apiKey='  sensitive-test-key\r\n';const saved=saveAgentSettings(config);
  assert.equal(saved.providers[0].apiKey,undefined);assert.equal(saved.providers[0].configured,true);
  assert.equal(secret('provider:'+saved.providers[0].id+':key'),'sensitive-test-key');
  assert.ok(!fs.readFileSync(path.join(directory,'agent-settings.json'),'utf8').includes('sensitive-test-key'));
  assert.throws(()=>saveAgentSettings({...saved,providers:saved.providers.map(p=>({...p,apiKey:'Bearer example-key'}))}),/Bearer/);
  assert.throws(()=>saveAgentSettings({...saved,providers:saved.providers.map(p=>({...p,apiKey:'  '}))}),/空白/);
  assert.throws(()=>saveAgentSettings({...saved,providers:saved.providers.map(p=>({...p,apiKey:'example\nkey'}))}),/换行/);
  assert.throws(()=>saveAgentSettings({...saved,activeModelId:'missing'}));
  assert.throws(()=>saveAgentSettings({...saved,providers:saved.providers.map(p=>({...p,baseUrl:'http://localhost:11434/v1'}))}));
  assert.throws(()=>saveAgentSettings({...saved,providers:saved.providers.map(p=>({...p,baseUrl:'https://example.com?key=oops'}))}));
});
test('三种模型协议的工具调用与工具结果配对、参数默认',()=>{
  const config=getAgentSettings(),model=config.models[0],provider=config.providers[0];
  const messages:any[]=[{role:'system',content:'system'},{role:'assistant',content:'',calls:[{id:'call-1',name:'tasks_query',arguments:'{}'}]},{role:'tool',callId:'call-1',content:'{"items":[]}'}];
  const chat=modelBody(provider,model,messages,[]);assert.equal(chat.messages[2].tool_call_id,'call-1');assert.equal(chat.temperature,undefined);assert.equal(chat.max_tokens,undefined);
  const responses=modelBody({...provider,protocol:'openai-responses'},model,messages,[]);assert.equal(responses.input[2].type,'function_call_output');
  const anthropic=modelBody({...provider,protocol:'anthropic-messages'},model,messages,[]);assert.equal(anthropic.messages[0].content[0].type,'tool_use');assert.equal(anthropic.messages[1].content[0].tool_use_id,'call-1');
  assert.equal(parseReply('openai-responses',{output:[{type:'function_call',call_id:'c',name:'tasks_query',arguments:'{}'}]}).calls[0].id,'c');
  assert.equal(parseReply('anthropic-messages',{content:[{type:'tool_use',id:'c',name:'tasks_query',input:{}}]}).calls[0].arguments,'{}');
});
function sse(events:any[]){const text=events.map(d=>'data: '+JSON.stringify(d)+'\r\n\r\n').join('');const bytes=new TextEncoder().encode(text);return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=7)c.enqueue(bytes.slice(i,i+7));c.close();}}),{headers:{'content-type':'text/event-stream'}});}
test('三协议流式读取跨数据块、完整性与错误解析',async()=>{
  const chat=await readResponse(sse([{choices:[{delta:{tool_calls:[{index:0,id:'c',function:{name:'tasks_',arguments:'{'}}]}}]},{choices:[{delta:{tool_calls:[{index:0,function:{name:'query',arguments:'}'}}]},finish_reason:'tool_calls'}]}]),'openai-chat-completions',()=>{});assert.equal(chat.calls[0].name,'tasks_query');assert.equal(chat.calls[0].arguments,'{}');
  await assert.rejects(()=>readResponse(sse([{choices:[{delta:{content:'partial'}}]}]),'openai-chat-completions',()=>{}));
  const res=await readResponse(sse([{type:'response.output_text.delta',delta:'你好'},{type:'response.completed',response:{output:[],usage:{input_tokens:2,output_tokens:1}}}]),'openai-responses',()=>{});assert.equal(res.text,'你好');assert.equal(res.usage?.input,2);
  const ant=await readResponse(sse([{type:'content_block_start',index:0,content_block:{type:'tool_use',id:'c',name:'tasks_query'}},{type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:'{}'}},{type:'message_stop'}]),'anthropic-messages',()=>{});assert.equal(ant.calls[0].arguments,'{}');
  await assert.rejects(()=>readResponse(response({},401),'openai-chat-completions',()=>{}),/HTTP 401.*先保存设置/);
  await assert.rejects(()=>readResponse(response({},403),'openai-chat-completions',()=>{}),/HTTP 403.*权限/);
});
test('模型网络错误区分 DNS、代理、证书和超时且不回显凭据',async()=>{
  const originalFetch=globalThis.fetch;
  const config=getAgentSettings(),provider=config.providers[0],model=config.models[0];
  try {
    for(const [code,expected] of [['net::ERR_NAME_NOT_RESOLVED','无法解析'],['net::ERR_PROXY_CONNECTION_FAILED','连接被拒绝'],['net::ERR_CERT_AUTHORITY_INVALID','证书验证失败'],['UND_ERR_CONNECT_TIMEOUT','连接超时']]){
      globalThis.fetch=(async()=>{throw new Error(code+' private-key');}) as any;
      await assert.rejects(()=>requestModel(provider,model,'private-key',[],[],new AbortController().signal),e=>e instanceof Error&&e.message.includes(expected)&&!e.message.includes('private-key'));
    }
    const canceled=new AbortController();canceled.abort();
    await assert.rejects(()=>requestModel(provider,model,'private-key',[],[],canceled.signal),/已停止/);
    await assert.rejects(()=>requestModel(provider,model,'private-key',[],[],AbortSignal.abort(new DOMException('timeout','TimeoutError'))),/本轮时间限制/);
  } finally {globalThis.fetch=originalFetch;}
});
test('飞书签名固定向量、HTTPS 白名单、Unicode 与消息大小',()=>{
  assert.equal(feishuSign('1599360473','secret'),'q4jswNiMy51J5JuQV566yJat0/lQ/c+22kINzUgKsGU=');
  for(const url of ['http://open.feishu.cn/open-apis/bot/v2/hook/a','https://open.feishu.cn.evil.test/open-apis/bot/v2/hook/a','https://open.feishu.cn/open-apis/bot/v2/hook/a?token=x','https://open.feishu.cn:444/open-apis/bot/v2/hook/a'])assert.throws(()=>validateWebhookUrl(url));
  const text=truncateUtf8('中文😀'.repeat(10000));assert.ok(Buffer.byteLength(text)<=12000);assert.ok(!text.includes('\ufffd'));
});
test('飞书响应：业务码、限流、重定向、非 JSON、5xx 和超时未知',async()=>{
  for(const [body,status,expected]of [[{code:0},200,'accepted'],[{code:19021},200,'failed'],[{code:11232},200,'rate_limited'],['',429,'rate_limited'],['',302,'failed'],['bad',200,'unknown'],['oops',503,'unknown']] as const){const result=await sendFeishu(webhook,'secret','test',(async()=>response(body,status)) as any);assert.equal(result.state,expected);}
  assert.equal((await sendFeishu(webhook,'secret','test',(async()=>{throw new Error('timeout '+webhook);}) as any)).state,'unknown');
});
test('投递同事件唯一、关闭目的地取消、重启 sending 变 unknown、恢复不重发',()=>{
  saveWebhook({enabled:true,stagger:false,version:'ignored',url:webhook,secret:'secret'});
  const task=tasksService.create({title:'queue',listId:'inbox'}),now=Date.now();
  const job={id:'pomodoro:queue',kind:'pomodoro' as const,dueAt:now,taskId:task.id,phase:'work' as const,durationMinutes:25,title:'专注结束'};
  queueDeliveries([job,job]);assert.equal(deliveryRecords().length,1);stopDispatcher();
  const row=deliveryRecords()[0];dbRun("UPDATE reminder_deliveries SET state='sending' WHERE id=?",[row.id]);startDispatcher();stopDispatcher();assert.equal(deliveryRecords()[0].state,'unknown');
  queueDeliveries([{...job,id:'pomodoro:other'}]);saveWebhook({...getWebhook(),enabled:false});invalidateDeliveries();stopDispatcher();assert.equal(deliveryRecords().find(r=>r.state==='queued'),undefined);
  const bytes=exportDatabaseSnapshot();replaceDatabaseSnapshot(bytes);assert.equal(dbGet('SELECT COUNT(*) AS n FROM agent_operations').n,0);
});
test('主进程番茄钟 120/150 分钟、暂停恢复、恢复为暂停且不双记统计',()=>{
  initPomodoro();assert.throws(()=>pomodoroCommand('start',{minutes:151}));
  let state=pomodoroCommand('start',{minutes:120});assert.equal(state.sessionDuration,7200);assert.equal(state.status,'running');
  pomodoroCommand('pause');assert.equal(pomodoroState().status,'paused');pomodoroCommand('resume');initPomodoro();assert.equal(pomodoroState().status,'paused');
  // Finish the interrupted interval before starting a new test session.
  dbRun("UPDATE focus_sessions SET status='interrupted' WHERE status='running'");dbRun("UPDATE focus_intervals SET ended_at=checkpoint_at WHERE ended_at IS NULL");
  pomodoroCommand('reset');state=pomodoroCommand('start',{minutes:150});const now=Date.now;Date.now=()=>state.deadline+1;
  try{pomodoroDue();const total=pomodoroState().totalWorkTime;pomodoroDue();assert.equal(pomodoroState().totalWorkTime,total);assert.equal(total,9000);}finally{Date.now=now;pomodoroCommand('reset');}
});
test('投递合并、限流最多三次、响应保存遇写锁不重复发送、5xx 未知不重试',async()=>{
  saveWebhook({enabled:true,stagger:false,version:'ignored',url:webhook,secret:'secret'});
  const originalNow=Date.now,originalFetch=globalThis.fetch;let now=originalNow(),requests=0,unlock:(()=>void)|undefined;
  Date.now=()=>now;
  try{
    startDispatcher();globalThis.fetch=(async()=>{requests++;return response({code:11232});}) as any;
    const job={id:'pomodoro:rate-test',kind:'pomodoro' as const,dueAt:now,taskId:null,phase:'work' as const,durationMinutes:25,title:'限流提醒'};
    queueDeliveries([job]);await dispatchDueDeliveries();
    assert.equal(deliveryRecords().find(r=>r.title==='限流提醒').attempts,1);
    now+=5001;await dispatchDueDeliveries();now+=30001;await dispatchDueDeliveries();
    assert.equal(requests,3);assert.equal(deliveryRecords().find(r=>r.title==='限流提醒').state,'failed');
    now+=2001;queueDeliveries([{...job,id:'pomodoro:locked-response',dueAt:now,title:'写锁提醒'}]);
    globalThis.fetch=(async()=>{requests++;unlock=lockDatabaseWrites();return response({code:0});}) as any;
    await dispatchDueDeliveries();assert.equal(deliveryRecords().find(r=>r.title==='写锁提醒').state,'sending');
    unlock!();unlock=undefined;now+=5001;await dispatchDueDeliveries();
    assert.equal(requests,4);assert.equal(deliveryRecords().find(r=>r.title==='写锁提醒').state,'accepted');
    now+=2001;queueDeliveries([{...job,id:'pomodoro:unknown-response',dueAt:now,title:'未知提醒'},{...job,id:'pomodoro:merged-response',dueAt:now,title:'合并提醒'}]);
    globalThis.fetch=(async(_url:any,options:any)=>{requests++;assert.ok(options.body.includes('未知提醒')&&options.body.includes('合并提醒'));return response('busy',503);}) as any;
    await dispatchDueDeliveries();assert.equal(requests,5);assert.equal(deliveryRecords().filter(r=>r.state==='unknown'&&r.title.endsWith('提醒')).length,2);
    now+=30001;await dispatchDueDeliveries();assert.equal(requests,5);
  }finally{unlock?.();Date.now=originalNow;globalThis.fetch=originalFetch;stopDispatcher();}
});
test('Agent 模型工具闭环、恶意工具失败、失败后重试不重复提交',async()=>{
  const config=getAgentSettings();config.enabled=true;config.providers[0].auth='none';saveAgentSettings(config);
  const originalFetch=globalThis.fetch;let calls=0;
  globalThis.fetch=(async()=>{calls++;if(calls===1)return response({choices:[{message:{tool_calls:[{id:'c1',function:{name:'tasks_create',arguments:JSON.stringify({title:'runtime-created'})}}]}}]});throw new Error('lost response');}) as any;
  try{await runAgent('创建一个任务','runtime-request');assert.equal(tasksService.query({search:'runtime-created'}).total,1);await runAgent('创建一个任务','runtime-request');assert.equal(calls,2);assert.equal(tasksService.query({search:'runtime-created'}).total,1);assert.ok(getAgentState().messages.some(m=>m.results?.some(r=>r.data?.title==='runtime-created')));clearAgent();}finally{globalThis.fetch=originalFetch;}
});
test('项目标签、子任务、统计与提醒改期使用服务校验和实体范围',()=>{
  const known=new Set<string>(),undo=new Set<string>();
  const list=executeTool('catalog_manage',{domain:'lists',action:'create',name:'Agent 项目'},'catalog:list',known,undo).data;
  const task=executeTool('tasks_create',{title:'附属服务任务',listId:list.id},'catalog:task',known,undo).data;
  const sub=executeTool('subtasks_manage',{taskId:task.id,action:'create',title:'第一步'},'catalog:sub',known,undo).data;
  assert.equal(executeTool('subtasks_manage',{taskId:task.id,id:sub.id,action:'update',isDone:true},'catalog:sub-done',known,undo).data.isDone,true);
  const reminder=executeTool('reminders_create',{taskId:task.id,remindAt:'2026-12-05T15:00:00+08:00'},'catalog:reminder',known,undo).data;
  const moved=executeTool('reminders_manage',{taskId:task.id,id:reminder.id,action:'reschedule',remindAt:'2026-12-06T15:00:00+08:00'},'catalog:reminder-move',known,undo).data;
  assert.notEqual(moved.id,reminder.id);assert.equal(dbGet('SELECT id FROM reminders WHERE id=?',[reminder.id]),null);
  const stats=executeTool('statistics_query',{mode:'day',date:'2026-12-03'},'catalog:stats',known,undo).data;assert.ok(Object.hasOwn(stats,'partial'));assert.ok(!Object.hasOwn(stats,'tasks'));
  assert.throws(()=>executeTool('subtasks_manage',{taskId:'other',id:sub.id,action:'delete'},'catalog:bad',known,undo));
  assert.throws(()=>executeTool('catalog_manage',{domain:'lists',action:'delete',id:list.id},'catalog:delete',known,undo));
});
test('预算停止新请求、运行中配置固定、停止取消且会话只保留20个用户回合',async()=>{
  clearAgent();const originalFetch=globalThis.fetch;let calls=0;
  const config=getAgentSettings();config.enabled=true;config.providers[0].auth='none';config.models[0].monthlyTokenBudget=0;saveAgentSettings(config);
  globalThis.fetch=(async()=>{calls++;return response({choices:[{message:{content:'ok'}}]});}) as any;
  try{
    await runAgent('预算测试','budget-test');assert.equal(calls,0);assert.ok(getAgentState().messages.at(-1)?.text.includes('预算'));
    config.models[0].monthlyTokenBudget=undefined;config.providers[0].headers={'x-custom-key':'sensitive-header'};saveAgentSettings(config);
    const saved=getAgentSettings();assert.equal(saved.providers[0].headers,undefined);assert.equal(saved.providers[0].headersConfigured,true);
    const urls:string[]=[];calls=0;
    globalThis.fetch=(async(url:any,options:any)=>{urls.push(String(url));calls++;assert.equal(options.headers['x-custom-key'],'sensitive-header');if(calls===1){const next=getAgentSettings();next.providers[0].baseUrl='https://next.example.invalid/v1';saveAgentSettings(next);return response({choices:[{message:{tool_calls:[{id:'stable',function:{name:'tasks_query',arguments:'{}'}}]}}]});}return response({choices:[{message:{content:'ok'}}]});}) as any;
    await runAgent('查询任务','fixed-config');assert.equal(urls.length,2);assert.equal(urls[0],urls[1]);
    globalThis.fetch=((_url:any,options:any)=>new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('abort')),{once:true}))) as any;
    const canceled=runAgent('不要执行任何操作','cancel-test');stopAgent();await canceled;assert.equal(getAgentState().running,false);
    globalThis.fetch=(async()=>response({choices:[{message:{content:'ok'}}]})) as any;
    for(let i=0;i<22;i++)await runAgent('只聊天，不操作 '+i,'history-'+i);
    assert.equal(getAgentState().messages.filter(m=>m.role==='user').length,20);
    assert.equal(dbGet('SELECT request_hash FROM agent_runs WHERE request_id=?',['history-21']).request_hash.length,64);
  }finally{globalThis.fetch=originalFetch;clearAgent();}
});
test('Markdown 支持输入输出格式、表格代码与任务列表，阻止 HTML、脚本链接和远端图片',()=>{
  const text='# 标题\n\n**重点** 与 `代码`\n\n- [x] 完成\n\n| 任务 | 日期 |\n| --- | --- |\n| 报告 | 周五 |\n\n```js\nconst x = 1;\n```\n\n<script>alert(1)</script>\n\n[危险](javascript:alert%281%29) ![远端图片](https://tracker.example/image.png)';
  const html=renderToStaticMarkup(MarkdownMessage({text}));
  assert.ok(html.includes('<h1>标题</h1>'));assert.ok(html.includes('<strong>重点</strong>'));assert.ok(html.includes('<table>'));assert.ok(html.includes('type="checkbox"'));assert.ok(html.includes('<pre>'));
  assert.ok(!html.includes('<script'));assert.ok(!html.includes('javascript:'));assert.ok(!html.includes('<img'));assert.ok(!html.includes('tracker.example'));
});
test('对话记录每页30条、费用区分未知/估算、脱敏与只读操作数据',()=>{
  for(let i=0;i<31;i++){
    const id='pagination-'+i,request='page-request-'+i;
    beginHistoryEntry(id,request,'对话 **'+i+'**','测试供应商','test-model');
    updateHistoryEntry(request,'已完成。',[{name:'tasks_update',operationId:request+':1',undoToken:'must-not-expose',data:{id:'task',title:'任务'}}],{input:100,output:25,estimated:i===0},i===0?null:.005,'completed',true);
  }
  const first=getConversations(1),second=getConversations(2);
  assert.equal(first.pageSize,30);assert.equal(first.items.length,30);assert.ok(second.items.length>0);assert.equal(new Set([...first.items,...second.items].map(x=>x.id)).size,first.items.length+second.items.length);
  assert.throws(()=>getConversations(0));assert.throws(()=>getConversations(1.5));assert.throws(()=>getConversationEntries('missing',1));
  const details=getConversationEntries('pagination-0',1);assert.equal(details.items[0].cost,null);assert.equal(details.items[0].usageEstimated,true);assert.equal(details.items[0].results[0].undoToken,undefined);
  for(let i=0;i<31;i++)beginHistoryEntry('long-chat','long-request-'+i,'消息 '+i,'test','test');
  assert.equal(getConversationEntries('long-chat',1).items.length,30);assert.equal(getConversationEntries('long-chat',2).items.length,1);
  const model=getAgentSettings().models[0];assert.equal(estimateCost({...model,inputPricePerMillion:2,outputPricePerMillion:8},{input:1000000,output:1000000}),10);assert.equal(estimateCost({...model,inputPricePerMillion:undefined},{input:1,output:1}),null);
  assert.ok(!redactHistory('API Key: sensitive-value Bearer secret-value sk-1234567890 https://open.feishu.cn/open-apis/bot/v2/hook/secret').includes('sensitive-value'));
  const escaped=historyResults([{name:'tasks_query',operationId:'escaped',data:{title:'secret: "quoted-value"',token:'confirmation-token',apiKey:'hidden-value'}}]);
  assert.equal(escaped[0].data.token,undefined);assert.equal(escaped[0].data.apiKey,'[已隐藏]');assert.ok(escaped[0].data.title.includes('[已隐藏]'));
  deleteConversation('pagination-0');assert.throws(()=>getConversationEntries('pagination-0',1));
});
test('新建对话隔离上下文、请求引用与撤销权限，旧记录跨重启保留',async()=>{
  clearAgent();const originalFetch=globalThis.fetch;let context:any[]=[];
  globalThis.fetch=(async(_url:any,options:any)=>{context=JSON.parse(options.body).messages;return response({choices:[{message:{content:'**已记下。**'}}],usage:{prompt_tokens:12,completion_tokens:3}});}) as any;
  try{
    const first=getAgentState().conversationId!;await runAgent('第一段对话标记','session-first');
    assert.ok(context[0].content.includes('TodoAgent'));assert.ok(context[0].content.includes('tasks_previewBatch'));assert.equal(getConversationEntries(first,1).items[0].assistantText,'**已记下。**');
    clearAgent();const second=getAgentState().conversationId;assert.notEqual(first,second);assert.equal(getAgentState().usage,undefined);
    await assert.rejects(()=>runAgent('第一段对话标记','session-first'),/另一段对话/);
    await runAgent('新的独立问题','session-second');assert.ok(!JSON.stringify(context).includes('第一段对话标记'));
    beginHistoryEntry('interrupted-chat','interrupted-request','中断请求','test','test');
    closeDatabase();await initDatabase(directory);recoverConversationHistory();
    assert.equal(getConversationEntries('interrupted-chat',1).items[0].state,'interrupted');assert.equal(getConversationEntries(first,1).items[0].inputTokens,12);
    const prompt=todoSystemPrompt(new Date('2026-12-03T07:00:00Z'));assert.ok(prompt.includes('2026-12-03 15:00:00'));assert.ok(prompt.includes('不恭维'));assert.ok(prompt.includes('Markdown'));
  }finally{globalThis.fetch=originalFetch;clearAgent();}
});
test('旧版备份升级保留任务，新版备份保留对话记录且查询不回传秘密',()=>{
  const file=path.join(directory,'history-backup.dolist-backup');
  exportBackup(file);assert.ok(inspectBackup(file).summary);
  const archive=JSON.parse(gunzipSync(fs.readFileSync(file)).toString());
  const snapshot=openDatabaseSnapshot(Buffer.from(archive.database,'base64'));
  try{
    snapshot.run("DROP TABLE agent_conversation_entries; DROP TABLE agent_conversations; DELETE FROM migrations WHERE name='008_agent_conversation_history'");
    archive.database=Buffer.from(snapshot.export()).toString('base64');
  }finally{snapshot.close();}
  const legacy=path.join(directory,'history-legacy-backup.dolist-backup');fs.writeFileSync(legacy,gzipSync(JSON.stringify(archive)));
  assert.ok(inspectBackup(legacy).summary);
  assert.ok(getConversations(1).total>0);
});
test('记录保存遇备份写锁可重试，新建对话不丢失待保存记录',async()=>{
  clearAgent();const originalFetch=globalThis.fetch;let unlock:(()=>void)|undefined;
  globalThis.fetch=(async()=>{unlock=lockDatabaseWrites();return response({choices:[{message:{content:'测试回复'}}],usage:{prompt_tokens:2,completion_tokens:1}});}) as any;
  try{
    await runAgent('保存失败测试','history-save-lock');assert.ok(getAgentState().historyError);assert.throws(()=>clearAgent());
    unlock!();unlock=undefined;retryHistorySave();assert.equal(getAgentState().historyError,undefined);
    assert.equal(getConversationEntries(getAgentState().conversationId!,1).items[0].state,'failed');clearAgent();
  }finally{unlock?.();globalThis.fetch=originalFetch;}
});
test('六家国产模型预设仅需密钥，正确认证与工具协议；不覆盖已配置供应商',()=>{
  assert.equal(MODEL_PRESETS.length,6);
  for(const preset of MODEL_PRESETS){const {provider,model}=presetProfile(preset.id);const headers=authHeaders(provider,'test-key');assert.ok(model.model);assert.ok(endpoint(provider).endsWith('/chat/completions'));assert.equal(provider.protocol,'openai-chat-completions');assert.equal(headers[preset.id==='xiaomi'?'api-key':'Authorization'],preset.id==='xiaomi'?'test-key':'Bearer test-key');
    const body=modelBody(provider,model,[{role:'user',content:'test'}],[{name:'tasks_query',description:'test',parameters:{type:'object'}}]);assert.equal(body.tools[0].function.name,'tasks_query');}
  const before=getAgentSettings();const custom={...before.providers[0]};const newConfig=getAgentSettings();assert.deepEqual(newConfig.providers[0],custom);
});
test('六家国产模型请求：认证、完整工具往返、流式与非流式、HTTP 错误分类',async()=>{
  const originalFetch=globalThis.fetch;
  try {
    for(const preset of MODEL_PRESETS){
      const {provider,model}=presetProfile(preset.id);
      for(const stream of [false,true]){
        let requests=0;
        globalThis.fetch=(async(url:any,options:any)=>{
          assert.equal(url,preset.baseUrl+'/chat/completions');
          assert.equal(options.redirect,'error');
          assert.ok(options.signal instanceof AbortSignal);
          assert.equal(options.headers[preset.id==='xiaomi'?'api-key':'Authorization'],preset.id==='xiaomi'?'mock-key':'Bearer mock-key');
          const body=JSON.parse(options.body);assert.equal(body.stream,stream);assert.equal(body.model,preset.model);
          const toolResponse=++requests===1;
          if(!toolResponse){assert.equal(body.messages.at(-1).tool_call_id,'check-call');assert.equal(body.messages.at(-2).tool_calls[0].id,'check-call');}
          const message=toolResponse?{content:null,tool_calls:[{id:'check-call',type:'function',function:{name:'connection_check',arguments:'{"value":"ok"}'}}]}:{content:'连接正常'};
          if(!stream)return response({choices:[{message}]});
          const events=[{choices:[{delta:toolResponse?{tool_calls:message.tool_calls!.map(c=>({...c,index:0}))}:{content:message.content},finish_reason:toolResponse?'tool_calls':'stop'}]}];
          return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
        }) as any;
        const messages:any[]=[{role:'user',content:'connection check'}],tools=[{name:'connection_check',description:'test',parameters:{type:'object'}}];
        const first=await requestModel(provider,{...model,stream},'mock-key',messages,tools,new AbortController().signal);
        assert.equal(first.calls[0].name,'connection_check');
        messages.push({role:'assistant',content:first.text,calls:first.calls},{role:'tool',callId:first.calls[0].id,content:'{"value":"ok"}'});
        const last=await requestModel(provider,{...model,stream},'mock-key',messages,tools,new AbortController().signal);
        assert.equal(last.text,'连接正常');assert.equal(requests,2);
      }
    }
    const {provider,model}=presetProfile('qwen');
    for(const [status,expected] of [[401,'认证失败'],[402,'余额不足'],[403,'访问被拒绝'],[429,'限流'],[500,'服务拒绝']] as const){
      globalThis.fetch=(async()=>response({},status)) as any;
      await assert.rejects(()=>requestModel(provider,model,'mock-key',[],[],new AbortController().signal),new RegExp(expected));
    }
    globalThis.fetch=(async()=>response('invalid-json')) as any;
    await assert.rejects(()=>requestModel(provider,model,'mock-key',[],[],new AbortController().signal),/响应格式无效/);
  }finally{globalThis.fetch=originalFetch;}
});
test('今日查询涵盖计划、截止、今日完成，未完成过滤独立',()=>{
  const known=new Set<string>(),undo=new Set<string>(),day='2026-12-03';
  const plan=tasksService.create({title:'today-plan',listId:'inbox',plannedDate:day}),due=tasksService.create({title:'today-due',listId:'inbox',dueDate:day+'T20:00:00+08:00'}),done=tasksService.create({title:'today-done',listId:'inbox'});
  tasksService.update(done.id,{status:'done',restoreCompletedAt:day+'T12:00:00+08:00'});
  const data=executeTool('tasks_query',{day,search:'today-'},'query:today',known,undo).data;assert.deepEqual(new Set(data.items.map((t:any)=>t.id)),new Set([plan.id,due.id,done.id]));
  const pending=executeTool('tasks_query',{day,status:'todo',search:'today-'},'query:today-todo',known,undo).data;assert.equal(pending.total,2);
  const handoff=executeTool('desktop_open',{target:'today-board'},'open:today-board',known,undo);assert.equal(handoff.data.handoff.target,'today-board');
});

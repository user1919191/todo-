import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { initDatabase,closeDatabase,dbGet,dbRun,lockDatabaseWrites } from '../src/main/db/client';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';
import { tagRepo } from '../src/main/db/repositories/tags.repo';
import { subtaskRepo } from '../src/main/db/repositories/subtasks.repo';
import { projectGroupRepo } from '../src/main/db/repositories/project-groups.repo';
import { buildReportFacts,hashReportFacts } from '../src/main/reports/facts';
import { fitReportInput } from '../src/main/reports/input-policy';
import { previewReport,generateReport,readReport,reportVersions,editReport,deleteReport,cancelReport } from '../src/main/reports/service';
import { validateNarrative,validateReportRequest } from '../src/main/reports/validation';
import { templateNarrative,renderReportHtml,renderReportMarkdown } from '../src/reports/render';
import { getAgentSettings,saveAgentSettings } from '../src/main/agent/settings';
import { DEFAULT_REPORT_PROFILE, type ReportRequest } from '../types/reports';
import { queryStatistics,refreshStatisticsSnapshots } from '../src/main/services/statistics';
import { exportBackup,inspectBackup,restoreBackup } from '../src/main/backup/service';
const directory=(globalThis as any).__AGENT_DATA__;
let projectId='',taskId='',query:ReportRequest['query'];
const profile=()=>structuredClone(DEFAULT_REPORT_PROFILE);
before(async()=>{
 await initDatabase(directory);
 projectId=listRepo.create({name:'报告项目'}).id;
 const a=taskRepo.create({title:'完成任务 <script>alert(1)</script>',listId:projectId,estimatedMinutes:25,notes:'secret: hidden-value C:\\private\\database.db',dueDate:new Date(Date.now()-86400000).toISOString()});
 taskRepo.update(a.id,{status:'done'});taskId=a.id;
 taskRepo.create({title:'未完成',listId:projectId,plannedDate:new Date().toLocaleDateString('sv-SE'),estimatedMinutes:10});
 query={mode:'month',date:new Date().toISOString().slice(0,10),timeZone:'UTC',listId:projectId};
 const config=getAgentSettings();config.providers[0].auth='none';config.models[0].contextBudget=200000;config.models[0].maxTokens=2048;config.models[0].stream=false;saveAgentSettings(config);
});
after(()=>closeDatabase());
test('事实与事件统计一致，哈希排除读取时间与格式，省略板块不带明细，隐私脱敏',()=>{
 const request={query,profile:profile()},now=new Date();
 const f=buildReportFacts(request,now),s=queryStatistics(query,now);
 assert.equal(f.metrics.completed,s.completed);assert.equal(f.metrics.taskSeconds,s.daily.estimatedSeconds);
 assert.equal(f.metrics.focusSeconds,s.focusSeconds);assert.equal(f.metrics.netFlow,s.created-s.completed);
 assert.equal(f.metrics.completed,f.blocks.find(b=>b.id==='rhythm')!.tables[0].rows.reduce((n,r)=>n+Number(r[2]??0),0));
 const later=structuredClone(f);later.range.asOf=new Date(+now+1e3).toISOString();later.profile.format='pdf';later.profile.charts='tables';assert.equal(hashReportFacts(later),hashReportFacts(f));
 assert.equal(hashReportFacts(buildReportFacts(request,now)),hashReportFacts(f));
 const hidden=buildReportFacts({query,profile:{...profile(),sections:['overview'],includeNotes:true}},now);
 assert.deepEqual(hidden.blocks.map(b=>b.id),['overview']);assert.equal(hidden.tasks.length,0);
 assert.ok(!JSON.stringify(hidden).includes('hidden-value'));assert.ok(!JSON.stringify(f).includes('hidden-value'));
 const notes=buildReportFacts({query,profile:{...profile(),includeNotes:true}},now);assert.ok(!JSON.stringify(notes).includes('hidden-value'));assert.ok(!JSON.stringify(notes).includes('private'));
 const html=renderReportHtml({facts:f,narrative:templateNarrative(f),source:'template',createdAt:now.toISOString()});
 assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('@page { size:A4 portrait; margin:16mm 14mm 18mm 14mm; }'));
 assert.ok(!html.includes('<script src'));assert.ok(html.includes('stroke-dasharray'));
 assert.ok(renderReportMarkdown(f,templateNarrative(f)).includes(f.source.factsHash.slice(0,12)));
});
test('画像与引用校验拒绝越界参数、任务写工具、数值冲突',()=>{
 assert.throws(()=>validateReportRequest({query:{...query,groupId:'unsupported'},profile:profile()}));
 assert.throws(()=>validateReportRequest({query,profile:{...profile(),detailLimit:9}}));
 const facts=buildReportFacts({query,profile:profile()}),n=templateNarrative(facts);
 assert.throws(()=>validateNarrative({...n,achievements:[{text:'完成',taskIds:['unknown']}]},facts));
 assert.throws(()=>validateNarrative({...n,headline:'完成 999 项'},facts));
 assert.throws(()=>validateNarrative({...n,headline:'完成 10%'},facts));
 assert.throws(()=>validateNarrative({...n,projects:[{listId:'unknown',progress:'完成',taskIds:[taskId]}]},facts));
});
test('按标签和优先级同源筛选、项目组稳定归组、子任务与异常流程采用当前状态',()=>{
 const group=projectGroupRepo.create({name:'原项目组'}),project=listRepo.create({name:'流程专项',groupId:group.id}),tag=tagRepo.create('报告筛选');
 const parent=taskRepo.create({title:'流程前置',listId:project.id,priority:3,tags:[tag.id],plannedDate:query.date});
 const child=taskRepo.create({title:'流程后置',listId:project.id,priority:3,tags:[tag.id],plannedDate:query.date,predecessorId:parent.id});
 const sub=subtaskRepo.create({taskId:child.id,title:'子任务'});subtaskRepo.update(sub.id,{isDone:true});
 projectGroupRepo.update(group.id,{name:'更新后的项目组'});
 let f=buildReportFacts({query:{...query,listId:project.id,tagId:tag.id,priority:3},profile:profile()});
 const hierarchy=f.blocks.find(b=>b.id==='hierarchy')!;
 assert.ok(hierarchy.tables[0].rows.some(r=>String(r[0]).startsWith('更新后的项目组（1 个项目）')&&r[5]==='1 / 1'&&r[6]==='1 / 1'));
 assert.ok(f.allowedGroups.some(g=>g.id===group.id));
 // Simulate a corrupt imported dependency cycle, which write-side validation normally rejects.
 dbRun('INSERT INTO task_dependencies(task_id,predecessor_id,created_at) VALUES (?,?,?)',[parent.id,child.id,new Date().toISOString()]);
 f=buildReportFacts({query:{...query,listId:project.id},profile:profile()});
 assert.ok(f.blocks.find(b=>b.id==='hierarchy')!.interpretation.includes('成环节点 2'));
 assert.equal(f.metrics.completed,queryStatistics({...query,listId:project.id}).completed);
 dbRun('DELETE FROM task_dependencies WHERE task_id=?',[parent.id]);
});
test('专注小时聚合按查询时区拆分，半小时时区不沿 UTC 整点误分桶',()=>{
 dbRun("UPDATE app_metadata SET value='2026-11-01T00:00:00Z' WHERE key='focusAvailableFrom'");
 dbRun("INSERT INTO focus_sessions(id,task_id,started_at,target_seconds,status) VALUES ('report-half-hour',?,'2026-11-10T08:25:00Z',600,'finished')",[taskId]);
 dbRun("INSERT INTO focus_intervals(id,session_id,started_at,ended_at,checkpoint_at) VALUES ('report-half-hour-interval','report-half-hour','2026-11-10T08:25:00Z','2026-11-10T08:35:00Z','2026-11-10T08:35:00Z')");
 const f=buildReportFacts({query:{...query,mode:'week',date:'2026-11-10',timeZone:'Asia/Kolkata'},profile:profile()},new Date('2026-11-20T10:00:00Z'));
 const chart=f.blocks.find(b=>b.id==='focus')!.charts.find(c=>c.title.startsWith('专注时段'))!;
 assert.equal(chart.series[0].values[24+13],300);assert.equal(chart.series[0].values[24+14],300);
 assert.equal(f.metrics.focusSeconds,600);
});
test('本地版本、用户编辑与过期检查，重启与备份恢复保留内容',async()=>{
 const p=previewReport({query,profile:profile()}),result=await generateReport(p.token,'template-job',false,undefined,()=>{}),v=result.version!;
 assert.equal(v.source,'template');assert.equal((await generateReport(p.token,'template-job',false,undefined,()=>{})).version!.id,v.id);
 assert.equal(readReport(v.reportId).stale,false);
 const edited=editReport(v.reportId,v.version,{...v.narrative,summary:'用户改写'});assert.equal(edited.version,2);assert.equal(edited.source,'edited');
 assert.equal(readReport(v.reportId,1).narrative.summary,v.narrative.summary);
 taskRepo.update(taskId,{title:'完成后修改标题'});assert.equal(readReport(v.reportId,1).stale,true);
 closeDatabase();await initDatabase(directory);assert.equal(readReport(v.reportId,2,false).narrative.summary,'用户改写');
 const file=path.join(directory,'reports.dolist-backup');exportBackup(file);restoreBackup(file,inspectBackup(file).fingerprint);assert.equal(readReport(v.reportId,2,false).source,'edited');
 deleteReport(v.reportId);assert.equal(reportVersions(v.reportId).length,0);
});
const reply=(args:any)=>new Response(JSON.stringify({choices:[{message:{tool_calls:[{id:'report-call',function:{name:'report_submit',arguments:JSON.stringify(args)}}]}}],usage:{prompt_tokens:100,completion_tokens:50}}),{headers:{'content-type':'application/json'}});

test('上下文过大自动精简模型参考，保留完整本地事实及精确汇总',()=>{
 const facts=previewReport({query,profile:profile()}).facts;
 facts.tasks=Array.from({length:100},(_,i)=>({...facts.tasks[0],id:`reference-${i}`,title:'参考任务',notes:'备注'.repeat(250)}));
 const original=JSON.stringify(facts);
 const fitted=fitReportInput(facts,payload=>payload.length<7000),input=JSON.parse(fitted.payload);
 assert.equal(fitted.compact,true);assert.ok(input.tasks.length>0&&input.tasks.length<100);
 assert.deepEqual(input.metrics,facts.metrics);assert.equal(input.modelContext.totalReferenceTasks,100);
 assert.ok(input.tasks.every((t:any)=>facts.tasks.some(source=>source.id===t.id)));
 assert.equal(JSON.stringify(facts),original);
 assert.throws(()=>fitReportInput(facts,()=>false),/上下文预算不足/);
});

test('常见上下文预算下自动精简后生成报告，不再直接拒绝事实包',async()=>{
 const saved=getAgentSettings(),config=structuredClone(saved),original=globalThis.fetch;
 const usageKey=`agentUsage:${config.models[0].providerId}:${config.models[0].id}:${new Date().toISOString().slice(0,7)}`,oldUsage=dbGet('SELECT value FROM app_metadata WHERE key=?',[usageKey]);
 config.models[0].contextBudget=8192;config.models[0].maxTokens=2048;config.models[0].monthlyTokenBudget=undefined;saveAgentSettings(config);
 const p=previewReport({query,profile:profile()});let calls=0;
 globalThis.fetch=(async(_url:any,options:any)=>{
  calls++;const body=JSON.parse(options.body);
  assert.ok(Math.ceil(JSON.stringify({messages:body.messages,tools:body.tools.map((t:any)=>t.function)}).length/2)+body.max_tokens<=8192);
  return reply({...templateNarrative(p.facts),headline:'本期工作概况',summary:'依据已提供的参考任务整理。'});
 }) as any;
 try{const result=await generateReport(p.token,'context-fit-report',true,undefined,()=>{});assert.equal(result.error,undefined);assert.equal(result.version?.source,'model');assert.equal(calls,1);assert.deepEqual(result.version!.facts,p.facts);}
 finally{globalThis.fetch=original;saveAgentSettings(saved);if(oldUsage)dbRun('INSERT OR REPLACE INTO app_metadata VALUES (?,?)',[usageKey,oldUsage.value]);else dbRun('DELETE FROM app_metadata WHERE key=?',[usageKey]);}
});
test('LLM 仅 report_submit、共享预算、不写聊天历史、失败纠错与降级不覆盖',async()=>{
 const p=previewReport({query,profile:profile()}),n={...templateNarrative(p.facts),headline:'本期推进与待办',summary:'依据本期记录整理。',achievements:[{text:'完成阶段工作',taskIds:[taskId]}]};
 const original=globalThis.fetch;let requests=0;
 const before=dbGet('SELECT COUNT(*) AS n FROM agent_conversation_entries').n;
 globalThis.fetch=(async(_url:any,options:any)=>{requests++;const body=JSON.parse(options.body);assert.equal(body.tools.length,1);assert.equal(body.tools[0].function.name,'report_submit');assert.ok(!options.body.includes('hidden-value'));return reply(requests===1?{...n,achievements:[{text:'bad',taskIds:['invented']}]}:n);}) as any;
 try{
  const v=(await generateReport(p.token,'model-report-job',true,undefined,()=>{})).version!;assert.equal(v.source,'model');assert.equal(requests,2);assert.equal(v.usage.input,200);assert.equal(v.usage.output,100);
  assert.equal(dbGet('SELECT COUNT(*) AS n FROM agent_conversation_entries').n,before);
  assert.ok(dbGet("SELECT value FROM app_metadata WHERE key LIKE 'agentUsage:%'").value.includes('200'));
  const invalid=previewReport({query,profile:profile()});globalThis.fetch=(async()=>reply({...n,headline:'999 小时'})) as any;
  const failed=await generateReport(invalid.token,'model-invalid-job',true,v.reportId,()=>{});assert.equal(failed.version,null);assert.ok(failed.fallbackToken);assert.equal(reportVersions(v.reportId).length,1);
  const local=await generateReport(failed.fallbackToken!,'fallback-job',false,v.reportId,()=>{});assert.equal(local.version?.source,'template');assert.equal(local.version?.version,2);
 }finally{globalThis.fetch=original;}
});

test('周报输出截断后重新生成精简工具调用，保留上限并累计失败请求用量',async()=>{
 const config=getAgentSettings(),original=globalThis.fetch;
 config.models[0].maxTokens=2048;config.models[0].stream=false;saveAgentSettings(config);
 const p=previewReport({query:{...query,mode:'week'},profile:profile()});
 const narrative={...templateNarrative(p.facts),headline:'本期推进',summary:'根据记录整理。',achievements:[{text:'整理阶段工作',taskIds:[p.facts.tasks[0].id]}]};
 let calls=0;const stages:string[]=[];
 globalThis.fetch=(async(_url:any,options:any)=>{
  const body=JSON.parse(options.body);calls++;
  assert.equal(body.max_tokens,2048);assert.equal(body.tools[0].function.parameters.properties.achievements.maxItems,1);
  if(calls===1)return new Response(JSON.stringify({choices:[{finish_reason:'length',message:{tool_calls:[{id:'partial',function:{name:'report_submit',arguments:'{"summary":"残缺'}}]}}],usage:{prompt_tokens:120,completion_tokens:2048}}),{headers:{'content-type':'application/json'}});
  assert.ok(body.messages[0].content.includes('重新生成完整的精简报告'));
  assert.ok(!options.body.includes('残缺'));assert.equal(body.messages.length,2);
  return reply(narrative);
 }) as any;
 try{
  const result=await generateReport(p.token,'truncated-weekly-report',true,undefined,e=>stages.push(e.stage));
  assert.equal(calls,2);assert.equal(result.version?.source,'model');assert.equal(result.version?.usage.input,220);assert.equal(result.version?.usage.output,2098);assert.equal(result.version?.usage.estimated,false);
  assert.ok(stages.includes('输出达到上限，正在精简后重新生成'));
 }finally{globalThis.fetch=original;}
});

test('连续截断只重试一次，估算输出计入预算且不覆盖已有报告',async()=>{
 const original=globalThis.fetch,config=getAgentSettings();
 config.models[0].maxTokens=2048;saveAgentSettings(config);
 const p=previewReport({query,profile:profile()}),old=(await generateReport(p.token,'truncated-preserved-local',false,undefined,()=>{})).version!;
 const usageRow=()=>JSON.parse(dbGet("SELECT value FROM app_metadata WHERE key LIKE 'agentUsage:%'")?.value??'{"output":0}');
 const before=usageRow().output;let calls=0;
 globalThis.fetch=(async()=>{calls++;return new Response(JSON.stringify({choices:[{finish_reason:'length',message:{}}]}),{headers:{'content-type':'application/json'}});}) as any;
 try{
  const result=await generateReport(p.token,'truncated-twice',true,old.reportId,()=>{});
  assert.equal(calls,2);assert.equal(result.version,null);assert.equal(result.fallbackToken,p.token);assert.match(result.error!,/2048 token/);
  assert.equal(reportVersions(old.reportId).length,1);assert.equal(usageRow().output-before,4096);assert.equal(usageRow().estimated,true);
 }finally{globalThis.fetch=original;}
});

test('截断重试前重新检查预算，取消后不重试，未设置输出上限使用报告默认值',async()=>{
 const original=globalThis.fetch,saved=getAgentSettings(),config=structuredClone(saved);
 config.models[0].maxTokens=undefined;config.models[0].monthlyTokenBudget=undefined;saveAgentSettings(config);
 let calls=0;const p=previewReport({query,profile:profile()});
 globalThis.fetch=(async(_url:any,options:any)=>{
  calls++;const body=JSON.parse(options.body);assert.equal(body.max_tokens,4096);
  return new Response(JSON.stringify({choices:[{finish_reason:'length',message:{}}],usage:{prompt_tokens:10000000,completion_tokens:4096}}),{headers:{'content-type':'application/json'}});
 }) as any;
 try{
  config.models[0].monthlyTokenBudget=10000000;saveAgentSettings(config);
  const result=await generateReport(p.token,'truncated-budget',true,undefined,()=>{});
  assert.equal(calls,1);assert.equal(result.version,null);assert.match(result.error!,/预算/);
  config.models[0].monthlyTokenBudget=undefined;saveAgentSettings(config);calls=0;
  const canceled=await generateReport(p.token,'truncated-canceled',true,undefined,e=>{if(e.stage==='输出达到上限，正在精简后重新生成')cancelReport(e.jobId);});
  assert.equal(calls,1);assert.equal(canceled.version,null);assert.match(canceled.error!,/取消/);
 }finally{globalThis.fetch=original;saveAgentSettings(saved);}
});
test('预算耗尽不请求，空周期/不选叙述本地生成，取消不保存版本',async()=>{
 const config=getAgentSettings(),original=globalThis.fetch;config.models[0].monthlyTokenBudget=0;saveAgentSettings(config);let calls=0;
 globalThis.fetch=(async()=>{calls++;throw new Error('should not fetch');}) as any;
 try{
  const p=previewReport({query,profile:profile()});assert.equal((await generateReport(p.token,'budget-report-job',true,undefined,()=>{})).version,null);assert.equal(calls,0);
  const noNarrative=previewReport({query,profile:{...profile(),sections:[]}});assert.equal((await generateReport(noNarrative.token,'no-sections-report',true,undefined,()=>{})).version?.source,'template');assert.equal(calls,0);
  config.models[0].monthlyTokenBudget=undefined;saveAgentSettings(config);
  globalThis.fetch=((_url:any,options:any)=>new Promise((_resolve,reject)=>{options.signal.addEventListener('abort',()=>reject(new Error('canceled')));})) as any;
  const cancel=previewReport({query,profile:profile()}),pending=generateReport(cancel.token,'cancel-report-job',true,undefined,()=>{});cancelReport('cancel-report-job');assert.equal((await pending).version,null);
 }finally{globalThis.fetch=original;}
});

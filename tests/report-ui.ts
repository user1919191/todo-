import { app,BrowserWindow,ipcMain,dialog,shell,net } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { initDatabase,closeDatabase,dbGet,dbRun } from '../src/main/db/client';
import { registerAgent,stopAgentWindows } from '../src/main/windows/agent';
import { allowDesktopWindow } from '../src/main/ipc/validated-ipc';
import { registerTaskHandlers } from '../src/main/ipc/tasks';
import { registerListHandlers } from '../src/main/ipc/lists';
import { registerProjectGroupHandlers } from '../src/main/ipc/project-groups';
import { registerTagHandlers } from '../src/main/ipc/tags';
import { registerFeatureHandlers } from '../src/main/ipc/features';
import { registerReminderHandlers } from '../src/main/ipc/reminders';
import { registerPersistenceHandlers } from '../src/main/ipc/persistence';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';
import { getAgentSettings,saveAgentSettings } from '../src/main/agent/settings';
import { listReports } from '../src/main/reports/service';
import { templateNarrative } from '../src/reports/render';
import { initPomodoro } from '../src/main/services/pomodoro';

const root=process.cwd(),output=path.join(root,'.audit','reports');fs.mkdirSync(output,{recursive:true});
app.setPath('userData',fs.mkdtempSync(path.join(root,'.audit/report-ui-data-')));app.commandLine.appendSwitch('disable-gpu');
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function until(check:()=>Promise<any>){for(let i=0;i<300;i++){if(await check())return;await delay(25);}throw new Error('Report UI wait timed out');}
let extension='md',calls=0;
dialog.showSaveDialog=(async()=>({canceled:false,filePath:path.join(output,'report.'+extension)})) as any;
shell.showItemInFolder=()=>{};
net.fetch=(async(_url:any,options:any)=>{calls++;const body=JSON.parse(options.body),facts=JSON.parse(body.messages.find((m:any)=>m.role==='user').content);assert.equal(body.tools[0].function.name,'report_submit');
 if(calls===1)return new Response('data: '+JSON.stringify({choices:[{delta:{tool_calls:[{index:0,id:'partial',function:{name:'report_submit',arguments:'{"summary":"'}}]},finish_reason:'length'}],usage:{prompt_tokens:500,completion_tokens:2048}})+'\n\n',{headers:{'content-type':'text/event-stream'}});
 assert.ok(body.messages[0].content.includes('重新生成完整的精简报告'));
 const narrative={...templateNarrative(facts),headline:'关键工作持续推进，待办需要分步消化',summary:'完成记录集中于项目推进；下一步优先核对逾期事项。',achievements:[{text:'完成了本期计划中的交付准备',taskIds:[facts.tasks[0].id]}],risks:[{text:'部分未完成事项需核对截止安排',taskIds:[facts.tasks[0].id]}],nextSteps:[{text:'建议明确下期任务的优先顺序',taskIds:[facts.tasks[0].id],basis:'suggestion'}]};
 return new Response(JSON.stringify({choices:[{message:{tool_calls:[{id:'submit',function:{name:'report_submit',arguments:JSON.stringify(narrative)}}]}}],usage:{prompt_tokens:500,completion_tokens:200}}),{headers:{'content-type':'application/json'}});
}) as any;
const deadline=setTimeout(()=>app.exit(1),90000);
app.whenReady().then(async()=>{
 let main:BrowserWindow|undefined,htmlWindow:BrowserWindow|undefined,stage='startup';
 try{
  await initDatabase(app.getPath('userData'));initPomodoro();
  const model=getAgentSettings();model.providers[0].auth='none';model.models[0].contextBudget=8192;model.models[0].maxTokens=2048;model.models[0].stream=false;saveAgentSettings(model);
  const project=listRepo.create({name:'产品体验优化'}),today=new Date().toLocaleDateString('sv-SE');
  for(let i=0;i<65;i++){const task=taskRepo.create({title:`${String(i+1).padStart(2,'0')} · 中文报表验证：项目交付与用户体验细节梳理，含较长标题的跨页排版检查`,listId:project.id,plannedDate:today,estimatedMinutes:15+i,notes:'普通备注，不上传附件',dueDate:new Date(Date.now()-(i%5)*86400000).toISOString()});if(i%4!==0)taskRepo.update(task.id,{status:'done'});}
  registerTaskHandlers();registerListHandlers();registerProjectGroupHandlers();registerTagHandlers();registerFeatureHandlers();registerReminderHandlers();registerPersistenceHandlers();
  ipcMain.handle('app:getVersion',()=> 'report-test');ipcMain.handle('app:getTheme',()=> 'light');ipcMain.handle('app:setTheme',()=>{});
  main=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{preload:path.join(root,'dist/preload/index.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});
  allowDesktopWindow(main);registerAgent(main);await main.loadFile(path.join(root,'dist/renderer/index.html'));
  const evaluate=(code:string)=>main!.webContents.executeJavaScript(code,true);
  await until(()=>evaluate("!![...document.querySelectorAll('button')].find(b=>b.textContent==='事件统计')"));
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='事件统计').click()");
  await until(()=>evaluate("!![...document.querySelectorAll('.stat-filterbar button')].find(b=>b.textContent==='生成周报'&&!b.disabled)"));
  await evaluate("[...document.querySelectorAll('.stat-filterbar button')].find(b=>b.textContent==='生成周报').click()");
  await until(()=>evaluate('!!document.querySelector(".report-options")'));stage='options';
  assert.equal(await evaluate("document.querySelectorAll('.report-option-grid input:checked').length"),16);
  await delay(250);fs.writeFileSync(path.join(output,'01-options.png'),(await main.webContents.capturePage()).toPNG());
  await evaluate("[...document.querySelectorAll('.report-actions button')].find(b=>b.textContent==='预览事实与预算').click()");
  await until(()=>evaluate('!!document.querySelector(".report-facts")'));stage='facts';
  assert.equal(await evaluate("document.querySelector('.report-facts').textContent.includes('将要上传')"),true);
  await delay(250);fs.writeFileSync(path.join(output,'02-facts.png'),(await main.webContents.capturePage()).toPNG());
  await evaluate("[...document.querySelectorAll('.report-actions button')].find(b=>b.textContent==='确认上传并生成').click()");
  await until(()=>evaluate('!!document.querySelector(".report-preview-frame")'));stage='generated';assert.equal(calls,2);
  await delay(500);
  const frame=main.webContents.mainFrame.frames.find(f=>f.url==='about:srcdoc');
  assert.ok(frame,'Report preview iframe must load');
  fs.writeFileSync(path.join(output,'03-preview.png'),(await main.webContents.capturePage()).toPNG());
  const id=listReports()[0].id;
  const generated=await evaluate(`window.electronAPI.features.reports.get('${id}')`);
  assert.equal(generated.usage.output,2248);assert.equal(generated.source,'model');
  for(const [format,ext] of [['markdown','md'],['html','html'],['pdf','pdf']]){
   extension=ext;stage='export-'+ext;
   await evaluate(`(()=>{const el=document.querySelector('[aria-label="导出报告格式"]');el.value='${format}';el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
   await evaluate("[...document.querySelectorAll('.report-actions button')].find(b=>b.textContent==='导出报告').click()");
   await until(async()=>fs.existsSync(path.join(output,'report.'+ext))&&await evaluate("!![...document.querySelectorAll('.report-actions button')].find(b=>b.textContent==='导出报告'&&!b.disabled)"));
  }
  assert.ok(fs.readFileSync(path.join(output,'report.pdf')).subarray(0,5).equals(Buffer.from('%PDF-')));
  const html=fs.readFileSync(path.join(output,'report.html'),'utf8');assert.equal((html.match(/<section id=/g)??[]).length,10);assert.ok(!html.includes('<script src='));assert.equal((html.match(/<script/g)??[]).length,1);
  htmlWindow=new BrowserWindow({show:false,width:1440,height:1100,webPreferences:{sandbox:true,javascript:false,offscreen:true}});
  await htmlWindow.loadFile(path.join(output,'report.html'));await delay(150);
  fs.writeFileSync(path.join(output,'04-html-desktop.png'),(await htmlWindow.webContents.capturePage()).toPNG());
  htmlWindow.setSize(390,844);await delay(200);fs.writeFileSync(path.join(output,'05-html-mobile.png'),(await htmlWindow.webContents.capturePage()).toPNG());
  stage='edit';await evaluate("[...document.querySelectorAll('.report-actions button')].find(b=>b.textContent==='编辑叙述').click()");
  await until(()=>evaluate('!!document.querySelector(".report-editor")'));
  await evaluate("(()=>{const el=document.querySelector('.report-editor textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'人工编辑后的摘要');el.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await evaluate("[...document.querySelectorAll('.report-actions button')].find(b=>b.textContent==='保存新版本').click()");
  await until(()=>evaluate("document.querySelector('[aria-label=\"报告版本\"]').value==='2'"));
  const saved=await evaluate(`window.electronAPI.features.reports.get('${id}')`);assert.equal(saved.narrative.summary,'人工编辑后的摘要');assert.equal(saved.source,'edited');
  const task=taskRepo.findAll()[0];taskRepo.update(task.id,{title:'生成之后修改标题'});
  const outdated=await evaluate(`window.electronAPI.features.reports.get('${id}')`);assert.equal(outdated.stale,true);
  // Let the app's debounced change notifications finish before tearing down the
  // authorized window; otherwise in-flight refreshes log expected origin errors.
  await delay(250);
  assert.ok(!fs.readdirSync(output).some(f=>f.endsWith('.tmp')));
  console.log('PASS: 选项 → 事实与预算 → LLM 生成 → 三格式导出 → 编辑新版本 → 过期；离线 HTML、移动布局与 A4 PDF 已输出');
  htmlWindow.destroy();main.destroy();stopAgentWindows();closeDatabase();clearTimeout(deadline);app.exit(0);
 }catch(error){console.error('report stage:',stage,error);if(main)fs.writeFileSync(path.join(output,'error.png'),(await main.webContents.capturePage()).toPNG());htmlWindow?.destroy();main?.destroy();stopAgentWindows();closeDatabase();clearTimeout(deadline);app.exit(1);}
});

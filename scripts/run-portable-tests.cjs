// Verify the actual ZIP and executable without using the user's normal database.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const asar = require('@electron/asar');
const root = path.resolve(__dirname, '..');
const expectedVersion = require('../package.json').version;
const releaseLabel = expectedVersion.replaceAll('.', '-');
const builtZip = `release/DoList-${expectedVersion}-win-x64.zip`;
const zip = path.resolve(root, process.argv[2] || (fs.existsSync(path.join(root,builtZip)) ? builtZip : `release/${expectedVersion}/DoList-${expectedVersion}-win-x64.zip`));
const audit = path.join(root, '.audit');
fs.mkdirSync(audit, { recursive: true });
const directory = fs.mkdtempSync(path.join(audit, `portable-${releaseLabel}-`));
const extracted = path.join(directory, 'app');
const profile = path.join(directory, 'profile');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let child, socket, nextId = 0;
const pending = new Map();
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 20000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function pointerClick(selector){
  const point=await evaluate(`(()=>{const button=document.querySelector(${JSON.stringify(selector)});if(!button||button.disabled)throw Error('Button unavailable');button.scrollIntoView({block:'center'});const r=button.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;if(!button.contains(document.elementFromPoint(x,y)))throw Error('Button blocked: '+document.body.style.pointerEvents);return {x,y};})()`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
}
async function until(check, label, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await check()) return; await delay(100); }
  const detail=socket?await evaluate("JSON.stringify({body:document.body.style.cssText,menus:Array.from(document.querySelectorAll('[role=menu],[role=dialog]')).map(e=>({role:e.getAttribute('role'),state:e.getAttribute('data-state')})),text:document.body.innerText.slice(-1800)})"):'';
  throw new Error('Timed out: ' + label+' '+detail);
}
async function launch() {
  let stderr = '';
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
  child = spawn(path.join(extracted, 'DoList.exe'), ['--user-data-dir=' + profile, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1'], { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.on('data', data => { stderr += data.toString(); });
  await until(() => {
    if (child.exitCode !== null) throw new Error('Packaged application exited: ' + child.exitCode + '\n' + stderr);
    return /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.test(stderr);
  }, 'packaged debugging endpoint');
  const port = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(stderr)[1];
  let target;
  await until(async () => {
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    target = targets.find(item => item.type === 'page' && item.url.startsWith('file:'));
    return !!target;
  }, 'packaged main window');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  socket.addEventListener('message', event => {
    const result = JSON.parse(event.data), item = pending.get(result.id);
    if (!item) return;
    pending.delete(result.id); clearTimeout(item.timer);
    result.error ? item.reject(new Error(result.error.message)) : item.resolve(result.result);
  });
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  await until(() => evaluate("!!document.querySelector('.app-shell') && !!window.electronAPI"), 'packaged UI');
  assert.ok(fs.existsSync(path.join(profile, 'ticklike.db')), 'The application must use the isolated profile');
  assert.equal(await evaluate('window.electronAPI.app.getVersion()'), expectedVersion);
  await send('Page.bringToFront');
  await until(()=>evaluate('document.hasFocus()'),'packaged window focus');
}
async function quit() {
  // The invocation may be interrupted by normal shutdown after app.quit().
  socket.send(JSON.stringify({ id: ++nextId, method: 'Runtime.evaluate', params: { expression: 'window.electronAPI.app.quit()' } }));
  await until(() => child.exitCode !== null, 'normal packaged application exit', 12000);
  socket.close(); socket = null; child = null;
}
(async () => {
  assert.ok(fs.statSync(zip).size > 1000000, 'ZIP must be complete');
  const unzip = spawnSync('py', ['-3', '-c', [
    'import zipfile,sys,json,pathlib',
    'with zipfile.ZipFile(sys.argv[1]) as z:',
    ' assert z.testzip() is None, "ZIP CRC failure"',
    ' names=z.namelist()',
    ' assert all(not pathlib.PurePosixPath(n).is_absolute() and ".." not in pathlib.PurePosixPath(n).parts for n in names)',
    ' z.extractall(sys.argv[2])',
    ' print(json.dumps({"entries":len(names),"crcPassed":True}))',
  ].join('\n'), zip, extracted], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
  assert.equal(unzip.status, 0, unzip.stderr);
  const archive = JSON.parse(unzip.stdout);
  for (const file of ['DoList.exe', 'resources/app.asar', 'chrome_100_percent.pak', 'icudtl.dat', '使用说明.md', '更新说明.md', 'LICENSE.txt']) assert.ok(fs.existsSync(path.join(extracted, file)), file);
  assert.equal(fs.readFileSync(path.join(extracted, '使用说明.md'), 'utf8'), fs.readFileSync(path.join(root, require('../package.json').build.extraFiles.find(item => item.to === '使用说明.md').from), 'utf8'));
  assert.equal(fs.readFileSync(path.join(extracted, '更新说明.md'), 'utf8'), fs.readFileSync(path.join(root, require('../package.json').build.extraFiles.find(item => item.to === '更新说明.md').from), 'utf8'));
  const packed = path.join(extracted, 'resources/app.asar');
  const metadata = JSON.parse(asar.extractFile(packed, 'package.json').toString());
  assert.equal(metadata.version, expectedVersion);
  for (const file of ['dist/main/index.js', 'dist/main/backup-worker.js', 'dist/main/task-export-worker.js', 'dist/preload/index.js', 'dist/renderer/index.html']) assert.ok(asar.extractFile(packed, file.split('/').join(path.sep)).equals(fs.readFileSync(path.join(root, file))), 'Current build: ' + file);
  const files = asar.listPackage(packed);
  assert.ok(files.some(file => file.replaceAll('\\', '/').endsWith('/node_modules/sql.js/dist/sql-wasm.wasm')));
  assert.ok(!files.some(file => /(?:^|[\\/])(?:\.audit|tests)(?:[\\/]|$)|ticklike\.db$/.test(file)), 'No test database or test code in ZIP');
  assert.ok(!files.some(file => /(?:reminder-test|crash-probe|benchmark)\.cjs$/.test(file)), 'No generated test harness in ZIP');
  console.log('ZIP CRC, runtime, documentation, version and build contents verified.');
  await launch();
  const seeded=await evaluate("Promise.all(['ZIP-end-23:59','ZIP-end-18:50'].map(title=>window.electronAPI.tasks.create({title,listId:'inbox'})))");
  await quit();
  const SQL=await require('sql.js')(),dbFile=path.join(profile,'ticklike.db');
  const db=new SQL.Database(fs.readFileSync(dbFile));
  const day=new Date();day.setDate(day.getDate()-1);const yesterday=day.toLocaleDateString('sv-SE');
  const at=(hour,minute=0)=>new Date(yesterday+'T'+String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0')+':00').toISOString();
  for(const [index,item] of seeded.entries())db.run('UPDATE tasks SET planned_date=?,created_at=?,status=?,completed_at=?,work_started_at=?,work_ended_at=? WHERE id=?',[yesterday,at(0),'done',index?at(21,7):new Date(new Date(yesterday+'T00:00:00').getTime()+86400000+32*60000).toISOString(),index?at(17,21):at(21),index?at(18,50):at(23,59),item.id]);
  fs.writeFileSync(dbFile,Buffer.from(db.export()));db.close();
  await launch();
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='昨日小结').click()");
  await until(()=>evaluate("document.querySelector('.daily-review-page .review-task-groups')?.textContent.includes('ZIP-end-23:59')"),'screenshot tasks in yesterday review');
  const rows=await evaluate("Array.from(document.querySelectorAll('.is-timeline .review-task-row')).map(r=>({title:r.querySelector('strong').textContent,time:r.querySelectorAll('time')[1].textContent.slice(1).trim()}))");
  assert.equal(rows.find(r=>r.title==='ZIP-end-23:59').time,'23:59');
  assert.equal(rows.find(r=>r.title==='ZIP-end-18:50').time,'18:50');
  await evaluate(`(async()=>{
    const task=await window.electronAPI.tasks.create({title:'ZIP-backfill-today',listId:'inbox',plannedDate:${JSON.stringify(yesterday)},workStartedAt:${JSON.stringify(at(10,1))},workEndedAt:${JSON.stringify(at(12,21))}});
    await window.electronAPI.tasks.update(task.id,{status:'done'});
  })()`);
  await until(()=>evaluate("Array.from(document.querySelectorAll('.daily-review-page .is-timeline .review-task-row')).some(row=>row.textContent.includes('ZIP-backfill-today')&&row.querySelectorAll('time')[1]?.textContent.slice(1).trim()==='12:21')"),'new task created today included in yesterday review without refresh');
  assert.ok(await evaluate("document.querySelectorAll('.daily-review-page .day-metric')[0].querySelector('strong').textContent==='3'"));
  assert.equal(await evaluate("document.querySelector('.daily-review-page .review-archive .archive-details').open"),true);
  await until(()=>evaluate("Array.from(document.querySelectorAll('.daily-review-page .activity-bar.task')).some(bar=>bar.title.includes('ZIP-backfill-today')&&bar.title.includes('10:01–12:21'))"),'backfilled task activity chart');
  const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(audit,'zip-task-end-yesterday.png'),Buffer.from(shot.data,'base64'));
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='今日看板').click()");
  await until(()=>evaluate("!!document.querySelector('.today-board-view .board-columns')"),'today board');
  assert.equal(await evaluate("document.querySelector('.today-board-view').textContent.includes('ZIP-end-')"),false);
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='今天').click()");
  await until(()=>evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='今天时间线')"),'today tabs');
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='今天时间线').click()");
  await until(()=>evaluate("!!document.querySelector('.paged-collection')"),'today timeline');
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.timeline-entry')).some(r=>r.textContent.includes('ZIP-end-'))"),false);
  console.log('Actual ZIP screenshot regression passed: yesterday 23:59 and 18:50, neither in today timeline.');
  for(let index=0;index<5;index++){
    await pointerClick('[aria-label="新建项目或项目组"]');
    await until(()=>evaluate("!!document.querySelector('[role=menu][data-state=open]')"),'project menu opened');
    assert.notEqual(await evaluate('getComputedStyle(document.body).pointerEvents'),'none');
    // One real click must both dismiss the menu and open task creation.
    await pointerClick('.workspace-add');
    await until(()=>evaluate("!!document.querySelector('.quick-dialog [aria-label=新任务标题]')"),'task form after menu');
    await evaluate(`(()=>{const input=document.querySelector('[aria-label=新任务标题]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'ZIP-create-'+${index});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await pointerClick('.quick-dialog button[type=submit]');
    await until(()=>evaluate("!document.querySelector('.quick-dialog')&&getComputedStyle(document.body).pointerEvents!=='none'"),'task saved and pointer lock released');
    const tasks=await evaluate(`window.electronAPI.tasks.search('ZIP-create-'+${index})`);
    assert.equal(tasks.filter(t=>t.title==='ZIP-create-'+index).length,1);
  }
  console.log('Actual ZIP real-pointer creation passed after menu transitions (5 tasks, no duplicates or pointer locks).');

  const created = await evaluate(`(async()=>{
    const tag=await window.electronAPI.tags.create('ZIP 多标签验证','#245CA8');
    const task=await window.electronAPI.tasks.create({title:'ZIP 解压运行验证',listId:'inbox',estimatedMinutes:120,tags:[tag.id]});
    await window.electronAPI.tasks.update(task.id,{status:'done'});
    const persisted=await window.electronAPI.tasks.get(task.id);
    const repeat=await window.electronAPI.tasks.create({title:'ZIP 每日重复验证',listId:'inbox',plannedDate:${JSON.stringify(yesterday)},repeatDaily:true,estimatedMinutes:20});
    const flow=await window.electronAPI.tasks.create({title:'ZIP 流程节点验证',listId:'inbox',subtasks:[{title:'检查命名',isDone:false,sortOrder:0}]});
    await window.electronAPI.tasks.create({title:'ZIP 流程后续验证',listId:'inbox',predecessorIds:[flow.id]});
    await window.electronAPI.features.flowRename(flow.id,'ZIP 流程命名验证');
    const today=new Date().toLocaleDateString('sv-SE');
    const clock=new Date(today+'T09:50:00').toISOString();
    const timed=await window.electronAPI.tasks.create({title:'ZIP 起止区间验证',listId:'inbox',plannedDate:today,estimatedMinutes:30});
    await window.electronAPI.tasks.update(timed.id,{status:'done',restoreCompletedAt:clock});
    const stats=await window.electronAPI.features.statistics({basis:'plan',mode:'day',date:today,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone});
    const activity=stats.daily.activities.find(a=>a.taskId===timed.id);
    const preview=await window.electronAPI.features.exportPreview({ids:[task.id],includeAttachments:false});
    return {id:task.id,tags:persisted.tags.length,status:persisted.status,completedAt:persisted.completedAt,workerTasks:preview.tasks,repeatId:repeat.id,repeatRuleId:repeat.repeatRuleId,flowId:flow.id,timedId:timed.id,rangeStart:activity.start,rangeEnd:activity.end};
  })()`);
  assert.equal(new Date(created.rangeStart).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}),'09:50');
  assert.equal(new Date(created.rangeEnd).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}),'10:20');
  assert.equal(created.tags, 1); assert.equal(created.status, 'done'); assert.ok(created.completedAt); assert.equal(created.workerTasks, 1);
  const screenshot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(audit, `portable-${releaseLabel}-running.png`), Buffer.from(screenshot.data, 'base64'));
  await quit();
  await launch();
  const restored = await evaluate(`window.electronAPI.tasks.get(${JSON.stringify(created.id)})`);
  assert.equal(restored.title, 'ZIP 解压运行验证'); assert.equal(restored.tags.length, 1); assert.equal(restored.completedAt, created.completedAt);
  const recurring=await evaluate("window.electronAPI.tasks.search('ZIP 每日重复验证')");
  const today=new Date().toLocaleDateString('sv-SE');
  assert.ok(recurring.some(t=>t.id===created.repeatId&&t.repeatDaily));
  assert.equal(recurring.filter(t=>t.id!==created.repeatId&&t.plannedDate===today&&t.repeatRuleId===created.repeatRuleId&&t.status==='todo').length,1);
  await until(()=>evaluate("!!document.querySelector('[aria-label=任务总览]')"),'packaged navigation ready');
  await evaluate("document.querySelector('[aria-label=任务总览]').click()");
  await until(()=>evaluate("!!document.querySelector('.overview-filters')"),'packaged combined filters');
  assert.deepEqual(await evaluate("[...document.querySelector('[aria-label=已完成任务每页数量]').options].map(o=>o.value)"), ['20','30','50']);
  assert.equal(await evaluate("document.querySelector('[aria-label=已完成任务每页数量]').value"), '20');
  const savedFlow=await evaluate(`window.electronAPI.tasks.get(${JSON.stringify(created.flowId)})`);
  assert.equal(savedFlow.flowName,'ZIP 流程命名验证');
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='流程总览').click()");
  await until(()=>evaluate("[...document.querySelectorAll('.flow-chain-title')].some(e=>e.textContent==='ZIP 流程命名验证')"),'packaged saved flow name');
  assert.ok(await evaluate("!!document.querySelector('[aria-label=流程开始日期]')&&!document.querySelector('[aria-label=流程时间范围]')"));
  assert.deepEqual(await evaluate("[...document.querySelector('[aria-label=流程总览每页数量]').options].map(o=>o.value)"), ['6','10']);
  assert.equal(await evaluate("document.querySelector('[aria-label=流程总览每页数量]').value"), '6');
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='定位当前任务')"), false);
  await evaluate("[...document.querySelectorAll('.flow-chain')].find(s=>s.querySelector('.flow-chain-title').textContent==='ZIP 流程命名验证').querySelector('.flow-canvas-tools button:nth-last-child(2)').click()");
  await until(()=>evaluate("!!document.querySelector('.flow-export-code')"),'packaged flowchart export');
  assert.ok(await evaluate("document.querySelector('.flow-export-code').value.startsWith('flowchart LR')"));
  assert.ok(await evaluate("document.querySelector('.flow-export-code').value.includes(' --> ')"));
  await evaluate("document.querySelector('.flow-export-dialog button.absolute').click()");
  await until(()=>evaluate("!document.querySelector('.flow-export-dialog')"),'packaged export closed');
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='今日看板').click()");
  await until(()=>evaluate("!!document.querySelector('.today-board-review')"),'packaged review');
  assert.equal(await evaluate("document.querySelector('.today-board-review').open"),false);
  await evaluate("document.querySelector('.today-board-review summary').click()");
  await until(()=>evaluate("[...document.querySelectorAll('.activity-label')].some(e=>e.textContent.includes('09:50–10:20')&&e.textContent.includes('ZIP 起止区间验证'))"),'packaged short activity label');
  assert.equal(await evaluate("document.querySelectorAll('.activity-axis [data-minute]').length"),145);
  const finalShot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(audit,`portable-${releaseLabel}-updated-running.png`),Buffer.from(finalShot.data,'base64'));
  await quit();
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
  fs.writeFileSync(zip + '.sha256', sha256 + '  ' + path.basename(zip) + '\n');
  const report = {
    release: expectedVersion, version: metadata.version, platform: 'win32', arch: 'x64', verifiedAt: new Date().toISOString(),
    artifact: path.relative(root, zip).replaceAll('\\', '/'), bytes: fs.statSync(zip).size, sha256,
    archive, checks: { bundledRuntime: true, bundledDocsMatch: true, currentBuildMatches: true, noTestData: true, extractedExeStarted: true, taskEndScreenshotRegression: true, realPointerTaskCreationAfterMenu: true, versionMatches: true, taskAndTagSaved: true, packagedExportWorker: true, cleanExit: true, restartPersistence: true, dailyRepeatRestartGeneration: true, packagedCombinedFilters: true, flowNameRestartPersistence: true, tenMinuteTicksAndShortLabels: true, completedStartPlusEstimateRange: true, todayReviewCollapsed: true, completedPaginationOptions: true, flowPaginationOptions: true, flowchartExport: true, removedLocateTask: true },
    screenshot: `.audit/portable-${releaseLabel}-running.png`, isolatedData: path.relative(root, profile).replaceAll('\\', '/'),
  };
  fs.writeFileSync(path.join(root, `docs/release-${expectedVersion}-verification.json`), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(audit, `portable-${releaseLabel}-results.json`), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => {
  console.error(error);
  if (child && child.exitCode === null) child.kill();
  if (socket) socket.close();
  for (const item of pending.values()) clearTimeout(item.timer);
  process.exitCode = 1;
});


// Measures the production application, with isolated profiles and instrumentation identical for both builds.
const {app,globalShortcut}=require('electron');
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const root=path.resolve(process.env.DOLIST_PERF_ROOT||process.cwd());
const data=process.env.DOLIST_PERF_DATA;
app.setPath('userData',data);app.requestSingleInstanceLock=()=>true;globalShortcut.register=()=>false;
const duration=Number(process.env.DOLIST_PERF_SECONDS||65)*1000;
let counting=false,counts;
const reset=()=>counts={databaseWriteBytes:0,journalWriteBytes:0,databaseWrites:0,journalWrites:0,fsyncCalls:0,reminderQueries:0,focusUpdates:0};reset();
const handles=new Map();
const open=fs.openSync,close=fs.closeSync,write=fs.writeFileSync,sync=fs.fsyncSync;
fs.openSync=function(file,...args){const fd=open.call(this,file,...args);handles.set(fd,String(file));return fd;};
fs.closeSync=function(fd){handles.delete(fd);return close.call(this,fd);};
const kind=file=>{const name=typeof file==='number'?handles.get(file):String(file);if(!name||!name.startsWith(data))return null;return name.endsWith('ticklike.db.journal')?'journal':name.endsWith('ticklike.db.tmp')?'database':null;};
fs.writeFileSync=function(file,bytes,...args){const k=kind(file);const result=write.call(this,file,bytes,...args);if(counting&&k){counts[k+'Writes']++;counts[k+'WriteBytes']+=typeof bytes==='string'?Buffer.byteLength(bytes):bytes.byteLength;}return result;};
fs.fsyncSync=function(fd){const result=sync.call(this,fd);if(counting&&kind(fd))counts.fsyncCalls++;return result;};
const load=Module._load;
Module._load=function(name,...args){const result=load.call(this,name,...args);if(name!=='sql.js')return result;return async function(...params){const sql=await result(...params);if(!sql.Database.prototype.__perf){const prepare=sql.Database.prototype.prepare,run=sql.Database.prototype.run;sql.Database.prototype.prepare=function(query,...values){if(counting&&/\bFROM reminders\b/i.test(query))counts.reminderQueries++;return prepare.call(this,query,...values);};sql.Database.prototype.run=function(query,...values){if(counting&&/^UPDATE focus_intervals SET checkpoint_at/i.test(query))counts.focusUpdates++;return run.call(this,query,...values);};sql.Database.prototype.__perf=true;}return sql;};};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const watchdog=setTimeout(()=>{console.error('runtime benchmark timeout');app.exit(1);},duration*2+60000);
async function until(check){for(let i=0;i<300;i++){if(await check())return;await delay(30);}throw Error('UI wait timed out');}
const metrics=()=>{const entries=app.getAppMetrics();return {cpuSeconds:entries.reduce((n,p)=>n+(p.cpu.cumulativeCPUUsage||0),0),privateMiB:entries.reduce((n,p)=>n+(p.memory.privateBytes||0),0)/1024,workingSetMiB:entries.reduce((n,p)=>n+p.memory.workingSetSize,0)/1024,processes:entries.map(p=>({pid:p.pid,type:p.type}))};};
app.on('browser-window-created',(_event,win)=>{
 win.show=()=>{};win.webContents.setBackgroundThrottling(false);
 win.webContents.once('did-finish-load',async()=>{
 try {
  const evaluate=code=>win.webContents.executeJavaScript(code,true);
  await until(()=>evaluate("!!document.querySelector('[data-task-id]')"));
  await evaluate(`(()=>{window.__perf={getItem:0,setItem:0,seconds:0};const get=Storage.prototype.getItem,set=Storage.prototype.setItem,interval=window.setInterval;Storage.prototype.getItem=function(key){if(key==='dolist-pomodoro-storage')window.__perf.getItem++;return get.call(this,key);};Storage.prototype.setItem=function(key,value){if(key==='dolist-pomodoro-storage')window.__perf.setItem++;return set.call(this,key,value);};window.setInterval=function(handler,ms,...args){return interval.call(this,ms===1000?()=>{window.__perf.seconds++;handler(...args);}:handler,ms,...args);};})()`);
  const results=[];
  async function measure(scenario){
   await evaluate('window.__perf={getItem:0,setItem:0,seconds:0}');reset();
   const start=metrics(),samples=[start],began=performance.now();counting=true;
   const sampler=setInterval(()=>samples.push(metrics()),5000);
   await delay(duration);
   clearInterval(sampler);const end=metrics();counting=false;samples.push(end);
   const renderer=await evaluate('window.__perf');const elapsedMs=performance.now()-began;
   const result={scenario,elapsedMs,cpuMs:(end.cpuSeconds-start.cpuSeconds)*1000,cpuOneCorePercent:(end.cpuSeconds-start.cpuSeconds)/(elapsedMs/1000)*100,privateMiB:samples.reduce((n,s)=>n+s.privateMiB,0)/samples.length,workingSetMiB:samples.reduce((n,s)=>n+s.workingSetMiB,0)/samples.length,privatePeakMiB:Math.max(...samples.map(s=>s.privateMiB)),counts:{...counts},renderer,processes:end.processes};results.push(result);console.log('PHASE_RESULT '+JSON.stringify(result));
  }
  await delay(2500);await measure('idle');
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('专注时刻')).click()");
  await until(()=>evaluate("!!document.querySelector('.pomodoro-panel')"));
  await evaluate("[...document.querySelectorAll('.pomodoro-panel button')].find(b=>b.textContent.trim()==='开始').click()");
  await until(()=>evaluate("!![...document.querySelectorAll('.pomodoro-panel button')].find(b=>b.textContent.trim()==='暂停')"));
  await evaluate("document.querySelector('[aria-label=收起番茄钟]').click()");
  await delay(2500);await measure('collapsedFocus');
  fs.writeFileSync(process.env.DOLIST_PERF_OUTPUT,JSON.stringify({root,durationSeconds:duration/1000,results,node:process.versions.node,electron:process.versions.electron},null,2));
  clearTimeout(watchdog);app.quit();
 }catch(error){console.error(error);clearTimeout(watchdog);app.exit(1);}
 });
});
require(path.join(root,'dist/main/index.js'));

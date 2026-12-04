import { allowDesktopWindow } from '../src/main/ipc/validated-ipc';
import { registerAgent } from '../src/main/windows/agent';
import { initPomodoro } from '../src/main/services/pomodoro';
﻿import { app, BrowserWindow, ipcMain, powerMonitor } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { initDatabase, closeDatabase, dbGet } from '../src/main/db/client';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';
import { reminderRepo } from '../src/main/db/repositories/reminders.repo';
import { registerTaskHandlers } from '../src/main/ipc/tasks';
import { registerListHandlers } from '../src/main/ipc/lists';
import { registerProjectGroupHandlers } from '../src/main/ipc/project-groups';
import { registerTagHandlers } from '../src/main/ipc/tags';
import { registerFeatureHandlers } from '../src/main/ipc/features';
import { registerReminderHandlers } from '../src/main/ipc/reminders';
import { registerPersistenceHandlers } from '../src/main/ipc/persistence';
import { registerReminderPopup } from '../src/main/reminders/popup';
import { startScheduler, stopScheduler, schedulePomodoro } from '../src/main/scheduler';
import { getReminderSoundSettings, setReminderSoundMode, setReminderSoundVolume, setLegacyReminderSound } from '../src/main/reminders/sound';
const root=process.cwd();
app.setPath('userData',fs.mkdtempSync(path.join(root,'.audit/reminder-data-')));
app.commandLine.appendSwitch('disable-gpu');
const watchdog=setTimeout(()=>app.exit(1),45000);
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check:()=>Promise<any>) {
 for(let i=0;i<150;i++){if(await check())return;await delay(40);}
 throw new Error('等待界面超时');
}
app.whenReady().then(async()=>{
 let main:BrowserWindow|undefined;
 const originalNow=Date.now;
 try {
  await initDatabase(app.getPath('userData'));
  assert.equal(getReminderSoundSettings().mode,'default');
  assert.equal(getReminderSoundSettings().volume,0.8);
  for(const mode of ['default','beep','doorbell'] as const) {
   setReminderSoundMode(mode);setReminderSoundVolume(0.35);
   setLegacyReminderSound(false);setLegacyReminderSound(true);
   assert.equal(getReminderSoundSettings().mode,mode);
   assert.equal(getReminderSoundSettings().volume,0.35);
  }
  for(const volume of [-1,1.1,NaN,Infinity])assert.throws(()=>setReminderSoundVolume(volume));
  registerPersistenceHandlers();registerTaskHandlers();registerListHandlers();registerProjectGroupHandlers();registerTagHandlers();registerFeatureHandlers();registerReminderHandlers();
  ipcMain.handle('app:getVersion',()=> 'test');ipcMain.handle('app:getTheme',()=> 'light');
  ipcMain.handle('app:setTheme',()=>{});
  const task=taskRepo.create({title:'共用提醒测试任务',listId:'inbox'});
  const project=listRepo.create({name:'版本109项目看板',groupId:'default-group'});
  for(const status of ['todo','done','canceled'] as const) {
   const item=taskRepo.create({title:'看板测试-'+status,listId:project.id});
   if(status!=='todo')taskRepo.update(item.id,{status});
  }
  main=new BrowserWindow({show:false,width:1100,height:850,webPreferences:{preload:path.join(root,'dist/preload/index.js'),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,offscreen:true}});
    allowDesktopWindow(main); initPomodoro(); registerAgent(main);
  registerReminderPopup(main);setReminderSoundMode('off');
  await main.loadFile(path.join(root,'dist/renderer/index.html'));
  const evaluate=(code:string)=>main!.webContents.executeJavaScript(code,true);
  await until(()=>evaluate("!![...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='设置')"));
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='设置').click()");
  await until(()=>evaluate("!!document.querySelector('.settings-dialog')"));
  await evaluate("[...document.querySelectorAll('.settings-nav button')].find(b=>b.textContent.trim()==='提醒与声音').click()");
  await until(()=>evaluate("document.querySelectorAll('.sound-option').length===5"));
  for(const label of ['叮叮叮','嘀嘀嘀','叮咚']) {
   await evaluate(`[...document.querySelectorAll('.sound-option')].find(b=>b.querySelector('strong').textContent===${JSON.stringify(label)}).click()`);
   await until(()=>evaluate(`[...document.querySelectorAll('.sound-option')].some(b=>b.querySelector('strong').textContent===${JSON.stringify(label)}&&b.getAttribute('aria-pressed')==='true'&&!b.disabled)`));
  }
  await evaluate(`(()=>{const el=document.querySelector('#reminder-volume');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'42');el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await until(()=>evaluate("document.querySelector('.sound-volume output').textContent==='42%'"));
  await evaluate("document.querySelector('#reminder-volume').dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowRight',bubbles:true}))");
  await until(async()=>getReminderSoundSettings().volume===0.42);
  await delay(150);
  fs.writeFileSync(path.join(root,'.audit/sound-settings-1.0.9.png'),(await main.webContents.capturePage()).toPNG());
  await evaluate("document.querySelector('.settings-dialog button.absolute').click()");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='版本109项目看板').click()");
  await until(()=>evaluate("!![...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='看板')"));
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='看板').click()");
  await until(()=>evaluate("document.querySelectorAll('[data-board-column]').length===3"));
  assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-board-column]')].map(el=>el.dataset.boardColumn)"),['doing','todo','canceled']);
  assert.equal(await evaluate("!!document.querySelector('[data-board-column=done]')"),false);
  assert.equal(await evaluate("document.querySelector('.board-columns').textContent.includes('看板测试-done')"),false);
  fs.writeFileSync(path.join(root,'.audit/project-board-1.0.9.png'),(await main.webContents.capturePage()).toPNG());
  setReminderSoundMode('off');
  await until(()=>evaluate("!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('专注时刻'))"));
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('专注时刻')).click()");
  await until(()=>evaluate("!!document.querySelector('[aria-label=\"专注时长（分钟）\"]')"));
  await evaluate(`(()=>{const input=document.querySelector('[aria-label="专注时长（分钟）"]');input.value='120';input.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));})()`);
  await until(()=>evaluate("document.querySelector('.pomodoro-panel').innerText.includes('120:00')"));
  await evaluate(`(()=>{const input=document.querySelector('[aria-label="短休息时长（分钟）"]');input.value='150';input.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));})()`);
  await evaluate(`(()=>{const input=document.querySelector('[aria-label="长休息时长（分钟）"]');input.value='151';input.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));})()`);
  await until(()=>evaluate("!!document.querySelector('.pomodoro-panel [role=alert]')"));
  await delay(250);
  fs.writeFileSync(path.join(root,'.audit/pomodoro-custom.png'),(await main.webContents.capturePage()).toPNG());
  await evaluate("[...document.querySelectorAll('.pomodoro-panel button')].find(b=>b.textContent.trim()==='开始').click()");
  await until(()=>evaluate("!![...document.querySelectorAll('.pomodoro-panel button')].find(b=>b.textContent.trim()==='暂停')"));
  assert.equal(await evaluate("document.querySelector('[aria-label=\"专注时长（分钟）\"]').matches(':disabled')"),true);
  await evaluate("document.querySelector('.pomodoro-panel [title=重置]').click()");
  await evaluate("document.querySelector('[aria-label=收起番茄钟]').click()");
  // Advance the main scheduler clock instead of waiting two hours.
  const now=originalNow();
  const reminder=reminderRepo.create({taskId:task.id,remindAt:new Date(now-120000).toISOString()});
  const canceled={id:'pomodoro:canceled',dueAt:now+1000,phase:'work' as const,taskId:null,durationMinutes:120};
  schedulePomodoro(canceled);schedulePomodoro(null,canceled.id);
  schedulePomodoro({...canceled,id:'pomodoro:due'});
  Date.now=()=>Math.ceil((now+120000)/60000)*60000;
  startScheduler();
  const popup=()=>BrowserWindow.getAllWindows().find(w=>w!==main&&!w.isDestroyed());
  await until(async()=>!!popup()&&await popup()!.webContents.executeJavaScript("document.body.innerText.includes('共用提醒测试任务')"));
  assert.equal(dbGet('SELECT is_sent FROM reminders WHERE id=?',[reminder.id]).is_sent,1);
  assert.equal(await popup()!.webContents.executeJavaScript("getComputedStyle(document.querySelector('#reminder')).animationDuration"),'0.2s');
  await delay(2200);
  assert.equal(await popup()!.webContents.executeJavaScript("document.querySelector('#reminder').classList.contains('is-alerting')"),false);
  await popup()!.webContents.executeJavaScript('void window.reminderAPI.acknowledge()');
  await until(async()=>!!popup()&&await popup()!.webContents.executeJavaScript("document.body.innerText.includes('番茄钟提醒')"));
  const info=await popup()!.webContents.executeJavaScript('window.reminderAPI.current()');
  assert.equal(info.mode,'off');assert.equal(info.estimatedMinutes,120);
  assert.equal(info.volume,0.42);
  fs.writeFileSync(path.join(root,'.audit/pomodoro-reminder.png'),(await popup()!.webContents.capturePage()).toPNG());
  const shownAt=originalNow();
  await delay(10200);
  assert.equal(popup(),undefined);
  assert.ok(originalNow()-shownAt>=10000);
  powerMonitor.emit('resume');await delay(200);
  assert.equal(popup(),undefined);
  assert.ok(dbGet('SELECT acknowledged_at FROM reminders WHERE id=?',[reminder.id]).acknowledged_at);
  console.log('PASS: 120/150分钟、自定义输入校验、运行时禁改、重置取消、收起、共用提醒弹窗/静音、同槽队列及唤醒无重复');
  Date.now=originalNow;stopScheduler();main.destroy();closeDatabase();clearTimeout(watchdog);app.exit(0);
 } catch(error) {
  console.error(error);Date.now=originalNow;stopScheduler();main?.destroy();closeDatabase();clearTimeout(watchdog);app.exit(1);
 }
});


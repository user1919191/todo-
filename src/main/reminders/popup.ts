import { BrowserWindow, Notification, screen, ipcMain } from 'electron';
import path from 'node:path';
import { dbGet, dbRun } from '../db/client';
import { reminderRepo } from '../db/repositories';
import { getReminderSoundData, getReminderSoundSettings } from './sound';
import type { ScheduledReminder } from '../../../types/scheduled-reminder';
let active: BrowserWindow | null = null;
let current: ScheduledReminder | null = null;
let timeout: NodeJS.Timeout | null = null;
let retry: NodeJS.Timeout | null = null;
let parentWindow: BrowserWindow | null = null;
const pending = new Map<string, ScheduledReminder>();
export function reminderBounds(bounds: Electron.Rectangle, work: Electron.Rectangle) {
 const width=Math.min(340,Math.max(120,work.width-16)),height=Math.min(132,Math.max(80,work.height-16));
 return {width,height,x:Math.max(work.x,work.x+work.width-width-8),y:Math.max(work.y,work.y+work.height-height-8)};
}
function requireWindow(senderId: number) {
 if (!active || active.webContents.id !== senderId || !current) throw new Error('提醒窗口已失效');
 return current;
}
function taskInfo(job: ScheduledReminder) {
 return dbGet(`SELECT r.id,t.title,t.estimated_minutes FROM reminders r JOIN tasks t ON t.id=r.task_id
 WHERE r.id=? AND r.is_sent=0 AND r.remind_at<=? AND t.status='todo' AND t.is_archived=0 AND t.deleted_at IS NULL`, [job.id,new Date().toISOString()]);
}
function close(reason: 'manual' | 'timeout' | 'acknowledged') {
 const job = current; if (!job) return;
 if (timeout) clearTimeout(timeout); timeout=null;
 current=null; const window=active; active=null;
 try {
  if (job.kind === 'task') {
   if (reason==='acknowledged') dbRun('UPDATE reminders SET acknowledged_at=?,dismissed_at=NULL WHERE id=?',[new Date().toISOString(),job.id]);
   else dbRun('UPDATE reminders SET dismissed_at=?,dismiss_reason=? WHERE id=?',[new Date().toISOString(),reason,job.id]);
  }
 } finally {
  if (window && !window.isDestroyed()) window.destroy();
  queueMicrotask(checkPopupReminders);
 }
}
export function registerReminderPopup(main: BrowserWindow) {
 parentWindow=main;
 ipcMain.handle('reminder:current', e => {
  const job=requireWindow(e.sender.id), settings=getReminderSoundSettings();
  return {title:job.title,kind:job.kind,estimatedMinutes:job.estimatedMinutes??null,sound:settings.mode!=='off',mode:settings.mode,volume:settings.volume,audio:getReminderSoundData()};
 });
 ipcMain.handle('reminder:acknowledge',e=>{requireWindow(e.sender.id);close('acknowledged');});
 ipcMain.handle('reminder:dismiss',e=>{requireWindow(e.sender.id);close('manual');});
 ipcMain.handle('reminder:openTask',e=>{
  const job=requireWindow(e.sender.id);
  if(parentWindow&&!parentWindow.isDestroyed()) {
   parentWindow.show(); parentWindow.focus();
   if(job.taskId) parentWindow.webContents.send('app:openTask',job.taskId);
  }
  close('acknowledged');
 });
}
export function enqueueReminders(jobs: ScheduledReminder[]) {
 for (const job of jobs) if (current?.id !== job.id) pending.set(job.id,job);
 checkPopupReminders();
}
export function checkPopupReminders() {
 if(current||retry||!parentWindow||parentWindow.isDestroyed())return;
 const job=pending.values().next().value as ScheduledReminder | undefined;
 if(!job)return;
 pending.delete(job.id);
 if(job.kind==='task') {
  const row=taskInfo(job);
  if(!row){queueMicrotask(checkPopupReminders);return;}
  job.title=row.title; job.estimatedMinutes=row.estimated_minutes;
 }
 try {
  const display=screen.getPrimaryDisplay(),geometry=reminderBounds(display.bounds,display.workArea);
  const win=new BrowserWindow({...geometry,show:false,frame:false,resizable:false,skipTaskbar:true,alwaysOnTop:true,focusable:true,
   webPreferences:{preload:path.join(__dirname,'../preload/reminder.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  active=win; current=job;
  const failed=()=>{
   if(current?.id!==job.id)return;
   current=null;active=null;
   win.destroy();pending.set(job.id,job);
   retry=setTimeout(()=>{retry=null;checkPopupReminders();},60000);
  };
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',event=>event.preventDefault());
  win.webContents.on('did-fail-load',failed);
  win.once('ready-to-show',()=>{
   if(current?.id!==job.id)return;
   if(job.kind==='task'&&!taskInfo(job)) {current=null;active=null;win.destroy();queueMicrotask(checkPopupReminders);return;}
   try {
    if(job.kind==='task') dbRun("UPDATE reminders SET is_sent=1,delivery_status='delivered',displayed_at=?,attempt_count=attempt_count+1 WHERE id=?",[new Date().toISOString(),job.id]);
    win.showInactive();
    timeout=setTimeout(()=>close('timeout'),10000);
   } catch { failed(); }
  });
  win.on('closed',()=>{if(current?.id===job.id)close('manual');});
  const loaded=process.env.ELECTRON_RENDERER_URL ? win.loadURL(process.env.ELECTRON_RENDERER_URL+'/reminder.html') : win.loadFile(path.join(__dirname,'../renderer/reminder.html'));
  void loaded.catch(failed);
 } catch(error) {
  current=null;const window=active;active=null;if(window&&!window.isDestroyed())window.destroy();
  try {
   new Notification({title:job.kind==='task'?'DoList 任务提醒':'DoList 番茄钟',body:job.title??'到点提醒',silent:getReminderSoundSettings().mode==='off'}).show();
   if(job.kind==='task')reminderRepo.markSent(job.id);
   queueMicrotask(checkPopupReminders);
  } catch {
   pending.set(job.id,job);
   retry=setTimeout(()=>{retry=null;checkPopupReminders();},60000);
   console.error('提醒发送失败',error);
  }
 }
}
export function stopPopupReminders() {
 if(timeout)clearTimeout(timeout);if(retry)clearTimeout(retry);
 timeout=null;retry=null;current=null;pending.clear();
 if(active&&!active.isDestroyed())active.destroy();active=null;
}

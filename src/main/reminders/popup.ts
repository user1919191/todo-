import { BrowserWindow,Notification,screen,ipcMain } from 'electron';
import path from 'node:path';
import { dbGet,dbRun } from '../db/client';
import { reminderRepo } from '../db/repositories';
import { getReminderSoundData, getReminderSoundSettings } from './sound';
let active:BrowserWindow|null=null;
let activeId:string|null=null;
let timeout:NodeJS.Timeout|null=null;
let parentWindow:BrowserWindow|null=null;
export function reminderBounds(bounds:Electron.Rectangle,work:Electron.Rectangle) {
 const width=Math.min(340,Math.max(120,work.width-16)),height=Math.min(132,Math.max(80,work.height-16));
 return {width,height,x:Math.max(work.x,work.x+work.width-width-8),y:Math.max(work.y,work.y+work.height-height-8)};
}
function requireWindow(senderId:number) {if(!active||active.webContents.id!==senderId||!activeId)throw new Error('提醒窗口已失效');return activeId;}
function close(reason:'manual'|'timeout'|'acknowledged') {
 const id=activeId; if(!id)return;
 if(timeout)clearTimeout(timeout);timeout=null;
 activeId=null;const window=active;active=null;
 if(reason==='acknowledged')dbRun("UPDATE reminders SET acknowledged_at=?,dismissed_at=NULL WHERE id=?",[new Date().toISOString(),id]);
 else dbRun('UPDATE reminders SET dismissed_at=?,dismiss_reason=? WHERE id=?',[new Date().toISOString(),reason,id]);
 if(window&&!window.isDestroyed())window.destroy();
 setTimeout(checkPopupReminders,0);
}
export function registerReminderPopup(main:BrowserWindow) {
 parentWindow=main;
 ipcMain.handle('reminder:current',e=>{const id=requireWindow(e.sender.id);const row=dbGet('SELECT r.*,t.title,t.estimated_minutes FROM reminders r JOIN tasks t ON t.id=r.task_id WHERE r.id=?',[id]);const settings=getReminderSoundSettings();return {title:row?.title??'任务提醒',estimatedMinutes:row?.estimated_minutes??null,sound:settings.mode!=='off',mode:settings.mode,audio:getReminderSoundData()};});
 ipcMain.handle('reminder:acknowledge',e=>{requireWindow(e.sender.id);close('acknowledged');});
 ipcMain.handle('reminder:dismiss',e=>{requireWindow(e.sender.id);close('manual');});
 ipcMain.handle('reminder:openTask',e=>{const id=requireWindow(e.sender.id),row=dbGet('SELECT task_id FROM reminders WHERE id=?',[id]);if(row&&parentWindow&&!parentWindow.isDestroyed()){parentWindow.show();parentWindow.focus();parentWindow.webContents.send('app:openTask',row.task_id);}close('acknowledged');});
}
export function checkPopupReminders() {
 if(activeId||!parentWindow||parentWindow.isDestroyed())return;
 const reminder=reminderRepo.findPending()[0];if(!reminder)return;
 try {
  const display=screen.getPrimaryDisplay(),geometry=reminderBounds(display.bounds,display.workArea);
  const win=new BrowserWindow({...geometry,show:false,frame:false,resizable:false,skipTaskbar:true,alwaysOnTop:true,focusable:true,
   webPreferences:{preload:path.join(__dirname,'../preload/reminder.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  active=win;activeId=reminder.id;
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',event=>event.preventDefault());
  win.webContents.on('did-fail-load',()=>{ if(activeId===reminder.id){activeId=null;active=null;win.destroy();setTimeout(checkPopupReminders,30000);} });
  win.once('ready-to-show',()=>{
   if(activeId!==reminder.id)return;
   const valid=reminderRepo.findPending().some(r=>r.id===reminder.id);
   if(!valid){active=null;activeId=null;win.destroy();setTimeout(checkPopupReminders,0);return;}
   win.showInactive();
   dbRun("UPDATE reminders SET is_sent=1,delivery_status='delivered',displayed_at=?,attempt_count=attempt_count+1 WHERE id=?",[new Date().toISOString(),reminder.id]);
   timeout=setTimeout(()=>close('timeout'),10000);
  });
  win.on('closed',()=>{if(activeId===reminder.id)close('manual');});
  if(process.env.ELECTRON_RENDERER_URL)void win.loadURL(process.env.ELECTRON_RENDERER_URL+'/reminder.html');
  else void win.loadFile(path.join(__dirname,'../renderer/reminder.html'));
 } catch(error) {
  if(active&&!active.isDestroyed())active.destroy();active=null;activeId=null;
  try {const notification=new Notification({title:'DoList 提醒',body:reminder.taskTitle??'任务提醒',silent:false});notification.show();reminderRepo.markSent(reminder.id);}
  catch {dbRun("UPDATE reminders SET delivery_status='failed',last_error=?,attempt_count=attempt_count+1 WHERE id=?",[String(error),reminder.id]);}
 }
}
export function stopPopupReminders(){if(timeout)clearTimeout(timeout);timeout=null;activeId=null;if(active&&!active.isDestroyed())active.destroy();active=null;}

import { randomUUID } from 'node:crypto';
import { dbAll, dbGet, dbRun, dbTransaction } from '../db/client';
import type { FocusCommand } from '../../../types/features';
let timer:NodeJS.Timeout|null=null;
export function recoverFocus() {
 if(dbGet("SELECT id FROM focus_intervals WHERE ended_at IS NULL LIMIT 1") || dbGet("SELECT id FROM focus_sessions WHERE status IN ('running','paused') LIMIT 1")) dbTransaction(()=>{dbRun('UPDATE focus_intervals SET ended_at=checkpoint_at WHERE ended_at IS NULL');dbRun("UPDATE focus_sessions SET status='interrupted',ended_at=? WHERE status IN ('running','paused')",[new Date().toISOString()]);});
 if(timer)clearInterval(timer);
 timer=setInterval(()=>{try{
  if(dbGet('SELECT id FROM focus_intervals WHERE ended_at IS NULL LIMIT 1'))
   dbRun('UPDATE focus_intervals SET checkpoint_at=? WHERE ended_at IS NULL',[new Date().toISOString()]);
 }catch{/* A failed checkpoint must not invent work time. */}},60000);
}
export function focusCommand(command:FocusCommand, now=new Date().toISOString()) {
 const existing=dbGet('SELECT * FROM focus_sessions WHERE id=?',[command.sessionId]);
 if(command.action==='start'&&existing) return;
 if(command.action!=='start'&&!existing) throw new Error('专注记录不存在');
 if(existing&&['finished','interrupted'].includes(existing.status))return;
 dbTransaction(()=>{
  if(command.action==='start') {
   if(dbGet("SELECT id FROM focus_sessions WHERE status='running'"))throw new Error('已有专注会话正在进行');
   if(command.taskId&&!dbGet('SELECT id FROM tasks WHERE id=? AND deleted_at IS NULL',[command.taskId]))throw new Error('关联任务不存在');
   if(command.taskId){
    if(!dbGet("SELECT id FROM tasks WHERE id=? AND status='todo'",[command.taskId]))throw new Error('只能对未完成任务开始专注');
    dbRun("UPDATE tasks SET estimated_minutes=NULL,time_source='pomodoro',focus_seconds=0,updated_at=? WHERE id=?",[now,command.taskId]);
   }
   dbRun("INSERT INTO focus_sessions(id,task_id,started_at,target_seconds,status) VALUES (?,?,?,?,'running')",[command.sessionId,command.taskId??null,now,command.targetSeconds??1500]);
  }
  if(command.action==='pause'||command.action==='finish') {
   dbRun('UPDATE focus_intervals SET ended_at=?,checkpoint_at=? WHERE session_id=? AND ended_at IS NULL',[now,now,command.sessionId]);
   dbRun('UPDATE focus_sessions SET status=?,ended_at=? WHERE id=?',[command.action==='finish'?'finished':'paused',command.action==='finish'?now:null,command.sessionId]);
  } else if(!existing||existing.status==='paused'||existing.status==='suspended') {
   dbRun("UPDATE focus_sessions SET status='running' WHERE id=?",[command.sessionId]);
   dbRun('INSERT INTO focus_intervals(id,session_id,started_at,checkpoint_at) VALUES (?,?,?,?)',[randomUUID(),command.sessionId,now,now]);
  }
 });
}
export function suspendFocus() {
 if(!dbGet("SELECT id FROM focus_sessions WHERE status='running' LIMIT 1"))return;
 const now=new Date().toISOString();
 dbTransaction(()=>{dbRun('UPDATE focus_intervals SET ended_at=?,checkpoint_at=? WHERE ended_at IS NULL',[now,now]);dbRun("UPDATE focus_sessions SET status='suspended' WHERE status='running'");});
}
export function resumeFocus() {
 for(const row of dbAll("SELECT id FROM focus_sessions WHERE status='suspended'")) focusCommand({action:'resume',sessionId:row.id});
}
export function stopFocus() { if(timer)clearInterval(timer);timer=null; suspendFocus(); }

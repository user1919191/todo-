import { dbAll,dbGet,dbRun } from '../client';
import { buildPlaceholders } from '../utils/task-logic';
export function settleTaskFocus(ids:string[]){
  if(!ids.length)return;
  const tasks=dbAll(`SELECT id,completed_at FROM tasks WHERE id IN (${buildPlaceholders(ids.length)}) AND time_source='pomodoro' AND status='done'`,ids);
  for(const task of tasks){
    const id=task.id;
    const completed=Date.parse(task.completed_at),now=new Date(completed).toISOString();
    const timer=JSON.parse(dbGet("SELECT value FROM app_metadata WHERE key='pomodoroState'")?.value??'null');
    const focusEnd=timer?.status==='running'&&timer.phase==='work'&&timer.currentTaskId===id?Math.min(completed,timer.deadline):completed;
    const intervalEnd=new Date(focusEnd).toISOString();
    const sessions=dbAll('SELECT id FROM focus_sessions WHERE task_id=?',[id]);
    for(const session of sessions){
      dbRun('UPDATE focus_intervals SET ended_at=MAX(started_at,?),checkpoint_at=MAX(started_at,?) WHERE session_id=? AND ended_at IS NULL',[intervalEnd,intervalEnd,session.id]);
      dbRun("UPDATE focus_sessions SET status='finished',ended_at=COALESCE(ended_at,?) WHERE id=? AND status IN ('running','paused','suspended')",[now,session.id]);
    }
    const intervals=dbAll('SELECT i.started_at,i.ended_at,i.checkpoint_at FROM focus_intervals i JOIN focus_sessions s ON s.id=i.session_id WHERE s.task_id=?',[id]);
    const seconds=intervals.reduce((sum,i)=>sum+Math.max(0,Math.min(completed,Date.parse(i.ended_at??i.checkpoint_at))-Date.parse(i.started_at))/1000,0);
    dbRun('UPDATE tasks SET focus_seconds=?,estimated_minutes=? WHERE id=?',[seconds,seconds>0?Math.min(525600,Math.ceil(seconds/60)):null,id]);
  }
}

import { randomUUID } from 'node:crypto';
import { dbAll, dbGet, dbRun, dbTransaction } from '../client';

function localDay(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
function nextDay(day: string) {
  const date = new Date(day+'T12:00:00'); date.setDate(date.getDate()+1); return localDay(date);
}
/** Called inside the task write transaction. Turning off applies to the whole series. */
export function setDailyRepeat(id: string, enabled: boolean, now = new Date()) {
  const task = dbGet('SELECT * FROM tasks WHERE id=?', [id]);
  if (task.repeat_rule_id) {
    dbRun('UPDATE repeat_rules SET next_run_at=?,updated_at=? WHERE id=?', [enabled ? nextDay(task.planned_date && task.planned_date > localDay(now) ? task.planned_date : localDay(now)) : null, now.toISOString(),task.repeat_rule_id]);
    return;
  }
  if (!enabled) return;
  const rule = randomUUID(), day = task.planned_date ?? localDay(now);
  dbRun("INSERT INTO repeat_rules(id,freq,start_date,next_run_at) VALUES (?,'daily',?,?)",[rule,day,nextDay(day)]);
  dbRun('UPDATE tasks SET repeat_rule_id=?,occurrence_date=?,planned_date=? WHERE id=?',[rule,day,day,id]);
}

/** Only today's occurrence is recovered after offline days; unique index also guards retries. */
export function materializeDailyTasks(now = new Date()): string[] {
  const day = localDay(now), created: string[] = [];
  const rules = dbAll("SELECT * FROM repeat_rules WHERE freq='daily' AND next_run_at IS NOT NULL AND next_run_at<=?", [day]);
  if (!rules.length) return created;
  dbTransaction(() => {
    for (const rule of rules) {
      const task = dbGet('SELECT t.*,l.is_archived AS list_archived FROM tasks t JOIN lists l ON l.id=t.list_id WHERE repeat_rule_id=? ORDER BY occurrence_date DESC,created_at DESC,id DESC LIMIT 1',[rule.id]);
      if (!task || task.deleted_at || task.is_archived || task.list_archived) {
        dbRun('UPDATE repeat_rules SET next_run_at=NULL WHERE id=?',[rule.id]); continue;
      }
      if (!dbGet('SELECT id FROM tasks WHERE repeat_rule_id=? AND occurrence_date=?',[rule.id,day])) {
        const id = randomUUID(), stamp = now.toISOString();
        const origin = new Date((task.planned_date ?? task.occurrence_date)+'T12:00:00');
        const target = new Date(day+'T12:00:00');
        const offset = Math.round((Date.UTC(target.getFullYear(),target.getMonth(),target.getDate())-Date.UTC(origin.getFullYear(),origin.getMonth(),origin.getDate()))/86400000);
        const shift = (value: string | null) => { if (!value) return null; const date=new Date(value);date.setDate(date.getDate()+offset);return date.toISOString(); };
        dbRun(`INSERT INTO tasks(id,list_id,title,notes,priority,start_date,due_date,planned_date,sort_order,created_at,updated_at,estimated_minutes,workflow_stage,board_order,work_started_at,work_ended_at,repeat_rule_id,occurrence_date)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'todo',?,?,?,?,?)`,
          [id,task.list_id,task.title,task.notes,task.priority,shift(task.start_date),shift(task.due_date),day,task.sort_order+1,stamp,stamp,task.estimated_minutes,task.board_order+1,shift(task.work_started_at),shift(task.work_ended_at),rule.id,day]);
        dbRun('INSERT INTO task_tags(task_id,tag_id) SELECT ?,tag_id FROM task_tags WHERE task_id=?',[id,task.id]);
        for (const sub of dbAll('SELECT * FROM subtasks WHERE task_id=?',[task.id])) dbRun('INSERT INTO subtasks(id,task_id,title,is_done,sort_order,created_at,updated_at) VALUES (?,?,?,0,?,?,?)',[randomUUID(),id,sub.title,sub.sort_order,stamp,stamp]);
        for (const reminder of dbAll('SELECT * FROM reminders WHERE task_id=?',[task.id])) dbRun("INSERT INTO reminders(id,task_id,remind_at,method,is_sent,created_at,updated_at) VALUES (?,?,?,'local',0,?,?)",[randomUUID(),id,shift(reminder.remind_at),stamp,stamp]);
        created.push(id);
      }
      dbRun('UPDATE repeat_rules SET next_run_at=?,updated_at=? WHERE id=?',[nextDay(day),now.toISOString(),rule.id]);
    }
  });
  return created;
}

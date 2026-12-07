import { dbAll, dbGet, dbRun } from './client';
export interface HistorySnapshot {
 id: string; title: string; status: string; workflowStage: string; createdAt: string; completedAt: string | null;
 dueDate: string | null; plannedDate: string | null; listId: string; listName: string; groupId: string | null;
 priority: number; deletedAt: string | null; isArchived: boolean; tags: { id: string; name: string }[];
 estimatedMinutes?: number | null; groupName?: string;
 timeSource?:'estimate'|'pomodoro';focusSeconds?:number;
 workStartedAt?:string|null;workEndedAt?:string|null;independentFocus?:boolean;
}
let candidates = new Map<string, string | null>();
let enabled = false;
export function enableHistory() { enabled = true; }
export function beginHistory() { candidates = new Map(); }
export function snapshotTask(id: string): HistorySnapshot | null {
 const row = dbGet('SELECT t.*, l.name AS list_name, l.project_group_id, l.is_archived AS list_archived FROM tasks t JOIN lists l ON t.list_id = l.id WHERE t.id = ?', [id]);
 if (!row) return null;
 return { id, title: row.title, status: row.status, workflowStage: row.workflow_stage ?? 'todo', createdAt: row.created_at,
 workStartedAt:row.work_started_at??null,workEndedAt:row.work_ended_at??null,independentFocus:true,
 completedAt: row.completed_at, dueDate: row.due_date, plannedDate: row.planned_date, listId: row.list_id,
 listName: row.list_id === 'inbox' ? '无项目' : row.list_name, groupId: row.project_group_id,
 estimatedMinutes: row.estimated_minutes ?? null, groupName: row.project_group_id ? dbGet('SELECT name FROM project_groups WHERE id=?', [row.project_group_id])?.name ?? '未分组' : '未分组',
 timeSource:row.time_source??'estimate',focusSeconds:row.focus_seconds??0,
 priority: row.priority, deletedAt: row.deleted_at, isArchived: !!(row.is_archived || row.list_archived),
 tags: dbAll('SELECT g.id, g.name FROM tags g JOIN task_tags tt ON tt.tag_id = g.id WHERE tt.task_id = ? ORDER BY g.id', [id]) };
}
export function trackHistory(sql: string, params: any[]) {
 if (!enabled) return;
 const match = /^\s*(?:INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM)\s+(\w+)/i.exec(sql);
 if (!match) return;
 const table = match[1].toLowerCase();
 let ids: string[] = [];
 if (table === 'tasks') {
  if (/^\s*INSERT/i.test(sql)) {
   const columns = /tasks\s*\(([^)]+)\)/i.exec(sql)?.[1].split(',').map(s => s.trim());
   const id = columns ? params[columns.indexOf('id')] : undefined;
   if (id) { if (!candidates.has(id)) candidates.set(id, null); return; }
  }
  const where = /\bWHERE\b([\s\S]*)/i.exec(sql)?.[1];
  const count = (where?.match(/\?/g) ?? []).length;
  ids = dbAll('SELECT id FROM tasks' + (where ? ' WHERE ' + where : ''), count ? params.slice(-count) : []).map(r => r.id);
 } else if (table === 'task_tags') {
  const columns = /task_tags\s*\(([^)]+)\)/i.exec(sql)?.[1].split(',').map(s => s.trim());
  const taskId = /^\s*INSERT/i.test(sql) ? (columns ? params[columns.indexOf('task_id')] : undefined)
   : /\bWHERE\s+task_id\s*=\s*\?/i.test(sql) ? params[0] : undefined;
  ids = taskId ? [taskId] : dbAll('SELECT id FROM tasks').map(r => r.id);
 } else if (table === 'tags' || table === 'lists' || table === 'project_groups') {
  if (/^\s*INSERT/i.test(sql)) return;
  const scopedId = /\bWHERE\s+id\s*=\s*\?/i.test(sql) ? params[params.length - 1] : undefined;
  if (!scopedId) ids = dbAll('SELECT id FROM tasks').map(r => r.id);
  else if (table === 'tags') ids = dbAll('SELECT task_id AS id FROM task_tags WHERE tag_id = ?', [scopedId]).map(r => r.id);
  else if (table === 'lists') ids = dbAll('SELECT id FROM tasks WHERE list_id = ?', [scopedId]).map(r => r.id);
  else ids = dbAll('SELECT t.id FROM tasks t JOIN lists l ON l.id = t.list_id WHERE l.project_group_id = ?', [scopedId]).map(r => r.id);
 }
 for (const id of ids) if (!candidates.has(id)) candidates.set(id, JSON.stringify(snapshotTask(id)));
}
export function finishHistory() {
 if (!enabled) return;
 const now = new Date().toISOString();
 for (const [id, before] of candidates) {
  const snapshot = snapshotTask(id); if (!snapshot) continue;
  const json = JSON.stringify(snapshot); if (json === before) continue;
  const previous = before ? JSON.parse(before) as HistorySnapshot : null;
  let completion: string | null = null;
  if (snapshot.status === 'done') {
   if (previous?.status === 'done' && previous.completedAt === snapshot.completedAt) completion = dbGet('SELECT completion_snapshot_json FROM task_events WHERE task_id = ? ORDER BY seq DESC LIMIT 1', [id])?.completion_snapshot_json ?? json;
   else completion = json;
  }
  const kind = !previous ? 'created' : snapshot.status !== previous.status ? snapshot.status : 'updated';
  dbRun('INSERT INTO task_events(task_id,occurred_at,kind,snapshot_json,completion_snapshot_json) VALUES (?,?,?,?,?)', [id,now,kind,json,completion]);
 }
 candidates.clear();
}
export function initializeHistory() {
 const now = new Date().toISOString();
 if (!dbGet("SELECT value FROM app_metadata WHERE key = 'historyAvailableFrom'")) {
  dbRun("INSERT INTO app_metadata(key,value) VALUES ('historyAvailableFrom',?)", [now]);
  dbRun("INSERT INTO app_metadata(key,value) VALUES ('focusAvailableFrom',?)", [now]);
 }
 for (const {id} of dbAll('SELECT id FROM tasks WHERE id NOT IN (SELECT task_id FROM task_events)')) {
  const snapshot = snapshotTask(id)!;
  dbRun('INSERT INTO task_events(task_id,occurred_at,kind,snapshot_json,completion_snapshot_json) VALUES (?,?,?,?,?)', [id,now,'baseline',JSON.stringify(snapshot),snapshot.status === 'done' ? JSON.stringify(snapshot) : null]);
 }
}

import { dbAll, dbGet, dbRun } from './client';
export interface HistorySnapshot {
 id: string; title: string; status: string; workflowStage: string; createdAt: string; completedAt: string | null;
 dueDate: string | null; plannedDate: string | null; listId: string; listName: string; groupId: string | null;
 priority: number; deletedAt: string | null; isArchived: boolean; tags: { id: string; name: string }[];
 estimatedMinutes?: number | null; groupName?: string;
 timeSource?:'estimate'|'pomodoro';focusSeconds?:number;
 workStartedAt?:string|null;workEndedAt?:string|null;independentFocus?:boolean;startDate?:string|null;
}
let candidates = new Map<string, string | null>();
let enabled = false;
export function enableHistory() { enabled = true; }
export function beginHistory() { candidates = new Map(); }
interface ParsedStatement {
 table: string; isInsert: boolean; columns: string[] | null; where: string | null; whereParams: number;
 singleId: boolean; inIds: boolean; whereTaskId: boolean; whereId: boolean;
}
// 批量写入会重复执行同一条 SQL，解析结果按语句缓存，避免逐条重复跑正则。
const parsedStatements = new Map<string, ParsedStatement | null>();
function parseStatement(sql: string): ParsedStatement | null {
 const cached = parsedStatements.get(sql);
 if (cached !== undefined) return cached;
 const match = /^\s*(?:INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM)\s+(\w+)/i.exec(sql);
 let parsed: ParsedStatement | null = null;
 if (match) {
  const table = match[1].toLowerCase();
  const isInsert = /^\s*INSERT/i.test(sql);
  const columns = isInsert ? new RegExp(table + '\\s*\\(([^)]+)\\)', 'i').exec(sql)?.[1].split(',').map(s => s.trim()) ?? null : null;
  const where = isInsert ? null : /\bWHERE\b([\s\S]*)/i.exec(sql)?.[1] ?? null;
  parsed = {
   table, isInsert, columns, where,
   whereParams: where ? (where.match(/\?/g) ?? []).length : 0,
   singleId: !!where && /^\s*id\s*=\s*\?\s*;?\s*$/i.test(where),
   inIds: !!where && /^\s*id\s+IN\s*\(\s*\?(?:\s*,\s*\?)*\s*\)\s*;?\s*$/i.test(where),
   whereTaskId: !!where && /^\s*task_id\s*=\s*\?/i.test(where),
   whereId: !!where && /^\s*id\s*=\s*\?/i.test(where),
  };
 }
 if (parsedStatements.size > 500) parsedStatements.clear();
 parsedStatements.set(sql, parsed);
 return parsed;
}
export function snapshotTask(id: string): HistorySnapshot | null {
 const row = dbGet('SELECT t.*, l.name AS list_name, l.project_group_id, l.is_archived AS list_archived FROM tasks t JOIN lists l ON t.list_id = l.id WHERE t.id = ?', [id]);
 if (!row) return null;
 return { id, title: row.title, status: row.status, workflowStage: row.workflow_stage ?? 'todo', createdAt: row.created_at,
 workStartedAt:row.work_started_at??null,workEndedAt:row.work_ended_at??null,independentFocus:true,startDate:row.start_date??null,
 completedAt: row.completed_at, dueDate: row.due_date, plannedDate: row.planned_date, listId: row.list_id,
 listName: row.list_id === 'inbox' ? '无项目' : row.list_name, groupId: row.project_group_id,
 estimatedMinutes: row.estimated_minutes ?? null, groupName: row.project_group_id ? dbGet('SELECT name FROM project_groups WHERE id=?', [row.project_group_id])?.name ?? '未分组' : '未分组',
 timeSource:row.time_source??'estimate',focusSeconds:row.focus_seconds??0,
 priority: row.priority, deletedAt: row.deleted_at, isArchived: !!(row.is_archived || row.list_archived),
 tags: dbAll('SELECT g.id, g.name FROM tags g JOIN task_tags tt ON tt.tag_id = g.id WHERE tt.task_id = ? ORDER BY g.id', [id]) };
}
export function trackHistory(sql: string, params: any[]) {
 if (!enabled) return;
 const parsed = parseStatement(sql);
 if (!parsed) return;
 const { table, isInsert, columns, where, whereParams } = parsed;
 let ids: string[] = [];
 if (table === 'tasks') {
  if (isInsert) {
   const id = columns ? params[columns.indexOf('id')] : undefined;
   if (id) { if (!candidates.has(id)) candidates.set(id, null); return; }
  }
  // 主键条件可直接从参数取 id，省掉每条语句一次的回查。
  if (parsed.singleId) ids = [params[params.length - 1]];
  else if (parsed.inIds) ids = whereParams ? params.slice(-whereParams) : [];
  else ids = dbAll('SELECT id FROM tasks' + (where ? ' WHERE ' + where : ''), whereParams ? params.slice(-whereParams) : []).map(r => r.id);
 } else if (table === 'task_tags') {
  const taskId = isInsert ? (columns ? params[columns.indexOf('task_id')] : undefined)
   : parsed.whereTaskId ? params[0] : undefined;
  ids = taskId ? [taskId] : dbAll('SELECT id FROM tasks').map(r => r.id);
 } else if (table === 'tags' || table === 'lists' || table === 'project_groups') {
  if (isInsert) return;
  const scopedId = parsed.whereId ? params[params.length - 1] : undefined;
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

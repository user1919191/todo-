import { createHash } from 'node:crypto';
import { dbAll, dbGet, dbRun } from '../client';
import type { UpdateTaskDto } from '../../../../types/models';
export function validatePlanning(data: { estimatedMinutes?: number | null; workflowStage?: string; boardOrder?: number }) {
 if (data.estimatedMinutes != null && (!Number.isSafeInteger(data.estimatedMinutes) || data.estimatedMinutes < 1 || data.estimatedMinutes > 525600)) throw new Error('预计耗时需为 1–525600 的整数分钟');
 if (data.workflowStage !== undefined && !['todo','doing','review'].includes(data.workflowStage)) throw new Error('执行阶段无效');
 if (data.boardOrder !== undefined && (!Number.isSafeInteger(data.boardOrder) || data.boardOrder < 0)) throw new Error('看板排序无效');
}
export function dependencyRevision(ids: string[]) {
 return createHash('sha256').update(JSON.stringify([...ids].sort())).digest('hex');
}
export function getPredecessorIds(taskId: string): string[] {
 return dbAll('SELECT predecessor_id FROM task_dependencies WHERE task_id=? ORDER BY predecessor_id', [taskId]).map(row => row.predecessor_id);
}
export function validatePredecessors(taskId: string, ids: string[]) {
 if (!Array.isArray(ids) || ids.length > 500 || ids.some(id => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length) throw new Error('前置任务列表无效或重复');
 const existing = new Set(getPredecessorIds(taskId));
 for (const id of ids) {
  if (id === taskId) throw new Error('前置关系不能形成循环');
  // Existing unavailable links remain visible and removable, but cannot be newly added.
  if (!existing.has(id) && !dbGet("SELECT t.id FROM tasks t JOIN lists l ON l.id=t.list_id WHERE t.id=? AND t.deleted_at IS NULL AND t.is_archived=0 AND l.is_archived=0 AND t.status!='canceled'", [id])) throw new Error('前置任务不存在、已取消或已归档');
 }
 const incoming = new Map<string,string[]>();
 for (const row of dbAll('SELECT task_id,predecessor_id FROM task_dependencies')) {
  if (row.task_id === taskId) continue;
  const values = incoming.get(row.task_id) ?? []; values.push(row.predecessor_id); incoming.set(row.task_id, values);
 }
 incoming.set(taskId, ids);
 const done = new Set<string>(), active = new Set<string>();
 const stack:{id:string;exit:boolean}[]=[{id:taskId,exit:false}];
 while(stack.length){
  const step=stack.pop()!;
  if(step.exit){active.delete(step.id);done.add(step.id);continue;}
  if(active.has(step.id))throw new Error('前置关系不能形成循环');
  if(done.has(step.id))continue;
  active.add(step.id);stack.push({id:step.id,exit:true});
  for(const parent of incoming.get(step.id)??[])stack.push({id:parent,exit:false});
 }
}
export function setPredecessors(taskId: string, ids: string[]) {
 validatePredecessors(taskId, ids);
 const inherited=ids.map(id=>dbGet('SELECT flow_name FROM tasks WHERE id=?',[id])?.flow_name).find(Boolean);
 if(inherited)dbRun('UPDATE tasks SET flow_name=? WHERE id=? AND flow_name IS NULL',[inherited,taskId]);
 dbRun('DELETE FROM task_dependencies WHERE task_id=?', [taskId]);
 for (const id of ids) dbRun('INSERT INTO task_dependencies(task_id,predecessor_id,created_at) VALUES (?,?,?)', [taskId,id,new Date().toISOString()]);
}
// Compatibility for older internal callers and archived exports.
export function validatePredecessor(taskId:string, id:string|null) { validatePredecessors(taskId,id?[id]:[]); }
export function setPredecessor(taskId:string, id:string|null) { setPredecessors(taskId,id?[id]:[]); }
export function dependencyRisk(ids: string[], data: UpdateTaskDto) {
 const warnings: string[] = [], versions: string[] = [];
 if (data.status === 'done' || data.workflowStage === 'doing' || data.workflowStage === 'review') {
  for (const id of [...ids].sort()) {
   const parents = data.predecessorIds ?? (data.predecessorId !== undefined ? (data.predecessorId ? [data.predecessorId] : []) : getPredecessorIds(id));
   versions.push(id + ':' + dependencyRevision(parents));
   for (const parent of [...parents].sort()) {
    const row = dbGet('SELECT t.*,l.is_archived AS list_archived FROM tasks t JOIN lists l ON l.id=t.list_id WHERE t.id=?', [parent]);
    versions.push(JSON.stringify([id,parent,row?.updated_at,row?.status,row?.deleted_at,row?.is_archived,row?.list_archived]));
    if (row && row.status === 'done' && !row.deleted_at && !row.is_archived && !row.list_archived) continue;
    warnings.push('前置任务“' + (row?.title ?? parent) + '”尚未完成或已不可用');
   }
  }
 }
 const token = createHash('sha256').update(JSON.stringify([ids.slice().sort(),data.status,data.workflowStage,versions])).digest('hex');
 return { warnings, token };
}
export function assertDependencyConfirmation(ids: string[], data: UpdateTaskDto) {
 const risk = dependencyRisk(ids,data);
 if (risk.warnings.length && risk.token !== data.dependencyConfirmation) throw new Error('前置未完成，请确认后再推进任务');
}

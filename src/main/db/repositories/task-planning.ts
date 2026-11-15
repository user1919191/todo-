import { createHash } from 'node:crypto';
import { dbAll, dbGet, dbRun } from '../client';
import type { UpdateTaskDto } from '../../../../types/models';
export function validatePlanning(data: { estimatedMinutes?: number | null; workflowStage?: string; boardOrder?: number }) {
 if (data.estimatedMinutes != null && (!Number.isSafeInteger(data.estimatedMinutes) || data.estimatedMinutes < 1 || data.estimatedMinutes > 525600)) throw new Error('预计耗时需为 1–525600 的整数分钟');
 if (data.workflowStage !== undefined && !['todo','doing','review'].includes(data.workflowStage)) throw new Error('执行阶段无效');
 if (data.boardOrder !== undefined && (!Number.isSafeInteger(data.boardOrder) || data.boardOrder < 0)) throw new Error('看板排序无效');
}
export function validatePredecessor(taskId: string, predecessorId: string | null) {
 if (!predecessorId) return;
 const parent = dbGet("SELECT id FROM tasks WHERE id = ? AND deleted_at IS NULL AND is_archived = 0 AND status != 'canceled'", [predecessorId]);
 if (!parent) throw new Error('前置任务不存在、已取消或已归档');
 const visited = new Set<string>(); let cursor: string | undefined = predecessorId;
 while (cursor) {
  if (cursor === taskId) throw new Error('前置关系不能形成循环');
  if (visited.has(cursor)) throw new Error('现有任务链存在循环');
  visited.add(cursor); cursor = dbGet('SELECT predecessor_id FROM task_dependencies WHERE task_id = ?', [cursor])?.predecessor_id;
 }
}
export function setPredecessor(taskId: string, predecessorId: string | null) {
 validatePredecessor(taskId, predecessorId);
 if (predecessorId) dbRun('INSERT OR REPLACE INTO task_dependencies(task_id,predecessor_id,created_at) VALUES (?,?,?)', [taskId,predecessorId,new Date().toISOString()]);
 else dbRun('DELETE FROM task_dependencies WHERE task_id = ?', [taskId]);
}
export function dependencyRisk(ids: string[], data: UpdateTaskDto) {
 const warnings: string[] = [], versions: string[] = [];
 if (data.status === 'done' || data.workflowStage === 'doing' || data.workflowStage === 'review') {
  for (const id of [...ids].sort()) {
   const row = dbGet('SELECT p.* FROM task_dependencies d JOIN tasks p ON p.id = d.predecessor_id WHERE d.task_id = ?', [id]);
   if (!row || (row.status === 'done' && !row.deleted_at && !row.is_archived)) continue;
   warnings.push('前置任务“' + row.title + '”尚未完成或已不可用'); versions.push(id + ':' + row.id + ':' + row.updated_at + ':' + row.status + ':' + row.deleted_at);
  }
 }
 const token = createHash('sha256').update(JSON.stringify([ids.slice().sort(),data.status,data.workflowStage,versions])).digest('hex');
 return { warnings, token };
}
export function assertDependencyConfirmation(ids: string[], data: UpdateTaskDto) {
 const risk = dependencyRisk(ids,data);
 if (risk.warnings.length && risk.token !== data.dependencyConfirmation) throw new Error('前置未完成，请确认后再推进任务');
}

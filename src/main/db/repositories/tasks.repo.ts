import { setDailyRepeat } from './task-repeat';
import { validatePlanning, setPredecessors, validatePredecessors, assertDependencyConfirmation, dependencyRevision, getPredecessorIds } from './task-planning';
import { settleTaskFocus } from './task-focus';
import { normalizeTimestamp } from '../../../../types/validation';
import { taskBulkRepo } from './task-bulk.repo';
import { taskAttachmentRepo, importAttachment, removeAttachmentFile, cleanupImportedSourcePath } from './task-attachments.repo';
import { hydrateTasks, mapRowToTask } from './task-hydration';
import { getNextSortOrder, validatePlannedDate, validateTaskIds } from './task-query-utils';
import { dbRun, dbGet, dbAll, dbRunMany, dbTransaction } from '../client';
import { randomUUID as uuidv4 } from 'node:crypto';
import type {
  Task,
  CreateTaskDto,
  UpdateTaskDto,
} from '../../../../types/models';
import type { TaskFilter } from '../../../../types/ipc';
import {
  buildDueDateClause,
  resolveTaskSortOrder,
} from '../utils/task-logic';

export const taskRepo = {
  findAll(filter?: TaskFilter): Task[] {
    let sql = `
      SELECT * FROM tasks
      WHERE is_archived = 0 AND deleted_at IS NULL
    `;
    const params: any[] = [];

    if (filter?.listId) {
      sql += ' AND list_id = ?';
      params.push(filter.listId);
    }

    if (filter?.status && filter.status !== 'all') {
      sql += ' AND status = ?';
      params.push(filter.status);
    }

    if (filter?.priority !== undefined) {
      sql += ' AND priority = ?';
      params.push(filter.priority);
    }

    const dueDateClause = buildDueDateClause(filter?.dueDate);
    sql += dueDateClause.sql;
    params.push(...dueDateClause.params);

    sql += ' ORDER BY sort_order ASC, created_at DESC';

    const rows = dbAll(sql, params);
    return hydrateTasks(rows.map(mapRowToTask));
  },

  findById(id: string): Task | null {
    const row = dbGet('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!row) return null;

    return hydrateTasks([mapRowToTask(row)])[0] ?? null;
  },

  create(data: CreateTaskDto): Task {
    data = { ...data, workStartedAt:normalizeTimestamp(data.workStartedAt),workEndedAt:normalizeTimestamp(data.workEndedAt),dueDate: normalizeTimestamp(data.dueDate, true) ?? undefined, startDate: normalizeTimestamp(data.startDate) ?? undefined };
    validateTaskFields(data);
    const id = uuidv4();
    const now = new Date().toISOString();
    const sortOrder = getNextSortOrder(data.listId);

    const importedFiles: string[] = [];
    try { dbTransaction(() => {
    dbRun(
      `INSERT INTO tasks (id, list_id, title, notes, priority, start_date, due_date, planned_date, sort_order, created_at, updated_at, estimated_minutes, workflow_stage, board_order,work_started_at,work_ended_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, data.listId, data.title, data.notes || null, data.priority || 0, data.startDate || null, data.dueDate || null, data.plannedDate || null, sortOrder, now, now, data.estimatedMinutes ?? null, data.workflowStage ?? 'todo', sortOrder,data.workStartedAt??null,data.workEndedAt??null]
    );

    if (data.repeatDaily !== undefined) setDailyRepeat(id, data.repeatDaily);
    setPredecessors(id, data.predecessorIds ?? (data.predecessorId ? [data.predecessorId] : []));
    for (const [index, subtask] of (data.subtasks ?? []).entries()) dbRun('INSERT INTO subtasks(id,task_id,title,is_done,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', [uuidv4(),id,subtask.title.trim(),Number(subtask.isDone),index,now,now]);
    if (data.tags && data.tags.length > 0) {
      for (const tagId of data.tags) {
        dbRun('INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)', [id, tagId]);
      }
    }

    if (data.attachments && data.attachments.length > 0) {
      for (const attachment of data.attachments) {
        importedFiles.push(importAttachment(id, attachment, false).filePath);
      }
    }
    }); } catch (error) {
      importedFiles.forEach(removeAttachmentFile);
      throw error;
    }
    data.attachments?.forEach(attachment => cleanupImportedSourcePath(attachment.sourcePath));

    return this.findById(id)!;
  },

  update(id: string, data: UpdateTaskDto): Task {
    if (data.restoreCompletedAt !== undefined && (data.status !== 'done' || !Number.isFinite(Date.parse(data.restoreCompletedAt)))) {
      throw new Error('恢复完成时间需要有效时间与已完成状态');
    }
    data = { ...data, workStartedAt:normalizeTimestamp(data.workStartedAt),workEndedAt:normalizeTimestamp(data.workEndedAt),dueDate: normalizeTimestamp(data.dueDate, true), startDate: normalizeTimestamp(data.startDate) };
    validateTaskFields(data);
    const existingTask = dbGet('SELECT list_id, status, completed_at,time_source,work_started_at,work_ended_at FROM tasks WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!existingTask) {
      throw new Error(`Task not found: ${id}`);
    }
    validateWorkInterval(data.workStartedAt===undefined?existingTask.work_started_at:data.workStartedAt,data.workEndedAt===undefined?existingTask.work_ended_at:data.workEndedAt);

    assertDependencyConfirmation([id], data);
    const predecessors = data.predecessorIds ?? (data.predecessorId !== undefined ? (data.predecessorId ? [data.predecessorId] : []) : undefined);
    if (predecessors !== undefined) validatePredecessors(id, predecessors);
    if (data.expectedDependencyRevision !== undefined && data.expectedDependencyRevision !== dependencyRevision(getPredecessorIds(id))) throw new Error('前置关系已修改，请刷新后重试');
    const now = new Date().toISOString();
    const updates: string[] = ['updated_at = ?'];
    const params: any[] = [now];

    if (data.title !== undefined) {
      updates.push('title = ?');
      params.push(data.title);
    }
    if (data.notes !== undefined) {
      updates.push('notes = ?');
      params.push(data.notes);
    }
    if (data.status !== undefined) {
      updates.push('status = ?');
      params.push(data.status);
      if (data.status === 'done') {
        updates.push('completed_at = ?');
        params.push(data.restoreCompletedAt ?? (existingTask.status === 'done' ? existingTask.completed_at ?? now : now));
      } else {
        updates.push('completed_at = NULL');
      }
    }
    if (data.priority !== undefined) {
      updates.push('priority = ?');
      params.push(data.priority);
    }
    if (data.startDate !== undefined) {
      updates.push('start_date = ?');
      params.push(data.startDate);
    }
    if (data.dueDate !== undefined) {
      updates.push('due_date = ?');
      params.push(data.dueDate);
    }
    if (data.plannedDate !== undefined) {
      updates.push('planned_date = ?');
      params.push(data.plannedDate);
    }
    if (data.listId !== undefined) {
      updates.push('list_id = ?');
      params.push(data.listId);

      const resolvedSortOrder = resolveTaskSortOrder({
        currentListId: existingTask.list_id,
        nextListId: data.listId,
        explicitSortOrder: data.sortOrder,
        nextSortOrder: getNextSortOrder(data.listId),
      });
      if (resolvedSortOrder !== undefined) {
        updates.push('sort_order = ?');
        params.push(resolvedSortOrder);
      }
    }
    if (data.sortOrder !== undefined) {
      updates.push('sort_order = ?');
      params.push(data.sortOrder);
    }

    for (const [key,column] of [['workStartedAt','work_started_at'],['workEndedAt','work_ended_at'],['estimatedMinutes','estimated_minutes'],['workflowStage','workflow_stage'],['boardOrder','board_order']] as const) {
      if (data[key] !== undefined) { updates.push(column + ' = ?'); params.push(data[key]); }
    }
    params.push(id);
    dbTransaction(() => {
      dbRun(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`, params);
      if (data.repeatDaily !== undefined) setDailyRepeat(id, data.repeatDaily);
      if (predecessors !== undefined) setPredecessors(id, predecessors);
      if (data.tags !== undefined) {
        dbRun('DELETE FROM task_tags WHERE task_id = ?', [id]);
        for (const tagId of new Set(data.tags)) dbRun('INSERT INTO task_tags (task_id, tag_id) VALUES (?, ?)', [id, tagId]);
      }
      if(data.status==='done')settleTaskFocus([id]);
    });

    return this.findById(id)!;
  },

  delete(id: string): void {
    this.trash([id]);
  },


  ...taskBulkRepo,

  search(query: string): Task[] {
    const rows = dbAll(
      `SELECT * FROM tasks
       WHERE (title LIKE ? OR notes LIKE ?) AND is_archived = 0 AND deleted_at IS NULL
       ORDER BY created_at DESC
       LIMIT 50`,
      [`%${query}%`, `%${query}%`]
    );
    return hydrateTasks(rows.map(mapRowToTask));
  },

  reorder(ids: string[]): void {
    if (!ids.length) return;
    validateTaskIds(ids, false);
    if (new Set(ids).size !== ids.length) throw new Error('排序中存在重复任务');
    dbRunMany('UPDATE tasks SET sort_order = ? WHERE id = ?', ids.map((id, index) => [index, id]));
  },

  ...taskAttachmentRepo,
};


function validateTaskFields(data: CreateTaskDto | UpdateTaskDto) {
  if (data.repeatDaily !== undefined && typeof data.repeatDaily !== 'boolean') throw new Error('重复参数无效');
  validateWorkInterval(data.workStartedAt,data.workEndedAt);
  if (data.tags !== undefined && (!Array.isArray(data.tags) || data.tags.length > 1000 || data.tags.some(tagId => typeof tagId !== 'string' || !dbGet('SELECT id FROM tags WHERE id = ?', [tagId])))) throw new Error('标签不存在或参数无效');
  if (data.predecessorIds !== undefined && data.predecessorId !== undefined) throw new Error('前置关系已修改，请刷新后重试');
  if ('subtasks' in data && data.subtasks !== undefined && (!Array.isArray(data.subtasks) || data.subtasks.length > 1000 || data.subtasks.some(s => typeof s.title !== 'string' || !s.title.trim() || s.title.length > 10000 || typeof s.isDone !== 'boolean' || !Number.isSafeInteger(s.sortOrder) || s.sortOrder < 0))) throw new Error('子任务参数无效');
  validatePlanning(data);
  validatePlannedDate(data.plannedDate);
  if (data.title !== undefined && (typeof data.title !== 'string' || !data.title.trim())) throw new Error('任务标题不能为空');
  if (data.priority !== undefined && ![0, 1, 2, 3].includes(data.priority)) throw new Error('优先级无效');
  if ('status' in data && data.status !== undefined && !['todo', 'done', 'canceled'].includes(data.status)) throw new Error('任务状态无效');
  for (const date of [data.startDate, data.dueDate]) {
    if (date !== undefined && date !== null && !Number.isFinite(Date.parse(date))) throw new Error('任务日期无效');
  }
  if (data.listId !== undefined && !dbGet('SELECT id FROM lists WHERE id = ? AND is_archived = 0', [data.listId])) throw new Error('目标项目不存在');
}
function validateWorkInterval(start?:string|null,end?:string|null){
  for(const value of [start,end])if(value!=null&&!Number.isFinite(Date.parse(value)))throw new Error('任务起止时间无效');
  if(start&&end&&Date.parse(end)<=Date.parse(start))throw new Error('终止时间必须晚于开始时间');
}

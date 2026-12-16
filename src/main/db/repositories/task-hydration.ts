import { dependencyRevision } from './task-planning';
import { dbAll } from '../client';
import { buildPlaceholders } from '../utils/task-logic';
import type { Task, TaskAttachment } from '../../../../types/models';
export function hydrateTasks(tasks: Task[]): Task[] {
  if (tasks.length === 0) {
    return tasks;
  }

  const taskIds = tasks.map((task) => task.id);
  const taskMap = new Map(tasks.map((task) => [task.id, task] as const));

  // 超大 IN 列表会让语句编译与参数绑定变慢，分批查询保持每条语句规模可控。
  const CHUNK_SIZE = 500;
  for (let offset = 0; offset < taskIds.length; offset += CHUNK_SIZE) {
    const ids = taskIds.slice(offset, offset + CHUNK_SIZE);
    const placeholders = buildPlaceholders(ids.length);
    for (const row of dbAll('SELECT t.id,r.next_run_at FROM tasks t JOIN repeat_rules r ON r.id=t.repeat_rule_id WHERE t.id IN (' + placeholders + ')',ids)) taskMap.get(row.id)!.repeatDaily=!!row.next_run_at;
    for (const row of dbAll('SELECT t.id,l.is_archived FROM tasks t JOIN lists l ON l.id=t.list_id WHERE t.id IN (' + placeholders + ')',ids)) taskMap.get(row.id)!.listArchived=!!row.is_archived;

    for (const row of dbAll('SELECT * FROM task_dependencies WHERE task_id IN (' + placeholders + ') ORDER BY predecessor_id', ids)) taskMap.get(row.task_id)!.predecessorIds!.push(row.predecessor_id);
    for (const id of ids) { const task = taskMap.get(id)!; task.predecessorId = task.predecessorIds![0] ?? null; task.dependencyRevision = dependencyRevision(task.predecessorIds!); }
    for (const row of dbAll('SELECT d.predecessor_id,t.id,t.title FROM task_dependencies d JOIN tasks t ON t.id=d.task_id WHERE d.predecessor_id IN (' + placeholders + ') AND t.deleted_at IS NULL AND t.is_archived=0 ORDER BY t.sort_order,t.id', ids)) taskMap.get(row.predecessor_id)!.successors!.push({id:row.id,title:row.title});
    const subtasks = dbAll(
      `SELECT * FROM subtasks
       WHERE task_id IN (${placeholders})
       ORDER BY task_id ASC, sort_order ASC`,
      ids
    );
    for (const row of subtasks) {
      taskMap.get(row.task_id)?.subtasks?.push(mapRowToSubtask(row));
    }

    const tags = dbAll(
      `SELECT tt.task_id, t.*
       FROM task_tags tt
       JOIN tags t ON t.id = tt.tag_id
       WHERE tt.task_id IN (${placeholders})
       ORDER BY tt.task_id ASC, t.name ASC`,
      ids
    );
    for (const row of tags) {
      taskMap.get(row.task_id)?.tags?.push(mapRowToTag(row));
    }

    const reminders = dbAll(
      `SELECT * FROM reminders
       WHERE task_id IN (${placeholders})
       ORDER BY task_id ASC, remind_at ASC`,
      ids
    );
    for (const row of reminders) {
      taskMap.get(row.task_id)?.reminders?.push(mapRowToReminder(row));
    }

    const attachments = dbAll(
      `SELECT * FROM task_attachments
       WHERE task_id IN (${placeholders})
       ORDER BY task_id ASC, created_at DESC`,
      ids
    );
    for (const row of attachments) {
      taskMap.get(row.task_id)?.attachments?.push(mapRowToTaskAttachment(row));
    }
  }

  return tasks;
}

export function mapRowToTask(row: any): Task {
  return {
    id: row.id,
    listId: row.list_id,
    title: row.title,
    notes: row.notes,
    status: row.status,
    priority: row.priority,
    estimatedMinutes: row.estimated_minutes ?? null,
    workStartedAt:row.work_started_at??null,workEndedAt:row.work_ended_at??null,
    timeSource:row.time_source??'estimate',focusSeconds:row.focus_seconds??0,
    workflowStage: row.workflow_stage ?? 'todo',
    boardOrder: row.board_order ?? row.sort_order,
    predecessorId: null, predecessorIds: [], successors: [],
    startDate: row.start_date,
    dueDate: row.due_date,
    plannedDate: row.planned_date ?? null,
    deletedAt: row.deleted_at ?? null,
    completedAt: row.completed_at,
    completion: row.completion,
    sortOrder: row.sort_order,
    isArchived: Boolean(row.is_archived),
    repeatRuleId: row.repeat_rule_id,
    flowName: row.flow_name ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    subtasks: [],
    tags: [],
    reminders: [],
    attachments: [],
  };
}

function mapRowToTaskAttachment(row: any): TaskAttachment {
  return {
    id: row.id,
    taskId: row.task_id,
    name: row.name,
    storedName: row.stored_name,
    filePath: row.file_path,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    createdAt: row.created_at,
  };
}

function mapRowToSubtask(row: any) {
  return {
    id: row.id,
    taskId: row.task_id,
    title: row.title,
    isDone: Boolean(row.is_done),
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRowToTag(row: any) {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
  };
}

function mapRowToReminder(row: any) {
  return {
    id: row.id,
    taskId: row.task_id,
    remindAt: row.remind_at,
    method: row.method,
    isSent: Boolean(row.is_sent),
    acknowledgedAt: row.acknowledged_at,
    dismissedAt: row.dismissed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

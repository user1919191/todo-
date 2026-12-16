import { taskRepo } from '../db/repositories/tasks.repo';
import { recordUndo, undoTaskChange } from '../db/repositories/task-undo';
import { dbAll, dbGet, afterDatabaseCommit } from '../db/client';
import { validateIpcArgs } from '../ipc/validated-ipc';
import { dataRevision, onApplicationChange } from './events';
import type { CreateTaskDto, UpdateTaskDto } from '../../../types/models';
import { randomUUID } from 'node:crypto';
import { dayStart,addLocalDays } from '../services/local-time';
import { validDay } from '../../../types/validation';
const creations=new Map<string,{id:string;snapshot:string}>();
onApplicationChange(event=>{if(event.topic==='database.restored')creations.clear();});
export function creationUndo(id:string){
  const token='created:'+randomUUID(),snapshot=JSON.stringify(taskRepo.findById(id));
  afterDatabaseCommit(()=>{creations.set(token,{id,snapshot});while(creations.size>100)creations.delete(creations.keys().next().value!);});return token;
}

export const tasksService = {
  create(data: CreateTaskDto) {
    validateIpcArgs('tasks:create', [data]);
    return taskRepo.create(data);
  },
  update(id: string, data: UpdateTaskDto) {
    validateIpcArgs('tasks:update', [id, data]);
    const before = taskRepo.findById(id), task = taskRepo.update(id, data);
    // A series change affects future occurrences and cannot be undone as one task's fields.
    const result = { task, undo: data.repeatDaily === undefined ? recordUndo(before ? [before] : [], [task]) : null };
    return result;
  },
  undo(token: string) {
    const created=creations.get(token);
    if(created){const task=taskRepo.findById(created.id);if(!task||JSON.stringify(task)!==created.snapshot)throw new Error('新建任务已变化，不能直接撤销；请在桌面审阅');taskRepo.trash([created.id]);afterDatabaseCommit(()=>creations.delete(token));return[task];}
    return undoTaskChange(token);
  },
  query(input: { status?: string; priority?: number; search?: string; plannedDate?: string; day?:string;cursor?: number; limit?: number } = {}) {
    const limit = input.limit ?? 20, cursor = input.cursor ?? 0;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(cursor) || cursor < 0) throw new Error('分页参数无效');
    let where = "deleted_at IS NULL AND is_archived=0"; const args: any[] = [];
    for (const [key, column] of [['status','status'],['priority','priority'],['plannedDate','planned_date']] as const) {
      if (input[key] !== undefined) { where += ` AND ${column}=?`; args.push(input[key]); }
    }
    if (input.search) { where += ' AND title LIKE ? ESCAPE \'\\\''; args.push('%' + input.search.replace(/[\\%_]/g, '\\$&') + '%'); }
    if(input.day){
      if(!validDay(input.day))throw new Error('查询日期无效');
      const start=new Date(dayStart(input.day,'Asia/Shanghai')).toISOString(),end=new Date(dayStart(addLocalDays(input.day,1),'Asia/Shanghai')).toISOString();
      where+=' AND (planned_date=? OR (due_date>=? AND due_date<?) OR (completed_at>=? AND completed_at<?))';args.push(input.day,start,end,start,end);
    }
    const total = dbGet(`SELECT COUNT(*) AS total FROM tasks WHERE ${where}`, args).total;
    const items = dbAll(`SELECT id,title,status,priority,list_id AS listId,planned_date AS plannedDate,due_date AS dueDate,estimated_minutes AS estimatedMinutes FROM tasks WHERE ${where} ORDER BY priority DESC,id LIMIT ? OFFSET ?`, [...args, limit, cursor]);
    return { items, total, nextCursor: cursor + items.length < total ? cursor + items.length : null, revision: dataRevision() };
  },
};

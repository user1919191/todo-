import { validDay } from '../../../../types/validation';
import type { Task } from '../../../../types/models';
import { taskTimelineTime } from '../../../../types/task-time';
export function localDay(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
// 同一时间戳会被反复换算成本地日期，按原始值缓存避免重复解析。
const dayCache = new Map<string, string | null>();
export function dateDay(value: string | null): string | null {
  if (!value) return null;
  const cached = dayCache.get(value);
  if (cached !== undefined) return cached;
  let day: string | null;
  if (validDay(value)) day = value;
  else {
    const date = new Date(value);
    day = Number.isNaN(date.getTime()) ? null : localDay(date);
  }
  if (dayCache.size > 20000) dayCache.clear();
  dayCache.set(value, day);
  return day;
}
export function isTodayTask(task: Task, today: string): boolean {
  return task.status === 'todo' && (task.plannedDate === today || dateDay(task.dueDate) === today);
}
export function needsReschedule(task: Task, today: string): boolean {
  if (task.status !== 'todo' || isTodayTask(task, today)) return false;
  const due = dateDay(task.dueDate);
  return Boolean((task.plannedDate && task.plannedDate < today) || (due && due < today));
}
export function selectScope(tasks: Task[], view: string, listId: string | null, today: string): Task[] {
  if (view === 'today') return tasks.filter(t => isTodayTask(t, today) || needsReschedule(t, today) || (t.status === 'done' && dateDay(taskTimelineTime(t)) === today));
  if (view === 'overview') return tasks;
  if (view === 'inbox') return tasks.filter(t => t.listId === 'inbox');
  if (view === 'kanban') return tasks.filter(t => isTodayBoardTask(t,today));
  if (view === 'list') return tasks.filter(t => t.listId === listId);
  if (view === 'upcoming') return tasks;
  return tasks;
}
export function isTodayBoardTask(t: Task, today: string): boolean {
  if (t.status === 'done') return dateDay(taskTimelineTime(t)) === today;
  if (t.status === 'canceled') return t.plannedDate === today || dateDay(t.dueDate) === today;
  return isTodayTask(t,today);
}
export function calendarDate(task: Task): string | null {
  return task.plannedDate ? `${task.plannedDate}T00:00:00` : task.dueDate;
}

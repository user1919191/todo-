import type { Task } from '../../../../types/models';
import { calendarDate, localDay } from '../tasks/task-selectors';

function timedDate(value: string | null | undefined): Date | null {
  if (!value || !/T\d{2}:\d{2}/.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function calendarTaskTime(task: Task): { date: Date; allDay: boolean } | null {
  const start = timedDate(task.workStartedAt) ?? timedDate(task.startDate);
  if (start) return { date: start, allDay: false };
  const value = calendarDate(task);
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const due = timedDate(task.dueDate);
  // A plan is a date, not a midnight appointment. Use its same-day deadline when available.
  if (due && (!task.plannedDate || localDay(due) === task.plannedDate)) {
    const dateOnlyDeadline = due.getHours() === 23 && due.getMinutes() === 59 && due.getSeconds() === 59;
    return { date: due, allDay: dateOnlyDeadline };
  }
  return { date, allDay: true };
}
export function buildCalendarIndex(tasks: Task[]) {
  const index = new Map<string, { allDay: Task[]; hours: Task[][] }>();
  for (const task of tasks) {
    const time = calendarTaskTime(task);
    if (!time) continue;
    const { date, allDay } = time;
    const key = localDay(date);
    let bucket = index.get(key);
    if (!bucket) { bucket = { allDay: [], hours: Array.from({ length: 24 }, () => []) }; index.set(key, bucket); }
    if (allDay) bucket.allDay.push(task); else bucket.hours[date.getHours()].push(task);
  }
  for (const bucket of index.values()) {
    bucket.allDay.sort((a, b) => a.sortOrder - b.sortOrder);
    for (const hour of bucket.hours) {
      hour.sort((a, b) => calendarTaskTime(a)!.date.getTime() - calendarTaskTime(b)!.date.getTime() || a.sortOrder - b.sortOrder);
    }
  }
  return index;
}

export type CalendarIndex = ReturnType<typeof buildCalendarIndex>;
export function calendarDayTasks(index: CalendarIndex, day: string): Task[] {
  const bucket = index.get(day);
  return bucket ? [...bucket.allDay, ...bucket.hours.flat()] : [];
}

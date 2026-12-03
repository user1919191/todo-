import { queueDeliveries } from '../notifications/dispatcher';
﻿import { powerMonitor } from 'electron';
import { dbAll, getReminderRevision } from '../db/client';
import { enqueueReminders, stopPopupReminders } from '../reminders/popup';
import { MinuteWheel } from './minute-wheel';
import type { PomodoroReminder, ScheduledReminder } from '../../../types/scheduled-reminder';

const wheel = new MinuteWheel<ScheduledReminder>();
const taskIds = new Set<string>();
let revision = -1;
let schedulerTimer: NodeJS.Timeout | null = null;
let running = false;
let onPomodoroDue: (() => void) | null = null;

export function schedulePomodoro(job: PomodoroReminder | null, cancelId?: string) {
  if (cancelId && !cancelId.startsWith('pomodoro:')) throw new Error('番茄钟提醒编号无效');
  if (job && (!job.id.startsWith('pomodoro:') || !Number.isFinite(job.dueAt) || job.dueAt < Date.now() - 60000 || job.dueAt > Date.now() + 150 * 60000 ||
      !Number.isInteger(job.durationMinutes) || job.durationMinutes < 1 || job.durationMinutes > 150 ||
      !['work', 'shortBreak', 'longBreak'].includes(job.phase))) throw new Error('番茄钟提醒参数无效');
  if (cancelId) wheel.remove(cancelId);
  if (!job) return;
  wheel.put({ ...job, kind: 'pomodoro', title: job.phase === 'work' ? '专注结束，休息一下吧。' : '休息结束，开始新的专注吧。', estimatedMinutes: job.durationMinutes });
}

export function startScheduler(pomodoroDue?: () => void): void {
  if (running) return;
  running = true;
  revision = -1;
  onPomodoroDue = pomodoroDue ?? null;
  checkReminders();
  arm();
  powerMonitor.on('resume', resume);
}
function arm() {
  if (schedulerTimer) clearTimeout(schedulerTimer);
  schedulerTimer = setTimeout(() => { checkReminders(); if (running) arm(); }, 60000 - Date.now() % 60000);
}
function resume() { checkReminders(); if (running) arm(); }

export function stopScheduler(): void {
  running = false;
  powerMonitor.removeListener('resume', resume);
  if (schedulerTimer) clearTimeout(schedulerTimer);
  schedulerTimer = null;
  wheel.clear(); taskIds.clear(); onPomodoroDue = null;
  stopPopupReminders();
}
function checkReminders(): void {
  try {
    if (revision !== getReminderRevision()) {
      for (const id of taskIds) wheel.remove(id);
      taskIds.clear();
      for (const row of dbAll(`SELECT r.id,r.task_id,r.remind_at FROM reminders r JOIN tasks t ON t.id=r.task_id
        WHERE r.is_sent=0 AND t.status='todo' AND t.is_archived=0 AND t.deleted_at IS NULL`)) {
        wheel.put({ id: row.id, taskId: row.task_id, dueAt: Date.parse(row.remind_at), kind: 'task' });
        taskIds.add(row.id);
      }
      revision = getReminderRevision();
    }
    const now = Date.now();
    const due = wheel.drain(now);
    enqueueReminders(due);
    try { queueDeliveries(due); } catch { /* External delivery never blocks local reminders. */ }
    onPomodoroDue?.(); // also retry authority transitions after a temporary backup write lock
  } catch (error) { console.error('Error checking reminders:', error); }
}

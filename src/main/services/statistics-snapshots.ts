import { dbAll, dbGet, dbRun, dbTransaction } from '../db/client';
import type { HistorySnapshot } from '../db/history';
import { addLocalDays, dayStart } from './local-time';
import { taskTimelineTime } from '../../../types/task-time';

export interface StatisticsFacts {
  tasks: HistorySnapshot[];
  intervals: { id: string; task_id: string | null; started_at: string; end: number }[];
  coverage: string;
  focusFrom: string;
  savedAt: string;
}

/** Batch hydration avoids the former per-task task/tag/project queries. */
export function liveStatisticsFacts(now: Date, from?: string, to?: string): StatisticsFacts {
  const tags = new Map<string, { id: string; name: string }[]>();
  for (const row of dbAll('SELECT tt.task_id,g.id,g.name FROM task_tags tt JOIN tags g ON g.id=tt.tag_id ORDER BY g.id')) {
    const items = tags.get(row.task_id) ?? [];
    items.push({ id: row.id, name: row.name }); tags.set(row.task_id, items);
  }
  const tasks: HistorySnapshot[] = dbAll(`SELECT t.*,l.name AS list_name,l.project_group_id,l.is_archived AS list_archived,g.name AS group_name
    FROM tasks t JOIN lists l ON l.id=t.list_id LEFT JOIN project_groups g ON g.id=l.project_group_id`).map(row => ({
    id: row.id, title: row.title, status: row.status, workflowStage: row.workflow_stage ?? 'todo',
    createdAt: row.created_at, completedAt: row.completed_at, dueDate: row.due_date, plannedDate: row.planned_date, startDate:row.start_date??null,
    listId: row.list_id, listName: row.list_id === 'inbox' ? '无项目' : row.list_name,
    groupId: row.project_group_id, groupName: row.group_name ?? '未分组', priority: row.priority,
    deletedAt: row.deleted_at, isArchived: !!(row.is_archived || row.list_archived), tags: tags.get(row.id) ?? [],
    estimatedMinutes: row.estimated_minutes ?? null, timeSource: row.time_source ?? 'estimate',
    focusSeconds: row.focus_seconds ?? 0, workStartedAt: row.work_started_at ?? null, workEndedAt: row.work_ended_at ?? null,
    independentFocus: true,
  }));
  const clock = JSON.parse(dbGet("SELECT value FROM app_metadata WHERE key='pomodoroState'")?.value ?? 'null');
  const intervals = dbAll(`SELECT i.*,s.task_id,s.status AS session_status FROM focus_intervals i
    JOIN focus_sessions s ON s.id=i.session_id
    ${from && to ? "WHERE i.started_at < ? AND (COALESCE(i.ended_at,i.checkpoint_at) > ? OR s.status='running')" : ''}`,
    from && to ? [to, from] : []).map(i => {
    let end = Date.parse(i.ended_at ?? (i.session_status === 'running' ? now.toISOString() : i.checkpoint_at));
    if (!i.ended_at && i.session_status === 'running' && clock?.status === 'running' && clock.phase === 'work' && clock.currentTaskId === (i.task_id ?? null)) end = Math.min(end, clock.deadline);
    return { id: i.id, task_id: i.task_id, started_at: i.started_at, end };
  });
  return { tasks, intervals, savedAt: now.toISOString(),
    coverage: dbGet("SELECT value FROM app_metadata WHERE key='historyAvailableFrom'")?.value ?? now.toISOString(),
    focusFrom: dbGet("SELECT value FROM app_metadata WHERE key='focusAvailableFrom'")?.value ?? now.toISOString() };
}

function dayFacts(facts: StatisticsFacts, day: string, zone: string): StatisticsFacts {
  const start = dayStart(day, zone), end = dayStart(addLocalDays(day, 1), zone);
  const intervals = facts.intervals.filter(i => Date.parse(i.started_at) < end && i.end > start);
  const focusIds = new Set(intervals.map(i => i.task_id));
  const inDay = (value: string | null) => !!value && Date.parse(value) >= start && Date.parse(value) < end;
  // Freeze facts, not a filtered chart: every project/tag/priority query reuses it.
  const tasks = facts.tasks.filter(s => focusIds.has(s.id) || inDay(s.createdAt) ||
    (s.status === 'done' && inDay(taskTimelineTime(s))) ||
    (s.status === 'todo' && ((s.plannedDate && s.plannedDate <= day) || (s.dueDate && Date.parse(s.dueDate) < end))));
  return { ...facts, tasks, intervals };
}

export function statisticsRangeFacts(from: string, to: string, liveFrom: string, zone: string, current: () => StatisticsFacts): Map<string, StatisticsFacts> {
  const result = new Map<string, StatisticsFacts>();
  const end = to < liveFrom ? to : liveFrom;
  if (from >= end) return result;
  for (const row of dbAll('SELECT local_day,facts_json FROM statistics_snapshots WHERE time_zone=? AND local_day>=? AND local_day<?', [zone, from, end])) {
    result.set(row.local_day, JSON.parse(row.facts_json));
  }
  const missing: string[] = [];
  for (let day = from; day < end; day = addLocalDays(day, 1)) if (!result.has(day)) missing.push(day);
  // One durable commit for a cold week/month instead of one fsync per day.
  if (missing.length) {
    const source = current();
    dbTransaction(() => {
      for (const day of missing) {
        const facts = dayFacts(source, day, zone);
        dbRun('INSERT INTO statistics_snapshots(local_day,time_zone,facts_json,updated_at) VALUES (?,?,?,?)', [day, zone, JSON.stringify(facts), facts.savedAt]);
        result.set(day, facts);
      }
    });
  }
  return result;
}

export function saveStatisticsFacts(from: string, to: string, liveFrom: string, zone: string, facts: StatisticsFacts) {
  dbTransaction(() => {
    for (let day = from; day < to && day < liveFrom; day = addLocalDays(day, 1)) {
      dbRun('INSERT OR REPLACE INTO statistics_snapshots(local_day,time_zone,facts_json,updated_at) VALUES (?,?,?,?)',
        [day, zone, JSON.stringify(dayFacts(facts, day, zone)), facts.savedAt]);
    }
  });
}

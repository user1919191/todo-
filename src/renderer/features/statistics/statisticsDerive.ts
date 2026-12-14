import type { MetricBucket, MetricTask, StatisticsResult, TrendPoint } from '../../../../types/features';
import type { List, ProjectGroup, Task } from '../../../../types/models';
import { taskDurationSeconds } from '../../../../types/task-time';

export type StatMetric = 'created' | 'completed' | 'overdue' | 'rate';

export interface StatFocus {
  metric: StatMetric;
  groupName: string | null; // '__ungrouped__' 表示未分组
  listId: string | null;
  tagId: string | null;
  priority: number | null;
  day: string | null; // 趋势桶 / 柱图的 key：周月为 yyyy-MM-dd，日为 ISO 小时桶
  weekday: number | null; // 0=周一 … 6=周日
  hour: number | null; // 0–23
}

export const EMPTY_FOCUS: StatFocus = {
  metric: 'completed',
  groupName: null,
  listId: null,
  tagId: null,
  priority: null,
  day: null,
  weekday: null,
  hour: null,
};

export const UNGROUPED_KEY = '__ungrouped__';
export const UNGROUPED_LABEL = '未分组';

export const METRIC_LABEL: Record<StatMetric, string> = {
  created: '新增',
  completed: '完成',
  overdue: '逾期未完成',
  rate: '完成率',
};

export const WEEKDAY_LABEL = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export type BucketState = 'value' | 'unrecorded' | 'future';

export interface TrendPointView extends TrendPoint {
  state: BucketState;
  overdueState: BucketState;
}

export interface HeatCell {
  weekday: number;
  hour: number;
  count: number;
  taskIds: string[];
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function localDay(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function localWeekday(iso: string): number {
  return (new Date(iso).getDay() + 6) % 7;
}

export function localHour(iso: string): number {
  return new Date(iso).getHours();
}

/** `heatmap[].day` 与趋势桶 key 都是本地日字符串；这里统一换算为「周一 = 0」。 */
export function weekdayOfDay(day: string): number {
  const parsed = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return 0;
  return (parsed.getUTCDay() + 6) % 7;
}

export function normalizeGroupName(groupName: string | null | undefined): string {
  return !groupName || groupName === UNGROUPED_LABEL ? UNGROUPED_KEY : groupName;
}

/** 趋势桶 key：周 / 月为本地日，日模式为 ISO 小时桶。 */
export function matchesBucket(completedAt: string, key: string): boolean {
  if (!key.includes('T')) return localDay(completedAt) === key;
  const date = new Date(completedAt);
  const bucket = new Date(key);
  return (
    date.getFullYear() === bucket.getFullYear() &&
    date.getMonth() === bucket.getMonth() &&
    date.getDate() === bucket.getDate() &&
    date.getHours() === bucket.getHours()
  );
}

export function bucketLabel(key: string, fallback: string): string {
  if (!key.includes('T')) return key.slice(5);
  const date = new Date(key);
  if (Number.isNaN(date.getTime())) return fallback;
  return `${pad(date.getHours())}:00`;
}

export function bucketWeekday(key: string): number {
  return key.includes('T') ? localWeekday(key) : weekdayOfDay(key);
}

export function buildTrendView(result: StatisticsResult): TrendPointView[] {
  return result.trends.map((point) => {
    const future = point.created === null && point.completed === null && point.overdue === null;
    const state: BucketState = future ? 'future' : 'value';
    const overdueState: BucketState = future ? 'future' : point.overdue === null ? 'unrecorded' : 'value';
    return { ...point, state, overdueState };
  });
}

export function buildGroupDistribution(result: StatisticsResult): MetricBucket[] {
  const buckets = new Map<string, MetricBucket>();
  for (const task of result.tasks.completed) {
    const key = task.groupId !== undefined ? task.groupId ?? UNGROUPED_KEY : normalizeGroupName(task.groupName);
    const bucket = buckets.get(key) ?? { key, label: key === UNGROUPED_KEY ? UNGROUPED_LABEL : task.groupName, count: 0, taskIds: [] };
    bucket.count += 1;
    bucket.taskIds.push(task.id);
    buckets.set(key, bucket);
  }
  return [...buckets.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function buildHeatmap(result: StatisticsResult): HeatCell[] {
  const cells: HeatCell[] = [];
  for (let weekday = 0; weekday < 7; weekday += 1) {
    for (let hour = 0; hour < 24; hour += 1) cells.push({ weekday, hour, count: 0, taskIds: [] });
  }
  for (const cell of result.heatmap) {
    if (cell.hour < 0 || cell.hour > 23) continue;
    const target = cells[weekdayOfDay(cell.day) * 24 + cell.hour];
    target.count += cell.count;
    target.taskIds.push(...cell.taskIds);
  }
  return cells;
}

export function heatLevel(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  return Math.min(5, Math.max(1, Math.ceil((count / max) * 5)));
}

/** 按 null 断线：返回若干段 polyline 的 points 字符串，缺口处不连线。 */
export function lineSegments(
  values: (number | null)[],
  xOf: (index: number) => number,
  yOf: (value: number) => number
): string[] {
  const segments: string[] = [];
  let current: string[] = [];
  values.forEach((value, index) => {
    if (value === null) {
      if (current.length) segments.push(current.join(' '));
      current = [];
      return;
    }
    current.push(`${xOf(index)},${yOf(value)}`);
  });
  if (current.length) segments.push(current.join(' '));
  return segments;
}

export function trendMax(points: TrendPointView[], keys: ('created' | 'completed')[]): number {
  const values: number[] = [];
  for (const point of points) {
    for (const key of keys) {
      const value = point[key];
      if (typeof value === 'number') values.push(value);
    }
  }
  return Math.max(1, ...values);
}

export function overdueMax(points: TrendPointView[]): number {
  const values = points.map((point) => point.overdue).filter((value): value is number => typeof value === 'number');
  return Math.max(1, ...values);
}

export function dailyAverage(total: number, points: TrendPointView[]): number {
  const days = points.filter((point) => point.state !== 'future').length;
  return total / Math.max(1, days);
}

/**
 * `partial = true` 时服务层把 `overdue` / `rate` 置为 null，但趋势里「已记录」桶的逾期数
 * 就是该桶结束时刻的逾期数；最后一个已记录桶即周期末，与 `final.overdue` 口径一致。
 * 因此这里可以从 trends 还原出期末逾期数，无需改动服务层。
 */
export interface RecordedOverdue {
  value: number | null; // 期末逾期数
  day: string | null; // 该桶对应的本地日
  from: string | null; // 历史记录覆盖的起始日
}

export function recordedOverdueInfo(points: TrendPointView[]): RecordedOverdue {
  const recorded = points.filter((point) => point.overdueState === 'value' && typeof point.overdue === 'number');
  const last = recorded[recorded.length - 1];
  const first = recorded[0];
  const dayOf = (key: string) => (key.includes('T') ? localDay(key) : key);
  return {
    value: last ? (last.overdue as number) : null,
    day: last ? dayOf(last.key) : null,
    from: first ? dayOf(first.key) : null,
  };
}

function toLocalDay(value: string): string {
  return value.includes('T') ? localDay(value) : value;
}

/**
 * 逾期明细兜底：`partial` 时服务层返回空数组，这里按与服务层相同的规则
 * （未归档未删除 + 待办 + 截止日早于期末日 + 命中筛选）从当前任务快照重建。
 */
export function buildOverdueSnapshot(
  tasks: Task[],
  lists: List[],
  groups: ProjectGroup[],
  options: { listId?: string; tagId?: string; priority?: number; asOfDay: string }
): MetricTask[] {
  const listById = new Map(lists.map((list) => [list.id, list]));
  const groupById = new Map(groups.map((group) => [group.id, group]));
  return tasks
    .filter((task) => {
      if (task.isArchived || task.deletedAt || task.status !== 'todo' || !task.dueDate) return false;
      if (toLocalDay(task.dueDate) >= options.asOfDay) return false;
      if (options.listId && task.listId !== options.listId) return false;
      if (options.priority !== undefined && task.priority !== options.priority) return false;
      if (options.tagId) {
        const tags = task.tags ?? [];
        if (options.tagId === '__none__' ? tags.length > 0 : !tags.some((tag) => tag.id === options.tagId)) return false;
      }
      return true;
    })
    .map((task) => {
      const list = listById.get(task.listId);
      const seconds = taskDurationSeconds(task);
      const focusSeconds = task.focusSeconds ?? 0;
      return {
        id: task.id,
        title: task.title,
        status: task.status,
        listId: task.listId,
        listName: list?.name ?? '无项目',
        groupName: (list?.groupId ? groupById.get(list.groupId)?.name : null) ?? UNGROUPED_LABEL,
        plannedDate: task.plannedDate,
        estimatedMinutes: task.estimatedMinutes,
        completedAt: task.completedAt,
        dueDate: task.dueDate,
        currentStatus: task.status,
        taskSeconds: seconds,
        focusSeconds,
        totalSeconds: seconds + focusSeconds,
      };
    });
}

/** `MetricTask` 没有 createdAt / tags，按日与按标签下钻只能作用于完成任务。 */
export function dayFilterUnsupported(focus: StatFocus): boolean {
  const hasTime = focus.day !== null || focus.weekday !== null || focus.hour !== null;
  return hasTime && (focus.metric === 'created' || focus.metric === 'overdue');
}

function sortCompleted(items: MetricTask[]): MetricTask[] {
  return [...items].sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
}

function sortOpen(items: MetricTask[]): MetricTask[] {
  return [...items].sort(
    (a, b) =>
      (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') ||
      (a.plannedDate ?? '9999-12-31').localeCompare(b.plannedDate ?? '9999-12-31')
  );
}

export function selectTasks(
  result: StatisticsResult,
  focus: StatFocus
): { completed: MetricTask[]; overdue: MetricTask[]; created: MetricTask[] } {
  const tagIds = focus.tagId ? new Set(result.tags.find((bucket) => bucket.key === focus.tagId)?.taskIds ?? []) : null;
  const priorityIds =
    focus.priority === null ? null : new Set(result.priorities.find((bucket) => bucket.key === String(focus.priority))?.taskIds ?? []);
  const hasTime = focus.day !== null || focus.weekday !== null || focus.hour !== null;

  const filter = (items: MetricTask[]): MetricTask[] =>
    items.filter((task) => {
      if (focus.groupName && (task.groupId !== undefined && (focus.groupName===UNGROUPED_KEY || result.tasks.completed.some(t=>t.groupId===focus.groupName)) ? (task.groupId??UNGROUPED_KEY)!==focus.groupName : normalizeGroupName(task.groupName)!==focus.groupName)) return false;
      if (focus.listId && task.listId !== focus.listId) return false;
      if (tagIds && !tagIds.has(task.id)) return false;
      if (focus.priority !== null && task.priority !== undefined ? task.priority !== focus.priority : priorityIds && !priorityIds.has(task.id)) return false;
      if (hasTime) {
        const anchor = result.plan ? task.plannedDate : focus.metric==='created' ? task.createdAt : task.completedAt;
        if (!anchor) return false;
        if (focus.day && (result.plan ? anchor !== focus.day : !matchesBucket(anchor, focus.day))) return false;
        if (focus.weekday !== null && localWeekday(anchor) !== focus.weekday) return false;
        if (focus.hour !== null && localHour(anchor) !== focus.hour) return false;
      }
      return true;
    });

  return {
    completed: sortCompleted(filter(result.tasks.completed)),
    overdue: sortOpen(filter(result.tasks.overdue)),
    created: sortOpen(filter(result.tasks.created)),
  };
}

/**
 * 统计服务没有 groupId 维度，项目组筛选只能在前端按 groupName 过滤；
 * `trends` 是全局序列，无法按项目组重算，调用方需在趋势图旁标注「趋势：全部项目」。
 */
export function applyGroupFilter(result: StatisticsResult, groupName: string | null): StatisticsResult {
  if (!groupName) return result;
  const keep = (task: MetricTask) => normalizeGroupName(task.groupName) === groupName;
  const completed = result.tasks.completed.filter(keep);
  const allowed = new Set(completed.map((task) => task.id));
  const narrow = (buckets: MetricBucket[]): MetricBucket[] =>
    buckets
      .map((bucket) => {
        const taskIds = bucket.taskIds.filter((id) => allowed.has(id));
        return { ...bucket, count: taskIds.length, taskIds };
      })
      .filter((bucket) => bucket.count > 0);

  const created = result.tasks.created.filter(keep);
  const overdue = result.tasks.overdue.filter(keep);
  const overdueTotal = result.partial ? null : overdue.length;
  return {
    ...result,
    created: created.length,
    completed: completed.length,
    overdue: overdueTotal,
    rate: overdueTotal === null || completed.length + overdueTotal === 0 ? null : completed.length / (completed.length + overdueTotal),
    lists: narrow(result.lists),
    tags: narrow(result.tags),
    priorities: narrow(result.priorities),
    heatmap: result.heatmap
      .map((cell) => {
        const taskIds = cell.taskIds.filter((id) => allowed.has(id));
        return { ...cell, count: taskIds.length, taskIds };
      })
      .filter((cell) => cell.count > 0),
    tasks: { ...result.tasks, created, completed, overdue },
  };
}

export function formatMinutes(minutes: number | null): string {
  if (minutes === null) return '—';
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} 小时 ${rest} 分` : `${hours} 小时`;
}

export function formatSeconds(seconds: number): string {
  if (!seconds) return '—';
  const minutes = Math.round(seconds / 60);
  return formatMinutes(minutes);
}

export function formatClock(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

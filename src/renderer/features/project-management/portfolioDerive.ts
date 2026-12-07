import type { List, ProjectGroup, Task } from '../../../../types/models';
import type { StatisticsResult } from '../../../../types/features';

export type PortfolioMetric = 'todo' | 'completed' | 'overdue';

export const UNGROUPED_ID = '__ungrouped__';
export const DEFAULT_GROUP_ID = 'default-group';

export interface ProjectRow {
  id: string;
  name: string;
  color: string | null;
  todoCount: number;
  overdueCount: number;
  completedWeek: number;
  totalCount: number; // 该项目全部未归档未删除任务数（用于迷你进度条分母）
}

export interface GroupCard {
  id: string; // 项目组 id；未分组固定为 '__ungrouped__'
  name: string;
  color: string | null;
  isDefault: boolean; // id === 'default-group'
  isUngrouped: boolean;
  sortOrder: number;
  projects: ProjectRow[];
  todoCount: number;
  overdueCount: number;
  completedWeek: number;
  completionRate: number | null; // partial 或分母为 0 时为 null
  sparkline: number[]; // 固定长度 7，对应 weekDays 末尾 7 天
}

export interface PortfolioSummary {
  groupCount: number;
  projectCount: number;
  todoCount: number;
  overdueCount: number;
  completedWeek: number;
  completionRate: number | null;
}

export interface PortfolioInput {
  groups: ProjectGroup[];
  lists: List[];
  tasks: Task[];
  stats: StatisticsResult | null; // 加载中 / 失败时为 null
  today: string; // 本地日 yyyy-MM-dd
  weekDays: string[]; // 周期内全部本地日
}

export type PortfolioPeriod = 'week' | 'month';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function localDay(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 周期内的全部本地日；周从周一开始。 */
export function periodDayRange(period: PortfolioPeriod, today: string): string[] {
  const base = new Date(`${today}T12:00:00Z`);
  let from = base;
  let count = 7;
  if (period === 'week') {
    from = new Date(base.getTime() - ((base.getUTCDay() + 6) % 7) * 86400000);
  } else {
    from = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 1, 12));
    const next = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 1, 12));
    count = Math.round((next.getTime() - from.getTime()) / 86400000);
  }
  const days: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const date = new Date(from.getTime() + index * 86400000);
    days.push(`${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`);
  }
  return days;
}

export function rateOf(completed: number, overdue: number): number | null {
  return completed + overdue === 0 ? null : completed / (completed + overdue);
}

export function buildPortfolio(input: PortfolioInput): { cards: GroupCard[]; summary: PortfolioSummary } {
  const { groups, lists, tasks, stats, today, weekDays } = input;
  const visibleLists = lists.filter((list) => list.id !== 'inbox').sort((a, b) => a.sortOrder - b.sortOrder);

  const todoByList = new Map<string, number>();
  const overdueByList = new Map<string, number>();
  const totalByList = new Map<string, number>();
  for (const task of tasks) {
    if (task.isArchived || task.deletedAt) continue;
    totalByList.set(task.listId, (totalByList.get(task.listId) ?? 0) + 1);
    if (task.status !== 'todo') continue;
    todoByList.set(task.listId, (todoByList.get(task.listId) ?? 0) + 1);
    if (task.dueDate && task.dueDate < today) overdueByList.set(task.listId, (overdueByList.get(task.listId) ?? 0) + 1);
  }

  const completedTasks = stats?.tasks.completed ?? [];
  const completedByList = new Map<string, number>();
  const completedByDay = new Map<string, number>();
  for (const task of completedTasks) {
    completedByList.set(task.listId, (completedByList.get(task.listId) ?? 0) + 1);
    if (task.completedAt) {
      const day = localDay(task.completedAt);
      completedByDay.set(day, (completedByDay.get(day) ?? 0) + 1);
    }
  }

  const sparkDays = weekDays.slice(-7);
  const sparklineOf = (listIds: Set<string>): number[] => {
    if (!stats) return sparkDays.map(() => 0);
    const counts = new Map<string, number>();
    for (const task of completedTasks) {
      if (!listIds.has(task.listId) || !task.completedAt) continue;
      const day = localDay(task.completedAt);
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return sparkDays.map((day) => counts.get(day) ?? 0);
  };

  const toProjectRow = (list: List): ProjectRow => ({
    id: list.id,
    name: list.name,
    color: list.color,
    todoCount: todoByList.get(list.id) ?? 0,
    overdueCount: overdueByList.get(list.id) ?? 0,
    completedWeek: completedByList.get(list.id) ?? 0,
    totalCount: totalByList.get(list.id) ?? 0,
  });

  const buildCard = (
    id: string,
    name: string,
    color: string | null,
    sortOrder: number,
    groupLists: List[],
    isUngrouped: boolean
  ): GroupCard => {
    const projects = groupLists.map(toProjectRow);
    const todoCount = projects.reduce((sum, row) => sum + row.todoCount, 0);
    const overdueCount = projects.reduce((sum, row) => sum + row.overdueCount, 0);
    const completedWeek = projects.reduce((sum, row) => sum + row.completedWeek, 0);
    const completionRate = !stats || stats.partial ? null : rateOf(completedWeek, overdueCount);
    return {
      id,
      name,
      color,
      isDefault: id === DEFAULT_GROUP_ID,
      isUngrouped,
      sortOrder,
      projects,
      todoCount,
      overdueCount,
      completedWeek,
      completionRate,
      sparkline: sparklineOf(new Set(groupLists.map((list) => list.id))),
    };
  };

  const cards = [...groups]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((group) =>
      buildCard(
        group.id,
        group.name,
        group.color,
        group.sortOrder,
        visibleLists.filter((list) => list.groupId === group.id),
        false
      )
    );

  const ungroupedLists = visibleLists.filter((list) => !list.groupId);
  if (ungroupedLists.length) {
    cards.push(buildCard(UNGROUPED_ID, '未分组', null, Number.MAX_SAFE_INTEGER, ungroupedLists, true));
  }

  const realCards = cards.filter((card) => !card.isUngrouped);
  const todoCount = cards.reduce((sum, card) => sum + card.todoCount, 0);
  const overdueCount = cards.reduce((sum, card) => sum + card.overdueCount, 0);
  const completedWeek = cards.reduce((sum, card) => sum + card.completedWeek, 0);
  const summary: PortfolioSummary = {
    groupCount: realCards.length,
    projectCount: cards.reduce((sum, card) => sum + card.projects.length, 0),
    todoCount,
    overdueCount,
    completedWeek,
    completionRate: !stats || stats.partial ? null : rateOf(completedWeek, overdueCount),
  };
  return { cards, summary };
}

/** 明细面板用：按指标取任务（待办 / 逾期来自任务快照，完成来自统计结果）。 */
export function collectGroupTasks(
  metric: PortfolioMetric,
  listIds: string[],
  tasks: Task[],
  stats: StatisticsResult | null,
  today: string,
  listNames: Map<string, string>
): { id: string; title: string; meta: string; status: 'todo' | 'done'; overdueDays: number }[] {
  const inGroup = new Set(listIds);
  if (metric === 'completed') {
    return (stats?.tasks.completed ?? [])
      .filter((task) => inGroup.has(task.listId))
      .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
      .map((task) => ({
        id: task.id,
        title: task.title,
        meta: `${task.listName} · ${task.completedAt ? localDay(task.completedAt) : '—'}`,
        status: 'done' as const,
        overdueDays: 0,
      }));
  }
  return tasks
    .filter((task) => {
      if (task.isArchived || task.deletedAt || task.status !== 'todo' || !inGroup.has(task.listId)) return false;
      const overdue = Boolean(task.dueDate && task.dueDate < today);
      return metric === 'overdue' ? overdue : true;
    })
    .sort((a, b) => (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') || a.title.localeCompare(b.title))
    .map((task) => {
      const overdueDays = task.dueDate && task.dueDate < today ? daysBetween(task.dueDate, today) : 0;
      return {
        id: task.id,
        title: task.title,
        meta: `${listNames.get(task.listId) ?? '无项目'} · ${task.dueDate ? `截止 ${task.dueDate}` : '无截止日期'}${
          overdueDays > 0 ? ` · 逾期 ${overdueDays} 天` : ''
        }`,
        status: 'todo' as const,
        overdueDays,
      };
    });
}

function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.max(0, Math.round((end - start) / 86400000));
}

export const METRIC_LABEL: Record<PortfolioMetric, string> = {
  todo: '待办',
  completed: '本周完成',
  overdue: '逾期未完成',
};

export const METRIC_SHORT_LABEL: Record<PortfolioMetric, string> = {
  todo: '待办',
  completed: '完成',
  overdue: '逾期',
};

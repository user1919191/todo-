import type { List, Task } from '../../../../../types/models';
import { dateDay } from '../task-selectors';

export type OverviewGrouping = 'project' | 'due' | 'priority';
export function groupOverviewTasks(tasks: Task[], lists: List[], today: string, grouping: OverviewGrouping) {
  const end = new Date(today + 'T12:00:00');
  end.setDate(end.getDate() + (7 - (end.getDay() || 7)));
  const weekEnd = dateDay(end.toISOString())!;
  const projectMap = new Map(lists.map(list => [list.id, list]));
  const groups = new Map<string, { id: string; title: string; color: string | null; rank: number; tasks: Task[] }>();
  for (const task of tasks) {
    let id: string, title: string, color: string | null = null, rank: number;
    if (grouping === 'project') {
      const project = projectMap.get(task.listId);
      id = task.listId; title = id === 'inbox' ? '无项目' : project?.name ?? '未知项目';
      color = project?.color ?? null; rank = id === 'inbox' ? Infinity : project?.sortOrder ?? 0;
    } else if (grouping === 'priority') {
      id = String(task.priority); title = ['无优先级', '低优先级', '中优先级', '高优先级'][task.priority]; rank = task.priority ? 3 - task.priority : 3;
    } else {
      const due = dateDay(task.dueDate);
      rank = !due ? 4 : due < today ? 0 : due === today ? 1 : due <= weekEnd ? 2 : 3;
      id = String(rank); title = ['已逾期', '今天', '本周', '之后', '未安排'][rank];
    }
    const group = groups.get(id) ?? { id, title, color, rank, tasks: [] };
    group.tasks.push(task); groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank);
}

export function archiveSummary(tasks: Task[]) {
  const latest = tasks.map(task => task.completedAt).filter((value): value is string => !!value).sort().at(-1);
  return `${tasks.length} 项${latest ? ' · 最近 ' + new Date(latest).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''}`;
}

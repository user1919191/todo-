import type { Task } from '../../../../types/models';
export type BoardColumn='todo'|'doing'|'review'|'done'|'canceled';
export function groupBoardTasks(tasks: Task[], query: string) {
  const keyword = query.trim().toLocaleLowerCase();
  const groups: Record<BoardColumn, Task[]> = { todo: [], doing: [], review: [], done: [], canceled: [] };
  for (const task of tasks) {
    if (keyword && !(task.title + ' ' + (task.notes || '')).toLocaleLowerCase().includes(keyword)) continue;
    groups[task.status === 'todo' ? (task.workflowStage ?? 'todo') : task.status].push(task);
  }
  for (const group of Object.values(groups)) group.sort((a, b) => (a.boardOrder ?? a.sortOrder) - (b.boardOrder ?? b.sortOrder) || a.sortOrder - b.sortOrder);
  return groups;
}

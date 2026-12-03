import type { Task } from '../../../../types/models';
export type BoardColumn='todo'|'doing'|'done'|'canceled';
export function boardColumn(task: Task): BoardColumn {
  return task.status === 'todo' ? task.workflowStage === 'doing' || task.workflowStage === 'review' ? 'doing' : 'todo' : task.status;
}
export function groupBoardTasks(tasks: Task[], query: string) {
  const keyword = query.trim().toLocaleLowerCase();
  const groups: Record<BoardColumn, Task[]> = { todo: [], doing: [], done: [], canceled: [] };
  for (const task of tasks) {
    if (keyword && !(task.title + ' ' + (task.notes || '')).toLocaleLowerCase().includes(keyword)) continue;
    groups[boardColumn(task)].push(task);
  }
  for (const group of Object.values(groups)) group.sort((a, b) => (a.boardOrder ?? a.sortOrder) - (b.boardOrder ?? b.sortOrder) || a.sortOrder - b.sortOrder);
  return groups;
}

import { memo, type ReactNode } from 'react';
import { CalendarDays, Sun, ListChecks, Flag, Timer, GitBranch } from 'lucide-react';
import { useListStore } from '@/features/navigation/listStore';
import { dateDay } from '../task-selectors';
import { TaskTags } from './TaskTags';
import type { Task } from '../../../../../types/models';

export const statusNames = { todo: '待办', doing: '进行中', review: '待验收', done: '已完成', canceled: '已取消' } as const;

export const TaskCard = memo(function TaskCard({ task, onOpen, actions }: {
  task: Task; onOpen: () => void; actions?: ReactNode;
}) {
  const project = useListStore(s => s.lists.find(list => list.id === task.listId)?.name);
  const due = dateDay(task.dueDate);
  return <article className={'task-card status-' + task.status} data-card-id={task.id}>
    <button type="button" className="task-card-open" aria-label={'打开任务：' + task.title} onClick={onOpen}>
      <span className="task-card-title">{task.title}</span>
      <span className="task-card-notes">{task.notes || (task.listId === 'inbox' ? '无项目' : project)}</span>
      <TaskTags tags={task.tags}/>
      <span className="task-card-dates">
        {task.plannedDate && <span><Sun size={12} />计划 {task.plannedDate.slice(5).replace('-', '/')}</span>}
        {due && <span><CalendarDays size={12} />截止 {due.slice(5).replace('-', '/')}</span>}
        {!task.plannedDate && !due && <span>尚未安排日期</span>}
      </span>
    </button>
    <div className="task-card-footer">
      <span className={'card-priority priority-' + task.priority}>
        {task.priority > 0 ? <><Flag size={12} />{['', '低', '中', '高'][task.priority]}优先级</> : actions ? null : statusNames[task.status]}
      </span>
      {task.estimatedMinutes && <span className="card-subtasks"><Timer size={12}/>{task.estimatedMinutes} 分钟</span>}
      {task.predecessorId && <span className="card-subtasks" title="此任务存在前置任务"><GitBranch size={12}/>前置</span>}
      {!!task.subtasks?.length && <span className="card-subtasks"><ListChecks size={12} />{task.subtasks.filter(s => s.isDone).length}/{task.subtasks.length}</span>}
      <div className="task-card-actions">{actions}</div>
    </div>
  </article>;
});

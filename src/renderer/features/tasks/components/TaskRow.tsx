import { useBatchSelection } from './BatchSelection';
import { memo, useRef, useState, type ReactNode } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, GripVertical, Sun, Timer, CalendarDays } from 'lucide-react';
import { useTaskStore } from '../store';
import { useUIStore } from '@/features/settings/uiStore';
import { useListStore } from '@/features/navigation/listStore';
import { dateDay } from '../task-selectors';
import { TaskContextMenu } from './TaskContextMenu';
import { cn } from '@/lib/utils';
import type { Task } from '../../../../../types/models';

export const TaskRow = memo(function TaskRow({ task, today, canReorder = true }: { task: Task; today: string; canReorder?: boolean }) {
  const batch = useBatchSelection();
  canReorder = canReorder && !batch.enabled;
  const selected = useUIStore(s => s.activeTaskId === task.id);
  const selectTask = useUIStore(s => s.selectTask);
  const update = useTaskStore(s => s.updateTask);
  const toggle = useTaskStore(s => s.toggleTask);
  const startFocus = useUIStore(s => s.startPomodoroForTask);
  const project = useListStore(s => s.lists.find(l => l.id === task.listId));
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: task.id, disabled: !canReorder || task.status !== 'todo' });
  const due = dateDay(task.dueDate);
  const overdue = task.status === 'todo' && due && due < today;
  const meta: { key: string; label: string; content: ReactNode }[] = [];
  if (task.listId !== 'inbox') meta.push({ key: 'project', label: project?.name ?? '项目', content: <><i className="task-project-dot" style={{ background: project?.color ?? 'hsl(var(--primary))' }} />{project?.name ?? '项目'}</> });
  if (task.plannedDate) meta.push({ key: 'planned', label: '计划 ' + task.plannedDate, content: <><Sun size={12} aria-hidden="true" />{task.plannedDate === today ? '今日计划' : task.plannedDate.slice(5).replace('-', '/')}</> });
  if (due) meta.push({ key: 'due', label: '截止 ' + due, content: <><CalendarDays size={12} aria-hidden="true" />{overdue ? <span className="overdue-pill">已过期</span> : due === today ? '今天截止' : due.slice(5).replace('-', '/')}</> });
  if (task.estimatedMinutes != null) meta.push({ key: 'duration', label: task.estimatedMinutes + ' 分钟', content: <><Timer size={12} aria-hidden="true" />{task.estimatedMinutes} 分钟</> });
  if (task.priority > 0) meta.push({ key: 'priority', label: ['', '低', '中', '高'][task.priority] + '优先级', content: <><i className={'task-priority-dot priority-' + task.priority} />{['', '低', '中', '高'][task.priority]}优先级</> });
  if (task.subtasks?.length) meta.push({ key: 'subtasks', label: task.subtasks.filter(s => s.isDone).length + '/' + task.subtasks.length + ' 子任务', content: <>{task.subtasks.filter(s => s.isDone).length}/{task.subtasks.length} 子任务</> });
  for (const tag of task.tags ?? []) meta.push({ key: 'tag-' + tag.id, label: tag.name, content: <><i className="task-project-dot" style={{ background: tag.color ?? 'hsl(var(--muted-foreground))' }} />{tag.name}</> });
  const run = async (action: () => Promise<unknown>) => { if (pendingRef.current) return; pendingRef.current = true; setPending(true); try { await action(); } catch {} finally { pendingRef.current = false; setPending(false); } };
  return <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn('task-row', (selected || batch.selected.has(task.id)) && 'is-selected', isDragging && 'is-dragging', overdue && 'is-overdue')} data-task-id={task.id}>
    {canReorder && task.status === 'todo' ? <button type="button" className="task-drag" title="拖动排序，或按 Alt + ↑ / ↓ 调整顺序" aria-label={'拖动排序：' + task.title} {...attributes} {...listeners}><GripVertical size={14} /></button> : <span className="w-[14px] shrink-0" />}
    {batch.enabled ? <label className="task-selection" title="选择任务用于批量操作">
      <input className="batch-checkbox" type="checkbox" aria-label={'选择任务：' + task.title} checked={batch.selected.has(task.id)} disabled={batch.busy} onChange={() => batch.toggle(task.id)} />
      <Check size={12} strokeWidth={3} aria-hidden="true" />
    </label> : <button type="button" role="checkbox" aria-checked={task.status === 'done'} aria-label={'完成任务：' + task.title} disabled={pending} onClick={() => void run(() => toggle(task.id))} className={cn('task-check', task.status === 'done' && 'is-done', 'priority-' + task.priority)}>{task.status === 'done' && <Check size={12} strokeWidth={3} />}</button>}
    <TaskContextMenu task={task} disabled={batch.enabled}>
      <button type="button" className="task-body" onClick={() => batch.enabled ? batch.toggle(task.id) : selectTask(task.id)} disabled={batch.busy} aria-label={(batch.enabled ? '选择任务正文：' : '打开任务：') + task.title}>
        <span className={cn('task-title', task.status === 'done' && 'line-through text-muted-foreground')}>{task.title}</span>
        <span className="task-meta">
          {meta.slice(0, 4).map(item => <span className="task-meta-item" key={item.key} title={item.label}>{item.content}</span>)}
          {meta.length > 4 && <span className="task-meta-more" title={meta.slice(4).map(item => item.label).join(' · ')} aria-label={'更多信息：' + meta.slice(4).map(item => item.label).join('，')}>+{meta.length - 4}</span>}
        </span>
      </button>
    </TaskContextMenu>
    {!batch.enabled && <div className="task-actions">
      {task.status === 'todo' && task.plannedDate !== today && <button type="button" title="加入今天，不改变截止日期" aria-label={'加入今天：' + task.title} disabled={pending || batch.enabled} onClick={() => void run(() => update(task.id, { plannedDate: today }))}><Sun size={16} /></button>}
      {task.status === 'todo' && <button type="button" title="开始专注" aria-label={'开始专注：' + task.title} onClick={() => startFocus(task.id)}><Timer size={16} /></button>}
    </div>}
  </div>;
});

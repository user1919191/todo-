import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { GripVertical, Plus, Search, X } from 'lucide-react';
import { useWorkspaceTasks } from '@/features/tasks/use-workspace-tasks';
import { useTaskStore } from '@/features/tasks/store';
import { useUIStore } from '@/features/settings/uiStore';
import { TaskContextMenu } from '@/features/tasks/components/TaskContextMenu';
import { TaskCard } from '@/features/tasks/components/TaskCard';
import { VirtualCardList } from '@/features/tasks/components/VirtualCardList';
import { TaskViewFeedback } from '@/features/tasks/components/TaskViewFeedback';
import { boardColumn, groupBoardTasks } from './kanban-model';
import { DayMetrics } from '../daily-review/DayMetrics';
import { isTodayBoardTask } from '../tasks/task-selectors';
import { useLocalDay } from '../tasks/use-workspace-tasks';
import { useListStore } from '../navigation/listStore';
import type { Task } from '../../../../types/models';
import type { StatisticsResult } from '../../../../types/features';
import { DayActivityChart } from '../daily-review/DayActivityChart';
import { ReviewTasks } from '../daily-review/DailyReview';

export const BOARD_ORDER = ['todo','doing','done','canceled'] as const;
const statuses = BOARD_ORDER;
type BoardColumn=typeof statuses[number];
const statusNames:Record<BoardColumn,string>={todo:'未完成',doing:'进行中',done:'已完成',canceled:'已取消'};


function BoardCard({ task, busy, onMove }: { task: Task; busy: boolean; onMove: (id: string, status: BoardColumn) => void }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: task.id, disabled: busy });
  const select = useUIStore(s => s.selectTask);
  return <div ref={setNodeRef} className={isDragging ? 'board-card-dragging' : undefined}>
    <TaskContextMenu task={task}><div>
      <TaskCard task={task} onOpen={() => select(task.id)} actions={<>
        <select aria-label={'更改状态：' + task.title} value={boardColumn(task)} disabled={busy}
          onChange={event => onMove(task.id, event.target.value as BoardColumn)}>
          {statuses.map(status => <option key={status} value={status}>{statusNames[status]}</option>)}
        </select>
        <button type="button" className="board-drag-handle" aria-label={'拖动任务：' + task.title} disabled={busy} {...attributes} {...listeners}><GripVertical size={15} /></button>
      </>} />
    </div></TaskContextMenu>
  </div>;
}
function BoardColumn({ status, tasks, activeId, pending, onMove, searching }: {
  status: BoardColumn; tasks: Task[]; activeId: string | null; pending: Set<string>;
  onMove: (id: string, status: BoardColumn) => void; searching: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return <section ref={setNodeRef} className={'board-column status-' + status + (isOver ? ' is-over' : '')} data-board-column={status} aria-label={statusNames[status]}>
    <header className="board-column-header"><span className="board-status-dot" /><h2>{statusNames[status]}</h2><span className="board-count">{tasks.length}</span>
      {status === 'todo' && <button type="button" aria-label="添加待办任务" onClick={() => useUIStore.getState().openQuickAdd()}><Plus size={17} /></button>}
    </header>
    {tasks.length ? <VirtualCardList tasks={tasks} activeId={activeId} label={statusNames[status] + '任务'}
      renderTask={task => <BoardCard task={task} busy={pending.has(task.id)} onMove={onMove} />} />
      : <div className="board-empty"><span>{searching ? '没有匹配的任务' : status === 'todo' ? '从一件小事开始' : status === 'done' ? '完成的任务会留在这里' : status === 'canceled' ? '已取消的任务会留在这里' : '暂时没有任务'}</span>
        {status === 'todo' && !searching && <button onClick={() => useUIStore.getState().openQuickAdd()}><Plus size={14} />添加任务</button>}</div>}
    {status === 'todo' && <button type="button" className="board-column-add" onClick={() => useUIStore.getState().openQuickAdd()}><Plus size={14} aria-hidden="true" />添加任务</button>}
  </section>;
}
export function KanbanView({ headerQuery }: { headerQuery?: string } = {}) {
  const scoped = useWorkspaceTasks();
  const view=useUIStore(s=>s.currentView);
  const today = useLocalDay();
  const listId=useListStore(s=>s.activeListId);
  const [focusSeconds,setFocusSeconds] = useState<number|null>(null);
  const [statistics,setStatistics]=useState<StatisticsResult|null>(null);
  const [focusError,setFocusError] = useState(false);
  const [refresh,setRefresh] = useState(0);
  useEffect(()=>{const timer=setInterval(()=>setRefresh(n=>n+1),15000);const update=()=>setRefresh(n=>n+1);window.addEventListener('focus',update);return()=>{clearInterval(timer);window.removeEventListener('focus',update);};},[]);
  useEffect(()=>{
    let active=true;
    void window.electronAPI.features.statistics({basis:'plan',mode:'day',date:today,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,...(view==='list'&&listId?{listId}:{})}).then(result=>{if(active){setStatistics(result);setFocusSeconds(result.focusSeconds);setFocusError(false);}}).catch(()=>{if(active)setFocusError(true);});
    return()=>{active=false;};
  },[today,refresh,scoped,view,listId]);
  const tasks=useMemo(()=>view==='today'||view==='kanban'?scoped.filter(t=>isTodayBoardTask(t,today)):scoped,[scoped,view,today]);
  const visibleStatuses = view === 'list' ? statuses.filter(status => status !== 'done') : statuses;
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(headerQuery ?? query);
  const groups = useMemo(() => groupBoardTasks(tasks, deferredQuery), [tasks, deferredQuery]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pending, setPending] = useState(new Set<string>());
  const pendingRef = useRef(new Set<string>());
  const [message, setMessage] = useState('');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const move = useCallback(async (id: string, status: BoardColumn, restoreCompletedAt?: string) => {
    const task = useTaskStore.getState().tasks.find(task => task.id === id);
    if (!task || boardColumn(task) === status || pendingRef.current.has(id)) return;
    pendingRef.current.add(id); setPending(new Set(pendingRef.current)); setMessage('');
    try {
      if(window.electronAPI.features){const patch={status:status==='done'||status==='canceled'?status:'todo',...(status==='doing'||status==='todo'?{workflowStage:status}:{})} as const;const risk=await window.electronAPI.features.dependencyRisk([id],patch);let confirmation:string|undefined;if(risk.warnings.length){if(!window.confirm(risk.warnings.join('\n')+'\n仍要继续吗？'))return;confirmation=risk.token;}const result=await window.electronAPI.features.boardMove(id,status,null,confirmation);useTaskStore.getState().applyBoardTasks(result.tasks,result.undo);return;}
      await useTaskStore.getState().updateTask(id, { status: status==='done'||status==='canceled'?status:'todo', workflowStage:status==='doing'||status==='todo'?status:undefined, restoreCompletedAt });


    } catch { setMessage('状态未能更新，任务已保留，请重试。'); }
    finally { pendingRef.current.delete(id); setPending(new Set(pendingRef.current)); }
  }, []);
  const activeTask = tasks.find(task => task.id === activeId);
  const dailyTasks=useMemo(()=>tasks.filter(t=>isTodayBoardTask(t,today)),[tasks,today]);
  return <div className={'board-view'+(view==='kanban'?' today-board-view':'')}>
    <div className="board-metrics"><DayMetrics variant="compact" prefix="今日" completed={dailyTasks.filter(t=>t.status==='done').length} unfinished={dailyTasks.filter(t=>t.status==='todo').length} focusSeconds={focusSeconds} breakdown={statistics?.board}/>{focusError&&<p role="status">专注时间暂时无法刷新，<button onClick={()=>setRefresh(n=>n+1)}>重试</button></p>}</div>
    {headerQuery === undefined && <div className="view-toolbar"><label className="view-search"><Search size={15} /><input aria-label="筛选当前看板任务" placeholder="筛选当前看板…" value={query} onChange={event => setQuery(event.target.value)} />{query && <button aria-label="清除看板筛选" onClick={() => setQuery('')}><X size={14} /></button>}</label></div>}
    <TaskViewFeedback />
    {message && <div role="status" className="board-feedback"><span>{message}</span><button aria-label="关闭状态提示" onClick={() => { setMessage(''); }}><X size={14} /></button></div>}
    <DndContext sensors={sensors} onDragStart={event => setActiveId(String(event.active.id))} onDragCancel={() => setActiveId(null)}
      onDragEnd={event => { setActiveId(null); if (event.over && statuses.includes(event.over.id as BoardColumn)) void move(String(event.active.id), event.over.id as BoardColumn); }}>
      <div className="board-columns" style={{ gridTemplateColumns: `repeat(${visibleStatuses.length}, minmax(230px, 1fr))` }}>{visibleStatuses.map(status => <BoardColumn key={status} status={status} tasks={groups[status]} activeId={activeId} pending={pending} onMove={(id, next) => void move(id, next)} searching={!!deferredQuery.trim()} />)}</div>
      <DragOverlay dropAnimation={null}>{activeTask && <div className="board-drag-preview"><TaskCard task={activeTask} onOpen={() => {}} /></div>}</DragOverlay>
    </DndContext>
    {view==='kanban'&&statistics&&<details open className="today-board-review archive-details"><summary>今日回顾<span>24 小时活动图 · 今日已完成 / 未完成 · 口径说明</span></summary><DayActivityChart prefix="今日" day={today} activities={statistics.daily.activities} onOpen={id=>useUIStore.getState().selectTask(id)}/><div className="review-task-groups"><ReviewTasks title="今日已完成的任务" items={statistics.board.completed} timeline onOpen={id=>useUIStore.getState().selectTask(id)}/><ReviewTasks title="今日未完成的任务" items={statistics.board.unfinished} onOpen={id=>useUIStore.getState().selectTask(id)}/></div><details className="coverage-details"><summary>口径说明</summary><p>任务时长优先使用完整起止区间，否则使用预估时长；番茄钟实际专注时间独立累加。任务只按计划日期归属今天，创建、截止和完成时间不改变日期分组。取消任务保留在取消列，不计入完成率分母。</p></details></details>}
  </div>;
}

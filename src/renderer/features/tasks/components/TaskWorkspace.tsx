import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Sun, Inbox, Download, CalendarDays, AlertCircle, ListChecks, Folder } from 'lucide-react';
import { useTaskStore } from '../store';
import { useUIStore } from '@/features/settings/uiStore';
import { useListStore } from '@/features/navigation/listStore';
import { useLocalDay, useWorkspaceTasks } from '../use-workspace-tasks';
import { dateDay, isTodayTask, needsReschedule } from '../task-selectors';
import { BatchSelection } from './BatchSelection';
import { TaskSection } from './TaskSection';
import { ExportDialog } from './ExportDialog';
import { DayMetrics } from '../../daily-review/DayMetrics';
import { archiveSummary, groupOverviewTasks, type OverviewGrouping } from './dailyViewModel';
import type { StatisticsResult } from '../../../../../types/features';

export function TaskWorkspace() {
  const scoped = useWorkspaceTasks();
  const view = useUIStore(s => s.currentView);
  const overview = view === 'overview' || view === 'inbox';
  const lists = useListStore(s => s.lists);
  const [onlyNoProject, setOnlyNoProject] = useState(false);
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [onlyHigh, setOnlyHigh] = useState(false);
  const [grouping, setGrouping] = useState<OverviewGrouping>('project');
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  const scrollRef = useMemo(() => ({ current: scrollElement }), [scrollElement]);
  const today = useLocalDay();
  const tasks = useMemo(() => overview ? scoped.filter(task => (!onlyNoProject || task.listId === 'inbox')
    && (!onlyOverdue || (task.status === 'todo' && !!dateDay(task.dueDate) && dateDay(task.dueDate)! < today))
    && (!onlyHigh || task.priority === 3)) : scoped, [overview, scoped, onlyNoProject, onlyOverdue, onlyHigh, today]);
  const openQuick = useUIStore(s => s.openQuickAdd);
  const isLoading = useTaskStore(s => s.isLoading);
  const error = useTaskStore(s => s.error);
  const fetchTasks = useTaskStore(s => s.fetchTasks);
  const allTasks = useTaskStore(s => s.tasks);
  const groups = useMemo(() => {
    const sorted = [...tasks].sort((a, b) => a.sortOrder - b.sortOrder);
    return { today: sorted.filter(task => isTodayTask(task, today)), todo: sorted.filter(task => task.status === 'todo'),
      done: sorted.filter(task => task.status === 'done'), canceled: sorted.filter(task => task.status === 'canceled'),
      reschedule: sorted.filter(task => needsReschedule(task, today)) };
  }, [tasks, today]);
  const projectGroups = useMemo(() => groupOverviewTasks(groups.todo, lists, today, grouping), [groups.todo, lists, today, grouping]);
  const projectStats = useMemo(() => {
    const stats = new Map<string, { total: number; completed: number }>();
    for (const task of tasks) {
      if (task.status === 'canceled') continue;
      const value = stats.get(task.listId) ?? { total: 0, completed: 0 };
      value.total++; value.completed += Number(task.status === 'done'); stats.set(task.listId, value);
    }
    return stats;
  }, [tasks]);
  const metrics = useMemo(() => {
    const todo = scoped.filter(task => task.status === 'todo');
    return [
      { label: '待办', value: todo.length, icon: ListChecks },
      { label: '今日到期', value: todo.filter(task => dateDay(task.dueDate) === today).length, icon: CalendarDays },
      { label: '已逾期', value: todo.filter(task => !!dateDay(task.dueDate) && dateDay(task.dueDate)! < today).length, icon: AlertCircle },
      { label: '进行中的项目', value: new Set(todo.filter(task => task.listId !== 'inbox').map(task => task.listId)).size, icon: Folder },
    ];
  }, [scoped, today]);
  const [statistics, setStatistics] = useState<StatisticsResult | null>(null);
  useEffect(() => {
    if (view !== 'today') return;
    let live = true;
    void window.electronAPI.features.statistics({ mode: 'day', date: today, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      .then(result => { if (live) setStatistics(result); }).catch(() => { if (live) setStatistics(null); });
    return () => { live = false; };
  }, [view, today, allTasks]);
  const isFullExport = view === 'overview';
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [exportedPath, setExportedPath] = useState<string | null>(null);
  const exportTasks = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setActionError('');
    try {
      const preview = await window.electronAPI.features.exportPreview({ ids: (isFullExport ? allTasks : tasks).map(task => task.id), includeAttachments: true });
      if (!window.confirm(isFullExport ? '导出全部 ' + preview.tasks + ' 项任务及关联附件？（不受当前筛选影响）' : '导出 ' + preview.tasks + ' 项任务及关联附件？')) return;
      const result = await window.electronAPI.features.exportSave(preview.token);
      if (result) setExportedPath(result.path);
    } catch (e) { setActionError(String((e as Error).message ?? '导出失败')); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const reschedule = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setActionError('');
    try { await useTaskStore.getState().bulkUpdateTasks(groups.reschedule.map(task => task.id), { plannedDate: today }); }
    catch { setActionError('安排失败，任务已保留，请重试。'); }
    finally { busyRef.current = false; setBusy(false); }
  };
  return <div className={'task-workspace-frame daily-workspace' + (overview ? ' overview-workspace' : '')}>
    <ExportDialog path={exportedPath} onClose={() => setExportedPath(null)} />
    {view === 'today' && <DayMetrics variant="compact" prefix="今日" completed={groups.done.length} unfinished={groups.today.length}
      focusSeconds={statistics?.board.totalSeconds ?? null} extra={<>
        <div className="metric-inline"><span>待办</span><strong>{groups.today.length}<small>件</small></strong></div>
        <div className="metric-inline is-overdue"><span>已逾期</span><strong>{groups.reschedule.length}<small>件</small></strong></div>
      </>} />}
    {overview && <div className="overview-band is-cards overview-metrics" aria-label="任务总览统计">{metrics.map(metric => <div className={'day-metric' + (metric.label === '已逾期' ? ' is-overdue' : '')} key={metric.label}>
      <div><span>{metric.label}</span><metric.icon size={17} aria-hidden="true" /></div><p><strong>{metric.value}</strong><span>项</span></p>
    </div>)}</div>}
    <BatchSelection tasks={tasks} today={today} toolbar={<div className="workspace-tools" aria-label="任务工具栏">
      {overview && <><div role="group" aria-label="任务分组方式">{([['project', '按项目'], ['due', '按截止'], ['priority', '按优先级']] as const).map(([id, label]) =>
        <button type="button" key={id} aria-pressed={grouping === id} onClick={() => setGrouping(id)}>{label}</button>)}</div>
        <div>{[
          { active: onlyNoProject, set: setOnlyNoProject, label: '只看无项目' },
          { active: onlyOverdue, set: setOnlyOverdue, label: '仅逾期' },
          { active: onlyHigh, set: setOnlyHigh, label: '仅高优先级' },
        ].map(filter => <button type="button" className="filter-chip" key={filter.label} aria-pressed={filter.active} onClick={() => filter.set(!filter.active)}>{filter.label}</button>)}</div></>}
      <div><button type="button" disabled={busy} onClick={() => void exportTasks()}><Download size={15} aria-hidden="true" />{busy ? '正在处理…' : isFullExport ? '导出全部任务' : '导出当前范围'}</button></div>
    </div>}>
      <div ref={setScrollElement} className="task-workspace"><div className="task-workspace-inner">
        {error && <div role="alert" className="inline-error">{error}<button onClick={() => void fetchTasks()}>重试加载</button><button onClick={() => useTaskStore.getState().clearError()}>关闭提示</button></div>}
        {actionError && <p role="alert" className="inline-error">{actionError}</p>}
        {isLoading && !tasks.length ? <div className="task-skeleton" role="status">正在读取任务…</div> : <>
          {view === 'today' ? <>
            {!!groups.reschedule.length && <div className="overdue-banner"><span>{groups.reschedule.length} 件任务已逾期，尚未安排到今天</span><button type="button" disabled={busy} onClick={() => void reschedule()}>全部顺延到今天 ›</button></div>}
            <TaskSection scrollRef={scrollRef} title="接下来" tasks={groups.today} today={today} />
            {!groups.today.length && <div className="today-empty"><Sun size={32} strokeWidth={1.3} /><h2>留一点空间，给重要的事</h2><p>添加一件任务，或从项目中加入今天。</p><button onClick={openQuick}><Plus size={15} />安排今天</button></div>}
          </> : overview ? projectGroups.map(group => {
            const stats = projectStats.get(group.id);
            const rate = stats?.total ? stats.completed / stats.total * 100 : 0;
            const overdue = group.tasks.filter(task => !!dateDay(task.dueDate) && dateDay(task.dueDate)! < today).length;
            return <div className="group-card" key={group.id}><TaskSection scrollRef={scrollRef} title={group.title} color={group.color} tasks={group.tasks} today={today} dateOrdered={grouping !== 'project'}
              headerExtra={<>{grouping === 'project' && group.id === 'inbox' && <span className="group-description">出现在任务总览</span>}
                {!!overdue && <span className="overdue-pill">{overdue} 逾期</span>}
                {grouping === 'project' && <span className="group-progress"><span className="progress-track"><i className="progress-fill" style={{ width: rate + '%' }} /></span><span>{Math.round(rate)}%</span></span>}
              </>} /></div>;
          }) : <TaskSection scrollRef={scrollRef} title="待办任务" tasks={groups.todo} today={today} />}
          <button type="button" className="inline-add" onClick={openQuick}><Plus size={18} />添加任务<span>N</span></button>
          <div className="archive-divider">
            <TaskSection scrollRef={scrollRef} title={view === 'today' ? '今日已完成' : '已完成'} tasks={groups.done} today={today} collapsed tone="archive" summary={archiveSummary(groups.done)} />
            <TaskSection scrollRef={scrollRef} title="已取消" tasks={groups.canceled} today={today} collapsed tone="archive" summary={archiveSummary(groups.canceled)} />
          </div>
          {view !== 'today' && !tasks.length && !error && <div className="today-empty"><Inbox size={32} strokeWidth={1.3} /><h2>这里还没有任务</h2><p>从一件小事开始，慢慢整理你的计划。</p></div>}
        </>}
      </div></div>
    </BatchSelection>
  </div>;
}

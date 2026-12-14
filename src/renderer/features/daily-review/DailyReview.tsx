import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { useUIStore } from '../settings/uiStore';
import { useTaskStore } from '../tasks/store';
import { useLocalDay } from '../tasks/use-workspace-tasks';
import { dateDay } from '../tasks/task-selectors';
import { DayMetrics } from './DayMetrics';
import { DayActivityChart } from './DayActivityChart';
import { PagedCollection } from '../tasks/components/PagedCollection';
import type { MetricTask, StatisticsResult } from '../../../../types/features';
import { taskTimelineTime } from '../../../../types/task-time';

export default function DailyReview({ onClose, headerActions }: { onClose?: () => void; headerActions?: HTMLElement | null }) {
  const today = useLocalDay();
  const tasks = useTaskStore(state => state.tasks);
  const [result, setResult] = useState<StatisticsResult | null>(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [token, setToken] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());
  const pendingRef = useRef(new Set<string>());
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    const date = new Date(today + 'T12:00:00'); date.setDate(date.getDate() - 1);
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    void window.electronAPI.features.statistics({ mode: 'day', date: day, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      .then(data => { if (active) setResult(data); }).catch(() => { if (active) setError('昨日小结暂时无法生成，请重试。'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [today, reload, tasks]);
  useEffect(() => {
    if (!result || token) return;
    const claimed = sessionStorage.getItem('dolist-review-token'); if (!claimed) return;
    sessionStorage.removeItem('dolist-review-token'); setToken(claimed);
    void window.electronAPI.features.reviewMark(claimed, false).catch(() => {});
  }, [result, token]);
  const eligible = useMemo(() => new Set(tasks.filter(task => task.status === 'todo' && !task.deletedAt && !task.isArchived && task.plannedDate !== today).map(task => task.id)), [tasks, today]);
  const addable = useMemo(() => result?.daily.unfinished.filter(task => eligible.has(task.id)).map(task => task.id) ?? [], [result, eligible]);
  const open = (id: string) => {
    if (useTaskStore.getState().tasks.some(task => task.id === id)) useUIStore.getState().selectTask(id);
    else setActionError('该任务已归档或删除，请刷新小结后重试。');
  };
  async function addToday(ids: string[]) {
    const members = ids.filter(id => eligible.has(id) && !pendingRef.current.has(id));
    if (!members.length) return;
    members.forEach(id => pendingRef.current.add(id)); setPending(new Set(pendingRef.current)); setActionError(''); setNotice('');
    let succeeded = 0;
    try {
      const current=new Map(useTaskStore.getState().tasks.map(task=>[task.id,task]));
      const targets=members.filter(id=>{const task=current.get(id);return task?.status==='todo'&&!task.isArchived&&!task.listArchived&&!task.deletedAt&&task.plannedDate!==today;});
      if(targets.length){await useTaskStore.getState().bulkUpdateTasks(targets,{plannedDate:today});succeeded=targets.length;}
      setNotice(`已将 ${succeeded} 项任务加入今天`);
    } catch { setActionError(`已加入 ${succeeded} 项，其余任务暂未更新，请重试。`); }
    finally { members.forEach(id => pendingRef.current.delete(id)); setPending(new Set(pendingRef.current)); }
  }
  const actions = <>
    <button type="button" aria-label="重新生成" disabled={loading} onClick={() => setReload(value => value + 1)}><RefreshCw size={17} aria-hidden="true" /></button>
    {onClose && <button type="button" className="review-back" onClick={() => { if (token) void window.electronAPI.features.reviewMark(token, true).catch(() => {}); onClose(); }}>回到今天</button>}
  </>;
  return <section className="feature-page daily-review-page">
    {headerActions ? createPortal(actions, headerActions) : <div className="review-header-actions">{actions}</div>}
    {loading && <p role="status">正在整理昨日记录…</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
    {actionError && <p role="alert" className="inline-error">{actionError}</p>}
    {notice && <p role="status" className="review-notice">{notice}</p>}
    {result && <>
      <DayMetrics prefix="昨日" completed={result.completed} unfinished={result.daily.unfinished.length} focusSeconds={result.daily.totalSeconds} breakdown={result.daily} partial={result.partial}
        notes={{ unfinished: '未安排日期的任务不计入', rate: '完成 ÷（完成 + 未完成）' }} />
      {result.partial && <p className="review-coverage">此日期的历史记录不完整，以下仅展示已有记录。</p>}
      <div className="review-task-groups is-stacked">
        <ReviewTasks title="昨天完成了什么" items={result.tasks.completed} onOpen={open} timeline />
        <ReviewTasks title="没做完的" items={result.daily.unfinished} onOpen={open} onAddToday={id => void addToday([id])}
          onAddAll={() => void addToday(addable)} addable={eligible} pending={pending} today={today} />
      </div>
      <div className="archive-divider review-archive">
        <details className="archive-details"><summary>时间分布<span>24 小时活动图 · 任务区间与番茄钟区间</span></summary><DayActivityChart day={result.from} activities={result.daily.activities} onOpen={open} /></details>
        <details className="coverage-details archive-details"><summary>口径说明<span>未完成 / 完成率 / 专注时间的计算方式</span></summary>
          <p>未完成 = 计划日期或截止日期不晚于昨日（含逾期）且仍未完成的任务；未安排日期的任务不计入。已取消的任务不计入。完成率 = 完成 ÷（完成 + 未完成）。</p>
          <p>已完成任务依次按终止时间、截止时间、点击完成时间归属日期、排序和展示。专注时间为上述任务的起止区间时长（未完整设置时使用预估时长）之和，加上昨日实际番茄钟时间；暂停时间不计入。时间分布优先展示自定义起止区间，否则按上述时间向前推算预估区间；番茄钟按实际专注时段显示。</p>
          <p>最近 7 天按任务最新保存的数据动态展示，更早日期使用统计快照。历史数据修改后，可在事件统计中重新计算对应周或月的快照。未安排日期的未完成任务不计入昨日小结。</p>
        </details>
      </div>
    </>}
  </section>;
}

export function ReviewTasks({ title, items, onOpen, timeline = false, onAddToday, onAddAll, addable, pending, today }: {
  title: string; items: MetricTask[]; onOpen: (id: string) => void; timeline?: boolean;
  onAddToday?: (id: string) => void; onAddAll?: () => void; addable?: Set<string>; pending?: Set<string>; today?: string;
}) {
  const sorted = useMemo(() => [...items].sort((a, b) => (Date.parse(taskTimelineTime(a) ?? '') || 0) - (Date.parse(taskTimelineTime(b) ?? '') || 0) || a.title.localeCompare(b.title)), [items]);
  return <section className={'review-task-section' + (timeline ? ' is-timeline' : '')}>
    <div className="review-section-heading"><h3><i className="section-dot" aria-hidden="true" />{title}<span className="section-count">{items.length}</span></h3>
      {onAddAll && <button type="button" disabled={!!pending?.size || !items.some(task => addable?.has(task.id))} onClick={onAddAll}>全部加入今天</button>}
    </div>
    <PagedCollection label={title} items={sorted} renderItem={task => {
      const due = dateDay(task.dueDate), overdue = task.status === 'todo' && due && today && due < today;
      return <div className={'review-task-row' + (overdue ? ' is-overdue' : '')}>
        {timeline && <time className="review-completion-time" dateTime={taskTimelineTime(task) ?? undefined}>{taskTimelineTime(task) ? new Date(taskTimelineTime(task)!).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }) : '—'}</time>}
        <button type="button" className="review-task-open" onClick={() => onOpen(task.id)} aria-label={'打开任务：' + task.title}>
          <strong>{task.title}</strong><small>{task.groupName} / {task.listName}{!timeline && task.plannedDate ? ' · 计划 ' + task.plannedDate.slice(5) : ''}
            {!timeline && task.estimatedMinutes != null ? ` · ${task.estimatedMinutes} 分钟` : ''}{overdue && <span className="overdue-pill">已过期</span>}</small>
        </button>
        {timeline && <span className="review-task-duration">{Math.round(task.taskSeconds / 60)} 分钟</span>}
        {onAddToday && <button type="button" className="review-add-today" aria-label={'加入今天：' + task.title} disabled={!addable?.has(task.id) || pending?.has(task.id)} onClick={() => onAddToday(task.id)}>
          {pending?.has(task.id) ? '正在加入…' : addable?.has(task.id) ? '加入今天' : '已安排或已结束'}
        </button>}
      </div>;
    }} />
  </section>;
}

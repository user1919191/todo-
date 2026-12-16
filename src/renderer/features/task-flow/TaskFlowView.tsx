import { flowPeriodRange, type TimeField } from '../tasks/task-filters';
import { dateDay } from '../tasks/task-selectors';
import { useLocalDay } from '../tasks/use-workspace-tasks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useListStore } from '../navigation/listStore';
import { useUIStore } from '../settings/uiStore';
import type { Task } from '../../../../types/models';
import { useTaskStore } from '../tasks/store';
import { buildFlowGraph } from './flowGraph';
import { FlowChainGroup } from './FlowChainGroup';
import { FlowLegend } from './FlowLegend';

export default function TaskFlowView() {
  const root = useUIStore(s => s.flowRootId);
  const activeTaskId = useUIStore(s => s.activeTaskId);
  const tasksRevision = useTaskStore(s => s.tasks);
  const lists = useListStore(s => s.lists);
  const groups = useListStore(s => s.projectGroups);
  const today = useLocalDay();
  const [period, setPeriod] = useState<''|'week'|'month'|'year'>('');
  const [periodDate, setPeriodDate] = useState(today);
  const [timeField, setTimeField] = useState<TimeField>('plannedDate');
  const [listId, setListId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [items, setItems] = useState<Task[]>([]);
  const [externalIds,setExternalIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [unfinishedOnly, setUnfinishedOnly] = useState(false);
  const [compact, setCompact] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    const scope = root ? { rootId: root } : listId ? { listId } : groupId ? { groupId } : {};
    void window.electronAPI.features.flow(scope).then(result => { if (live) {setItems(result.tasks);setExternalIds(result.externalIds);} })
      .catch(e => { if (live) setError(String((e as Error).message ?? e)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [root, listId, groupId, tasksRevision]);
  useEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    const measure = () => setNarrow(element.clientWidth - 50 < 720);
    const observer = new ResizeObserver(measure);
    observer.observe(element); measure();
    return () => observer.disconnect();
  }, []);
  const graph = useMemo(() => buildFlowGraph(items), [items]);
  const range = useMemo(()=>period ? flowPeriodRange(period, periodDate || today) : null,[period,periodDate,today]);
  const chains = useMemo(() => graph.chains.filter(chain => (!unfinishedOnly || chain.stepCount > countFinished(chain.root)) && (!range || (chain.nodes ?? [chain.root]).some(node=>{const day=dateDay(node.task[timeField]);return day && day>=range.from && day<=range.to;}))), [graph, unfinishedOnly, range, timeField]);
  const subtaskIds = useMemo(() => items.filter(task => task.subtasks?.length).map(task => task.id), [items]);
  const allExpanded = subtaskIds.length > 0 && subtaskIds.every(id => expandedIds.has(id));
  function toggleExpand(id: string) {
    setExpandedIds(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  function selectTask(id: string) { useUIStore.getState().selectTask(id); }
  function copyId(id: string) {
    setActionError('');
    void window.electronAPI.tasks.copyId(id).then(() => setCopiedId(id)).catch(e => setActionError(String((e as Error).message ?? e)));
  }
  async function toggleSubtask(id: string) {
    setActionError('');
    try {
      const updated = await window.electronAPI.subtasks.toggle(id);
      // Publish an immutable revision using the existing store; the normal flow fetch refreshes the view.
      const store = useTaskStore.getState();
      const task = store.tasks.find(task => task.id === updated.taskId) ?? items.find(task => task.id === updated.taskId);
      if (task) store.setTask({ ...task, subtasks: (task.subtasks ?? []).map(subtask => subtask.id === updated.id ? updated : subtask) });
    } catch (e) { setActionError(String((e as Error).message ?? e)); }
  }
  return <section className="feature-page flow-page">
    <header className="feature-heading"><div><h2>任务流程总览</h2><p>{root ? '当前任务关联的前后步骤' : '前置任务 → 后续任务；点击节点查看详情'}</p></div></header>
    <div className="feature-toolbar flow-toolbar">
      {!root && <>
        <select aria-label="筛选项目组" value={groupId} onChange={e => { setGroupId(e.target.value); setListId(''); }}><option value="">全部项目组</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select>
        <select aria-label="筛选项目" value={listId} onChange={e => setListId(e.target.value)}><option value="">全部项目</option><option value="inbox">无项目</option>{lists.filter(list => list.id !== 'inbox' && (!groupId || list.groupId === groupId)).map(list => <option key={list.id} value={list.id}>{list.name}</option>)}</select>
      </>}
      <label>时间范围 <select aria-label="流程时间范围" value={period} onChange={e=>setPeriod(e.target.value as typeof period)}><option value="">全部时间</option><option value="week">周</option><option value="month">月</option><option value="year">年</option></select></label>
      {period && <><label>定位日期 <input aria-label="流程定位日期" type="date" value={periodDate} onChange={e=>setPeriodDate(e.target.value)}/></label><label>按时间 <select aria-label="流程时间字段" value={timeField} onChange={e=>setTimeField(e.target.value as TimeField)}><option value="plannedDate">计划日期</option><option value="dueDate">截止日期</option><option value="completedAt">完成日期</option></select></label><span role="status">{range?.from} 至 {range?.to} · 保留关联流程</span></>}
      <button type="button" className="flow-toggle" aria-pressed={allExpanded} disabled={!subtaskIds.length}
        onClick={() => setExpandedIds(allExpanded ? new Set() : new Set(subtaskIds))}>{allExpanded ? '收起全部子任务' : '展开全部子任务'}</button>
      <button type="button" className="flow-toggle" aria-pressed={unfinishedOnly} onClick={() => setUnfinishedOnly(value => !value)}>仅看未完成流程</button>
      <button type="button" className="flow-toggle" aria-pressed={compact} onClick={() => setCompact(value => !value)}>紧凑模式</button>
      <FlowLegend />
    </div>
    {actionError && <p role="alert">{actionError}</p>}
    <div ref={contentRef} className="flow-content" aria-busy={loading}>
      {loading && !items.length ? <p role="status">正在加载任务链…</p> : error ? <p role="alert">{error}</p> : chains.length ? chains.map(chain =>
        <FlowChainGroup key={chain.rootId} chain={chain} externalIds={externalIds} expandedIds={expandedIds} activeTaskId={activeTaskId} copiedId={copiedId}
          compact={compact} narrow={narrow} onSelect={selectTask} onToggleExpand={toggleExpand} onCopyId={copyId} onToggleSubtask={toggleSubtask}
          onOpenPredecessor={id => {
            if (root) useUIStore.getState().setFlowRoot(null);
            if (listId || groupId) { setListId(''); setGroupId(''); }
            else selectTask(id);
          }} />) : <p>暂无任务链</p>}
    </div>
  </section>;
}

function countFinished(root: import('./flowGraph').FlowNode): number {
  let count = 0;
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.state === 'done' || node.state === 'canceled') count++;
    pending.push(...node.children);
  }
  return count;
}

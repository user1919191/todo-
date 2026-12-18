import { Pagination, usePagination } from '../../components/Pagination';
import { matchesFlow } from './flow-filters';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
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
  const [search,setSearch]=useState('');
  const nameQuery=useDeferredValue(search);
  const [from,setFrom]=useState(''),[to,setTo]=useState('');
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
  const chains = useMemo(() => graph.chains.filter(chain => (!unfinishedOnly || chain.stepCount > countFinished(chain.root)) && matchesFlow(chain,nameQuery,from,to)), [graph, unfinishedOnly, nameQuery, from, to]);
  const pagination = usePagination(chains.length, 6, JSON.stringify([root, listId, groupId, unfinishedOnly, nameQuery, from, to]));
  const visibleChains = chains.slice((pagination.page - 1) * pagination.pageSize, pagination.page * pagination.pageSize);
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
      <label className="flow-name-search">流程名称<input type="search" aria-label="搜索流程名称" placeholder="输入名称搜索流程" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <div className="flow-date-range" role="group" aria-label="流程日期范围"><label>开始日期<input aria-label="流程开始日期" type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label><span aria-hidden="true">—</span><label>结束日期<input aria-label="流程结束日期" type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label></div>
      <button type="button" className="flow-toggle" onClick={()=>{setSearch('');setFrom('');setTo('');setGroupId('');setListId('');setUnfinishedOnly(false);}}>清空筛选</button>
      <button type="button" className="flow-toggle" aria-pressed={allExpanded} disabled={!subtaskIds.length}
        onClick={() => setExpandedIds(allExpanded ? new Set() : new Set(subtaskIds))}>{allExpanded ? '收起全部子任务' : '展开全部子任务'}</button>
      <button type="button" className="flow-toggle" aria-pressed={unfinishedOnly} onClick={() => setUnfinishedOnly(value => !value)}>仅看未完成流程</button>
      <button type="button" className="flow-toggle" aria-pressed={compact} onClick={() => setCompact(value => !value)}>紧凑模式</button>
      <FlowLegend />
    </div>
    <div className="flow-filter-summary" role="status">匹配 {chains.length} 个流程{(from||to)&&' · 按计划日期筛选，保留关联任务'}</div>
    {from&&to&&from>to&&<p className="inline-error" role="alert">开始日期不能晚于结束日期。</p>}
    {actionError && <p role="alert">{actionError}</p>}
    <div ref={contentRef} className="flow-content" aria-busy={loading}>
      {loading && !items.length ? <p role="status">正在加载任务链…</p> : error ? <p role="alert">{error}</p> : chains.length ? visibleChains.map(chain =>
        <FlowChainGroup key={chain.rootId} chain={chain} externalIds={externalIds} expandedIds={expandedIds} activeTaskId={activeTaskId} copiedId={copiedId}
          compact={compact} narrow={narrow} onSelect={selectTask} onToggleExpand={toggleExpand} onCopyId={copyId} onToggleSubtask={toggleSubtask}
          onOpenPredecessor={id => {
            if (root) useUIStore.getState().setFlowRoot(null);
            if (listId || groupId) { setListId(''); setGroupId(''); }
            else selectTask(id);
          }} />) : <p>暂无任务链</p>}
    </div>
    <Pagination label="流程总览" total={chains.length} sizes={[6, 10]} pagination={pagination} />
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

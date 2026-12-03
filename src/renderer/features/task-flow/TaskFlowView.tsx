import { useEffect, useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import { useListStore } from '../navigation/listStore';
import { useUIStore } from '../settings/uiStore';
import type { Task } from '../../../../types/models';
import { useTaskStore } from '../tasks/store';
export default function TaskFlowView() {
  const root = useUIStore(s => s.flowRootId);
  const tasksRevision=useTaskStore(s=>s.tasks);
  const lists = useListStore(s => s.lists);
  const groups = useListStore(s => s.projectGroups);
  const [listId, setListId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [items, setItems] = useState<Task[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    const scope = root ? { rootId: root } : listId ? { listId } : groupId ? { groupId } : {};
    void window.electronAPI.features.flow(scope).then(result => { if (live) setItems(result.tasks); }).catch(e => { if (live) setError(String((e as Error).message ?? e)); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [root, listId, groupId,tasksRevision]);
  const tree = useMemo(() => {
    const ids = new Set(items.map(task => task.id));
    const children = new Map<string, Task[]>();
    for (const task of items) if (task.predecessorId && ids.has(task.predecessorId)) {
      const branch = children.get(task.predecessorId) ?? [];
      branch.push(task); children.set(task.predecessorId, branch);
    }
    const roots = items.filter(task => !task.predecessorId || !ids.has(task.predecessorId));
    return { roots, children };
  }, [items]);
  function render(task: Task): React.ReactNode {
    return <li key={task.id}>
      <div className="flow-node-row">
        <div className="flow-node-shell"><button type="button" className="flow-node" onClick={() => useUIStore.getState().selectTask(task.id)}>
          <strong>{task.title}</strong>
          <span>{task.status === 'done' ? '已完成' : task.status === 'canceled' ? '已取消' : task.workflowStage === 'doing' ? '进行中' : task.workflowStage === 'review' ? '待验收' : '待办'}</span>
          {task.plannedDate && <span>计划 {task.plannedDate}</span>}
          {task.estimatedMinutes && <span>预计 {task.estimatedMinutes} 分钟</span>}
          <span title={task.id}>ID {task.id.slice(0,8)}…</span>
        </button><button type="button" className="flow-node-copy" aria-label={'复制任务 ID：'+task.title} title="复制完整任务 ID" onClick={() => void window.electronAPI.tasks.copyId(task.id).then(() => setCopiedId(task.id))}><Copy size={15}/>{copiedId===task.id&&<span className="sr-only">已复制</span>}</button></div>
        {!!task.subtasks?.length && <div className="flow-subtask-card" aria-label={task.title + ' 的子任务'}>
          <span className="flow-subtask-card-title">子任务</span>
          <ul>{task.subtasks.map(subtask => <li key={subtask.id} className={subtask.isDone ? 'is-done' : undefined}>{subtask.title}</li>)}</ul>
        </div>}
      </div>
      {!!tree.children.get(task.id)?.length && <ul>{tree.children.get(task.id)!.map(render)}</ul>}
    </li>;
  }
  return <section className="feature-page">
    <header className="feature-heading"><div><h2>任务流程总览</h2><p>{root ? '当前任务关联的前后步骤' : '前置任务 → 后续任务；点击节点查看详情'}</p></div></header>
    {!root && <div className="feature-toolbar">
      <select aria-label="筛选项目组" value={groupId} onChange={e => { setGroupId(e.target.value); setListId(''); }}><option value="">全部项目组</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select>
      <select aria-label="筛选项目" value={listId} onChange={e => setListId(e.target.value)}><option value="">全部项目</option><option value="inbox">无项目</option>{lists.filter(list => list.id !== 'inbox' && (!groupId || list.groupId === groupId)).map(list => <option key={list.id} value={list.id}>{list.name}</option>)}</select>
    </div>}
    {loading ? <p role="status">正在加载任务链…</p> : error ? <p role="alert">{error}</p> : tree.roots.length ? <div className="flow-tree"><ul>{tree.roots.map(render)}</ul></div> : <p>暂无任务链</p>}
  </section>;
}

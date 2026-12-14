import { useRef, useState } from 'react';
import { ArrowUpRight, Calendar, Check, ChevronDown, Clock, Copy, Lock } from 'lucide-react';
import { flowStateLabels, type FlowNode } from './flowGraph';

export interface FlowNodeCardProps {
  node: FlowNode;
  selected: boolean;
  expanded: boolean;
  compact: boolean;
  copied: boolean;
  cycle?: boolean;
  onSelect: (taskId: string) => void;
  onToggleExpand: (taskId: string) => void;
  onCopyId: (taskId: string) => void;
  onToggleSubtask: (subtaskId: string) => Promise<void>;
}

export function FlowNodeCard({ node, selected, expanded, compact, copied, cycle,
  onSelect, onToggleExpand, onCopyId, onToggleSubtask }: FlowNodeCardProps) {
  const { task } = node;
  const [showAll, setShowAll] = useState(false);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const pendingRef = useRef(new Set<string>());
  const toggleRef = useRef<HTMLButtonElement>(null);
  const subtasks = [...(task.subtasks ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  const blockedText = node.blockedReason === 'predecessor-canceled' ? '前置已取消' : '等待前置完成';
  async function toggleSubtask(id: string) {
    if (pendingRef.current.has(id)) return;
    pendingRef.current.add(id); setPending(new Set(pendingRef.current));
    try { await onToggleSubtask(id); }
    finally { pendingRef.current.delete(id); setPending(new Set(pendingRef.current)); }
  }
  return <article className={['flow-node', selected && 'is-selected', node.blocked && 'is-blocked',
    node.state === 'canceled' && 'is-canceled', cycle && 'is-cycle', compact && 'is-compact'].filter(Boolean).join(' ')}
    data-state={node.state} data-task-id={task.id}
    aria-label={`${task.title}，${flowStateLabels[node.state]}${node.blocked ? '，' + blockedText : ''}${cycle ? '，依赖成环' : ''}`}
    onClick={() => onSelect(task.id)}
    onKeyDown={event => {
      if (event.key === 'Escape' && expanded) {
        event.stopPropagation(); onToggleExpand(task.id); toggleRef.current?.focus();
      }
    }}>
    <button type="button" className="flow-node-main" onClick={event => { event.stopPropagation(); onSelect(task.id); }}
      aria-label={`打开任务详情：${task.title}，${flowStateLabels[node.state]}${node.blocked ? `，${blockedText}，前置任务：${node.predecessorTitle}，未完成` : ''}`}>
      <span className="flow-node-head"><i className="flow-node-dot" aria-hidden="true" />
        <span className="flow-node-state">{flowStateLabels[node.state]}</span>
        {node.blocked ? <span className="flow-node-badge is-blocked"><Lock size={12} aria-hidden="true" />{blockedText}</span>
          : node.ready ? <span className="flow-node-badge is-ready">可开始</span> : null}
      </span>
      <strong className="flow-node-title" title={task.title}>{task.title}</strong>
      {(task.isArchived || task.listArchived || task.deletedAt) && <span className="flow-node-meta">{task.deletedAt?'已移入回收站':'已归档'} · 前置不可用</span>}
      {!compact && (task.plannedDate || task.estimatedMinutes != null) && <span className="flow-node-meta">
        {task.plannedDate && <span><Calendar size={12} aria-hidden="true" />{task.plannedDate.slice(5)}</span>}
        {task.estimatedMinutes != null && <span><Clock size={12} aria-hidden="true" />{task.estimatedMinutes} 分钟</span>}
      </span>}
      {!!node.predecessorCount && <span className="flow-node-meta">前置 {node.predecessorCount-(node.unmetCount??0)}/{node.predecessorCount} 已满足</span>}
      {node.blocked && <span className="sr-only">前置任务：{node.predecessorTitle}，未完成</span>}
      {cycle && <span className="flow-cycle-label">依赖成环</span>}
    </button>
    <div className="flow-node-actions" onClick={event => event.stopPropagation()}>
      <button type="button" aria-label={'复制任务 ID：' + task.title} title="复制完整任务 ID" onClick={() => onCopyId(task.id)}><Copy size={13} aria-hidden="true" /></button>
      <button type="button" aria-label={'打开任务详情：' + task.title} onClick={() => onSelect(task.id)}><ArrowUpRight size={14} aria-hidden="true" /></button>
    </div>
    <span className="sr-only" role="status">{copied ? '已复制' : ''}</span>
    {!!node.subtaskTotal && <div className={'flow-subtasks' + (node.subtaskDone === node.subtaskTotal ? ' is-complete' : '')} onClick={event => event.stopPropagation()}>
      <button ref={toggleRef} type="button" className="flow-subtasks-toggle" aria-expanded={expanded}
        aria-controls={'flow-subtasks-' + task.id} aria-label={`${task.title} 的子任务，已完成 ${node.subtaskDone}/${node.subtaskTotal}`}
        onClick={() => onToggleExpand(task.id)}>
        <span>子任务</span><span className="flow-subtasks-bar" aria-hidden="true"><i style={{ width: `${node.subtaskDone / node.subtaskTotal * 100}%` }} /></span>
        <span className="flow-subtasks-count">{node.subtaskDone}/{node.subtaskTotal}</span><ChevronDown size={12} aria-hidden="true" />
      </button>
      <div className={'flow-subtasks-reveal' + (expanded ? ' is-expanded' : '')} {...(!expanded ? { inert: '' } : {})}>
        <div className="flow-subtasks-content">
          <ul id={'flow-subtasks-' + task.id} className="flow-subtasks-list" role="group" aria-label={task.title + ' 的子任务'}>
            {(showAll ? subtasks : subtasks.slice(0, 5)).map(subtask => <li key={subtask.id} className={subtask.isDone ? 'is-done' : undefined}>
              <button type="button" role="checkbox" aria-checked={subtask.isDone} aria-label={'完成子任务：' + subtask.title}
                disabled={pending.has(subtask.id)} className={'flow-subtask-check' + (subtask.isDone ? ' is-done' : '')}
                onClick={() => void toggleSubtask(subtask.id)}>{subtask.isDone && <Check size={10} aria-hidden="true" />}</button>
              <span>{subtask.title}</span>
            </li>)}
          </ul>
          {!showAll && subtasks.length > 5 && <button type="button" className="flow-subtasks-more" onClick={() => setShowAll(true)}>还有 {subtasks.length - 5} 项</button>}
        </div>
      </div>
    </div>}
  </article>;
}

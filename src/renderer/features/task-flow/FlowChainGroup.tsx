import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FlowChain } from './flowGraph';
import { layoutFlowChain } from './flowLayout';
import { FlowNodeCard, type FlowNodeCardProps } from './FlowNodeCard';
import { FlowConnector } from './FlowConnector';

interface Props extends Pick<FlowNodeCardProps, 'onSelect' | 'onToggleExpand' | 'onCopyId' | 'onToggleSubtask'> {
  chain: FlowChain;
  expandedIds: Set<string>;
  activeTaskId: string | null;
  copiedId: string | null;
  compact: boolean;
  narrow: boolean;
  onOpenPredecessor: (taskId: string) => void;
}
export function FlowChainGroup({ chain, expandedIds, activeTaskId, copiedId, compact, narrow, onOpenPredecessor, ...actions }: Props) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [heights, setHeights] = useState<Map<string, number>>(new Map());
  const vertical = narrow || chain.maxDepth > 6 || compact;
  useLayoutEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    setWidth(element.clientWidth); observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const elements = layerRef.current?.querySelectorAll<HTMLElement>('.flow-node[data-task-id]');
    if (!elements) return;
    const measure = () => {
      const next = new Map<string, number>();
      elements.forEach(element => next.set(element.dataset.taskId!, element.getBoundingClientRect().height));
      setHeights(previous => previous.size === next.size && [...next].every(([id, height]) => Math.abs((previous.get(id) ?? 0) - height) < .5) ? previous : next);
    };
    const observer = new ResizeObserver(measure);
    elements.forEach(element => observer.observe(element)); measure();
    return () => observer.disconnect();
  }, [chain, compact, vertical]);
  const layout = useMemo(() => layoutFlowChain(chain, heights, vertical, compact ? 180 : 248, compact ? 188 : width),
    [chain, heights, vertical, compact, width, expandedIds]);
  const positions = useMemo(() => [...layout.positions].sort((a, b) => vertical ? a.y - b.y : a.x - b.x || a.y - b.y), [layout, vertical]);
  return <section className={'flow-chain' + (vertical ? ' is-vertical' : '')} aria-label={chain.root.task.title + ' 的任务链'}>
    <header className="flow-chain-head"><h3 className="flow-chain-title">{chain.root.task.title}</h3>
      <span className="flow-chain-meta">{chain.stepCount} 步 · {chain.blockedCount} 个被阻塞{chain.branchCount ? ` · ${chain.branchCount} 个分支` : ''}</span>
      {chain.hasCycle && <span className="flow-chain-alert" role="alert">依赖成环，已截断显示</span>}
      {vertical && <span className="flow-chain-meta">{compact ? '紧凑模式' : chain.maxDepth > 6 ? '长链 · 纵向展示' : '窄屏 · 纵向展示'}</span>}
    </header>
    <div ref={canvasRef} className="flow-chain-canvas"><div ref={layerRef} className="flow-chain-layer" style={{ width: layout.width, height: layout.height }}>
      <FlowConnector layout={layout} vertical={vertical} />
      {layout.placeholder && <div className="flow-position" style={{ left: layout.placeholder.x, top: layout.placeholder.y, width: layout.placeholder.width }}>
        <article className="flow-node is-placeholder"><span>前置任务</span><span>不在当前筛选范围</span>
          <button type="button" onClick={() => onOpenPredecessor(chain.root.orphanPredecessorId!)}>放宽筛选查看 ›</button>
        </article>
      </div>}
      {positions.map(position => <div key={position.node.task.id} className="flow-position" style={{ left: position.x, top: position.y, width: position.width }}>
        <FlowNodeCard node={position.node} compact={compact} selected={activeTaskId === position.node.task.id}
          expanded={expandedIds.has(position.node.task.id)} copied={copiedId === position.node.task.id}
          cycle={chain.cycleNodeIds.includes(position.node.task.id)} {...actions} />
      </div>)}
    </div></div>
  </section>;
}

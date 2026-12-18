import { FlowExportDialog } from './FlowExportDialog';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FlowChain } from './flowGraph';
import { layoutFlowDag, type FlowLayout } from './flowLayout';
import { FlowNodeCard, type FlowNodeCardProps } from './FlowNodeCard';
import { FlowConnector } from './FlowConnector';
import { RenameDialog } from '../../components/RenameDialog';

interface Props extends Pick<FlowNodeCardProps, 'onSelect' | 'onToggleExpand' | 'onCopyId' | 'onToggleSubtask'> {
  chain: FlowChain;
  expandedIds: Set<string>;
  activeTaskId: string | null;
  copiedId: string | null;
  compact: boolean;
  narrow: boolean;
  externalIds?: string[];
  onOpenPredecessor: (taskId: string) => void;
}
export function FlowChainGroup({ chain, expandedIds, activeTaskId, copiedId, compact, narrow, externalIds = [], onOpenPredecessor, ...actions }: Props) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [heights, setHeights] = useState<Map<string, number>>(new Map());
  const vertical = false;
  const [zoom,setZoom]=useState(1), [layout,setLayout]=useState<FlowLayout>({positions:[],edges:[],width:1,height:1,placeholder:null});
  const [layoutError,setLayoutError]=useState('');
  const [listMode,setListMode]=useState(false);
  const [renaming,setRenaming]=useState(false);
  const [exporting, setExporting] = useState(false);
  useEffect(()=>{let live=true;setLayoutError('');void layoutFlowDag(chain,heights,compact?180:248).then(next=>{if(live)setLayout(next);}).catch(()=>{if(live)setLayoutError('布局失败，请切换依赖列表查看');});return()=>{live=false;};},[chain,heights,compact]);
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
      elements.forEach(element => next.set(element.dataset.taskId!, element.offsetHeight));
      setHeights(previous => previous.size === next.size && [...next].every(([id, height]) => Math.abs((previous.get(id) ?? 0) - height) < .5) ? previous : next);
    };
    const observer = new ResizeObserver(measure);
    elements.forEach(element => observer.observe(element)); measure();
    return () => observer.disconnect();
  }, [chain, compact, vertical, layout.positions.length, listMode]);
  const positions = useMemo(() => [...layout.positions].sort((a, b) => vertical ? a.y - b.y : a.x - b.x || a.y - b.y), [layout, vertical]);
  return <section className={'flow-chain' + (vertical ? ' is-vertical' : '')} aria-label={(chain.name??chain.root.task.title) + ' 的任务链'}>
    {exporting && <FlowExportDialog chain={chain} onClose={() => setExporting(false)} />}
    {renaming&&<RenameDialog title="流程名称" name={chain.name??chain.root.task.title} onSave={name=>window.electronAPI.features.flowRename(chain.rootId,name)} onClose={()=>setRenaming(false)}/>}
    <header className="flow-chain-head"><div className="flow-chain-name"><h3 className="flow-chain-title" title={chain.name??chain.root.task.title}>{chain.name??chain.root.task.title}</h3><button type="button" className="flow-rename" aria-label={'修改流程名称：'+(chain.name??chain.root.task.title)} onClick={()=>setRenaming(true)}>{chain.nodes?.some(n=>n.task.flowName)?'改名':'命名'}</button></div>
      <span className="flow-chain-meta">{chain.stepCount} 个任务 · {chain.blockedCount} 个被阻塞{chain.branchCount ? ` · ${chain.branchCount} 个分支` : ''} · {chain.mergeCount??0} 个汇合</span>
      {chain.hasCycle && <span className="flow-chain-alert" role="alert">依赖成环，已截断显示</span>}
      <div className="flow-canvas-tools"><button type="button" aria-label="缩小流程" onClick={()=>setZoom(z=>Math.max(.25,z-.1))}>−</button><span>{Math.round(zoom*100)}%</span><button type="button" aria-label="放大流程" onClick={()=>setZoom(z=>Math.min(2,z+.1))}>＋</button><button type="button" onClick={()=>setZoom(Math.min(1,(width-16)/layout.width))}>适应画布</button><button type="button" onClick={()=>{setZoom(1);canvasRef.current?.scrollTo({left:0,top:0});}}>重置</button><button type="button" onClick={() => setExporting(true)}>导出 flowchart</button><button type="button" aria-pressed={listMode} onClick={()=>setListMode(v=>!v)}>{listMode?'查看 DAG':'依赖列表'}</button></div>
    </header>
    {layoutError && <p role="alert">{layoutError}</p>}
    {listMode ? <ul className="flow-dependency-summary">{(chain.nodes??[]).map(node=><li key={node.task.id}><button type="button" onClick={()=>actions.onSelect(node.task.id)}>{node.task.title}</button><span>前置：{node.predecessorTitle??'无'} · {node.unmetCount??0} 个未满足</span></li>)}</ul> :
    <div ref={canvasRef} className="flow-chain-canvas"><div ref={layerRef} className="flow-chain-layer" style={{ width: layout.width, height: layout.height, zoom }}>
      <FlowConnector layout={layout} vertical={vertical} />
      {layout.placeholder && <div className="flow-position" style={{ left: layout.placeholder.x, top: layout.placeholder.y, width: layout.placeholder.width }}>
        <article className="flow-node is-placeholder"><span>前置任务</span><span>不在当前筛选范围</span>
          <button type="button" onClick={() => onOpenPredecessor(chain.root.orphanPredecessorId!)}>放宽筛选查看 ›</button>
        </article>
      </div>}
      {positions.map(position => <div key={position.node.task.id} className="flow-position" style={{ left: position.x, top: position.y, width: position.width }}>
        {externalIds.includes(position.node.task.id) && <span className="flow-external-label">范围外任务</span>}
        <FlowNodeCard node={position.node} compact={compact} selected={activeTaskId === position.node.task.id}
          expanded={expandedIds.has(position.node.task.id)} copied={copiedId === position.node.task.id}
          cycle={chain.cycleNodeIds.includes(position.node.task.id)} {...actions} />
      </div>)}
    </div></div>}
  </section>;
}

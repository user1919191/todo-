import ELK, { type ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { FlowChain, FlowNode } from './flowGraph';

export interface FlowPosition { node: FlowNode; x: number; y: number; width: number; height: number }
export interface FlowEdge { from: string; to: string; blocked: boolean; points?: {x:number;y:number}[] }
export interface FlowLayout {
  positions: FlowPosition[]; edges: FlowEdge[]; width: number; height: number;
  placeholder: { x: number; y: number; width: number; height: number } | null;
}

export function layoutFlowChain(chain: FlowChain, heights: ReadonlyMap<string, number>, vertical: boolean,
  nodeWidth: number, availableWidth: number): FlowLayout {
  const nodes: FlowNode[] = [];
  const pending = [chain.root];
  while (pending.length) {
    const node = pending.pop()!; nodes.push(node);
    for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i]);
  }
  const orphan = !!chain.root.orphanPredecessorId;
  const positions: FlowPosition[] = [];
  const edges: FlowEdge[] = [];
  for (const node of nodes) for (const child of node.children) edges.push({ from: node.task.id, to: child.task.id, blocked: node.task.status !== 'done' });
  if (vertical) {
    const width = Math.max(nodeWidth, availableWidth - 8);
    let y = orphan ? 128 + 56 : 4;
    for (const node of nodes) {
      const height = heights.get(node.task.id) ?? 128;
      positions.push({ node, x: 4, y, width, height }); y += height + 56;
    }
    return { positions, edges, width: width + 8, height: y - 52,
      placeholder: orphan ? { x: 4, y: 4, width, height: 128 } : null };
  }
  const subtreeHeights = new Map<string, number>();
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    subtreeHeights.set(node.task.id, Math.max(heights.get(node.task.id) ?? 128,
      node.children.reduce((sum, child) => sum + subtreeHeights.get(child.task.id)!, 0) + Math.max(0, node.children.length - 1) * 20));
  }
  const offsets = new Map<string, number>([[chain.rootId, 4]]);
  const shift = orphan ? 168 + 56 : 0;
  for (const node of nodes) {
    const height = heights.get(node.task.id) ?? 128;
    const top = offsets.get(node.task.id)!;
    const y = node.children.length > 1 ? top + (subtreeHeights.get(node.task.id)! - height) / 2 : top;
    positions.push({ node, x: 4 + shift + node.depth * (nodeWidth + 56), y, width: nodeWidth, height });
    let childTop = node.children.length === 1 ? y : top;
    for (const child of node.children) {
      offsets.set(child.task.id, childTop);
      childTop += subtreeHeights.get(child.task.id)! + 20;
    }
  }
  return { positions, edges, width: 8 + shift + chain.maxDepth * (nodeWidth + 56) + nodeWidth,
    height: Math.max(...positions.map(position => position.y + position.height)) + 4,
    placeholder: orphan ? { x: 4, y: positions[0].y, width: 168, height: 128 } : null };
}

const elk = new ELK();
export async function layoutFlowDag(chain:FlowChain, heights:ReadonlyMap<string,number>, nodeWidth:number):Promise<FlowLayout> {
 const nodes=chain.nodes??[chain.root], cycles=new Set(chain.cycleNodeIds);
 const edges=(chain.edges??[]).filter(e=>!(cycles.has(e.from)&&cycles.has(e.to)));
 const result:ElkNode=await elk.layout<ElkNode>({id:'flow',layoutOptions:{'elk.algorithm':'layered','elk.direction':'RIGHT','elk.edgeRouting':'ORTHOGONAL','elk.spacing.nodeNode':'28','elk.layered.spacing.nodeNodeBetweenLayers':'72','elk.padding':'[top=12,left=12,bottom=12,right=12]'},
  children:nodes.map(node=>({id:node.task.id,width:nodeWidth,height:heights.get(node.task.id)??150})),
  edges:edges.map((edge,index)=>({id:String(index),sources:[edge.from],targets:[edge.to]}))});
 const byId=new Map(nodes.map(node=>[node.task.id,node]));
 return {positions:(result.children??[]).map(n=>({node:byId.get(n.id)!,x:n.x??0,y:n.y??0,width:n.width??nodeWidth,height:n.height??150})),
  edges:edges.map((edge,index)=>{const section=result.edges?.find(e=>e.id===String(index))?.sections?.[0];return {...edge,points:section?[section.startPoint,...section.bendPoints??[],section.endPoint]:undefined};}),
  width:result.width??nodeWidth,height:result.height??150,placeholder:null};
}

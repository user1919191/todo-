import type { FlowChain, FlowNode } from './flowGraph';

export interface FlowPosition { node: FlowNode; x: number; y: number; width: number; height: number }
export interface FlowEdge { from: string; to: string; blocked: boolean }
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

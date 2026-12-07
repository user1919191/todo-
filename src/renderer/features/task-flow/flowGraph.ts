import type { Task } from '../../../../types/models';

export type FlowState = 'done' | 'canceled' | 'doing' | 'review' | 'todo';
export const flowStateLabels: Record<FlowState, string> = {
  done: '已完成', canceled: '已取消', doing: '进行中', review: '待验收', todo: '待办',
};
export interface FlowNode {
  task: Task;
  depth: number;
  state: FlowState;
  blocked: boolean;
  blockedReason: 'predecessor-open' | 'predecessor-canceled' | null;
  ready: boolean;
  predecessorTitle: string | null;
  orphanPredecessorId: string | null;
  subtaskDone: number;
  subtaskTotal: number;
  children: FlowNode[];
}
export interface FlowChain {
  rootId: string;
  root: FlowNode;
  stepCount: number;
  blockedCount: number;
  branchCount: number;
  maxDepth: number;
  hasCycle: boolean;
  cycleNodeIds: string[];
}
const compareTasks = (a: Task, b: Task) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);

export function buildFlowGraph(items: Task[]): { chains: FlowChain[]; cycleNodeIds: Set<string> } {
  const byId = new Map(items.map(task => [task.id, task]));
  const cycleNodeIds = new Set<string>();
  const visited = new Set<string>();
  // Complete every walk before starting the next, so a shared ancestor cannot look like a cycle.
  for (const task of items) {
    const path: string[] = [];
    const positions = new Map<string, number>();
    let current: string | null = task.id;
    while (current && byId.has(current) && !visited.has(current)) {
      const index = positions.get(current);
      if (index !== undefined) {
        path.slice(index).forEach(id => cycleNodeIds.add(id));
        break;
      }
      positions.set(current, path.length);
      path.push(current);
      const next: string | null = byId.get(current)!.predecessorId;
      current = next === current ? null : next;
    }
    path.forEach(id => visited.add(id));
  }
  const nodes = new Map<string, FlowNode>();
  for (const task of items) {
    const predecessor = task.predecessorId === task.id ? undefined : byId.get(task.predecessorId ?? '');
    const state: FlowState = task.status === 'done' || task.status === 'canceled' ? task.status
      : task.workflowStage === 'doing' || task.workflowStage === 'review' ? task.workflowStage : 'todo';
    const blocked = !!predecessor && predecessor.status !== 'done';
    nodes.set(task.id, {
      task, depth: 0, state, blocked,
      blockedReason: blocked ? predecessor!.status === 'canceled' ? 'predecessor-canceled' : 'predecessor-open' : null,
      ready: !blocked && state === 'todo', predecessorTitle: predecessor?.title ?? null,
      orphanPredecessorId: task.predecessorId && !predecessor ? task.predecessorId : null,
      subtaskDone: task.subtasks?.filter(subtask => subtask.isDone).length ?? 0,
      subtaskTotal: task.subtasks?.length ?? 0, children: [],
    });
  }
  const roots: FlowNode[] = [];
  for (const node of nodes.values()) {
    const parent = nodes.get(node.task.predecessorId ?? '');
    // Only cut incoming edges to cycle members; retain their non-cyclic descendants.
    if (!parent || parent === node || cycleNodeIds.has(node.task.id)) roots.push(node);
    else parent.children.push(node);
  }
  for (const node of nodes.values()) node.children.sort((a, b) => compareTasks(a.task, b.task));
  roots.sort((a, b) => compareTasks(a.task, b.task));
  const chains = roots.map(root => {
    const chain: FlowChain = { rootId: root.task.id, root, stepCount: 0, blockedCount: 0,
      branchCount: 0, maxDepth: 0, hasCycle: cycleNodeIds.has(root.task.id),
      cycleNodeIds: cycleNodeIds.has(root.task.id) ? [root.task.id] : [] };
    const pending = [root];
    while (pending.length) {
      const node = pending.pop()!;
      chain.stepCount++;
      chain.blockedCount += Number(node.blocked);
      chain.branchCount += Number(node.children.length > 1);
      chain.maxDepth = Math.max(chain.maxDepth, node.depth);
      for (const child of node.children) { child.depth = node.depth + 1; pending.push(child); }
    }
    return chain;
  });
  return { chains, cycleNodeIds };
}

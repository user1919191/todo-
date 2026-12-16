import type { Task } from '../../types/models';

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
  predecessorCount?: number;
  unmetCount?: number;
}
export interface FlowChain {
  name?: string;
  rootId: string;
  nodes?: FlowNode[];
  edges?: {from:string;to:string;blocked:boolean}[];
  roots?: string[];
  mergeCount?: number;
  root: FlowNode;
  stepCount: number;
  blockedCount: number;
  branchCount: number;
  maxDepth: number;
  hasCycle: boolean;
  cycleNodeIds: string[];
}
const compareTasks = (a: Task, b: Task) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

export const predecessorIds = (task: Task): string[] => task.predecessorIds ?? (task.predecessorId ? [task.predecessorId] : []);
export function buildFlowGraph(items: Task[]): { chains: FlowChain[]; cycleNodeIds: Set<string> } {
 const byId = new Map(items.map(t=>[t.id,t]));
 const cycleNodeIds=new Set<string>(), done=new Set<string>(), active:string[]=[];
 function visit(id:string){
  const index=active.indexOf(id);if(index>=0){active.slice(index).forEach(id=>cycleNodeIds.add(id));return;}
  if(done.has(id))return;active.push(id);
  for(const parent of predecessorIds(byId.get(id)!))if(byId.has(parent))visit(parent);
  active.pop();done.add(id);
 }
 for(const task of items)visit(task.id);
 const nodes=new Map<string,FlowNode>();
 for(const task of items){
  const parents=predecessorIds(task), sources=parents.map(id=>byId.get(id));
  const state:FlowState=task.status==='done'||task.status==='canceled'?task.status:task.workflowStage;
  const missing=sources.filter(t=>!t||t.status!=='done'||t.isArchived||t.listArchived||t.deletedAt);
  const blocked=missing.length>0 && state!=='done' && state!=='canceled';
  nodes.set(task.id,{task,depth:0,state,blocked,blockedReason:blocked?(missing.some(t=>t?.status==='canceled')?'predecessor-canceled':'predecessor-open'):null,
   ready:!missing.length&&state==='todo',predecessorTitle:sources.map(t=>t?.title??'不可用前置').join('、')||null,
   orphanPredecessorId:parents.find(id=>!byId.has(id))??null,subtaskDone:task.subtasks?.filter(s=>s.isDone).length??0,subtaskTotal:task.subtasks?.length??0,children:[],
   predecessorCount:parents.length,unmetCount:missing.length});
 }
 const outgoing=new Map<string,string[]>(), adjacent=new Map<string,Set<string>>();
 const edges:{from:string;to:string;blocked:boolean}[]=[];
 for(const task of [...items].sort(compareTasks))for(const parent of predecessorIds(task))if(byId.has(parent)){
  const values=outgoing.get(parent)??[];values.push(task.id);outgoing.set(parent,values);
  edges.push({from:parent,to:task.id,blocked:byId.get(parent)!.status!=='done'||!!byId.get(parent)!.deletedAt||byId.get(parent)!.isArchived||!!byId.get(parent)!.listArchived});
  for(const [a,b]of [[parent,task.id],[task.id,parent]]){const set=adjacent.get(a)??new Set();set.add(b);adjacent.set(a,set);}
 }
 const seen=new Set<string>(),chains:FlowChain[]=[];
 for(const task of [...items].sort(compareTasks)){
  if(seen.has(task.id))continue;
  const ids=[task.id];seen.add(task.id);
  for(let i=0;i<ids.length;i++)for(const id of adjacent.get(ids[i])??[])if(!seen.has(id)){seen.add(id);ids.push(id);}
  const members=ids.map(id=>nodes.get(id)!).sort((a,b)=>compareTasks(a.task,b.task)),memberIds=new Set(ids);
  const componentEdges=edges.filter(e=>memberIds.has(e.from)&&memberIds.has(e.to));
  const roots=members.filter(n=>!componentEdges.some(e=>e.to===n.task.id));
  // A spanning forest exists only for compatibility with consumers of the old tree API.
  const attached=new Set<string>();
  const forestRoots=roots.length?roots:[members[0]];
  const queue=[...forestRoots];queue.forEach(n=>attached.add(n.task.id));
  for(let i=0;i<queue.length;i++)for(const id of outgoing.get(queue[i].task.id)??[])if(!attached.has(id)){const child=nodes.get(id)!;attached.add(id);queue[i].children.push(child);queue.push(child);}
  for(const node of members)if(!attached.has(node.task.id)){forestRoots.push(node);attached.add(node.task.id);}
  const root=forestRoots[0];for(const other of forestRoots.slice(1))if(other!==root)root.children.push(other);
  const indegree=new Map(members.map(n=>[n.task.id,componentEdges.filter(e=>e.to===n.task.id).length]));
  const topo=members.filter(n=>indegree.get(n.task.id)===0);
  for(let i=0;i<topo.length;i++)for(const id of outgoing.get(topo[i].task.id)??[]){const child=nodes.get(id)!;child.depth=Math.max(child.depth,topo[i].depth+1);indegree.set(id,indegree.get(id)!-1);if(indegree.get(id)===0)topo.push(child);}
  const cycles=ids.filter(id=>cycleNodeIds.has(id));
  chains.push({name:members.find(n=>n.task.flowName?.trim())?.task.flowName?.trim()??root.task.title,rootId:root.task.id,root,nodes:members,edges:componentEdges,roots:roots.map(n=>n.task.id),stepCount:members.length,blockedCount:members.filter(n=>n.blocked).length,
   branchCount:members.filter(n=>(outgoing.get(n.task.id)?.length??0)>1).length,mergeCount:members.filter(n=>componentEdges.filter(e=>e.to===n.task.id).length>1).length,
   maxDepth:Math.max(...members.map(n=>n.depth)),hasCycle:!!cycles.length,cycleNodeIds:cycles});
 }
 return {chains,cycleNodeIds};
}

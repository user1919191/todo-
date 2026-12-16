import { hydrateTasks, mapRowToTask } from './task-hydration';
import { dbAll, dbRun, dbTransaction } from '../client';
import { settleTaskFocus } from './task-focus';
import { taskRepo } from './tasks.repo';
import { recordUndo } from './task-undo';
import { assertDependencyConfirmation } from './task-planning';
import type { Task,UpdateTaskDto } from '../../../../types/models';
export type BoardColumn='todo'|'doing'|'review'|'done'|'canceled';
export function renameTaskFlow(id:string,name:string):void {
 if(typeof name!=='string'||!name.trim()||name.trim().length>200)throw new Error('流程名称须为 1–200 个字符');
 const {tasks}=taskFlow({rootId:id});
 if(!tasks.length)throw new Error('流程已不存在');
 dbTransaction(()=>{for(const task of tasks)dbRun('UPDATE tasks SET flow_name=?,updated_at=? WHERE id=?',[name.trim(),new Date().toISOString(),task.id]);});
}
export function moveOnBoard(id:string,column:BoardColumn,beforeId:string|null,confirmation?:string) {
 const all=taskRepo.findAll(),task=all.find(t=>t.id===id);if(!task)throw new Error('任务已不存在');
 const patch:UpdateTaskDto=column==='done'||column==='canceled'?{status:column}:{status:'todo',workflowStage:column};
 patch.dependencyConfirmation=confirmation;assertDependencyConfirmation([id],patch);
 const col=(t:Task)=>t.status==='todo'?(t.workflowStage==='review'&&column==='doing'?'doing':t.workflowStage):t.status;
 const targets=all.filter(t=>t.id!==id&&col(t)===column).sort((a,b)=>a.boardOrder-b.boardOrder||a.id.localeCompare(b.id));
 const index=beforeId?targets.findIndex(t=>t.id===beforeId):-1;if(beforeId&&index<0)throw new Error('目标卡片已移动，请重试');
 targets.splice(index<0?targets.length:index,0,task);
 const before=targets.map(t=>({...t})),now=new Date().toISOString();
 dbTransaction(()=>{
  dbRun('UPDATE tasks SET status=?,workflow_stage=?,completed_at=?,updated_at=? WHERE id=?',[patch.status,patch.workflowStage??task.workflowStage,patch.status==='done'?(task.status==='done'?task.completedAt:now):null,now,id]);
  targets.forEach((t,order)=>{if(t.boardOrder!==order)dbRun('UPDATE tasks SET board_order=?,updated_at=? WHERE id=?',[order,now,t.id]);});
  if(column==='done')settleTaskFocus([id]);
 });
 const ids=new Set(targets.map(t=>t.id)),tasks=taskRepo.findAll().filter(t=>ids.has(t.id));
 return {tasks,undo:recordUndo(before,tasks)};
}
export function taskFlow(scope:{rootId?:string;listId?:string;groupId?:string}) {
 const active=taskRepo.findAll().filter(t=>!t.listArchived), byId=new Map(active.map(t=>[t.id,t]));
 const adjacent=new Map<string,Set<string>>();
 const linked=new Set<string>();
 for(const task of active){
  if(task.subtasks?.length)linked.add(task.id);
  for(const parent of task.predecessorIds??[]){
   linked.add(task.id);linked.add(parent);
   for(const [a,b] of [[task.id,parent],[parent,task.id]]){const set=adjacent.get(a)??new Set();set.add(b);adjacent.set(a,set);}
  }
 }
 let selected=new Set<string>();
 if(scope.rootId){
  if(!byId.has(scope.rootId))throw new Error('任务已不存在');
  selected.add(scope.rootId);const queue=[scope.rootId];
  for(let i=0;i<queue.length;i++)for(const id of adjacent.get(queue[i])??[]){if(!selected.has(id)){selected.add(id);queue.push(id);}if(selected.size>500)throw new Error('流程超过 500 项，请缩小范围');}
 }else{
  const lists=new Set(scope.groupId?dbAll('SELECT id FROM lists WHERE project_group_id=?',[scope.groupId]).map(l=>l.id):[]);
  selected=new Set(active.filter(t=>linked.has(t.id)&&(scope.listId?t.listId===scope.listId:scope.groupId?lists.has(t.listId):true)).map(t=>t.id));
 }
 const internal=new Set(selected);
 for(const id of internal)for(const other of adjacent.get(id)??[])selected.add(other);
 if(selected.size>500)throw new Error('流程超过 500 项，请缩小范围');
 const tasks:Task[]=[];
 for(const id of selected){
  const raw=byId.has(id)?null:dbAll('SELECT * FROM tasks WHERE id=?',[id])[0];
  const task=byId.get(id)??(raw?hydrateTasks([mapRowToTask(raw)])[0]:null);
  if(task && (linked.has(id) || scope.rootId!==id))tasks.push(task);
 }
 if(tasks.reduce((sum,t)=>sum+(t.predecessorIds?.length??0),0)>2000)throw new Error('流程关系超过 2000 条，请缩小范围');
 return {tasks,externalIds:[...selected].filter(id=>!internal.has(id))};
}

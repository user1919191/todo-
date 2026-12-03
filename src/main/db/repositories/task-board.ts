import { dbAll, dbRun, dbTransaction } from '../client';
import { settleTaskFocus } from './task-focus';
import { taskRepo } from './tasks.repo';
import { recordUndo } from './task-undo';
import { assertDependencyConfirmation } from './task-planning';
import type { Task,UpdateTaskDto } from '../../../../types/models';
export type BoardColumn='todo'|'doing'|'review'|'done'|'canceled';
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
 const all=taskRepo.findAll(),byId=new Map(all.map(t=>[t.id,t]));
 const linked=new Set<string>();for(const task of all){if(task.subtasks?.length)linked.add(task.id);if(task.predecessorId&&byId.has(task.predecessorId)){linked.add(task.id);linked.add(task.predecessorId);}}
 let selected=new Set<string>();
 if(scope.rootId) {
  if(!byId.has(scope.rootId))throw new Error('任务已不存在');
  selected.add(scope.rootId);const queue=[scope.rootId];
  for(let i=0;i<queue.length;i++)for(const t of all)if((t.id===queue[i]&&t.predecessorId)||(t.predecessorId===queue[i])) {
   const id=t.id===queue[i]?t.predecessorId!:t.id;if(byId.has(id)&&!selected.has(id)){selected.add(id);queue.push(id);}if(selected.size>500)throw new Error('任务链超过 500 项，请缩小范围');
  }
 }else {
  const lists=new Set(scope.groupId?dbAll('SELECT id FROM lists WHERE project_group_id=?',[scope.groupId]).map(l=>l.id):[]);
  selected=new Set(all.filter(t=>linked.has(t.id)&&(scope.listId?t.listId===scope.listId:scope.groupId?lists.has(t.listId):true)).map(t=>t.id));
 }
 const internal=new Set(selected);
 for(const t of all)if((selected.has(t.id)&&t.predecessorId&&byId.has(t.predecessorId)))selected.add(t.predecessorId);
 for(const t of all)if(t.predecessorId&&internal.has(t.predecessorId))selected.add(t.id);
 if(selected.size>500)throw new Error('范围超过 500 项，请在项目或任务详情中查看较小任务链');
 return {tasks:all.filter(t=>selected.has(t.id)&&linked.has(t.id)),externalIds:[...selected].filter(id=>!internal.has(id)&&linked.has(id))};
}

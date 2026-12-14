import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { dbAll } from '../db/client';
import { taskRepo } from '../db/repositories/tasks.repo';
import type { ExportRequest } from '../../../types/features';
export async function buildTaskExport(request:ExportRequest, appVersion:string, timeZone:string) {
 const all=taskRepo.findAll({status:'all'}),byId=new Map(all.map(t=>[t.id,t]));
 const selected=new Set(request.ids??all.map(t=>t.id));
 if([...selected].some(id=>!byId.has(id)))throw new Error('导出范围含已删除或归档任务，请刷新后重试');
 const initial=selected.size,queue=[...selected];
 for(let cursor=0;cursor<queue.length;cursor++) {
  const task=byId.get(queue[cursor])!;
  for (const predecessorId of task.predecessorIds ?? []) if(!selected.has(predecessorId)) {
   if(!byId.has(predecessorId))throw new Error('前置任务已删除或归档，请先处理依赖：'+task.title);
   selected.add(predecessorId);queue.push(predecessorId);
  }
  if(selected.size>10000)throw new Error('任务超过 10000 项，请缩小范围或使用完整备份');
 }
 let attachments=0,attachmentBytes=0;
 const tasks=[];
 for(const id of [...selected].sort()) {
  const task=byId.get(id)!;
  const files=[];
  if(request.includeAttachments)for(const a of task.attachments??[]) {
   const stat=await fs.promises.stat(a.filePath);
   if(!stat.isFile()||stat.size>16*1024*1024||attachmentBytes+stat.size>32*1024*1024)throw new Error('附件超过导出上限，请关闭附件选项或使用完整备份');
   const data=await fs.promises.readFile(a.filePath);attachmentBytes+=data.length;attachments++;
   files.push({id:a.id,name:a.name,mimeType:a.mimeType,size:data.length,sha256:createHash('sha256').update(data).digest('hex'),contentBase64:data.toString('base64')});
  }
  const {attachments:ignored,tags,reminders,subtasks,deletedAt,isArchived,...fields}=task;
  tasks.push({...fields,listId:task.listId==='inbox'?null:task.listId,tagIds:(tags??[]).map(t=>t.id).sort(),
   subtasks:(subtasks??[]).map(({taskId,...s})=>s),
   reminders:(reminders??[]).map(r=>({id:r.id,remindAt:r.remindAt,method:r.method,isSent:r.isSent})),attachments:files});
 }
 const listIds=new Set(tasks.map(t=>t.listId).filter(Boolean));
 const lists=dbAll('SELECT * FROM lists ORDER BY id').filter(l=>listIds.has(l.id)).map(l=>({id:l.id,name:l.name,color:l.color,groupId:l.project_group_id,sortOrder:l.sort_order,createdAt:l.created_at,updatedAt:l.updated_at}));
 const groups=new Set(lists.map(l=>l.groupId));
 const tagIds=new Set(tasks.flatMap(t=>t.tagIds));
 const rules=new Set(tasks.map(t=>t.repeatRuleId).filter(Boolean));
 const payload={format:'DoListTodo',version:2,exportedAt:new Date().toISOString(),source:{appVersion,timeZone},
 scope:{selectedTaskCount:initial,includedPredecessorCount:selected.size-initial,includeAttachments:request.includeAttachments},
 projectGroups:dbAll('SELECT * FROM project_groups ORDER BY id').filter(g=>groups.has(g.id)).map(g=>({id:g.id,name:g.name,color:g.color,sortOrder:g.sort_order})),lists,
 tags:dbAll('SELECT * FROM tags ORDER BY id').filter(t=>tagIds.has(t.id)),
 repeatRules:dbAll('SELECT * FROM repeat_rules ORDER BY id').filter(r=>rules.has(r.id)).map(({next_run_at,...rule})=>rule),tasks};
 const json=JSON.stringify(payload,null,2)+'\n',bytes=Buffer.byteLength(json);
 if(bytes>64*1024*1024)throw new Error('导出文件超过 64 MiB，请缩小范围');
 return {json,tasks:tasks.length,addedPredecessors:selected.size-initial,attachments,bytes};
}

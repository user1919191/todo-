import { randomUUID } from 'node:crypto';
import { dbAll, dbGet, dbRun } from '../db/client';
import { taskRepo } from '../db/repositories/tasks.repo';
import { validateIpcArgs } from '../ipc/validated-ipc';
import { recordUndo } from '../db/repositories/task-undo';
import { executeOperation } from '../application/operation-receipts';
const sessionId=randomUUID();
function snapshot(ids:string[]) { return ids.map(id=>dbGet('SELECT * FROM tasks WHERE id=?',[id])); }
export function previewBatch(input:{ids:string[];changes:any}) {
  if(!input||!Array.isArray(input.ids)||!input.ids.length||input.ids.length>10000||new Set(input.ids).size!==input.ids.length)throw new Error('批量范围无效');
  validateIpcArgs('tasks:bulkUpdate',[input.ids,input.changes]);
  const before=snapshot(input.ids);if(before.some(t=>!t||t.deleted_at))throw new Error('批量范围包含失效任务');
  const token=randomUUID(),expiresAt=Date.now()+300000;
  dbRun('DELETE FROM agent_pending_actions WHERE expires_at<?',[Date.now()]);
  dbRun('INSERT INTO agent_pending_actions VALUES (?,?,?,?,?)',[token,sessionId,JSON.stringify(input),JSON.stringify(before),expiresAt]);
  return {token,count:input.ids.length,changes:input.changes,items:before.slice(0,20).map(t=>({id:t.id,title:t.title})),expiresAt,requiresLocalConfirmation:true};
}
export function applyPending(token:string) {
  if(typeof token!=='string')throw new Error('确认令牌无效');
  const pending=dbGet('SELECT * FROM agent_pending_actions WHERE token=?',[token]);
  if(!pending||pending.session_id!==sessionId||pending.expires_at<Date.now())throw new Error('预览已过期，请重新生成');
  const input=JSON.parse(pending.payload_json);
  if(JSON.stringify(snapshot(input.ids))!==pending.snapshot_json)throw new Error('任务已变化，请重新预览后确认');
  return executeOperation('confirm:'+token,input,()=>{
    const before=input.ids.map((id:string)=>taskRepo.findById(id)!);
    const tasks=taskRepo.bulkUpdate(input.ids,input.changes);
    dbRun('DELETE FROM agent_pending_actions WHERE token=?',[token]);
    return {name:'tasks_applyBatch',operationId:'confirm:'+token,data:{count:tasks.length,items:tasks.slice(0,20).map(t=>({id:t.id,title:t.title,status:t.status,plannedDate:t.plannedDate}))},undoToken:recordUndo(before,tasks)?.token};
  });
}
export function cancelPending(token:string) { dbRun('DELETE FROM agent_pending_actions WHERE token=? AND session_id=?',[token,sessionId]); }
export function clearPending(){dbRun('DELETE FROM agent_pending_actions');}

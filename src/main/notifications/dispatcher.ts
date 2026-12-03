import { createHash, randomUUID } from 'node:crypto';
import { dbAll, dbGet, dbRun, dbTransaction } from '../db/client';
import { getWebhook, secret } from '../agent/settings';
import { sendFeishu, truncateUtf8, type SendResult } from './feishu-webhook';
import { onApplicationChange } from '../application/events';
import type { ScheduledReminder } from '../../../types/scheduled-reminder';

let timer: NodeJS.Timeout | undefined, busy=false, stopped=false, nextSend=0, epoch=0;
let deferred: {rows:any[];result:SendResult;epoch:number}|undefined;
let unsubscribe:(()=>void)|undefined;
export function deliveryRecords() { return dbAll('SELECT id,kind,title,due_at AS dueAt,state,attempts,next_attempt_at AS nextAttemptAt,last_error AS error FROM reminder_deliveries ORDER BY due_at DESC LIMIT 100'); }
export function invalidateDeliveries() {
  dbRun("UPDATE reminder_deliveries SET state='canceled' WHERE state IN ('queued','rate_limited') AND destination_version<>?", [getWebhook().version]);
  wakeDispatcher();
}
export function startDispatcher() {
  stopped=false;
  deferred=undefined;
  if(dbGet("SELECT id FROM reminder_deliveries WHERE state='sending' LIMIT 1"))dbRun("UPDATE reminder_deliveries SET state='unknown',last_error='应用在发送期间退出，受理状态未知' WHERE state='sending'");
  unsubscribe?.();unsubscribe=onApplicationChange(e => { if (e.topic === 'database.restored') { epoch++; deferred=undefined;wakeDispatcher(); } });
  wakeDispatcher();
}
export function stopDispatcher() { stopped=true; epoch++;deferred=undefined;unsubscribe?.();unsubscribe=undefined;if(timer)clearTimeout(timer); }
export function queueDeliveries(jobs: ScheduledReminder[]) {
  const config = getWebhook(); if (!config.enabled || !config.configured || !jobs.length) return;
  dbTransaction(() => {
    dbRun("DELETE FROM reminder_deliveries WHERE state IN ('accepted','failed','unknown','expired','canceled') AND due_at < ?",[Date.now()-7*86400000]);
    for (const job of jobs) {
      const row = job.kind === 'task' ? dbGet('SELECT t.title,r.remind_at FROM reminders r JOIN tasks t ON t.id=r.task_id WHERE r.id=? AND t.status=\'todo\' AND t.deleted_at IS NULL AND t.is_archived=0',[job.id]) : null;
      if (job.kind === 'task' && (!row || Date.parse(row.remind_at) !== job.dueAt)) continue;
      const id=randomUUID(), offset=config.stagger ? 3000 + createHash('sha256').update(id).digest().readUInt32BE(0)%12001 : 0;
      dbRun('INSERT OR IGNORE INTO reminder_deliveries(id,source_id,occurrence,destination_version,kind,task_id,title,due_at,state,next_attempt_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [id,job.id,String(job.dueAt),config.version,job.kind,job.taskId,truncateUtf8((row?.title ?? job.title ?? '番茄钟到点').replace(/[\u0000-\u001f\u007f]/g,' '),4000),job.dueAt,Date.now()-job.dueAt>300000?'expired':'queued',Date.now()+offset]);
    }
  });
  wakeDispatcher();
}
export function cancelPomodoroDelivery(id: string) { dbRun("UPDATE reminder_deliveries SET state='canceled' WHERE source_id=? AND state IN ('queued','rate_limited')",[id]); }
export function wakeDispatcher() {
  if (timer) clearTimeout(timer); timer=undefined;
  if (stopped || busy) return;
  if(deferred){timer=setTimeout(()=>{timer=undefined;void dispatchDueDeliveries();},Math.max(0,nextSend-Date.now()));return;}
  const row=dbGet("SELECT MIN(next_attempt_at) AS due FROM reminder_deliveries WHERE state IN ('queued','rate_limited')");
  if (row?.due == null) return;
  timer=setTimeout(()=>{ timer=undefined; void dispatchDueDeliveries(); },Math.max(0,Math.max(row.due,nextSend)-Date.now()));
}
function saveOutcome(batch:any[],result:SendResult){
  dbTransaction(()=>batch.forEach(row=> {
    const retry=result.state==='rate_limited' && row.attempts+1<3;
    dbRun('UPDATE reminder_deliveries SET state=?,last_error=?,next_attempt_at=? WHERE id=? AND state=\'sending\'', [result.state==='rate_limited' && !retry ? 'failed' : result.state,result.error??null,Date.now()+Math.max(result.retryAfter??0,row.attempts===0?5000:30000),row.id]);
  }));
}
export async function dispatchDueDeliveries() {
  if (stopped || busy) return; busy=true; const runEpoch=epoch;
  try {
    if(Date.now()<nextSend)return;
    if(deferred){if(deferred.epoch===epoch)saveOutcome(deferred.rows,deferred.result);deferred=undefined;}
    const config=getWebhook(), now=Date.now();
    const rows=dbAll("SELECT * FROM reminder_deliveries WHERE state IN ('queued','rate_limited') AND next_attempt_at<=? ORDER BY next_attempt_at LIMIT 50",[now]);
    const batch: any[]=[]; let text='DoList 到点提醒\n';
    for (const row of rows) {
      let state: string | undefined;
      if (!config.enabled || row.destination_version!==config.version) state='canceled';
      else if (now-row.due_at>300000) state='expired';
      else if (row.kind==='task') {
        const source=dbGet('SELECT r.remind_at,t.status,t.deleted_at,t.is_archived FROM reminders r JOIN tasks t ON t.id=r.task_id WHERE r.id=?',[row.source_id]);
        if (!source || source.status!=='todo' || source.deleted_at || source.is_archived || String(Date.parse(source.remind_at))!==row.occurrence) state='canceled';
      }
      if (state) { dbRun('UPDATE reminder_deliveries SET state=? WHERE id=?',[state,row.id]); continue; }
      const line=`${new Date(row.due_at).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit'})} ${row.title}\n`;
      if (Buffer.byteLength(text+line)>12000 || Buffer.byteLength(JSON.stringify(text+line))>18000) break; text+=line; batch.push(row);
    }
    if (!batch.length) return;
    let url:string,key:string;
    try {url=secret('feishu-url');key=secret('feishu-secret');}
    catch {dbTransaction(()=>batch.forEach(row=>dbRun("UPDATE reminder_deliveries SET state='failed',last_error='凭据无法解密，请重新保存' WHERE id=?",[row.id])));return;}
    dbTransaction(()=>batch.forEach(row=>dbRun("UPDATE reminder_deliveries SET state='sending',attempts=attempts+1 WHERE id=?",[row.id])));
    nextSend=Date.now()+2000; // <= 1/second and 30/minute, even without batching.
    const result=await sendFeishu(url,key,text);
    if (runEpoch!==epoch || stopped) return;
    deferred={rows:batch,result,epoch:runEpoch};saveOutcome(batch,result);deferred=undefined;
  } catch { /* A write lock leaves queued rows intact; sending is never blindly retried. */
    nextSend=Date.now()+5000;
  } finally { busy=false; wakeDispatcher(); }
}

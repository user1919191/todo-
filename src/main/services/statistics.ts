import { dbAll, dbGet } from '../db/client';
import type { HistorySnapshot } from '../db/history';
import type { MetricBucket, MetricTask, StatisticsQuery, StatisticsResult } from '../../../types/features';
import { addLocalDays, dayStart, dayInZone, periodDays, zonedParts } from './local-time';
interface State { snapshot: HistorySnapshot; completion: HistorySnapshot | null; }
export function queryStatistics(query: StatisticsQuery, now = new Date()): StatisticsResult {
 const range=periodDays(query.mode,query.date), start=dayStart(range.from,query.timeZone), end=dayStart(range.to,query.timeZone);
 const cutoff=Math.min(end,now.getTime()+1);
 const coverage=dbGet("SELECT value FROM app_metadata WHERE key='historyAvailableFrom'")?.value ?? now.toISOString();
 const focusFrom=dbGet("SELECT value FROM app_metadata WHERE key='focusAvailableFrom'")?.value ?? now.toISOString();
 const events=dbAll("SELECT * FROM task_events WHERE occurred_at < ? OR kind='baseline' ORDER BY occurred_at,seq",[new Date(Math.max(cutoff,start)).toISOString()]);
 const states=new Map<string,State>();
 for(const event of events) if(event.kind==='baseline') states.set(event.task_id,{snapshot:JSON.parse(event.snapshot_json),completion:event.completion_snapshot_json?JSON.parse(event.completion_snapshot_json):null});
 const current = new Map(dbAll('SELECT id,status,deleted_at,is_archived FROM tasks').map(row=>[row.id,row.deleted_at?'回收站':row.is_archived?'已归档':row.status]));
 let cursor=0;
 function selected(s:HistorySnapshot) { return (!query.listId||s.listId===query.listId) && (query.priority===undefined||s.priority===query.priority) && (!query.tagId || (query.tagId==='__none__'?!s.tags.length:s.tags.some(t=>t.id===query.tagId))); }
 function at(instant:number, from:number) {
  while(cursor<events.length && Date.parse(events[cursor].occurred_at)<instant) { const e=events[cursor++]; states.set(e.task_id,{snapshot:JSON.parse(e.snapshot_json),completion:e.completion_snapshot_json?JSON.parse(e.completion_snapshot_json):null}); }
  const day=dayInZone(instant-1,query.timeZone);
  const result:{created:HistorySnapshot[];completed:HistorySnapshot[];dueOpen:HistorySnapshot[];overdue:HistorySnapshot[]}={created:[],completed:[],dueOpen:[],overdue:[]};
  for(const {snapshot:s,completion} of states.values()) {
   if(Date.parse(s.createdAt)>=instant || s.isArchived || s.deletedAt) continue;
   if(selected(s) && Date.parse(s.createdAt)>=from) result.created.push(s);
   if(s.status==='done' && s.completedAt && Date.parse(s.completedAt)>=from && Date.parse(s.completedAt)<instant && selected(completion??s)) result.completed.push(completion??s);
   if(s.status==='todo' && s.dueDate && selected(s)) {
    const due=dayInZone(s.dueDate,query.timeZone);
    if(due===day) result.dueOpen.push(s); else if(due<day) result.overdue.push(s);
   }
  }
  return result;
 }
 const trends:StatisticsResult['trends']=[];
 const buckets:{start:number;end:number;key:string;label:string}[]=[];
 if(query.mode==='day') {
  for(let t=start;t<end;t+=3600000) {const p=zonedParts(t,query.timeZone);buckets.push({start:t,end:Math.min(end,t+3600000),key:new Date(t).toISOString(),label:String(p.hour).padStart(2,'0')+':'+String(p.minute).padStart(2,'0')});}
 } else for(let d=range.from;d<range.to;d=addLocalDays(d,1)) buckets.push({start:dayStart(d,query.timeZone),end:dayStart(addLocalDays(d,1),query.timeZone),key:d,label:d.slice(5)});
 for(const bucket of buckets) {
  if(bucket.start>=cutoff) {trends.push({key:bucket.key,label:bucket.label,created:null,completed:null,overdue:null});continue;}
  const data=at(Math.min(bucket.end,cutoff),bucket.start);
  trends.push({key:bucket.key,label:bucket.label,created:data.created.length,completed:data.completed.length,overdue:bucket.start<Date.parse(coverage)?null:data.overdue.length});
 }
 const final=at(Math.max(cutoff,start),start), partial=start<Date.parse(coverage);
 const metric=(items:HistorySnapshot[]):MetricTask[]=>items.map(s=>({id:s.id,title:s.title,status:s.status,listId:s.listId,completedAt:s.completedAt,dueDate:s.dueDate,currentStatus:current.get(s.id)??'已删除'}));
 function distribution(kind:'lists'|'tags'|'priorities'):MetricBucket[] {
  const groups=new Map<string,MetricBucket>();
  for(const s of final.completed) {
   const keys=kind==='lists'?[{id:s.listId,name:s.listName}]:kind==='priorities'?[{id:String(s.priority),name:['无优先级','低优先级','中优先级','高优先级'][s.priority]}]:s.tags.length?s.tags:[{id:'__none__',name:'无标签'}];
   for(const item of keys) {const bucket=groups.get(item.id)??{key:item.id,label:item.name,count:0,taskIds:[]};bucket.count++;bucket.taskIds.push(s.id);groups.set(item.id,bucket);}
  }
  return [...groups.values()].sort((a,b)=>b.count-a.count||a.key.localeCompare(b.key));
 }
 const heatmap:StatisticsResult['heatmap']=[];
 for(const s of final.completed) {const p=zonedParts(s.completedAt!,query.timeZone);let cell=heatmap.find(c=>c.day===p.day&&c.hour===p.hour);if(!cell){cell={day:p.day,hour:p.hour,count:0,taskIds:[]};heatmap.push(cell);}cell.count++;cell.taskIds.push(s.id);}
 let focusSeconds:number|null=start<Date.parse(focusFrom)?null:0;
 if(focusSeconds!==null) for(const i of dbAll('SELECT i.*,s.task_id FROM focus_intervals i JOIN focus_sessions s ON s.id=i.session_id WHERE i.started_at < ?',[new Date(Math.max(cutoff,start)).toISOString()])) {
  if(query.listId||query.tagId||query.priority!==undefined) {const s=states.get(i.task_id)?.snapshot;if(!s||!selected(s))continue;}
  focusSeconds+=Math.max(0,Math.min(cutoff,Date.parse(i.ended_at??i.checkpoint_at))-Math.max(start,Date.parse(i.started_at)))/1000;
 }
 const overdue=partial?null:final.overdue.length;
 return {query,from:range.from,to:range.to,asOf:new Date(Math.max(cutoff,start)).toISOString(),version:dbGet('PRAGMA user_version').user_version,coverageFrom:coverage,partial,
 created:final.created.length,completed:final.completed.length,dueOpen:partial?null:final.dueOpen.length,overdue,
 rate:overdue===null||final.completed.length+overdue===0?null:final.completed.length/(final.completed.length+overdue),focusSeconds,
 trends,lists:distribution('lists'),tags:distribution('tags'),priorities:distribution('priorities'),heatmap,
 tasks:{created:metric(final.created),completed:metric(final.completed),dueOpen:partial?[]:metric(final.dueOpen),overdue:partial?[]:metric(final.overdue)}};
}

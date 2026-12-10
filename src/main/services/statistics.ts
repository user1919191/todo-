import { dbAll, dbGet } from '../db/client';
import { snapshotTask, type HistorySnapshot } from '../db/history';
import type { MetricBucket, MetricTask, StatisticsQuery, StatisticsResult } from '../../../types/features';
import { addLocalDays, dayStart, dayInZone, periodDays, zonedParts } from './local-time';
import { explicitTaskInterval,taskDurationSeconds,taskTimelineTime } from '../../../types/task-time';
interface State { snapshot: HistorySnapshot; completion: HistorySnapshot | null; }
type PeriodTasks=Record<'created'|'completed'|'dueOpen'|'overdue',HistorySnapshot[]>;
export function queryStatistics(query: StatisticsQuery, now = new Date()): StatisticsResult {
 const range=periodDays(query.mode,query.date), start=dayStart(range.from,query.timeZone), end=dayStart(range.to,query.timeZone);
 const cutoff=Math.min(end,now.getTime()+1);
 const today=dayInZone(now.getTime(),query.timeZone);
 const liveStart=dayStart(addLocalDays(today,-1),query.timeZone);
 const coverage=dbGet("SELECT value FROM app_metadata WHERE key='historyAvailableFrom'")?.value ?? now.toISOString();
 const focusFrom=dbGet("SELECT value FROM app_metadata WHERE key='focusAvailableFrom'")?.value ?? now.toISOString();
 const events=start>=liveStart?[]:dbAll("SELECT * FROM task_events WHERE occurred_at < ? OR kind='baseline' ORDER BY occurred_at,seq",[new Date(Math.min(Math.max(cutoff,start),liveStart)).toISOString()]);
 const states=new Map<string,State>();
 for(const event of events) if(event.kind==='baseline') states.set(event.task_id,{snapshot:JSON.parse(event.snapshot_json),completion:event.completion_snapshot_json?JSON.parse(event.completion_snapshot_json):null});
 const currentRows = new Map(dbAll('SELECT id,title,status,estimated_minutes,deleted_at,is_archived,time_source,focus_seconds FROM tasks').map(row=>[row.id,row]));
 const current = new Map([...currentRows].map(([id,row])=>[id,row.deleted_at?'回收站':row.is_archived?'已归档':row.status]));
 // Today and yesterday use current task fields, including completed tasks.
 // Older days retain their event and completion records after later edits.
 const liveStates=new Map<string,State>();
 if(cutoff>liveStart)for(const id of currentRows.keys()){
  const task=snapshotTask(id);
  if(task)liveStates.set(id,{snapshot:task,completion:task.status==='done'?task:null});
 }
 let cursor=0;
 function selected(s:HistorySnapshot) { return (!query.listId||s.listId===query.listId) && (query.priority===undefined||s.priority===query.priority) && (!query.tagId || (query.tagId==='__none__'?!s.tags.length:s.tags.some(t=>t.id===query.tagId))); }
 function at(instant:number, from:number,completionEnd=instant):PeriodTasks {
  const live=instant>liveStart;
  const history=live&&from<liveStart?at(liveStart,from):null;
  if(!live)while(cursor<events.length && Date.parse(events[cursor].occurred_at)<instant) { const e=events[cursor++]; states.set(e.task_id,{snapshot:JSON.parse(e.snapshot_json),completion:e.completion_snapshot_json?JSON.parse(e.completion_snapshot_json):null}); }
  const day=dayInZone(instant-1,query.timeZone);
  const result:{created:HistorySnapshot[];completed:HistorySnapshot[];dueOpen:HistorySnapshot[];overdue:HistorySnapshot[]}={created:[...(history?.created??[])],completed:[...(history?.completed??[])],dueOpen:[],overdue:[]};
  const periodStart=live?Math.max(from,liveStart):from;
  for(const {snapshot:s,completion} of (live?liveStates:states).values()) {
   // Live days allow tasks entered later and assigned back to yesterday.
   // Creation metrics still belong to the actual creation time.
   if((!live&&Date.parse(s.createdAt)>=instant) || s.isArchived || s.deletedAt) continue;
   if(selected(s) && Date.parse(s.createdAt)>=periodStart && Date.parse(s.createdAt)<instant) result.created.push(s);
   const completedTask=completion??s,placement=taskTimelineTime(completedTask);
   if(s.status==='done' && placement && Date.parse(placement)>=periodStart && Date.parse(placement)<completionEnd && selected(completedTask)) result.completed.push(completedTask);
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
  if(bucket.start>=cutoff) {
   const completed=dayInZone(bucket.start,query.timeZone)===today
    ?at(bucket.end,bucket.start).completed.length:null;
   trends.push({key:bucket.key,label:bucket.label,created:null,completed,overdue:null});continue;
  }
  const data=at(Math.min(bucket.end,cutoff),bucket.start,bucket.end);
  trends.push({key:bucket.key,label:bucket.label,created:data.created.length,completed:data.completed.length,overdue:bucket.start<Date.parse(coverage)?null:data.overdue.length});
 }
 // A task already marked done may have a deadline later today. Keep it visible
 // at that deadline, while actual focus intervals remain clipped to the clock.
 const final=at(Math.max(cutoff,start),start,Math.min(end,dayStart(addLocalDays(today,1),query.timeZone))), partial=start<Date.parse(coverage);
 const finalStates=cutoff>liveStart?liveStates:states;
 const estimate=(s:HistorySnapshot)=>s.estimatedMinutes??null;
 const metric=(items:HistorySnapshot[]):MetricTask[]=>items.map(s=>({id:s.id,title:s.title,status:s.status,listId:s.listId,listName:s.listName,groupName:s.groupName ?? '未分组',plannedDate:s.plannedDate,estimatedMinutes:estimate(s),completedAt:s.completedAt,dueDate:s.dueDate,workEndedAt:s.workEndedAt??null,currentStatus:current.get(s.id)??'已删除',taskSeconds:taskDurationSeconds(s),focusSeconds:s.focusSeconds??0,totalSeconds:taskDurationSeconds(s)+(s.focusSeconds??0)}));
 const finalDay=dayInZone(Math.max(cutoff,start+1)-1,query.timeZone);
 const unfinished=[...finalStates.values()].map(v=>v.snapshot).filter(s=>(cutoff>liveStart||Date.parse(s.createdAt)<cutoff) && !s.isArchived && !s.deletedAt && s.status==='todo' && selected(s) && (
   (s.plannedDate && s.plannedDate<=finalDay) || (s.dueDate && dayInZone(s.dueDate,query.timeZone)<=finalDay)
 ));
 const activities:StatisticsResult['daily']['activities']=[];
 const addActivity=(id:string,taskId:string|null,title:string,kind:'task'|'focus',from:number,to:number,estimated:boolean)=>{
  const left=Math.max(start,from),right=Math.min(kind==='task'?end:cutoff,to);
  if(Number.isFinite(left)&&Number.isFinite(right)&&right>left) activities.push({id,taskId,title,kind,start:new Date(left).toISOString(),end:new Date(right).toISOString(),estimated});
 };
 if(query.mode==='day') for(const s of final.completed) {
  const duration=taskDurationSeconds(s),anchor=taskTimelineTime(s)!,completed=Date.parse(anchor);
  // Missing estimates are shown as completion markers, never invented as work time.
  const explicit=explicitTaskInterval(s);
  if(explicit)addActivity('task:'+s.id,s.id,s.title,'task',explicit.start,explicit.end,false);
  else if(duration) addActivity('task:'+s.id,s.id,s.title,'task',completed-duration*1000,completed,true);
  else activities.push({id:'task:'+s.id,taskId:s.id,title:s.title,kind:'task',start:anchor,end:anchor,estimated:false});
 }
 function distribution(kind:'lists'|'tags'|'priorities'):MetricBucket[] {
  const groups=new Map<string,MetricBucket>();
  for(const s of final.completed) {
   const keys=kind==='lists'?[{id:s.listId,name:s.listName}]:kind==='priorities'?[{id:String(s.priority),name:['无优先级','低优先级','中优先级','高优先级'][s.priority]}]:s.tags.length?s.tags:[{id:'__none__',name:'无标签'}];
   for(const item of keys) {const bucket=groups.get(item.id)??{key:item.id,label:item.name,count:0,taskIds:[]};bucket.count++;bucket.taskIds.push(s.id);groups.set(item.id,bucket);}
  }
  return [...groups.values()].sort((a,b)=>b.count-a.count||a.key.localeCompare(b.key));
 }
 const heatmap:StatisticsResult['heatmap']=[];
 for(const s of final.completed) {const p=zonedParts(taskTimelineTime(s)!,query.timeZone);let cell=heatmap.find(c=>c.day===p.day&&c.hour===p.hour);if(!cell){cell={day:p.day,hour:p.hour,count:0,taskIds:[]};heatmap.push(cell);}cell.count++;cell.taskIds.push(s.id);}
 let focusSeconds:number|null=start<Date.parse(focusFrom)?null:0;
 let recordedFocusSeconds=0;
 const clock=JSON.parse(dbGet("SELECT value FROM app_metadata WHERE key='pomodoroState'")?.value??'null');
 for(const i of dbAll('SELECT i.*,s.task_id,s.status AS session_status FROM focus_intervals i JOIN focus_sessions s ON s.id=i.session_id WHERE i.started_at < ?',[new Date(Math.max(cutoff,start)).toISOString()])) {
  if(query.listId||query.tagId||query.priority!==undefined) {const source=query.mode==='day'?finalStates:Date.parse(i.started_at)<liveStart?states:liveStates;const s=source.get(i.task_id)?.snapshot;if(!s||!selected(s))continue;}
  const running=i.session_status==='running';
  let intervalEnd=Date.parse(i.ended_at??(running?new Date(Math.max(cutoff,start)).toISOString():i.checkpoint_at));
  if(!i.ended_at&&running&&clock?.status==='running'&&clock.phase==='work'&&clock.currentTaskId===(i.task_id??null))intervalEnd=Math.min(intervalEnd,clock.deadline);
  const seconds=Math.max(0,Math.min(cutoff,intervalEnd)-Math.max(start,Date.parse(i.started_at)))/1000;
  recordedFocusSeconds+=seconds;if(focusSeconds!==null)focusSeconds+=seconds;
  if(query.mode==='day') addActivity('focus:'+i.id,i.task_id,finalStates.get(i.task_id)?.snapshot.title ?? (start>=liveStart?currentRows.get(i.task_id)?.title:undefined) ?? '自由专注','focus',Date.parse(i.started_at),intervalEnd,false);
 }
 const overdue=partial?null:final.overdue.length;
 const boardSnapshots=[...finalStates.values()].map(v=>v.snapshot).filter(s=>!s.isArchived&&!s.deletedAt&&selected(s)&&(
   s.status==='done'?!!taskTimelineTime(s)&&dayInZone(taskTimelineTime(s)!,query.timeZone)===finalDay:
   s.status==='todo'&&(s.plannedDate===finalDay||!!s.dueDate&&dayInZone(s.dueDate,query.timeZone)===finalDay)
 ));
 const boardEstimatedSeconds=boardSnapshots.reduce((sum,s)=>sum+taskDurationSeconds(s),0);
 const boardCompleted=final.completed,boardUnfinished=boardSnapshots.filter(s=>s.status==='todo');
 // Review totals cover the same completed and unfinished tasks shown in the review.
 // Focus intervals are counted once for the day, not again from task lifetime totals.
 const reviewTasks=new Map([...final.completed,...unfinished].map(task=>[task.id,task]));
 const reviewTaskSeconds=[...reviewTasks.values()].reduce((sum,task)=>sum+taskDurationSeconds(task),0);
 return {query,from:range.from,to:range.to,asOf:new Date(Math.max(cutoff,start)).toISOString(),version:dbGet('PRAGMA user_version').user_version,coverageFrom:coverage,partial,
 created:final.created.length,completed:final.completed.length,dueOpen:partial?null:final.dueOpen.length,overdue,
 rate:overdue===null||final.completed.length+overdue===0?null:final.completed.length/(final.completed.length+overdue),focusSeconds,
 trends,lists:distribution('lists'),tags:distribution('tags'),priorities:distribution('priorities'),heatmap,
 tasks:{created:metric(final.created),completed:metric(final.completed),dueOpen:partial?[]:metric(final.dueOpen),overdue:partial?[]:metric(final.overdue)},
 daily:{unfinished:metric(unfinished),rate:final.completed.length+unfinished.length ? final.completed.length/(final.completed.length+unfinished.length) : null,activities:activities.sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id)),estimatedSeconds:reviewTaskSeconds,pomodoroSeconds:recordedFocusSeconds,totalSeconds:reviewTaskSeconds+recordedFocusSeconds},
 board:{estimatedSeconds:boardEstimatedSeconds,pomodoroSeconds:recordedFocusSeconds,totalSeconds:boardEstimatedSeconds+recordedFocusSeconds,completed:metric(boardCompleted),unfinished:metric(boardUnfinished)}};
}

import { planStatisticsResult } from './plan-statistics';
import { dbGet } from '../db/client';
import { statisticsRangeFacts, liveStatisticsFacts, saveStatisticsFacts, type StatisticsFacts } from './statistics-snapshots';
import type { HistorySnapshot } from '../db/history';
import type { MetricBucket, MetricTask, StatisticsQuery, StatisticsResult } from '../../../types/features';
import { addLocalDays, dayStart, dayInZone, periodDays, zonedParts } from './local-time';
import { explicitTaskInterval,taskDurationSeconds,taskTimelineTime } from '../../../types/task-time';
type PeriodTasks=Record<'created'|'completed'|'dueOpen'|'overdue',HistorySnapshot[]>;
export function queryStatistics(query: StatisticsQuery, now = new Date()): StatisticsResult {
 if(query.basis==='plan') {
  const base=queryStatistics({...query,basis:'actual'},now);
  return planStatisticsResult(base,liveStatisticsFacts(now).tasks,query,now);
 }
 const range=periodDays(query.mode,query.date), start=dayStart(range.from,query.timeZone), end=dayStart(range.to,query.timeZone);
 const cutoff=Math.min(end,now.getTime()+1);
 const today=dayInZone(now.getTime(),query.timeZone);
 const liveFrom=addLocalDays(today,-6);
 let live:StatisticsFacts|undefined;
 const currentFacts=()=>live??=liveStatisticsFacts(now,new Date(start).toISOString(),new Date(end).toISOString());
 const loaded=query.basis==='actual'?new Map<string,StatisticsFacts>():statisticsRangeFacts(range.from,range.to,liveFrom,query.timeZone,currentFacts);
 const placementTime=(s:HistorySnapshot)=>query.basis==='actual'?s.completedAt:taskTimelineTime(s);
 function facts(day:string){
  let value=loaded.get(day);
  if(!value){value=currentFacts();loaded.set(day,value);}
  return value;
 }
 const lastDay=dayInZone(Math.max(start+1,cutoff)-1,query.timeZone);
 const lastFacts=facts(lastDay);
 const coverage=lastFacts.coverage;
 const finalStates=new Map(lastFacts.tasks.map(snapshot=>[snapshot.id,{snapshot,completion:snapshot.status==='done'?snapshot:null}]));
 const current=new Map(lastFacts.tasks.map(s=>[s.id,s.deletedAt?'回收站':s.isArchived?'已归档':s.status]));
 function selected(s:HistorySnapshot) { return (!query.groupId||(query.groupId==='__ungrouped__'?!s.groupId:s.groupId===query.groupId)) && (!query.listId||s.listId===query.listId) && (query.priority===undefined||s.priority===query.priority) && (!query.tagId || (query.tagId==='__none__'?!s.tags.length:s.tags.some(t=>t.id===query.tagId))); }
 function at(instant:number, from:number,completionEnd=instant):PeriodTasks {
  const result:PeriodTasks={created:[],completed:[],dueOpen:[],overdue:[]};
  for(let day=dayInZone(from,query.timeZone);day<=dayInZone(Math.max(from+1,instant)-1,query.timeZone);day=addLocalDays(day,1)){
   const left=Math.max(from,dayStart(day,query.timeZone)),right=Math.min(instant,dayStart(addLocalDays(day,1),query.timeZone));
   const completionRight=Math.min(query.basis==='actual'?Math.min(completionEnd,cutoff):completionEnd,dayStart(addLocalDays(day,1),query.timeZone));
   result.dueOpen=[];result.overdue=[];
   for(const s of facts(day).tasks){
    if(s.isArchived||s.deletedAt||!selected(s))continue;
    if(Date.parse(s.createdAt)>=left&&Date.parse(s.createdAt)<right)result.created.push(s);
    const placement=placementTime(s);
    if(s.status==='done'&&placement&&Date.parse(placement)>=left&&Date.parse(placement)<completionRight)result.completed.push(s);
    if(s.status==='todo'&&s.dueDate){const due=dayInZone(s.dueDate,query.timeZone);if(due===day)result.dueOpen.push(s);else if(due<day)result.overdue.push(s);}
   }
  }
  // A date move between frozen/live days must not duplicate a task in a period.
  result.created=[...new Map(result.created.map(s=>[s.id,s])).values()];
  result.completed=[...new Map(result.completed.map(s=>[s.id,s])).values()];
  return result;
 }
 const trends:StatisticsResult['trends']=[];
 const buckets:{start:number;end:number;key:string;label:string}[]=[];
 if(query.mode==='day') {
  for(let t=start;t<end;t+=3600000) {const p=zonedParts(t,query.timeZone);buckets.push({start:t,end:Math.min(end,t+3600000),key:new Date(t).toISOString(),label:String(p.hour).padStart(2,'0')+':'+String(p.minute).padStart(2,'0')});}
 } else for(let d=range.from;d<range.to;d=addLocalDays(d,1)) buckets.push({start:dayStart(d,query.timeZone),end:dayStart(addLocalDays(d,1),query.timeZone),key:d,label:d.slice(5)});
 for(const bucket of buckets) {
  if(bucket.start>=cutoff) {
   const completed=query.basis!=='actual'&&dayInZone(bucket.start,query.timeZone)===today
    ?at(bucket.end,bucket.start).completed.length:null;
   trends.push({key:bucket.key,label:bucket.label,created:null,completed,overdue:null});continue;
  }
  const data=at(Math.min(bucket.end,cutoff),bucket.start,bucket.end);
  trends.push({key:bucket.key,label:bucket.label,created:data.created.length,completed:data.completed.length,overdue:data.overdue.length});
 }
 // A task already marked done may have a deadline later today. Keep it visible
 // at that deadline, while actual focus intervals remain clipped to the clock.
 const final=at(Math.max(cutoff,start),start,Math.min(end,dayStart(addLocalDays(today,1),query.timeZone))), partial=false;
 // Use the same deduplicated membership for totals and chart buckets when a task
 // was moved across a frozen/live boundary. A period rebuild reconciles both days.
 trends.forEach((point,index)=>{
  if(point.completed===null)return;
  const bucket=buckets[index];
  point.completed=final.completed.filter(s=>{const t=Date.parse(placementTime(s)!);return t>=bucket.start&&t<bucket.end;}).length;
 });

 const estimate=(s:HistorySnapshot)=>s.estimatedMinutes??null;
 const metric=(items:HistorySnapshot[]):MetricTask[]=>items.map(s=>({id:s.id,title:s.title,status:s.status,createdAt:s.createdAt,groupId:s.groupId,priority:s.priority,listId:s.listId,listName:s.listName,groupName:s.groupName ?? '未分组',plannedDate:s.plannedDate,estimatedMinutes:estimate(s),completedAt:s.completedAt,dueDate:s.dueDate,workEndedAt:s.workEndedAt??null,workStartedAt:s.workStartedAt??null,startDate:s.startDate??null,currentStatus:current.get(s.id)??s.status,taskSeconds:taskDurationSeconds(s),focusSeconds:s.focusSeconds??0,totalSeconds:taskDurationSeconds(s)+(s.focusSeconds??0)}));
 const finalDay=dayInZone(Math.max(cutoff,start+1)-1,query.timeZone);
 const unfinished=[...finalStates.values()].map(v=>v.snapshot).filter(s=>!s.isArchived && !s.deletedAt && s.status==='todo' && selected(s) && (
   (s.plannedDate && s.plannedDate<=finalDay) || (s.dueDate && dayInZone(s.dueDate,query.timeZone)<=finalDay)
 ));
 const activities:StatisticsResult['daily']['activities']=[];
 const addActivity=(id:string,taskId:string|null,title:string,kind:'task'|'focus',from:number,to:number,estimated:boolean)=>{
  const left=Math.max(start,from),right=Math.min(kind==='task'?end:cutoff,to);
  if(Number.isFinite(left)&&Number.isFinite(right)&&right>left) activities.push({id,taskId,title,kind,start:new Date(left).toISOString(),end:new Date(right).toISOString(),estimated});
 };
 if(query.mode==='day') for(const s of final.completed) {
  const duration=taskDurationSeconds(s),anchor=placementTime(s)!,completed=Date.parse(anchor);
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
 for(const s of final.completed) {const p=zonedParts(placementTime(s)!,query.timeZone);let cell=heatmap.find(c=>c.day===p.day&&c.hour===p.hour);if(!cell){cell={day:p.day,hour:p.hour,count:0,taskIds:[]};heatmap.push(cell);}cell.count++;cell.taskIds.push(s.id);}
 let focusSeconds:number|null=0,recordedFocusSeconds=0;
 for(let day=range.from;day<range.to&&day<=today;day=addLocalDays(day,1)){
  const source=facts(day),left=Math.max(start,dayStart(day,query.timeZone)),right=Math.min(cutoff,dayStart(addLocalDays(day,1),query.timeZone));
  if(left<Date.parse(source.focusFrom))focusSeconds=null;
  const taskMap=new Map(source.tasks.map(s=>[s.id,s]));
  for(const i of source.intervals){
   const task=i.task_id?taskMap.get(i.task_id):undefined;
   if((query.listId||query.tagId||query.priority!==undefined)&&(!task||!selected(task)))continue;
   const seconds=Math.max(0,Math.min(right,i.end)-Math.max(left,Date.parse(i.started_at)))/1000;
   recordedFocusSeconds+=seconds;if(focusSeconds!==null)focusSeconds+=seconds;
   if(query.mode==='day')addActivity('focus:'+i.id,i.task_id,task?.title??'自由专注','focus',Date.parse(i.started_at),i.end,false);
  }
 }
 const overdue=partial?null:final.overdue.length;
 const boardSnapshots=[...finalStates.values()].map(v=>v.snapshot).filter(s=>!s.isArchived&&!s.deletedAt&&selected(s)&&(
   s.status==='done'?!!placementTime(s)&&dayInZone(placementTime(s)!,query.timeZone)===finalDay:
   s.status==='todo'&&(s.plannedDate===finalDay||!!s.dueDate&&dayInZone(s.dueDate,query.timeZone)===finalDay)
 ));
 const boardEstimatedSeconds=boardSnapshots.reduce((sum,s)=>sum+taskDurationSeconds(s),0);
 const boardCompleted=final.completed,boardUnfinished=boardSnapshots.filter(s=>s.status==='todo');
 // Review totals cover the same completed and unfinished tasks shown in the review.
 // Focus intervals are counted once for the day, not again from task lifetime totals.
 const reviewTasks=new Map([...final.completed,...unfinished].map(task=>[task.id,task]));
 const reviewTaskSeconds=[...reviewTasks.values()].reduce((sum,task)=>sum+taskDurationSeconds(task),0);
 return {query,from:range.from,to:range.to,asOf:new Date(Math.max(cutoff,start)).toISOString(),version:dbGet('PRAGMA user_version').user_version,coverageFrom:coverage,partial:false,
 snapshot:{liveFrom,frozenDays:[...loaded.keys()].filter(day=>day<liveFrom),updatedAt:[...loaded.values()].map(f=>f.savedAt).sort()[0]??now.toISOString()},
 created:final.created.length,completed:final.completed.length,dueOpen:partial?null:final.dueOpen.length,overdue,
 rate:overdue===null||final.completed.length+overdue===0?null:final.completed.length/(final.completed.length+overdue),focusSeconds,
 trends,lists:distribution('lists'),tags:distribution('tags'),priorities:distribution('priorities'),heatmap,
 tasks:{created:metric(final.created),completed:metric(final.completed),dueOpen:partial?[]:metric(final.dueOpen),overdue:partial?[]:metric(final.overdue)},
 daily:{unfinished:metric(unfinished),rate:final.completed.length+unfinished.length ? final.completed.length/(final.completed.length+unfinished.length) : null,activities:activities.sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id)),estimatedSeconds:reviewTaskSeconds,pomodoroSeconds:recordedFocusSeconds,totalSeconds:reviewTaskSeconds+recordedFocusSeconds},
 board:{estimatedSeconds:boardEstimatedSeconds,pomodoroSeconds:recordedFocusSeconds,totalSeconds:boardEstimatedSeconds+recordedFocusSeconds,completed:metric(boardCompleted),unfinished:metric(boardUnfinished)}};
}

/** Rebuild all filters from one fresh fact set; replace the period atomically. */
export function refreshStatisticsSnapshots(query:StatisticsQuery,now=new Date()):StatisticsResult {
 if(query.basis==='plan'||query.basis==='actual')return queryStatistics(query,now);
 if(query.mode!=='week'&&query.mode!=='month')throw new Error('请选择周或月刷新快照');
 dayStart(query.date,query.timeZone); // Validate the zone before any writes.
 const range=periodDays(query.mode,query.date),liveFrom=addLocalDays(dayInZone(now.getTime(),query.timeZone),-6);
 const facts=liveStatisticsFacts(now,new Date(dayStart(range.from,query.timeZone)).toISOString(),new Date(dayStart(range.to,query.timeZone)).toISOString());
 saveStatisticsFacts(range.from,range.to,liveFrom,query.timeZone,facts);
 return queryStatistics(query,now);
}

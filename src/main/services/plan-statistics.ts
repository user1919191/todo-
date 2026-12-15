import type { HistorySnapshot } from '../db/history';
import type { MetricTask, PlanCategory, StatisticsQuery, StatisticsResult, MetricBucket } from '../../../types/features';
import { addLocalDays, dayInZone, dayStart, periodDays } from './local-time';
import { taskDurationSeconds, explicitTaskInterval } from '../../../types/task-time';

/** All plan charts and detail rows derive from this one current-record cohort. */
export function derivePlanStatistics(facts: HistorySnapshot[], query: StatisticsQuery, now: Date) {
 const range=periodDays(query.mode,query.date), observation=dayInZone(now.getTime(),query.timeZone);
 const selected=facts.filter(s=>!s.deletedAt&&!s.isArchived&&(!query.listId||s.listId===query.listId)&&
  (!query.groupId||(query.groupId==='__ungrouped__'?!s.groupId:s.groupId===query.groupId))&&
  (query.priority===undefined||s.priority===query.priority)&&(!query.tagId||(query.tagId==='__none__'?!s.tags.length:s.tags.some(t=>t.id===query.tagId))));
 const cohort=selected.filter(s=>s.plannedDate&&s.plannedDate>=range.from&&s.plannedDate<range.to);
 function category(s:HistorySnapshot):PlanCategory {
  if(s.status==='done'||s.status==='canceled')return s.status;
  if(s.dueDate&&dayInZone(s.dueDate,query.timeZone)<observation)return 'overdue';
  return s.workflowStage==='doing'||s.workflowStage==='review'?s.workflowStage:'todo';
 }
 function metric(s:HistorySnapshot):MetricTask {
  const taskSeconds=taskDurationSeconds(s),focusSeconds=s.focusSeconds??0;
  return {id:s.id,title:s.title,status:s.status,currentStatus:s.status,createdAt:s.createdAt,groupId:s.groupId,priority:s.priority,
   category:category(s),listId:s.listId,listName:s.listName,groupName:s.groupName??'未分组',plannedDate:s.plannedDate,
   estimatedMinutes:s.estimatedMinutes??null,completedAt:s.completedAt,dueDate:s.dueDate,workEndedAt:s.workEndedAt,
   taskSeconds,focusSeconds,totalSeconds:taskSeconds+focusSeconds};
 }
 const all=cohort.map(metric),categories:Record<PlanCategory,MetricTask[]>={done:[],canceled:[],overdue:[],doing:[],review:[],todo:[]};
 for(const task of all)categories[task.category!].push(task);
 const completed=categories.done,canceled=categories.canceled,unfinished=all.filter(t=>t.status==='todo');
 const rate=all.length-canceled.length?completed.length/(all.length-canceled.length):null;
 const trends:StatisticsResult['trends']=[];
 for(let day=range.from;day<range.to;day=addLocalDays(day,1)){
  const tasks=all.filter(t=>t.plannedDate===day);
  trends.push({key:day,label:day.slice(5),created:tasks.length,completed:tasks.filter(t=>t.status==='done').length,overdue:tasks.filter(t=>t.category==='overdue').length});
 }
 function distribution(kind:'lists'|'priorities'|'tags'):MetricBucket[]{
  const result=new Map<string,MetricBucket>();
  for(const s of cohort.filter(s=>s.status==='done')){
   const keys=kind==='lists'?[{id:s.listId,name:s.listName}]:kind==='priorities'?[{id:String(s.priority),name:['无优先级','低优先级','中优先级','高优先级'][s.priority]}]:s.tags.length?s.tags:[{id:'__none__',name:'无标签'}];
   for(const key of keys){const item=result.get(key.id)??{key:key.id,label:key.name,count:0,taskIds:[]};item.count++;item.taskIds.push(s.id);result.set(key.id,item);}
  }
  return [...result.values()].sort((a,b)=>b.count-a.count||a.key.localeCompare(b.key));
 }
 return {range,all,completed,unfinished,overdue:categories.overdue,rate,trends,lists:distribution('lists'),priorities:distribution('priorities'),tags:distribution('tags'),
  plan:{plannedTotal:all.length,completedInPlan:completed.length,canceledInPlan:canceled.length,unfinishedInPlan:unfinished.length,overdueInPlan:categories.overdue.length,planCompletionRate:rate,categories,unplanned:selected.filter(s=>!s.plannedDate).map(metric)}};
}

export function planStatisticsResult(base:StatisticsResult,facts:HistorySnapshot[],query:StatisticsQuery,now:Date):StatisticsResult {
 const result=derivePlanStatistics(facts,query,now);
 const active=result.all.filter(task=>task.status!=='canceled');
 const taskSeconds=active.reduce((sum,task)=>sum+task.taskSeconds,0);
 const members=new Set(active.map(task=>task.id));
 const start=dayStart(result.range.from,query.timeZone),end=dayStart(result.range.to,query.timeZone);
 // Task membership follows the plan. Activity timestamps stay real: never invent
 // yesterday's working hours from a completion clicked today.
 const activities=base.daily.activities.filter(activity=>activity.kind==='focus');
 if(query.mode==='day')for(const task of facts){
  if(!members.has(task.id)||task.status!=='done')continue;
  const interval=explicitTaskInterval(task),anchor=task.workEndedAt??task.completedAt;
  const finish=anchor?Date.parse(anchor):NaN;
  const begin=interval?.start??finish-taskDurationSeconds(task)*1000,right=interval?.end??finish;
  if(!Number.isFinite(begin)||!Number.isFinite(right)||right<start||begin>=end)continue;
  activities.push({id:'task:'+task.id,taskId:task.id,title:task.title,kind:'task',start:new Date(Math.max(start,begin)).toISOString(),end:new Date(Math.min(end,right)).toISOString(),estimated:!interval&&taskDurationSeconds(task)>0});
 }
 activities.sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id));
 const dueOpen=result.unfinished.filter(t=>t.dueDate&&dayInZone(t.dueDate,query.timeZone)===result.range.from);
 return {...base,definitionVersion:2,factsRevision:String(base.version),asOf:now.toISOString(),partial:false,snapshot:undefined,
  // Compatibility aliases are present only in the explicitly requested plan response.
  created:result.all.length,completed:result.completed.length,overdue:result.overdue.length,rate:result.rate,plan:result.plan,
  dueOpen:dueOpen.length,
  trends:result.trends,lists:result.lists,tags:result.tags,priorities:result.priorities,heatmap:[],
  tasks:{created:result.all,completed:result.completed,overdue:result.overdue,dueOpen},
  daily:{...base.daily,activities,unfinished:result.unfinished,rate:result.rate,estimatedSeconds:taskSeconds,totalSeconds:taskSeconds+base.daily.pomodoroSeconds},
  board:{...base.board,completed:result.completed,unfinished:result.unfinished,estimatedSeconds:taskSeconds,totalSeconds:taskSeconds+base.board.pomodoroSeconds}};
}

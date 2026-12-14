import { createHash } from 'node:crypto';
import { dbAll, dbGet } from '../db/client';
import { queryStatistics } from '../services/statistics';
import { liveStatisticsFacts, statisticsRangeFacts, type StatisticsFacts } from '../services/statistics-snapshots';
import { addLocalDays, dayInZone, dayStart, periodDays, zonedParts } from '../services/local-time';
import { explicitTaskInterval, taskDurationSeconds, taskTimelineTime } from '../../../types/task-time';
import { redactHistory } from '../agent/history';
import { getAgentSettings } from '../agent/settings';
import { cleanReportValue } from './text';
import { mapRowToTask } from '../db/repositories/task-hydration';
import { buildFlowGraph, type FlowNode } from '../../shared/task-graph';
import type { HistorySnapshot } from '../db/history';
import { REPORT_SECTIONS, REPORT_SECTION_NAMES, REPORT_TABLES, REPORT_TABLE_NAMES, reportTruncationLabel, type ReportFacts, type ReportTask, type ReportBlock, type ReportTableData, type ReportRequest, type ReportChart } from '../../../types/reports';

export const duration=(n:number|null)=>n===null?'—':`${Math.floor(Math.round(n/60)/60)} 小时 ${Math.round(n/60)%60} 分`;
function canonical(value:any):any {
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,canonical(value[k])]));
 return value;
}
const numeric=(n:number|null)=>n===null?'—':Number(n.toFixed(2)).toString();
const percent=(n:number|null)=>n===null?'—':`${(n*100).toFixed(1)}%`;
const change=(n:number|null,suffix='')=>n===null?'—':`${n>0?'▲ +':n<0?'▼ ':'±'}${numeric(n)}${suffix}`;
const daysBetween=(from:string,to:string)=>Math.round((Date.parse(to+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))/86400000);
const qualified=(t:HistorySnapshot)=>!t.deletedAt&&!t.isArchived;
/** Charts and detail-table strings duplicate the exact same facts. Keep them for
 * rendering, but upload their semantic source once rather than paying twice. */
export function reportModelInput(facts:ReportFacts){
 const {kpis,upload,...content}=facts;
 return {...content,blocks:facts.blocks.map(({charts,tables,...block})=>({...block,tables:tables.filter(table=>!table.detail)}))};
}
export function hashReportFacts(facts:ReportFacts):string {
  // Volatile generation time, live read timestamps and DB sequence are deliberately
  // excluded. The hash represents actual selected/uploaded content.
  const {source,range,upload,...content}=facts;
  const {format,charts,remember,...profile}=facts.profile;
  return createHash('sha256').update(JSON.stringify(canonical({...content,query:{...facts.query,date:range.from},profile,range:{...range,asOf:undefined},source:{...source,factsHash:undefined},upload:{...upload,characters:undefined}}))).digest('hex');
}
export function buildReportFacts(request:ReportRequest,now=new Date()):ReportFacts {
 const {query,profile}=request;
 if(query.mode==='day')throw new Error('报告仅支持周或月');
 const range=periodDays(query.mode,query.date),zone=query.timeZone,today=dayInZone(+now,zone),liveFrom=addLocalDays(today,-6);
 if(range.from>today)throw new Error('未来周期尚未发生，请选择当前或过去周期');
 const previousDate=addLocalDays(range.from,-1),previousQuery={...query,date:previousDate};
 const result=queryStatistics(query,now),previous=queryStatistics(previousQuery,now);
 const endDay=range.to>today?today:addLocalDays(range.to,-1),effectiveEnd=Math.min(dayStart(range.to,zone),+now+1);
 const current=liveStatisticsFacts(now,new Date(dayStart(previous.from,zone)).toISOString(),new Date(dayStart(range.to,zone)).toISOString());
 const frozen=statisticsRangeFacts(range.from,range.to,liveFrom,zone,()=>current);
 const previousFrozen=statisticsRangeFacts(previous.from,previous.to,liveFrom,zone,()=>current);
 const factsAt=(day:string):StatisticsFacts=>frozen.get(day)??current;
 const selected=(t:HistorySnapshot)=>qualified(t)&&(!query.listId||t.listId===query.listId)&&(query.priority===undefined||t.priority===query.priority)&&(!query.tagId||(query.tagId==='__none__'?!t.tags.length:t.tags.some(tag=>tag.id===query.tagId)));
 const limitations=[
  '完成按统计归属时间（工作结束 → 截止 → 实际完成）计，归档和回收站任务不计入。',
  '任务时长与周期专注可能重叠，分别列示，不相加为实际工作总时长。',
  '逾期和未完成是存量，不能逐日相加；冻结快照不代表当时真实日终状态。',
  '项目进度为全部完成 / 全部任务，两个周期完成率分别注明分母。',
 ];
 if(range.to>today)limitations.push('当前周期尚未结束，数据截至生成时刻；日均分母为已发生天数。');
 const snapshot=(items:Map<string,StatisticsFacts>)=>{
  const times=[...items.values()].map(f=>f.savedAt).sort();
  return {frozenDays:[...items.keys()].sort(),savedAtRange:times.length?[times[0],times[times.length-1]] as [string,string]:null};
 };
 const source={calculationVersion:1 as const,factsHash:'',coverageFrom:current.coverage,focusFrom:current.focusFrom,
  snapshot:{liveFrom,...snapshot(frozen)},previousSnapshot:snapshot(previousFrozen)};
 const records=new Map<string,HistorySnapshot>(),candidates=new Map<string,HistorySnapshot[]>();
 const daily:{day:string;tasks:HistorySnapshot[];focus:number|null;backlog:number}[]=[];
 const byTaskFocus=new Map<string,number>(),byListFocus=new Map<string,number>(),byTagFocus=new Map<string,number>();
 const heatFocus=new Map<string,number>(),hourLabels=new Map<number,{hour:number;from:number;to:number}>();let freeFocus=0;
 for(let day=range.from;day<=endDay;day=addLocalDays(day,1)){
  const facts=factsAt(day),tasks=facts.tasks.filter(selected),taskMap=new Map(facts.tasks.map(t=>[t.id,t]));
  tasks.forEach(t=>{records.set(t.id,t);const values=candidates.get(t.id)??[];values.push(t);candidates.set(t.id,values);});
  const left=dayStart(day,zone),right=Math.min(dayStart(addLocalDays(day,1),zone),effectiveEnd);
  let seconds=0;
  for(const interval of facts.intervals){
   const task=interval.task_id?taskMap.get(interval.task_id):null;
   if((query.listId||query.tagId||query.priority!==undefined)&&(!task||!selected(task)))continue;
   const start=Math.max(left,Date.parse(interval.started_at)),end=Math.min(right,interval.end),value=Math.max(0,end-start)/1000;
   if(!value)continue;seconds+=value;
   if(task){byTaskFocus.set(task.id,(byTaskFocus.get(task.id)??0)+value);byListFocus.set(task.listId,(byListFocus.get(task.listId)??0)+value);for(const tag of task.tags)byTagFocus.set(tag.name,(byTagFocus.get(tag.name)??0)+value);}
   else freeFocus+=value;
   for(let hour=start;hour<end;){
    const hourKey=Math.floor(hour/60000);let label=hourLabels.get(hourKey);
    if(!label||hour<label.from||hour>=label.to){const p=zonedParts(hour,zone),from=hour-p.minute*60000-p.second*1000-(hour%1000);label={hour:p.hour,from,to:from+3600000};hourLabels.set(hourKey,label);}
    const next=Math.min(end,label.to),weekday=(new Date(day+'T12:00:00Z').getUTCDay()+6)%7;
    const key=weekday+':'+label.hour;heatFocus.set(key,(heatFocus.get(key)??0)+(next-hour)/1000);hour=next;}
  }
  daily.push({day,tasks,focus:left<Date.parse(facts.focusFrom)?null:seconds,backlog:tasks.filter(t=>t.status==='todo'&&((t.plannedDate&&t.plannedDate<=day)||(t.dueDate&&dayInZone(t.dueDate,zone)<=day))).length});
 }
 const resolve=(items:typeof result.tasks.completed)=>items.map(t=>[...(candidates.get(t.id)??[])].reverse().find(s=>s.title===t.title&&s.listId===t.listId&&s.status===t.status&&s.completedAt===t.completedAt&&s.dueDate===t.dueDate&&s.workEndedAt===t.workEndedAt)??records.get(t.id)).filter((t):t is HistorySnapshot=>!!t);
 const completed=resolve(result.tasks.completed),created=resolve(result.tasks.created),overdue=resolve(result.tasks.overdue),unfinished=resolve(result.daily.unfinished);
 const longestTasks=[...new Map([...completed,...unfinished].map(t=>[t.id,t])).values()].sort((a,b)=>taskDurationSeconds(b)-taskDurationSeconds(a));
 // Current-state facets deliberately use current facts rather than frozen metrics.
 const currentSelected=current.tasks.filter(selected);
 const dbTasks=dbAll('SELECT id,notes,updated_at FROM tasks ORDER BY id'),dbMap=new Map(dbTasks.map(t=>[t.id,t]));
 const running=new Set(dbAll("SELECT task_id FROM focus_sessions WHERE status='running'").map(t=>t.task_id));
 const stale=currentSelected.filter(t=>t.status==='todo'&&!running.has(t.id)&&dbMap.get(t.id)?.updated_at&&daysBetween(dayInZone(dbMap.get(t.id).updated_at,zone),today)>=profile.staleDays);
 const noDue=currentSelected.filter(t=>t.status==='todo'&&!t.dueDate);
 const late=completed.filter(t=>t.completedAt&&t.dueDate&&Date.parse(t.completedAt)>Date.parse(t.dueDate));
 const elapsed=daily.length;let streak=0,longest=0;
 for(const point of result.trends.filter(t=>t.completed!==null)){streak=point.completed!>0?streak+1:0;longest=Math.max(streak,longest);}
 const peak=result.trends.filter(t=>t.completed!==null).reduce<{day:string;value:number}|null>((p,t)=>!p||t.completed!>p.value?{day:t.key,value:t.completed!}:p,null);
 const backlogStart=previous.daily.unfinished.length,backlogEnd=unfinished.length;
 const metrics:ReportFacts['metrics']={created:result.created,completed:result.completed,dueOpen:result.dueOpen??0,overdue:result.overdue??0,unfinished:unfinished.length,
  netFlow:result.created-result.completed,backlogStart,backlogEnd,backlogDelta:backlogEnd-backlogStart,
  dailyAverageCreated:result.created/Math.max(1,elapsed),dailyAverageCompleted:result.completed/Math.max(1,elapsed),
  rateCompletedOverOverdue:result.rate,rateCompletedOverUnfinished:result.daily.rate,lateCompleted:late.length,
  staleOpen:profile.sections.includes('flow')?stale.length:null,noDueOpen:profile.sections.includes('flow')?noDue.length:null,
  focusSeconds:result.focusSeconds,taskSeconds:result.daily.estimatedSeconds,streakCurrent:streak,streakLongest:longest,peakDay:peak};
 const previousDays=previous.trends.filter(t=>t.completed!==null).length;
 const deltas={completed:result.completed-previous.completed,created:result.created-previous.created,overdue:result.overdue===null||previous.overdue===null?null:result.overdue-previous.overdue,
  dailyAverageCompleted:metrics.dailyAverageCompleted-previous.completed/Math.max(1,previousDays),focusSeconds:result.focusSeconds===null||previous.focusSeconds===null?null:result.focusSeconds-previous.focusSeconds,
  ratePoints:result.rate===null||previous.rate===null?null:(result.rate-previous.rate)*100};
 const kpis=[
  {label:'完成',value:String(metrics.completed),delta:change(deltas.completed)}, {label:'新增',value:String(metrics.created),delta:change(deltas.created)},
  {label:'逾期未完成（期末）',value:String(metrics.overdue),delta:change(deltas.overdue)}, {label:'专注时长',value:duration(metrics.focusSeconds),delta:deltas.focusSeconds===null?'—':change(deltas.focusSeconds/60,' 分'),reason:metrics.focusSeconds===null?`专注记录自 ${current.focusFrom.slice(0,10)} 起`:undefined},
  {label:'期末未完成',value:String(metrics.unfinished),delta:`积压变化 ${change(metrics.backlogDelta)}`}, {label:'净流量（新增 − 完成）',value:String(metrics.netFlow),delta:'流量指标'},
  {label:'已完成但逾期',value:String(metrics.lateCompleted),delta:'实际完成时间 > 截止时间'}, {label:'任务时长',value:duration(metrics.taskSeconds),delta:'工作区间或估算，与专注分列'},
 ];
 const blocks:ReportBlock[]=[],truncation:ReportFacts['truncation']={},allRows=new Map<string,ReportTask>();
 const row=(t:HistorySnapshot):ReportTask=>{
  const raw=dbMap.get(t.id),notes=profile.includeNotes&&raw?.notes?redactHistory(String(raw.notes)):undefined;
  if(notes&&notes.length>500)truncation['notes:'+t.id]={total:notes.length,included:500};
  return {id:t.id,title:redactHistory(t.title),listId:t.listId,listName:redactHistory(t.listName),groupId:t.listId==='inbox'?'__inbox__':t.groupId??'__ungrouped__',groupName:redactHistory(t.listId==='inbox'?'无项目':t.groupName??'未分组'),
   priority:t.priority,tags:t.tags.map(g=>redactHistory(g.name)),workflowStage:t.workflowStage,status:t.status,createdAt:t.createdAt,plannedDate:t.plannedDate,dueDate:t.dueDate,completedAt:t.completedAt,placementAt:taskTimelineTime(t),
   taskSeconds:taskDurationSeconds(t),taskSecondsSource:explicitTaskInterval(t)?'interval':t.estimatedMinutes?'estimate':'none',focusSecondsInPeriod:byTaskFocus.get(t.id)??0,
   overdueDays:t.status==='todo'&&t.dueDate?Math.max(0,daysBetween(dayInZone(t.dueDate,zone),endDay)):null,
   ...(notes?{notes:notes.slice(0,500)+(notes.length>500?'（已截断）':'')}:{}),...(raw?{updatedAt:raw.updated_at}:{})};
 };
 const take=(key:string,items:HistorySnapshot[])=>{
  truncation[key]={total:items.length,included:Math.min(items.length,profile.detailLimit)};
  return items.slice(0,profile.detailLimit).map(t=>{const value=row(t);allRows.set(t.id,value);return value;});
 };
 const taskTable=(key:string,title:string,items:HistorySnapshot[]):ReportTableData=>{
  const kind=key==='focusLongest'?'longestTasks':key;
  const extra:Record<string,string[]>={overdue:['截止日期','逾期天数','优先级','状态'],lateCompleted:['截止日期','实际完成时间','统计归属时间','状态'],stale:['最后更新','停滞天数','阶段','状态'],noDue:['计划日期','阶段','标签','状态'],longestTasks:['统计归属时间','任务时长','时长来源','周期专注']};
  const selectedRows=take(key,items);
  const rows=selectedRows.map(t=>{
   const state={todo:'未完成',done:'已完成',canceled:'已取消'}[t.status]??t.status,source={interval:'区间',estimate:'估算',none:'无'}[t.taskSecondsSource];
   const values:Record<string,(string|number|null)[]>={overdue:[t.dueDate,t.overdueDays,t.priority,state],lateCompleted:[t.dueDate,t.completedAt,t.placementAt,state],stale:[t.updatedAt??null,t.updatedAt?daysBetween(dayInZone(t.updatedAt,zone),today):null,t.workflowStage,state],noDue:[t.plannedDate,t.workflowStage,t.tags.join('、'),state],longestTasks:[t.placementAt,duration(t.taskSeconds),source,duration(t.focusSecondsInPeriod)]};
   return [t.title,`${t.groupName} · ${t.listName}`,...(values[kind]??[t.plannedDate,t.placementAt,t.completedAt,`${duration(t.taskSeconds)} / ${source}`,state]),...(profile.includeNotes?[t.notes??'']:[])];
  });
  return {title:title+(items.length>profile.detailLimit?`（其余 ${items.length-profile.detailLimit} 条见事件统计页）`:''),detail:true,columns:['任务','项目组 · 项目',...(extra[kind]??['计划日期','统计归属时间','实际完成时间','任务时长 / 来源','状态']),...(profile.includeNotes?['备注']:[])],rows};
 };
 const add=(id:typeof REPORT_SECTIONS[number],interpretation:string,tables:ReportTableData[]=[],charts:ReportChart[]=[])=>{
  if(profile.sections.includes(id))blocks.push({id,title:REPORT_SECTION_NAMES[REPORT_SECTIONS.indexOf(id)],interpretation,tables,charts});
 };
 const chart=(title:string,kind:ReportChart['kind'],labels:string[],series:ReportChart['series']):ReportChart=>{
  const values=series[0]?.values??[],peakValue=Math.max(0,...values.filter((v):v is number=>v!==null)),peakIndex=values.indexOf(peakValue);
  return {title:title+(peakIndex>=0?`：${labels[peakIndex]} 达到 ${numeric(peakValue)}${series[0].name.includes('秒')?' 秒':' 项'}`:'：暂无可用记录'),kind,labels,series};
 };
 const counts=(title:string,buckets:{label:string;count:number}[]):ReportTableData=>({title,columns:['分类','数值'],numeric:[1],rows:buckets.map(b=>[b.label,b.count])});
 add('overview',`本期完成 ${metrics.completed} 项，较上期 ${change(deltas.completed)}；新增 ${metrics.created} 项，净流入 ${metrics.netFlow} 项。`,[
  {title:'指标与环比',columns:['指标','本期','上期','变化'],rows:[
   ['完成',result.completed,previous.completed,change(deltas.completed)],['新增',result.created,previous.created,change(deltas.created)],
   ['净流量（新增 − 完成）',metrics.netFlow,previous.created-previous.completed,'—'],['逾期未完成（期末）',result.overdue,previous.overdue,change(deltas.overdue)],
   ['已完成但逾期',late.length,previous.tasks.completed.filter(t=>t.completedAt&&t.dueDate&&Date.parse(t.completedAt)>Date.parse(t.dueDate)).length,'—'],
   ['期末未完成',unfinished.length,previous.daily.unfinished.length,change(metrics.backlogDelta)],
   ['完成 ÷（完成 + 逾期）',percent(result.rate),percent(previous.rate),change(deltas.ratePoints,' pt')],
   ['完成 ÷（完成 + 未完成）',percent(result.daily.rate),percent(previous.daily.rate),'—'],
   ['日均完成',numeric(metrics.dailyAverageCompleted),numeric(previous.completed/Math.max(1,previousDays)),change(deltas.dailyAverageCompleted)],
   ['专注时长',duration(result.focusSeconds),duration(previous.focusSeconds),deltas.focusSeconds===null?'—':change(deltas.focusSeconds/60,' 分')],
   ['任务时长',duration(metrics.taskSeconds),duration(previous.daily.estimatedSeconds),'—'],
  ]}]);
 const average=(index:number,window:number)=>{if(index+1<window||result.trends[index].completed===null)return null;const values=result.trends.slice(index-window+1,index+1).map(t=>t.completed).filter((v):v is number=>v!==null);return values.length<Math.ceil(window/2)?null:values.reduce((a,b)=>a+b,0)/values.length;};
 const labels=result.trends.map(t=>t.key.slice(5)),ma=result.trends.map((_,i)=>average(i,query.mode==='week'?3:7));
 const trendTable:ReportTableData={title:'每日节奏',columns:['日期','新增','完成',query.mode==='week'?'3 日均线':'7 日均线','逾期未完成','期末未完成','专注时长'],numeric:[1,2,3,4,5],rows:result.trends.map((t,i)=>[t.key,t.created,t.completed,ma[i]===null?null:Number(ma[i]!.toFixed(2)),t.overdue,daily[i]?.backlog??null,duration(daily[i]?.focus??null)])};
 add('rhythm',`周期内最长连续完成 ${longest} 天，截至期末连续 ${streak} 天；峰值为 ${peak?.day??'—'}（${peak?.value??0} 项），按统计归属时间。`,[trendTable],[chart('每日新增、完成与移动平均','line',labels,[{name:'新增',values:result.trends.map(t=>t.created),color:'#2563EB'},{name:'完成',values:result.trends.map(t=>t.completed),color:'#16A34A'},{name:query.mode==='week'?'3 日均线':'7 日均线',values:ma,color:'#0F766E'}])]);
 if(profile.sections.includes('rhythm')){
  const cells=Array.from({length:168},(_,i)=>{const weekday=Math.floor(i/24),hour=i%24;return {weekday,hour,count:result.heatmap.filter(c=>(new Date(c.day+'T12:00:00Z').getUTCDay()+6)%7===weekday&&c.hour===hour).reduce((sum,c)=>sum+c.count,0)};});
  blocks.find(b=>b.id==='rhythm')!.charts.push(chart('完成时段（统计归属时间）','heatmap',cells.map(c=>`${'一二三四五六日'[c.weekday]} ${c.hour}时`),[{name:'完成数',values:cells.map(c=>c.count),color:'#16A34A'}]));
  blocks.find(b=>b.id==='rhythm')!.tables.push({title:'完成时段',columns:['星期','小时','完成'],numeric:[1,2],rows:cells.filter(c=>c.count).map(c=>['周'+'一二三四五六日'[c.weekday],c.hour,c.count])});
 }
 const rawCurrent=dbAll('SELECT t.* FROM tasks t JOIN lists l ON l.id=t.list_id WHERE t.deleted_at IS NULL AND t.is_archived=0 AND l.is_archived=0 ORDER BY t.id');
 const currentIds=new Set(currentSelected.map(t=>t.id));
 const subtasks=dbAll('SELECT task_id,is_done FROM subtasks ORDER BY task_id,sort_order');
 const dependencies=dbAll('SELECT task_id,predecessor_id,created_at FROM task_dependencies ORDER BY task_id');
 const depMap=new Map(dependencies.map(d=>[d.task_id,d]));
 const subtaskMap=new Map<string,typeof subtasks>();for(const s of subtasks){const rows=subtaskMap.get(s.task_id)??[];rows.push(s);subtaskMap.set(s.task_id,rows);}
 const currentTasks=rawCurrent.map(raw=>{const t=mapRowToTask(raw);t.predecessorIds=dependencies.filter(d=>d.task_id===t.id).map(d=>d.predecessor_id);t.predecessorId=t.predecessorIds[0]??null;t.subtasks=(subtaskMap.get(t.id)??[]).map((s,i)=>({id:String(i),taskId:t.id,title:'',isDone:!!s.is_done,sortOrder:i,createdAt:'',updatedAt:''}));return t;});
 const linked=new Set<string>();dependencies.forEach(d=>{linked.add(d.task_id);linked.add(d.predecessor_id);});subtasks.forEach(s=>linked.add(s.task_id));
 const graphs:ReturnType<typeof buildFlowGraph>[]=[];let flowTruncated=false;
 // Batch by project, never call taskFlow's global 500-node path. Retain external
 // predecessor markers; cap oversized projects and disclose the omitted nodes.
 const selectedFlow=currentTasks.filter(t=>currentIds.has(t.id)&&linked.has(t.id));
 const projectIds=[...new Set(selectedFlow.map(t=>t.listId))];
 for(const listId of projectIds){const items=selectedFlow.filter(t=>t.listId===listId);if(items.length>500)flowTruncated=true;const graph=buildFlowGraph(items.slice(0,500));
  for(const task of items.slice(0,500))if(task.predecessorId===task.id){graph.cycleNodeIds.add(task.id);const chain=graph.chains.find(c=>c.rootId===task.id);if(chain){chain.hasCycle=true;chain.cycleNodeIds.push(task.id);}}
  graphs.push(graph);}
 const nodes:FlowNode[]=[],chains:ReportTableData['rows']=[];
 for(const graph of graphs)for(const chain of graph.chains){chains.push([chain.root.task.title,chain.stepCount,chain.blockedCount,chain.branchCount,chain.maxDepth,chain.hasCycle?'异常：成环':'正常']);const queue=[chain.root];for(let i=0;i<queue.length;i++){nodes.push(queue[i]);queue.push(...queue[i].children);}}
 const blocked=nodes.filter(n=>n.blocked),ready=nodes.filter(n=>n.ready),external=nodes.filter(n=>n.orphanPredecessorId),cycles=graphs.reduce((sum,g)=>sum+g.cycleNodeIds.size,0);
 const stage=(t:HistorySnapshot)=>t.status==='todo'?t.workflowStage:t.status;
 const groupKey=(t:HistorySnapshot)=>t.listId==='inbox'?'__inbox__':t.groupId??'__ungrouped__';
 const groupIds=[...new Set([...records.values(),...currentSelected].map(groupKey))].sort();
 const listNames=new Map([...records.values(),...currentSelected].map(t=>[t.listId,t.listName]));
 const listGroup=new Map([...records.values(),...currentSelected].map(t=>[t.listId,groupKey(t)]));
 const groupNames=new Map([...records.values(),...currentSelected].map(t=>[groupKey(t),t.listId==='inbox'?'无项目':t.groupName??'未分组']));
 if(!query.tagId&&query.priority===undefined)for(const list of dbAll('SELECT l.id,l.name,l.project_group_id,g.name AS group_name FROM lists l LEFT JOIN project_groups g ON g.id=l.project_group_id WHERE l.is_archived=0 ORDER BY l.id')){
  if(query.listId&&query.listId!==list.id)continue;
  const id=list.id==='inbox'?'__inbox__':list.project_group_id??'__ungrouped__';
  if(!listNames.has(list.id))listNames.set(list.id,list.id==='inbox'?'无项目':list.name);
  listGroup.set(list.id,id);groupNames.set(id,list.id==='inbox'?'无项目':list.group_name??'未分组');if(!groupIds.includes(id))groupIds.push(id);
 }
 groupIds.sort();
 const hierarchyRows=(id:string,isGroup:boolean)=>{
  const match=(t:HistorySnapshot)=>isGroup?groupKey(t)===id:t.listId===id;
  const actual=currentSelected.filter(match),complete=completed.filter(match),open=unfinished.filter(match),members=new Set(actual.map(t=>t.id));
  const doneSub=subtasks.filter(s=>members.has(s.task_id)&&s.is_done).length,totalSub=subtasks.filter(s=>members.has(s.task_id)).length;
  const stageCounts=['todo','doing','review','done','canceled'].map(s=>`${{todo:'待办',doing:'进行中',review:'待验收',done:'完成',canceled:'取消'}[s]} ${actual.filter(t=>stage(t)===s).length}`).join(' / ');
  const projectCount=[...listGroup].filter(([listId,groupId])=>groupId===id&&listId!=='inbox').length;
  return [isGroup?`${groupNames.get(id)??'未分组'}（${projectCount} 个项目）`:listNames.get(id)??'无项目',complete.length,created.filter(match).length,open.length,overdue.filter(match).length,
   `${blocked.filter(n=>members.has(n.task.id)).length} / ${ready.filter(n=>members.has(n.task.id)).length}`,`${doneSub} / ${totalSub}`,`${actual.filter(t=>t.status==='done').length} / ${actual.length}；${stageCounts}`];
 };
 add('hierarchy',`当前流程：阻塞 ${blocked.length} 项，可开始 ${ready.length} 项；成环节点 ${cycles}，范围外前置 ${external.length}。指标可能含冻结快照；阶段、流程、子任务为当前状态。`,[
  {title:'项目组推进',columns:['项目组（项目数）','本期完成','本期新增','期末未完成','逾期','阻塞 / 可开始','子任务完成 / 总数','项目进度（完成 / 全部）与当前阶段'],numeric:[1,2,3,4],rows:groupIds.map(id=>hierarchyRows(id,true))},
  {title:'项目推进',columns:['项目','本期完成','本期新增','期末未完成','逾期','阻塞 / 可开始','子任务完成 / 总数','项目进度（完成 / 全部）与当前阶段'],numeric:[1,2,3,4],rows:[...listNames.keys()].sort().map(id=>hierarchyRows(id,false))},
  {title:'流程链规模（当前状态）',columns:['起点','步骤','阻塞','分支','最大深度','异常'],numeric:[1,2,3,4],rows:chains.slice(0,profile.detailLimit)},
  {title:'流程节点（当前状态）',columns:['任务','阶段','阻塞原因','前置','子任务','深度'],rows:nodes.slice(0,profile.detailLimit).map(n=>[n.task.title,n.state,n.blockedReason??(n.orphanPredecessorId?'范围外前置，需核对':'无'),n.predecessorTitle??(n.orphanPredecessorId?'范围外':'无'),`${n.subtaskDone} / ${n.subtaskTotal}`,n.depth])},
  {title:'本期新增依赖',columns:['指标','数值'],rows:[['新增依赖',dependencies.filter(d=>currentIds.has(d.task_id)&&Date.parse(d.created_at)>=dayStart(range.from,zone)&&Date.parse(d.created_at)<effectiveEnd).length]]},
 ],[chart('各项目组本期完成与期末未完成','horizontal',groupIds.map(id=>groupNames.get(id)??'未分组'),[{name:'完成',values:groupIds.map(id=>completed.filter(t=>groupKey(t)===id).length),color:'#16A34A'},{name:'未完成',values:groupIds.map(id=>unfinished.filter(t=>groupKey(t)===id).length),color:'#D97706'}])]);
 if(profile.sections.includes('hierarchy')){take('flowNodes',currentSelected.filter(t=>nodes.some(n=>n.task.id===t.id)));truncation.flowNodes={total:selectedFlow.length,included:Math.min(nodes.length,profile.detailLimit)};if(flowTruncated)limitations.push('流程按项目分批，每项目最多 500 个节点，超出部分已截断；独立任务不代表流程节点。');limitations.push('子任务只有当前完成标记，无法推断本期完成数；范围外前置需到流程页核对。');}
 add('flow',`净流入 ${metrics.netFlow} 项；期末积压 ${backlogEnd} 项，较期初 ${change(metrics.backlogDelta)}。停滞阈值 ${profile.staleDays} 天，排除运行中专注任务。`,[
  {title:'流量与积压（按事实重算，非真实历史日终）',columns:['日期','净流入','期末未完成','逾期'],numeric:[1,2,3],rows:result.trends.map((t,i)=>[t.key,t.created===null||t.completed===null?null:t.created-t.completed,daily[i]?.backlog??null,t.overdue])},
  {title:'当前状态数据质量',columns:['指标','数值'],rows:[['长期未更新',stale.length],['无截止日期',noDue.length],['已完成但逾期',late.length]]},
 ],[chart('每日净流入与积压变化','line',labels,[{name:'净流入',values:result.trends.map(t=>t.created===null||t.completed===null?null:t.created-t.completed),color:'#2563EB'},{name:'期末未完成',values:result.trends.map((_,i)=>daily[i]?.backlog??null),color:'#D97706'},{name:'逾期',values:result.trends.map(t=>t.overdue),color:'#DC2626'}])]);
 const focusList=[...byListFocus].sort((a,b)=>b[1]-a[1]);
 add('focus',`本期专注 ${duration(result.focusSeconds)}，任务时长 ${duration(metrics.taskSeconds)}，二者分列。专注记录自 ${current.focusFrom.slice(0,10)} 起；自由专注 ${duration(freeFocus)}。`,[
  {title:'每日专注',columns:['日期','专注时长'],rows:result.trends.map((t,i)=>[t.key,duration(daily[i]?.focus??null)])},
  {title:'专注按项目 / 标签',columns:['维度','名称','时长'],rows:[...focusList.map(([id,v])=>['项目',listNames.get(id)??'无项目',duration(v)]),...byTagFocus.entries()].map(r=>r.length===2?['标签',r[0],duration(r[1] as number)]:r) as (string|number|null)[][]},
  ...(profile.sections.includes('focus')?[taskTable('focusLongest','最长任务（区间与估算分列来源）',longestTasks)]:[]),
 ],[chart('每日专注（秒）','bar',labels,[{name:'专注秒',values:result.trends.map((_,i)=>daily[i]?.focus??null),color:'#0F766E'}]),chart('按项目专注（秒）','horizontal',focusList.map(([id])=>listNames.get(id)??'无项目'),[{name:'专注秒',values:focusList.map(([,v])=>v),color:'#0F766E'}])]);
 if(profile.sections.includes('focus')){
  const block=blocks.find(b=>b.id==='focus')!,hours=Array.from({length:168},(_,i)=>({label:`周${'一二三四五六日'[Math.floor(i/24)]} ${i%24} 时`,seconds:heatFocus.get(Math.floor(i/24)+':'+i%24)??0}));
  block.tables.push({title:'专注时段（实际区间，与完成时段不同）',columns:['星期与小时','专注时长'],rows:hours.filter(h=>h.seconds).map(h=>[h.label,duration(h.seconds)])});
  block.charts.push(chart('专注时段（实际区间）','heatmap',hours.map(h=>h.label),[{name:'专注秒',values:hours.map(h=>h.seconds),color:'#0F766E'}]));
  if(query.mode==='month')block.charts.push(chart('专注日历（未记录不计为零）','heatmap',result.trends.map(t=>t.key),[{name:'专注秒',values:result.trends.map((_,i)=>daily[i]?.focus??null),color:'#0F766E'}]));
 }
 const stages=['todo','doing','review','done','canceled'].map(key=>({label:({todo:'待办',doing:'进行中',review:'待验收',done:'已完成',canceled:'已取消'} as Record<string,string>)[key],count:currentSelected.filter(t=>stage(t)===key).length}));
 add('distribution','标签为多选，一个任务可重复计入多个标签；状态分布为当前状态。',[
  counts('完成按项目',result.lists),counts('完成按标签',result.tags),counts('完成按优先级',result.priorities),counts('当前状态分布',stages),
  {title:'优先级 × 状态（当前状态）',columns:['优先级','待办','进行中','待验收','完成','取消'],numeric:[1,2,3,4,5],rows:[0,1,2,3].map(p=>[p,...['todo','doing','review','done','canceled'].map(s=>currentSelected.filter(t=>t.priority===p&&stage(t)===s).length)])},
  {title:'标签 × 状态（当前状态，多标签重复计数）',columns:['标签','待办','进行中','待验收','完成','取消'],numeric:[1,2,3,4,5],rows:[...new Set(currentSelected.flatMap(t=>t.tags.length?t.tags.map(tag=>tag.name):['无标签']))].sort().map(tag=>[tag,...['todo','doing','review','done','canceled'].map(s=>currentSelected.filter(t=>(tag==='无标签'?!t.tags.length:t.tags.some(g=>g.name===tag))&&stage(t)===s).length)])},
 ],[chart('项目完成分布','horizontal',result.lists.map(b=>b.label),[{name:'完成',values:result.lists.map(b=>b.count),color:'#16A34A'}]),chart('当前任务状态','donut',stages.map(b=>b.label),[{name:'任务',values:stages.map(b=>b.count),color:'#0F766E'}])]);
 if(query.mode==='month'&&profile.sections.includes('rhythm')){
  const weeks=new Map<string,{created:number;completed:number}>();for(const point of result.trends){if(point.completed===null)continue;const key=periodDays('week',point.key).from;const w=weeks.get(key)??{created:0,completed:0};w.created+=point.created??0;w.completed+=point.completed;weeks.set(key,w);}
  blocks.find(b=>b.id==='rhythm')!.tables.push({title:'月内各周对比（日桶本地合并）',columns:['周起始','新增','完成'],numeric:[1,2],rows:[...weeks].map(([day,v])=>[day,v.created,v.completed])});
  blocks.find(b=>b.id==='rhythm')!.charts.push(chart('月内每日完成热力','heatmap',result.trends.map(t=>t.key),[{name:'完成',values:result.trends.map(t=>t.completed),color:'#16A34A'}]));
  if(profile.sections.includes('hierarchy')){
   const groupWeeks:(string|number|null)[][]=[];
   for(const [week] of weeks)for(const id of groupIds){const end=addLocalDays(week,7),inWeek=(t:HistorySnapshot,time:string|null)=>!!time&&dayInZone(time,zone)>=week&&dayInZone(time,zone)<end&&groupKey(t)===id;
    const related=currentSelected.filter(t=>inWeek(t,t.status==='done'?taskTimelineTime(t):t.dueDate??(t.plannedDate?t.plannedDate+'T12:00:00Z':t.createdAt)));
    groupWeeks.push([week,groupNames.get(id)??'未分组',completed.filter(t=>inWeek(t,taskTimelineTime(t))).length,created.filter(t=>inWeek(t,t.createdAt)).length,...['todo','doing','review','done'].map(s=>related.filter(t=>stage(t)===s).length)]);
   }
   blocks.find(b=>b.id==='hierarchy')!.tables.push({title:'月内项目组与阶段对比（按归属周分组；阶段为当前状态，非阶段迁移）',columns:['周起始','项目组','本期完成','本期新增','待办','进行中','待验收','当前完成'],numeric:[2,3,4,5,6,7],rows:groupWeeks});
  }
 }
 if(profile.sections.includes('agent')){
  const from=new Date(dayStart(range.from,zone)).toISOString(),to=new Date(effectiveEnd).toISOString();
  const operations=dbAll('SELECT result_json FROM agent_operations WHERE created_at>=? AND created_at<?',[from,to]);
  const tools=new Map<string,{count:number;failed:number}>(),assisted=new Set<string>(),periodIds=new Set([...completed,...created].map(t=>t.id));let failed=0;
  const collectIds=(value:any,depth=0)=>{if(depth>12||!value)return;if(Array.isArray(value)){value.forEach(v=>collectIds(v,depth+1));return;}if(typeof value==='object'){for(const [key,item] of Object.entries(value)){if((key==='id'||key==='taskId')&&typeof item==='string'&&periodIds.has(item))assisted.add(item);else if(key==='ids'&&Array.isArray(item))item.forEach(id=>{if(typeof id==='string'&&periodIds.has(id))assisted.add(id);});else if(typeof item==='object')collectIds(item,depth+1);}}};
  for(const operation of operations){try{const value=JSON.parse(operation.result_json),name=typeof value.name==='string'?value.name:'本机操作',item=tools.get(name)??{count:0,failed:0};item.count++;if(value.error){failed++;item.failed++;}tools.set(name,item);collectIds(value.data);}catch{limitations.push('部分 Agent 操作记录无法解析，未推断其类型。');}}
  const entries=dbAll("SELECT provider_name,model,state,input_tokens,output_tokens,usage_estimated,cost,cost_estimated FROM agent_conversation_entries WHERE started_at>=? AND started_at<? AND provider_name<>'本机'",[from,to]);
  const input=entries.reduce((n,e)=>n+e.input_tokens,0),output=entries.reduce((n,e)=>n+e.output_tokens,0),incomplete=entries.some(e=>e.cost===null),estimated=entries.some(e=>e.usage_estimated||e.cost_estimated);
  const models=new Map<string,{turns:number;tokens:number;cost:number|null}>();for(const e of entries){const key=e.provider_name+' / '+e.model,m=models.get(key)??{turns:0,tokens:0,cost:0};m.turns++;m.tokens+=e.input_tokens+e.output_tokens;m.cost=m.cost===null||e.cost===null?null:m.cost+e.cost;models.set(key,m);}
  const config=getAgentSettings(),model=config.models.find(m=>m.id===config.activeModelId),usageKey=model?`agentUsage:${model.providerId}:${model.id}:${now.toISOString().slice(0,7)}`:'';
  const usage=JSON.parse(dbGet('SELECT value FROM app_metadata WHERE key=?',[usageKey])?.value??'{"input":0,"output":0}');
  const usedCost=model?((usage.input*(model.inputPricePerMillion??0)+usage.output*(model.outputPricePerMillion??0))/1e6):null;
  add('agent',`来源为当前数据库，不受历史统计快照影响；仅发送计数与金额，永不发送对话正文。花费${incomplete?'不完整':estimated?'为估算':'按已配置单价计算，非真实账单'}。AI 参与指操作涉及本期新增或完成任务，不表示操作最终保留。`,[
   {title:'Agent 协作',columns:['指标','数值'],rows:[['操作数',operations.length],['失败操作',failed],['失败率',operations.length?percent(failed/operations.length):'—'],['模型请求轮数',entries.length],['输入 token',input],['输出 token',output],['token 来源',entries.some(e=>e.usage_estimated)?'估算 / 混合':'供应商返回'],['费用',incomplete?'—（单价缺失 / 不完整）':`${entries.reduce((n,e)=>n+e.cost,0).toFixed(4)}${estimated?'（估算）':''}`],['AI 参与任务 / 本期新增或完成',`${assisted.size} / ${periodIds.size}（${periodIds.size?percent(assisted.size/periodIds.size):'—'}）`],['token 预算占用（本月当前模型）',`${usage.input+usage.output} / ${model?.monthlyTokenBudget??'未设上限'}`],['费用预算占用（本月当前模型）',`${model?.inputPricePerMillion===undefined||model?.outputPricePerMillion===undefined?'—（未配置单价）':usedCost!.toFixed(4)} / ${model?.monthlyCostBudget??'未设上限'}`]]},
   {title:'工具操作',columns:['工具','次数','失败'],numeric:[1,2],rows:[...tools].map(([name,v])=>[name,v.count,v.failed])},
   {title:'模型分布',columns:['模型','轮数','token','费用'],numeric:[1,2,3],rows:[...models].map(([name,v])=>[name,v.turns,v.tokens,v.cost===null?'—（不完整）':v.cost.toFixed(4)])},
  ],[chart('工具操作分布','horizontal',[...tools.keys()],[{name:'次数',values:[...tools.values()].map(v=>v.count),color:'#0F766E'}])]);
 }
 add('narrative','模型只整理给定事实；任务引用以标题呈现，未记录的判断标记为建议。');
 if(profile.sections.includes('narrative')){take('narrativeCompleted',completed);take('narrativeOverdue',overdue);take('narrativeStale',stale);take('narrativePending',unfinished);}
 const tableSources:Record<string,HistorySnapshot[]>={completed,overdue:[...overdue].sort((a,b)=>(a.dueDate??'').localeCompare(b.dueDate??'')),lateCompleted:late,stale:[...stale].sort((a,b)=>(dbMap.get(a.id)?.updated_at??'').localeCompare(dbMap.get(b.id)?.updated_at??'')),noDue,longestTasks};
 add('details','仅展示所选明细表，超出上限的条目可在事件统计页查看。',profile.sections.includes('details')?profile.tables.map(key=>taskTable(key,REPORT_TABLE_NAMES[REPORT_TABLES.indexOf(key)],tableSources[key])):[]);
 for(const [key,value] of Object.entries(truncation))if(value.total>value.included)limitations.push(`${reportTruncationLabel(key)} 已截断：包含 ${value.included} / ${value.total}；其余 ${value.total-value.included} ${key.startsWith('notes:')?'字':'条'}见事件统计页。`);
 limitations.push(`任务记录覆盖自 ${current.coverage.slice(0,10)} 起，专注记录覆盖自 ${current.focusFrom.slice(0,10)} 起。首次查看旧周期会建立统计快照。`);
 add('limits','冻结日的修改需要在事件统计页手动重算；当前流程与 Agent 指标不随历史快照冻结。');
 const scopeLabel=[query.listId?`项目：${listNames.get(query.listId)??dbGet('SELECT name FROM lists WHERE id=?',[query.listId])?.name??'已删除项目'}`:'',query.tagId?`标签：${query.tagId==='__none__'?'无标签':dbGet('SELECT name FROM tags WHERE id=?',[query.tagId])?.name??'已删除标签'}`:'',query.priority!==undefined?`优先级：${query.priority}`:''].filter(Boolean).join(' · ')||'全部项目';
 const facts:ReportFacts={schemaVersion:1,kind:query.mode,query:{...query},profile:{...profile},range:{...range,timeZone:zone,asOf:now.toISOString()},scopeLabel:redactHistory(scopeLabel),source,
  metrics,comparison:{previous:{from:previous.from,to:previous.to},deltas},kpis,blocks,tasks:[...allRows.values()].sort((a,b)=>a.id.localeCompare(b.id)),truncation,limitations,
  allowedLists:[...listNames].map(([id,name])=>({id,name:redactHistory(name)})).sort((a,b)=>a.id.localeCompare(b.id)),allowedGroups:groupIds.map(id=>({id,name:redactHistory(groupNames.get(id)??'未分组')})),
  empty:result.created===0&&result.completed===0,upload:{fields:['标题','项目 / 项目组','标签','优先级','状态 / 阶段','日期','任务时长与周期专注','逾期天数',...(profile.includeNotes?['备注（每条最多 500 字）']:[])],tasks:allRows.size,characters:0}};
 // Apply redaction to every display/upload string, not just the task rows.
 const clean=cleanReportValue(facts);
 clean.source.factsHash=hashReportFacts(clean);clean.upload.characters=JSON.stringify(reportModelInput(clean)).length;
 return clean;
}

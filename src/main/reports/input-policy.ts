import type { ReportFacts } from '../../../types/reports';
import { reportModelInput } from './facts';

/** Keep the saved facts intact; only reduce the model's reference material. */
export function fitReportInput(facts:ReportFacts,fits:(payload:string)=>boolean) {
 const full=JSON.stringify(reportModelInput(facts));
 if(fits(full))return {payload:full,compact:false};
 // Interleave completed, overdue and other work so one category cannot consume
 // all reference slots. Never invent rows or change aggregate metrics.
 const buckets=[facts.tasks.filter(t=>t.status==='done'),facts.tasks.filter(t=>t.status!=='done'&&(t.overdueDays??0)>0),facts.tasks.filter(t=>t.status!=='done'&&(t.overdueDays??0)<=0)];
 const ordered:ReportFacts['tasks']=[];
 for(let i=0;i<Math.max(0,...buckets.map(b=>b.length));i++)for(const bucket of buckets)if(bucket[i])ordered.push(bucket[i]);
 for(let count=ordered.length;count>=0;count=count>1?Math.floor(count/2):count-1){
  const tasks=ordered.slice(0,count),lists=new Set(tasks.map(t=>t.listId)),groups=new Set(tasks.map(t=>t.groupId));
  const payload=JSON.stringify({schemaVersion:facts.schemaVersion,kind:facts.kind,range:facts.range,scopeLabel:facts.scopeLabel,
   metrics:facts.metrics,comparison:facts.comparison,
   tasks:tasks.map(({id,title,listId,groupId,status,workflowStage,overdueDays})=>({id,title,listId,groupId,status,workflowStage,overdueDays})),
   allowedLists:facts.allowedLists.filter(l=>lists.has(l.id)),allowedGroups:facts.allowedGroups.filter(g=>groups.has(g.id)),
   limitations:facts.limitations,
   modelContext:{includedTasks:tasks.length,totalReferenceTasks:facts.tasks.length,note:'模型参考资料已精简，表格、备注和部分任务未发送。仅概述所给任务，不推断未提供的细节；完整明细和精确汇总保留在本地报告。'},
  });
  if(fits(payload))return {payload,compact:true};
 }
 throw new Error('模型上下文预算不足以容纳报告汇总、工具结构和输出，请增加模型上下文预算或使用本地模板');
}

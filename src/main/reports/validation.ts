import { REPORT_SECTIONS, REPORT_TABLES, type ReportRequest, type ReportNarrative, type ReportFacts } from '../../../types/reports';
import { validDay } from '../../../types/validation';
import { cleanReportValue } from './text';

function object(value:any,keys:string[]){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))throw new Error('报告参数包含无效字段');}
function string(value:any,max=3000){if(typeof value!=='string'||value.length>max)throw new Error('报告文本无效');}
function choices(value:any,allowed:readonly string[],max=20){if(!Array.isArray(value)||value.length>max||new Set(value).size!==value.length||value.some(v=>!allowed.includes(v)))throw new Error('报告选项无效');}
export function validateReportRequest(value:any):asserts value is ReportRequest {
 object(value,['query','profile']);const q=value.query,p=value.profile;
 object(q,['mode','date','timeZone','listId','tagId','priority']);
 if(!['week','month'].includes(q.mode)||!validDay(q.date))throw new Error('报告周期无效');
 string(q.timeZone,100);new Intl.DateTimeFormat('en',{timeZone:q.timeZone});
 for(const key of ['listId','tagId'])if(q[key]!==undefined){string(q[key],200);if(!q[key])throw new Error('范围无效');}
 if(q.priority!==undefined&&![0,1,2,3].includes(q.priority))throw new Error('优先级无效');
 object(p,['format','sections','tables','includeNotes','detailLimit','staleDays','charts','remember','audience','tone']);
 choices(p.sections,REPORT_SECTIONS);choices(p.tables,REPORT_TABLES);
 if(!['markdown','html','pdf'].includes(p.format)||!['both','tables'].includes(p.charts)||!['self','team','manager'].includes(p.audience)||!['plain','concise','detailed'].includes(p.tone)||typeof p.includeNotes!=='boolean'||typeof p.remember!=='boolean'||!Number.isInteger(p.detailLimit)||p.detailLimit<10||p.detailLimit>200||!Number.isInteger(p.staleDays)||p.staleDays<1||p.staleDays>365)throw new Error('报告画像无效');
}
const textSchema={type:'string',maxLength:3000};
const idsSchema={type:'array',items:{type:'string'},maxItems:20};
const item=(properties:Record<string,unknown>)=>({type:'array',maxItems:30,items:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}});
export const narrativeSchema={type:'object',additionalProperties:false,required:['schemaVersion','headline','summary','achievements','projects','groups','flowHealth','risks','nextSteps','limitations'],properties:{
 schemaVersion:{type:'integer',enum:[1]},headline:{type:'string',maxLength:160},summary:textSchema,
 achievements:item({text:textSchema,taskIds:idsSchema}),projects:item({listId:{type:'string'},progress:textSchema,taskIds:idsSchema}),groups:item({groupId:{type:'string'},progress:textSchema,taskIds:idsSchema}),
 flowHealth:item({text:textSchema,basis:{type:'string',enum:['recorded','suggestion']}}),risks:item({text:textSchema,taskIds:idsSchema}),nextSteps:item({text:textSchema,taskIds:idsSchema,basis:{type:'string',enum:['recorded','suggestion']}}),limitations:{type:'array',maxItems:20,items:textSchema},
}};
export function validateNarrative(value:any,facts:ReportFacts,modelOutput=true):ReportNarrative {
 object(value,Object.keys(narrativeSchema.properties));
 if(value.schemaVersion!==1)throw new Error('叙述 schemaVersion 无效');
 string(value.headline,160);string(value.summary);
 const ids=new Set(facts.tasks.map(t=>t.id)),lists=new Set(facts.allowedLists.map(l=>l.id)),groups=new Set(facts.allowedGroups.map(g=>g.id));
 for(const field of ['achievements','projects','groups','flowHealth','risks','nextSteps']){
  if(!Array.isArray(value[field])||value[field].length>30)throw new Error('叙述条数无效');
  for(const row of value[field]){
   const keys=field==='projects'?['listId','progress','taskIds']:field==='groups'?['groupId','progress','taskIds']:field==='flowHealth'?['text','basis']:field==='nextSteps'?['text','taskIds','basis']:['text','taskIds'];
   object(row,keys);keys.forEach(k=>{if(!Object.hasOwn(row,k))throw new Error('叙述缺少字段');});
   string(row.progress??row.text);
   if(keys.includes('basis')&&!['recorded','suggestion'].includes(row.basis))throw new Error('建议依据无效');
   if(keys.includes('taskIds')){if(!Array.isArray(row.taskIds)||row.taskIds.length>20||row.taskIds.some((id:any)=>!ids.has(id)))throw new Error('叙述包含事实包外任务引用');
    if(modelOutput&&row.taskIds.length===0)throw new Error('成果、风险和建议必须引用任务');}
   if(field==='projects'&&!lists.has(row.listId))throw new Error('叙述包含范围外项目');
   if(field==='groups'&&!groups.has(row.groupId))throw new Error('叙述包含范围外项目组');
  }
 }
 if(!Array.isArray(value.limitations)||value.limitations.length>20)throw new Error('限制说明无效');value.limitations.forEach((v:any)=>string(v));
 if(!facts.profile.sections.includes('narrative')&&(value.headline||value.summary||['achievements','projects','groups','flowHealth','risks','nextSteps','limitations'].some(k=>value[k].length)))throw new Error('未选择叙述板块');
 if(modelOutput){
  // Numbers in task/project names are data. All other quantitative claims must
  // correspond to a deterministic metric; percentages are application-only.
  let prose=JSON.stringify(value);
  for(const name of [...facts.tasks.map(t=>t.title),...facts.allowedLists.map(l=>l.name),...facts.allowedGroups.map(g=>g.name)])if(name)prose=prose.split(name).join('');
  const counts=new Set(['created','completed','dueOpen','overdue','unfinished','lateCompleted','staleOpen','noDueOpen'].map(k=>(facts.metrics as any)[k]).filter(v=>typeof v==='number'));
  const days=new Set([facts.metrics.streakCurrent,facts.metrics.streakLongest,facts.profile.staleDays,...facts.tasks.map(t=>t.overdueDays).filter((v):v is number=>v!==null)]);
  const hours=new Set([facts.metrics.focusSeconds,facts.metrics.taskSeconds].filter((v):v is number=>v!==null).map(v=>v/3600));
  const minutes=new Set([facts.metrics.focusSeconds,facts.metrics.taskSeconds].filter((v):v is number=>v!==null).map(v=>v/60));
  for(const match of prose.matchAll(/(\d+(?:\.\d+)?)\s*(项|件|小时|分钟|天|%|％)/g)){
   const allowed=match[2]==='天'?days:match[2]==='小时'?hours:match[2]==='分钟'?minutes:counts;
   if(match[2]==='%'||match[2]==='％'||!allowed.has(Number(match[1])))throw new Error('叙述含未经应用确认的数值，请删除数值判断');
  }
 }
 return cleanReportValue(value);
}

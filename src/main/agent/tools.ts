import type { Tool } from './providers';
import { tasksService, creationUndo } from '../application/tasks.service';
import { executeOperation } from '../application/operation-receipts';
import { taskRepo } from '../db/repositories/tasks.repo';
import { reminderRepo } from '../db/repositories/reminders.repo';
import { dbAll } from '../db/client';
import { pomodoroCommand } from '../services/pomodoro';
import { validDay, normalizeTimestamp } from '../../../types/validation';
import type { ToolResult } from '../../../types/agent';
import { previewBatch } from './policy';
import { manageCatalog } from '../application/catalog.service';
import { queryStatistics } from '../services/statistics';
import { subtaskRepo } from '../db/repositories/subtasks.repo';
import { dbRun } from '../db/client';
import { validateIpcArgs } from '../ipc/validated-ipc';
const string={type:'string'}, integer={type:'integer'};
const fields={title:string,priority:{type:'integer',enum:[0,1,2,3]},plannedDate:{type:['string','null'],description:'YYYY-MM-DD，计划日期与截止和提醒分开'},dueDate:{type:['string','null'],description:'带时区的 ISO 8601 截止时间'},estimatedMinutes:{type:['integer','null'],minimum:1,maximum:525600}};
function tool(name:string,description:string,properties:any,required:string[]=[]):Tool{return{name,description,parameters:{type:'object',properties,required,additionalProperties:false}};}
export const tools:Tool[]=[
  tool('tasks_query','分页查询任务摘要。day 查询当天计划、截止或完成的任务；未完成再加 status=todo。第二项等引用必须使用此前返回的固定 ID。',{status:{type:'string',enum:['todo','done','canceled']},priority:fields.priority,search:string,plannedDate:string,day:{type:'string',description:'YYYY-MM-DD，按 Asia/Shanghai 查询当天全部相关任务'},cursor:integer,limit:{type:'integer',minimum:1,maximum:50}}),
  tool('tasks_get','读取指定 ID 的任务摘要。备注仅按需获取；附件只返回安全元数据。',{id:string,includeNotes:{type:'boolean'}},['id']),
  tool('tasks_create','创建单个任务。缺省放入收件箱，可同时设置明确提醒。',{...fields,listId:string,remindAt:{type:'string',description:'独立提醒时间，须含时区；不能仅设置截止时间代替提醒'}},['title']),
  tool('tasks_update','修改此前已查询到的单个任务。仅改变用户明确指定字段，依赖风险沿用桌面规则。',{id:string,...fields,listId:string,predecessorId:{type:['string','null']},predecessorIds:{type:'array',items:{type:'string'}},workflowStage:{type:'string',enum:['todo','doing','review']},status:{type:'string',enum:['todo','done','canceled']}},['id']),
  tool('tasks_undo','撤销此前真实操作结果中的 undoToken。',{token:string},['token']),
  tool('tasks_previewBatch','预览批量变更。只产生待确认卡片；必须由用户在本机点击确认才执行。',{ids:{type:'array',items:string,maxItems:10000},changes:{type:'object'}},['ids','changes']),
  tool('reminders_query','查询某任务的提醒和独立投递状态。',{taskId:string},['taskId']),
  tool('reminders_create','为已查询任务新增明确的提醒。',{taskId:string,remindAt:string},['taskId','remindAt']),
  tool('pomodoro_start','开始主进程权威专注计时，1–150 分钟。',{minutes:{type:'integer',minimum:1,maximum:150},taskId:string}),
  tool('pomodoro_control','暂停、继续、停止或查询番茄钟。',{action:{type:'string',enum:['pause','resume','stop','status']}},['action']),
  tool('catalog_manage','分页查询、新建、修改项目、项目集或标签；删除转交桌面确认。',{domain:{type:'string',enum:['lists','tags','projectGroups']},action:{type:'string',enum:['query','create','update']},id:string,name:string,color:string,cursor:integer},['domain','action']),
  tool('subtasks_manage','查询或管理已查询父任务下的子任务。',{taskId:string,action:{type:'string',enum:['query','create','update','delete']},id:string,title:string,isDone:{type:'boolean'}},['taskId','action']),
  tool('reminders_manage','取消或改期已查询任务的提醒；改期需独立明确时间。',{taskId:string,id:string,action:{type:'string',enum:['cancel','reschedule']},remindAt:string},['taskId','id','action']),
  tool('statistics_query','按日、周、月获取程序计算的统计摘要，含历史覆盖范围。',{mode:{type:'string',enum:['day','week','month']},date:{type:'string',description:'YYYY-MM-DD'}},['mode','date']),
  tool('desktop_open','提供本机入口卡片。today-board 打开今日专注看板；文件选择、恢复确认、附件和维护交给桌面流程。不直接执行破坏操作。',{target:{type:'string',enum:['task','today-board','projects','statistics','trash','overview','backup','export','maintenance','appearance','sound','agent','pomodoro']},taskId:string},['target']),
];
export function validateTool(name:string,args:any){
  const schema=tools.find(t=>t.name===name)?.parameters;if(!schema)throw new Error('工具不在授权白名单');
  if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>!Object.hasOwn(schema.properties,k)))throw new Error('工具参数包含未授权字段');
  for(const key of schema.required)if(args[key]===undefined)throw new Error('缺少工具参数 '+key);
  for(const [key,value]of Object.entries(args)){
    const rule=schema.properties[key],types=Array.isArray(rule.type)?rule.type:[rule.type];
    const type=value===null?'null':Array.isArray(value)?'array':typeof value==='number'&&Number.isInteger(value)?'integer':typeof value;
    if(!types.includes(type)||(typeof value==='string'&&(!value.trim()||value.length>10000))||(rule.enum&&!rule.enum.includes(value))||(type==='integer'&&(!Number.isSafeInteger(value)||Number(value)<(rule.minimum??0)||Number(value)>(rule.maximum??2147483647))))throw new Error('工具参数类型或范围无效：'+key);
  }
  if(args.predecessorIds!==undefined&&(!Array.isArray(args.predecessorIds)||args.predecessorIds.length>500||args.predecessorIds.some((id:any)=>typeof id!=='string'||!id.trim()||id.length>200)))throw new Error('前置任务列表无效');
  if(args.plannedDate!==undefined&&args.plannedDate!==null&&!validDay(args.plannedDate))throw new Error('计划日期无效');
  for(const key of ['dueDate','remindAt'])if(args[key]!=null){if(!/(Z|[+-]\d{2}:\d{2})$/.test(args[key]))throw new Error('时间必须带明确时区');normalizeTimestamp(args[key]);}
}
export function executeTool(name:string,args:any,operationId:string,known:Set<string>,undo:Set<string>):ToolResult {
  validateTool(name,args);
  if(name==='tasks_get'){
    const task=taskRepo.findById(args.id);if(!task)throw new Error('任务不存在');known.add(task.id);
    return{name,operationId,data:{id:task.id,title:task.title,status:task.status,priority:task.priority,listId:task.listId,plannedDate:task.plannedDate,dueDate:task.dueDate,estimatedMinutes:task.estimatedMinutes,...(args.includeNotes?{notes:task.notes?.slice(0,10000)}:{}),attachments:task.attachments?.slice(0,50).map(a=>({id:a.id,name:a.name,mimeType:a.mimeType,fileSize:a.fileSize}))}};
  }
  if(name==='tasks_previewBatch'){
    if(args.ids.some((id:unknown)=>typeof id!=='string'||!known.has(id as string)))throw new Error('批量任务必须来自当前会话已查询结果');
    return{name,operationId,data:previewBatch(args)};
  }
  const referenced=args.id??args.taskId;
  if(referenced && !known.has(referenced))throw new Error('请先查询并确认任务 ID');
  if(args.taskId&&!known.has(args.taskId))throw new Error('请先查询父任务');
  for(const parent of args.predecessorIds??[])if(!known.has(parent))throw new Error('请先查询前置任务');
  for(const key of ['listId','predecessorId'])if(args[key]&&args[key]!=='inbox'&&!known.has(args[key]))throw new Error('请先查询项目或前置任务');
  if(name==='desktop_open')return{name,operationId,data:{handoff:args}};
  if(name==='catalog_manage'&&args.action==='query'){const data=manageCatalog(args);if('items' in data)data.items.forEach(t=>known.add(t.id));return{name,operationId,data};}
  if(name==='statistics_query'){
    const query={...args,timeZone:'Asia/Shanghai'};validateIpcArgs('feature:statistics',[query]);const s=queryStatistics(query);
    return{name,operationId,data:{from:s.from,to:s.to,coverageFrom:s.coverageFrom,partial:s.partial,created:s.created,completed:s.completed,rate:s.rate,focusSeconds:s.focusSeconds,dueOpen:s.dueOpen,overdue:s.overdue}};
  }
  if(name==='subtasks_manage'&&args.action==='query'){const items=subtaskRepo.findByTaskId(args.taskId).slice(0,50);items.forEach(t=>known.add(t.id));return{name,operationId,data:{items}};}
  if(name==='subtasks_manage'&&args.id&&subtaskRepo.findById(args.id)?.taskId!==args.taskId)throw new Error('子任务不属于指定父任务');
  if(name==='reminders_manage'&&reminderRepo.findById(args.id)?.taskId!==args.taskId)throw new Error('提醒不属于指定任务');
  if(name==='tasks_query'){const data=tasksService.query(args);data.items.forEach(t=>known.add(t.id));while(known.size>1000)known.delete(known.values().next().value!);return{name,operationId,data};}
  if(name==='reminders_query'){const reminders=reminderRepo.findByTaskId(args.taskId).slice(0,50);reminders.forEach(r=>known.add(r.id));return{name,operationId,data:{reminders}};}
  if(name==='pomodoro_control'&&args.action==='status')return{name,operationId,data:pomodoroCommand('status')};
  if(name==='tasks_undo'&&!undo.has(args.token))throw new Error('撤销令牌不属于当前会话');
  const result=executeOperation(operationId,{name,args},()=>{
    if(name==='catalog_manage')return{name,operationId,data:manageCatalog(args)};
    if(name==='subtasks_manage'){
      if(args.action==='create'){validateIpcArgs('subtasks:create',[{taskId:args.taskId,title:args.title}]);return{name,operationId,data:subtaskRepo.create({taskId:args.taskId,title:args.title})};}
      if(args.action==='delete'){subtaskRepo.delete(args.id);return{name,operationId,data:{deleted:args.id}};}
      const data={...(args.title===undefined?{}:{title:args.title}),...(args.isDone===undefined?{}:{isDone:args.isDone})};validateIpcArgs('subtasks:update',[args.id,data]);return{name,operationId,data:subtaskRepo.update(args.id,data)};
    }
    if(name==='reminders_manage'){
      if(args.action==='cancel'){reminderRepo.delete(args.id);return{name,operationId,data:{canceled:args.id}};}
      validateIpcArgs('reminders:create',[{taskId:args.taskId,remindAt:args.remindAt}]);
      const reminder=reminderRepo.create({taskId:args.taskId,remindAt:args.remindAt});reminderRepo.delete(args.id);
      return{name,operationId,data:reminder};
    }
    if(name==='tasks_create'){
      const {remindAt,...data}=args;const task=tasksService.create({listId:'inbox',...data});
      if(remindAt)reminderRepo.create({taskId:task.id,remindAt});
      return {name,operationId,data:{id:task.id,title:task.title,status:task.status,plannedDate:task.plannedDate,dueDate:task.dueDate,remindAt,estimatedMinutes:task.estimatedMinutes},undoToken:creationUndo(task.id)};
    }
    if(name==='tasks_update'){const{id,...data}=args;const result=tasksService.update(id,data);return{name,operationId,data:{id:result.task.id,title:result.task.title,status:result.task.status,plannedDate:result.task.plannedDate,dueDate:result.task.dueDate},undoToken:result.undo?.token};}
    if(name==='tasks_undo')return{name,operationId,data:tasksService.undo(args.token).map(t=>({id:t.id,title:t.title,status:t.status}))};
    if(name==='reminders_create')return{name,operationId,data:reminderRepo.create(args)};
    if(name==='pomodoro_start')return{name,operationId,data:pomodoroCommand('start',args)};
    if(name==='pomodoro_control')return{name,operationId,data:pomodoroCommand(args.action)};
    throw new Error('未知工具');
  });
  if(result.undoToken)undo.add(result.undoToken);if(result.data?.id)known.add(result.data.id);
  return result;
}

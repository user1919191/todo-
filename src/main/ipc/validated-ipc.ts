import { ipcMain, type BrowserWindow } from 'electron';
const desktopWindows = new Map<number,string>();
export function allowDesktopWindow(window: BrowserWindow) {
 const id=window.webContents.id;
 desktopWindows.set(id,window.webContents.getURL());
 window.webContents.once('did-finish-load',()=>desktopWindows.set(id,window.webContents.getURL()));
 window.on('closed',()=>desktopWindows.delete(id));
}

import { normalizeTimestamp, validDay } from '../../../types/validation';
import { validateReportRequest } from '../reports/validation';
type Rule = (value: any) => void;
const string = (max: number, nonempty = false): Rule => value => {
  if (typeof value !== 'string' || value.length > max || (nonempty && !value.trim())) throw new Error('文本参数无效');
};
const id = string(200, true);
const bool: Rule = value => { if (typeof value !== 'boolean') throw new Error('布尔参数无效'); };
const integer: Rule = value => { if (!Number.isSafeInteger(value) || value < 0 || value > 2147483647) throw new Error('数值参数无效'); };
const oneOf = (values: any[]): Rule => value => { if (!values.includes(value)) throw new Error('枚举参数无效'); };
const optional = (rule: Rule): Rule => value => { if (value !== undefined) rule(value); };
const nullable = (rule: Rule): Rule => value => { if (value !== null) rule(value); };
const array = (rule: Rule): Rule => value => { if (!Array.isArray(value) || value.length > 100000) throw new Error('数组参数无效'); value.forEach(rule); };
const object = (rules: Record<string, Rule>): Rule => value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('对象参数无效');
  if (Object.keys(value).some(key => !Object.hasOwn(rules, key))) throw new Error('包含不允许修改的字段');
  for (const [key, rule] of Object.entries(rules)) rule(value[key]);
};
const timestamp: Rule = value => { normalizeTimestamp(value); if (typeof value !== 'string') throw new Error('日期不能为空'); };
const planned: Rule = value => { if (!validDay(value)) throw new Error('计划日期无效'); };
const attachment = object({ sourcePath: string(32767,true), name:string(1024,true), fileSize:optional(integer), mimeType:optional(nullable(string(200))) });
const minutes: Rule = value => { if (!Number.isSafeInteger(value) || value < 1 || value > 525600) throw new Error('预计耗时无效'); };
const taskFields = { repeatDaily:optional(bool), workStartedAt:optional(nullable(timestamp)),workEndedAt:optional(nullable(timestamp)),estimatedMinutes:optional(nullable(minutes)), workflowStage:optional(oneOf(['todo','doing','review'])), boardOrder:optional(integer), predecessorId:optional(nullable(id)), predecessorIds:optional(array(id)), expectedDependencyRevision:optional(string(100)), dependencyConfirmation:optional(string(100)), title:optional(string(10000,true)), notes:optional(nullable(string(1000000))), status:optional(oneOf(['todo','done','canceled'])), priority:optional(oneOf([0,1,2,3])), listId:optional(id), startDate:optional(nullable(timestamp)), dueDate:optional(nullable(timestamp)), plannedDate:optional(nullable(planned)), sortOrder:optional(integer), restoreCompletedAt:optional(timestamp) };
const projectFields = { name:optional(string(1000,true)),color:optional(nullable(string(100))),sortOrder:optional(integer) };
const featureQuery = object({basis:optional(oneOf(['plan','actual'])),groupId:optional(id),mode:oneOf(['day','week','month']),date:planned,timeZone:string(100,true),listId:optional(id),tagId:optional(id),priority:optional(oneOf([0,1,2,3]))});
const featureUpdate = object({...taskFields,tags:optional(array(id))});
const rules: Record<string, Rule[]> = {
 'feature:reportPreview':[validateReportRequest],
 'feature:reportGenerate':[id,id,bool,optional(id)],'feature:reportCancel':[id],
 'feature:reportGet':[id,optional(integer)],'feature:reportVersions':[id],
 'feature:reportEdit':[id,integer,value=>{if(!value||typeof value!=='object'||Array.isArray(value)||JSON.stringify(value).length>200000)throw new Error('叙述参数无效');}],
 'feature:reportDelete':[id],'feature:reportExport':[id,integer,oneOf(['markdown','html','pdf'])],
 'feature:statistics':[featureQuery],
 'feature:statisticsRefresh':[featureQuery],
 'feature:flowRename':[id,string(200,true)],
 'feature:flow':[object({rootId:optional(id),listId:optional(id),groupId:optional(id)})],
 'feature:boardMove':[id,oneOf(['todo','doing','review','done','canceled']),optional(nullable(id)),optional(string(100))],
 'feature:dependencyRisk':[array(id),featureUpdate],
 'feature:reviewClaim':[string(100,true)], 'feature:reviewMark':[id,bool],
 'feature:exportPreview':[object({ids:optional(array(id)),includeAttachments:bool})],
 'feature:exportSave':[id], 'feature:focus':[object({action:oneOf(['start','pause','resume','finish']),sessionId:id,taskId:optional(nullable(id)),targetSeconds:optional(integer)})],
 'feature:reminderSoundSet':[bool], 'feature:soundVolume':[value=>{if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1)throw new Error('音量无效');}], 'feature:soundMode':[oneOf(['default','beep','doorbell','custom','off'])],
 'tasks:list':[optional(object({listId:optional(id),status:optional(oneOf(['todo','done','all'])),priority:optional(oneOf([0,1,2,3])),tagId:optional(id),dueDate:optional(oneOf(['today','week','month','overdue'])),search:optional(string(10000))}))],
 'tasks:create':[object({...taskFields,title:string(10000,true),listId:id,tags:optional(array(id)),attachments:optional(array(attachment)),subtasks:optional(array(object({title:string(10000,true),isDone:bool,sortOrder:integer})))})],
 'tasks:update':[id,object({...taskFields,tags:optional(array(id))})], 'tasks:bulkUpdate':[array(id),object({plannedDate:taskFields.plannedDate,dueDate:taskFields.dueDate,listId:taskFields.listId,status:taskFields.status,priority:taskFields.priority,workflowStage:taskFields.workflowStage,estimatedMinutes:taskFields.estimatedMinutes,dependencyConfirmation:taskFields.dependencyConfirmation})],
 'tasks:search':[string(10000)],'tasks:reorder':[array(id)],'tasks:trash':[array(id)],'tasks:restore':[array(id)],'tasks:purge':[array(id)],
 'tasks:get':[id],'tasks:copyId':[id],'tasks:delete':[id],'tasks:undo':[id],'tasks:addAttachment':[id,attachment],'tasks:removeAttachment':[id],
 'tasks:getAttachmentPreviewUrl':[string(32767,true)],'tasks:openAttachment':[string(32767,true)],
 'lists:create':[object({...projectFields,name:string(1000,true),groupId:optional(nullable(id))})],
 'lists:update':[id,object({...projectFields,groupId:optional(nullable(id)),isArchived:optional(bool)})],
 'projectGroups:create':[object({...projectFields,name:string(1000,true)})],'projectGroups:update':[id,object(projectFields)],
 'tags:create':[string(1000,true),optional(string(100))],'tags:update':[id,object({name:optional(string(1000,true)),color:optional(nullable(string(100)))})],
 'subtasks:create':[object({taskId:id,title:string(10000,true)})],
 'subtasks:update':[id,object({title:optional(string(10000,true)),isDone:optional(bool),sortOrder:optional(integer)})],
 'subtasks:reorder':[id,array(id)],
 'reminders:create':[object({taskId:id,remindAt:timestamp,method:optional(oneOf(['local']))})],
 'reminders:pomodoro':[nullable(object({id,dueAt:value=>{if(!Number.isSafeInteger(value)||value<0)throw new Error('提醒时间无效');},taskId:nullable(id),phase:oneOf(['work','shortBreak','longBreak']),durationMinutes:integer})),optional(id)],
 'backup:restore':[id], 'app:setTheme':[oneOf(['light','dark','system'])], 'app:openExternal':[string(4096,true)], 'app:setAutoLaunch':[bool],
};
for (const prefix of ['lists','projectGroups','tags','subtasks','reminders']) {
  rules[prefix+':delete']=[id];
  if (['lists','projectGroups'].includes(prefix)) { rules[prefix+':get']=[id]; rules[prefix+':reorder']=[array(id)]; }
}
rules['subtasks:toggle']=[id];
export function validateIpcArgs(channel: string, args: any[]) {
  const expected = rules[channel] ?? [];
  if (args.length > expected.length) throw new Error('参数数量无效');
  expected.forEach((rule, index) => rule(args[index]));
}
export const safeIpc = {
 handle(channel: string, listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => any) {
   ipcMain.handle(channel, (event, ...args) => { if (!desktopWindows.has(event.sender.id) || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== desktopWindows.get(event.sender.id)) throw new Error('此窗口无权调用桌面接口'); validateIpcArgs(channel, args); return listener(event, ...args); });
 },
};

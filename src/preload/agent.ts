// Standalone copy: sandboxed Electron preloads cannot require shared local chunks.
import { contextBridge, ipcRenderer } from 'electron';
import type { AgentAPI } from '../../types/agent';
const invoke=(name:string,...args:any[])=>ipcRenderer.invoke('agent:'+name,...args);
function on(name:string,callback:(data:any)=>void){const listener=(_:unknown,data:any)=>callback(data);ipcRenderer.on('agent:'+name,listener);return()=>{ipcRenderer.removeListener('agent:'+name,listener);};}
export const agentAPI:AgentAPI={
  settings:()=>invoke('settings'),saveSettings:value=>invoke('saveSettings',value),testModel:()=>invoke('testModel'),models:id=>invoke('models',id),
  webhook:()=>invoke('webhook'),saveWebhook:value=>invoke('saveWebhook',value),testWebhook:()=>invoke('testWebhook'),deliveries:()=>invoke('deliveries'),
  state:()=>invoke('state'),send:(text,id)=>invoke('send',text,id),stop:()=>invoke('stop'),clear:()=>invoke('clear'),undo:(token,id)=>invoke('undo',token,id),
  newConversation:()=>invoke('newConversation'),retryHistorySave:()=>invoke('retryHistorySave'),history:page=>invoke('history',page),historyEntries:(id,page)=>invoke('historyEntries',id,page),deleteConversation:id=>invoke('deleteConversation',id),openLink:url=>invoke('openLink',url),
  confirm:(token,accept)=>invoke('confirm',token,accept),
  openDesktop:(target,taskId)=>invoke('openDesktop',target,taskId),onDesktop:callback=>on('desktop',callback),
  toggle:()=>invoke('toggle'),close:()=>invoke('close'),move:(x,y,end)=>invoke('move',x,y,end),
  onState:callback=>on('state',callback),onChanged:callback=>on('changed',callback),pomodoro:(action,input)=>action==='migrate'?invoke('pomodoroMigrate',input):invoke('pomodoro',action,input),onPomodoro:callback=>on('pomodoro',callback),
};

contextBridge.exposeInMainWorld('agentAPI',agentAPI);

import { contextBridge,ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('reminderAPI',{
 current:()=>ipcRenderer.invoke('reminder:current'),
 acknowledge:()=>ipcRenderer.invoke('reminder:acknowledge'),
 dismiss:()=>ipcRenderer.invoke('reminder:dismiss'),
 openTask:()=>ipcRenderer.invoke('reminder:openTask'),
});

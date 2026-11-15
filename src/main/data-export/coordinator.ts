import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { app,dialog,shell } from 'electron';
import { exportDatabaseSnapshot,getDatabaseDirectory } from '../db/client';
import { syncFile } from '../db/journal';
import type { ExportRequest,ExportPreview } from '../../../types/features';
let preview:{token:string;json:string;expires:number}|null=null;
let worker:Worker|null=null;
let lastSavedPath:string|null=null;
export async function previewTaskExport(request:ExportRequest):Promise<ExportPreview> {
 if(worker)throw new Error('已有导出正在准备');preview=null;
 const result:any=await new Promise((resolve,reject)=>{
  const current=new Worker(app.isPackaged ? path.join(app.getAppPath(),'dist/main/task-export-worker.js') : path.resolve('dist/main/task-export-worker.js'),{workerData:{snapshot:exportDatabaseSnapshot(),directory:getDatabaseDirectory(),request,version:app.getVersion(),timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}});worker=current;
  current.on('message',message=>message.error?reject(new Error(message.error)):resolve(message.result));
  current.on('error',reject);current.on('exit',code=>{if(code!==0)reject(new Error('导出已取消或准备失败'));});
 }).finally(()=>{void worker?.terminate();worker=null;});
 const token=randomUUID();preview={token,json:result.json,expires:Date.now()+5*60000};
 return {token,tasks:result.tasks,addedPredecessors:result.addedPredecessors,attachments:result.attachments,bytes:result.bytes};
}
export function cancelTaskExport(){if(worker)void worker.terminate();preview=null;}
export async function saveTaskExport(token:string) {
 if(!preview||preview.token!==token||preview.expires<Date.now())throw new Error('导出预览已过期，请重新预览');
 const snapshot=preview;
 const result=await dialog.showSaveDialog({title:'导出 Todo 数据',defaultPath:'DoList-tasks-'+new Date().toISOString().slice(0,10)+'.dolist.json',filters:[{name:'DoList Todo JSON',extensions:['json']}]});
 if(result.canceled||!result.filePath)return null;
 const temporary=result.filePath+'.'+randomUUID()+'.tmp';
 try {syncFile(temporary,Buffer.from(snapshot.json));await fs.promises.rename(temporary,result.filePath);if(preview===snapshot)preview=null;lastSavedPath=result.filePath;return {path:result.filePath};}
 finally {await fs.promises.unlink(temporary).catch(()=>{});}
}
export function openLastExportFolder() {
 if(!lastSavedPath)throw new Error('没有可打开的导出文件');
 shell.showItemInFolder(lastSavedPath);
}

import { app, BrowserWindow, dialog, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { syncFile } from '../db/journal';
import { readReport } from './service';
import { escapeHtml, renderReportHtml, reportTitle } from '../../reports/render';
import { addLocalDays } from '../services/local-time';
import type { ReportFormat, ReportVersion } from '../../../types/reports';

let exporting=false;
/** Read only Chromium's own named destinations and page tree, not arbitrary PDFs. */
export function pdfChapterPages(bytes:Buffer,chapterIds:string[]):Map<string,number>{
 const source=bytes.toString('latin1'),objects=new Map<string,string>();
 for(const match of source.matchAll(/(?:^|\n)(\d+) 0 obj\s*([\s\S]*?)endobj/g))objects.set(match[1],match[2]);
 const pageIds:string[]=[];
 const root=[...objects].find(([,body])=>body.includes('/Type /Catalog'))?.[1].match(/\/Pages (\d+) 0 R/)?.[1];
 const walk=(id:string)=>{const body=objects.get(id)??'';if(/\/Type \/Page\b/.test(body)){pageIds.push(id);return;}const kids=body.match(/\/Kids \[([\s\S]*?)\]/)?.[1]??'';for(const ref of kids.matchAll(/(\d+) 0 R/g))walk(ref[1]);};
 if(root)walk(root);
 const result=new Map<string,number>();
 for(const id of chapterIds){const destination=source.match(new RegExp('/'+id+' \\[(\\d+) 0 R /XYZ'))?.[1];const page=destination?pageIds.indexOf(destination)+1:0;if(page)result.set(id,page);}
 return result;
}
export async function reportPdf(version:ReportVersion):Promise<Buffer>{
 const directory=fs.mkdtempSync(path.join(app.getPath('temp'),'dolist-report-'));
 const file=path.join(directory,'report.html');
 const window=new BrowserWindow({show:false,width:1100,height:900,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,javascript:false,partition:'report-print-'+randomUUID()}});
 try{
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',event=>event.preventDefault());
  window.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_details,callback)=>callback({cancel:true}));
  const html=renderReportHtml(version);
  syncFile(file,html);await window.loadFile(file);
  const e=escapeHtml;
  const options:Electron.PrintToPDFOptions={pageSize:'A4',printBackground:true,preferCSSPageSize:true,
   generateDocumentOutline:true,generateTaggedPDF:true,displayHeaderFooter:true,
   headerTemplate:`<div style="font-size:8px;width:100%;margin:0 14mm;color:#6B7280">${e(reportTitle(version.facts))}</div>`,
   footerTemplate:`<div style="font-size:8px;width:100%;margin:0 14mm;color:#6B7280">${e(version.createdAt)} · ${version.facts.source.factsHash.slice(0,12)} <span style="float:right">第 <span class="pageNumber"></span> / <span class="totalPages"></span> 页</span></div>`,
  };
  const first=await window.webContents.printToPDF(options),ids=version.facts.blocks.map(b=>b.id);
  const pages=pdfChapterPages(first,ids);
  if(pages.size!==ids.length)throw new Error('PDF 目录页码无法核对，请使用 HTML 网页交付或重试');
  // A second pass fills page numbers into a reserved inline slot; no layout shift.
  const numbered=html.replace(/<span class="toc-page" data-chapter="([a-z]+)">.*?<\/span>/g,(_m,id)=>`<span class="toc-page" data-chapter="${id}">第 ${pages.get(id)} 页</span>`);
  syncFile(file,numbered);await window.loadFile(file);
  const final=await window.webContents.printToPDF(options);
  const finalPages=pdfChapterPages(final,ids);
  if(ids.some(id=>finalPages.get(id)!==pages.get(id)))throw new Error('PDF 分页发生变化，请重试');
  return final;
 }finally{window.destroy();fs.rmSync(directory,{recursive:true,force:true});}
}
export async function saveReportExport(id:string,version:number,format:ReportFormat):Promise<string|null>{
 if(exporting)throw new Error('已有报告正在导出');exporting=true;
 let temporary:string|undefined;
 try{
  const report=readReport(id,version,false),extension=format==='markdown'?'md':format;
  const fileName=`DoList-${report.facts.kind==='week'?'周报':'月报'}-${report.facts.range.from}_${addLocalDays(report.facts.range.to,-1)}.${extension}`;
  const target=await dialog.showSaveDialog({title:'导出报告',defaultPath:fileName,filters:[{name:format==='pdf'?'PDF':format==='html'?'HTML 网页':'Markdown',extensions:[extension]}]});
  if(target.canceled||!target.filePath)return null;
  const bytes=format==='pdf'?await reportPdf(report):Buffer.from(format==='html'?renderReportHtml(report):report.markdown,'utf8');
  temporary=target.filePath+'.'+randomUUID()+'.tmp';syncFile(temporary,bytes);fs.renameSync(temporary,target.filePath);temporary=undefined;
  shell.showItemInFolder(target.filePath);return target.filePath;
 }finally{if(temporary&&fs.existsSync(temporary))fs.unlinkSync(temporary);exporting=false;}
}

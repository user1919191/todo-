import type { ReportVersion, ReportFacts, ReportNarrative, ReportChart, ReportTableData } from '../../types/reports';
import { REPORT_SECTIONS } from '../../types/reports';
import { addLocalDays } from '../main/services/local-time';
import { lineSegments, heatLevel } from '../renderer/features/statistics/statisticsDerive';

export const escapeHtml=(value:unknown)=>String(value??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const md=(value:unknown)=>String(value??'—').replace(/\\/g,'\\\\').replace(/[|<>\[\]`*_]/g,'\\$&').replace(/\r?\n/g,' ');
export const reportTitle=(f:ReportFacts)=>`${f.kind==='week'?'周报':'月报'}：${f.range.from}—${addLocalDays(f.range.to,-1)}`;
export function templateNarrative(facts:ReportFacts):ReportNarrative {
 return {schemaVersion:1,headline:facts.empty?'本周期暂无新增或完成记录':'本期工作记录与待推进事项',summary:'本地模板报告：确定性指标已整理，未调用模型。',achievements:[],projects:[],groups:[],flowHealth:[],risks:[],nextSteps:[],limitations:[]};
}
function narrativeLines(f:ReportFacts,n:ReportNarrative):{title:string;lines:string[]}[]{
 const taskMap=new Map(f.tasks.map(t=>[t.id,t.title]));
 const refs=(ids:string[])=>ids.length?' '+ids.map(id=>`「${taskMap.get(id)??'任务已删除'}」`).join('、'):'';
 const name=(items:{id:string;name:string}[],id:string)=>items.find(i=>i.id===id)?.name??'已删除';
 return [{title:'主要成果',lines:n.achievements.map(i=>i.text+refs(i.taskIds))},
  {title:'项目进展',lines:[...n.projects.map(i=>`「${name(f.allowedLists,i.listId)}」${i.progress}${refs(i.taskIds)}`),...n.groups.map(i=>`项目组「${name(f.allowedGroups,i.groupId)}」${i.progress}${refs(i.taskIds)}`)]},
  {title:'流量健康判断',lines:n.flowHealth.map(i=>(i.basis==='suggestion'?'建议：':'依据记录：')+i.text)},
  {title:'风险与待确认事项',lines:n.risks.map(i=>i.text+refs(i.taskIds))},
  {title:'下期建议',lines:n.nextSteps.map(i=>(i.basis==='suggestion'?'建议：':'依据记录：')+i.text+refs(i.taskIds))}];
}
function snapshotText(f:ReportFacts){const s=f.source.snapshot,p=f.source.previousSnapshot;return `最近 7 天实时计算；本期 ${s.frozenDays.length} 天使用冻结快照${s.savedAtRange?`（保存于 ${s.savedAtRange[0]} 至 ${s.savedAtRange[1]}）`:''}。上期 ${p.frozenDays.length} 天使用冻结快照${p.savedAtRange?`（保存于 ${p.savedAtRange[0]} 至 ${p.savedAtRange[1]}）`:''}。修改旧任务后请在事件统计页重算对应周期。`;}
export function renderReportMarkdown(f:ReportFacts,n:ReportNarrative,source='template',generatedAt=f.range.asOf):string {
 const table=(t:ReportTableData)=>`### ${t.title}\n\n| ${t.columns.map(md).join(' | ')} |\n| ${t.columns.map(()=>'---').join(' | ')} |\n${t.rows.length?t.rows.map(r=>'| '+r.map(md).join(' | ')+' |').join('\n'):'| '+t.columns.map((_,i)=>i===0?'暂无记录':'—').join(' | ')+' |'}\n`;
 let text=`# ${reportTitle(f)}\n\n> 范围：${md(f.scopeLabel)}；时区：${f.range.timeZone}\n> 生成时间：${generatedAt}；数据版本：${f.source.factsHash.slice(0,12)}；口径版本：1\n> ${snapshotText(f)}\n> 指标可能含冻结快照；流程 / 阶段 / 子任务及 Agent 为当前状态。${source==='template'?'本地模板，未调用模型。':''}\n\n`;
 if(f.profile.sections.includes('narrative'))text+=`## 结论摘要\n\n${md(n.headline)}\n\n${md(n.summary)}\n\n`;
 if(!f.blocks.length)text+='未选择报告板块。\n';
 for(const block of f.blocks){text+=`## ${String(REPORT_SECTIONS.indexOf(block.id as any)+1).padStart(2,'0')} ${block.title}\n\n${block.interpretation}\n\n`;
  for(const t of block.tables)text+=table(t)+'\n';
  if(block.id==='narrative')for(const part of narrativeLines(f,n))text+=`### ${part.title}\n\n${part.lines.map((line,i)=>`${i+1}. ${md(line)}`).join('\n')||'暂无明确记录；不推断未发生的成果。'}\n\n`;
  if(block.id==='limits')text+=[...f.limitations,...n.limitations].map(l=>'- '+md(l)).join('\n')+'\n';
 }
 return text;
}

export const REPORT_CSS=`
@page { size:A4 portrait; margin:16mm 14mm 18mm 14mm; }
:root { --ink:#111827;--mute:#6B7280;--line:#E5E7EB;--card:#F9FAFB;--primary:#0F766E;--done:#16A34A;--new:#2563EB;--risk:#DC2626;--warn:#D97706; }
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:white;color:var(--ink);font:10.5pt/1.5 "Microsoft YaHei","PingFang SC","Noto Sans SC","Source Han Sans SC",sans-serif}
.wrap{max-width:182mm;margin:0 auto}h1{font-size:20pt;line-height:1.3;margin:0 0 12pt;letter-spacing:-.02em}h2{font-size:14pt;line-height:1.35;break-after:avoid;margin:0 0 12pt}h3{font-size:11.5pt;line-height:1.4;break-after:avoid;margin:12pt 0 6pt}p{margin:6pt 0}a{color:var(--primary);text-decoration:none}section{margin-top:24pt;border-top:1pt solid var(--line);padding-top:12pt;scroll-margin-top:16px}.chapter{color:var(--primary);font-variant-numeric:tabular-nums;margin-right:8pt}.meta{color:var(--mute);font-size:9pt}.badge{display:inline-block;border:.5pt solid var(--line);padding:1pt 5pt;font-size:8pt;margin:2pt 4pt 2pt 0}.note{border-left:3pt solid var(--warn);background:var(--card);padding:6pt 8pt;font-size:8pt}.summary{background:var(--card);padding:12pt}.summary .headline{font-size:14pt;font-weight:700}.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4mm}.kpi{background:var(--card);padding:12pt;break-inside:avoid;min-width:0}.kpi span{font-size:9pt}.kpi b{font-size:22pt;line-height:1.1;display:block;margin:6pt 0;overflow-wrap:anywhere}.kpi small{font-size:8pt;color:var(--mute)}
figure{break-inside:avoid;margin:12pt 0}figcaption{font-size:8pt;color:var(--mute);margin-top:6pt}svg{display:block;width:100%;height:auto}table{width:100%;border-collapse:collapse;font-size:9pt;line-height:1.35;table-layout:fixed;margin:6pt 0 12pt}thead{display:table-header-group}tr{break-inside:avoid}th,td{border-bottom:.5pt solid var(--line);padding:5pt 4pt;text-align:left;vertical-align:top;overflow-wrap:anywhere;min-height:6mm}th{background:var(--card);font-weight:600}td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}.legend{display:flex;gap:12pt;flex-wrap:wrap;font-size:8pt}.legend i{display:inline-block;width:10pt;height:3pt;vertical-align:middle;margin-right:4pt}.toc{font-size:10.5pt}.toc ol{list-style:none;padding:0}.toc li{margin:8pt 0}.toolbar{font-size:10.5pt}.chart-control{position:relative;margin:12pt 0;display:inline-block;font-size:10.5pt}.chart-control input{margin-right:6pt}body:has(#tables-only:checked) .report-chart{display:none}.details-section{break-before:page}.muted{color:var(--mute)}.risk{color:var(--risk)}p,li{orphans:2;widows:2}ol{padding-left:20pt}footer{font-size:8pt;color:var(--mute);border-top:1pt solid var(--line);margin-top:24pt;padding-top:8pt}details{font-size:8pt}summary{cursor:pointer} .screen-print{display:none}.toc-page{display:none}
@media screen{.report-extra{display:none}body:has(#details-all:checked) .report-extra{display:table-row}body{font-size:14px;background:#F9FAFB}.wrap{max-width:960px;padding:24px;background:white}h1{font-size:26.67px}h2{font-size:18.67px}h3{font-size:15.33px}.meta,table{font-size:12px}.note,figcaption,.legend,.badge,footer,details,.kpi small{font-size:11px}.kpi span{font-size:12px}.toc{max-width:960px;margin:0 auto;padding:16px 24px;background:white;border-bottom:1px solid var(--line)}.toc ol{display:flex;gap:8px 18px;flex-wrap:wrap;margin:0}.toc li{margin:0}.toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px}.report-chart svg{max-height:290px}td>span{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}}
@media screen and (min-width:1200px){body{padding-left:232px}.toc{position:fixed;left:0;top:0;width:220px;height:100vh;border-right:1px solid var(--line);padding:32px 20px}.toc ol{display:block}.toc li{margin:14px 0}.wrap{margin-left:auto;margin-right:auto}.report-columns{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:16px}.report-columns>article{grid-column:span 8}.report-columns>aside{grid-column:span 4}.kpis{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media screen and (max-width:767px){.wrap{padding:16px}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.toc{padding:16px}table{font-size:11px}.table-scroll{overflow:auto}.kpi{padding:12px}.kpi b{font-size:25px}}
@media print{body{background:white;color:#111827;padding:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}.wrap{max-width:none;padding:0}.toc{position:static;padding:0;font-size:8pt}.toc ol{columns:2;list-style:none;margin:6pt 0}.toc li{margin:3pt 0}.toc a{color:var(--ink)}.toc-page{display:inline-block;float:right;width:48pt;text-align:right;font-variant-numeric:tabular-nums}.toc li{padding-right:12pt}.toolbar,.chart-control,.screen-only{display:none!important}.kpis{grid-template-columns:repeat(4,minmax(0,1fr))}.table-scroll{overflow:visible}.report-chart svg{max-height:58mm}footer{display:none}details>*{display:block!important}.kpi b{font-size:22pt}a{color:inherit}}
`;
function tableHtml(t:ReportTableData){const num=(i:number)=>t.numeric?.includes(i)?' class="num"':'';return `<h3>${escapeHtml(t.title)}</h3><div class="table-scroll"><table><thead><tr>${t.columns.map((c,i)=>`<th${num(i)}>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${t.rows.length?t.rows.map((row,index)=>`<tr${t.detail&&index>=10?' class="report-extra"':''}>${row.map((v,i)=>`<td${num(i)}><span>${escapeHtml(v)}</span></td>`).join('')}</tr>`).join(''):`<tr><td colspan="${t.columns.length}">暂无记录</td></tr>`}</tbody></table></div>`;}
function svgChart(c:ReportChart):string {
 const e=escapeHtml,colors=['#0F766E','#16A34A','#2563EB','#D97706','#6B7280'];
 const max=Math.max(1,...c.series.flatMap(s=>s.values.filter((v):v is number=>v!==null))),min=Math.min(0,...c.series.flatMap(s=>s.values.filter((v):v is number=>v!==null)));
 if(!c.labels.length)return `<figure class="report-chart"><h3>${e(c.title)}</h3><p class="note">暂无可用记录</p></figure>`;
 let drawing='',height=220;
 if(c.kind==='heatmap'){
  const hours=c.labels.length===168,columns=hours?24:7,offset=hours?0:(new Date(c.labels[0]+'T12:00:00Z').getUTCDay()+6)%7;const rows=Math.ceil((c.labels.length+offset)/columns);height=rows*25+35;
  drawing=c.series[0].values.map((v,i)=>{const position=i+offset,x=(position%columns)*(hours?26:80)+45,y=Math.floor(position/columns)*25+12;const level=heatLevel(v??0,max);return `<g><title>${e(c.labels[i])}：${v===null?'未记录':v}</title><rect x="${x}" y="${y}" width="${hours?22:72}" height="21" fill="${v===null?'none':`rgba(15,118,110,${level?0.2+level*.15:.06})`}" stroke="#E5E7EB" ${v===null?'stroke-dasharray="3 2"':''}/>${!hours?`<text x="${x+3}" y="${y+15}" font-size="10">${e(c.labels[i].slice(5))} ${v??'—'}</text>`:''}</g>`;}).join('');
  if(hours)drawing+=Array.from({length:7},(_,i)=>`<text x="4" y="${i*25+28}" font-size="10">周${'一二三四五六日'[i]}</text>`).join('')+Array.from({length:8},(_,i)=>`<text x="${i*78+45}" y="${height-3}" font-size="10">${i*3}时</text>`).join('');
 }else if(c.kind==='horizontal'){
  const count=Math.min(8,c.labels.length);height=Math.max(60,count*32+24);
  drawing=c.labels.slice(0,8).map((label,i)=>`<text x="0" y="${i*32+20}" font-size="11">${e(label.slice(0,22))}</text>`+c.series.map((s,j)=>`<rect x="270" y="${i*32+j*9+5}" width="${(s.values[i]??0)/max*280}" height="7" fill="${s.color}"/><text x="570" y="${i*32+j*11+12}" font-size="10">${s.values[i]??'—'}</text>`).join('')).join('');
  if(c.labels.length>8)drawing+=`<text x="0" y="${height-1}" font-size="10">其他 ${c.labels.length-8} 项见数据表</text>`;
 }else if(c.kind==='donut'){
  const vals=c.series[0].values.map(v=>v??0),total=vals.reduce((a,b)=>a+b,0);let offset=0;
  drawing=`<circle cx="110" cy="100" r="65" fill="none" stroke="#E5E7EB" stroke-width="24"/>`;
  vals.forEach((value,i)=>{const dash=total?value/total*408.407:0;drawing+=`<circle cx="110" cy="100" r="65" fill="none" stroke="${colors[i%5]}" stroke-width="24" stroke-dasharray="${dash} ${408.407-dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 110 100)"/><text x="240" y="${30+i*30}" font-size="12">${e(c.labels[i])}：${value}</text>`;offset+=dash;});
  drawing+=`<text x="110" y="105" text-anchor="middle" font-size="22">${total}</text>`;
 }else{
  const x=(i:number)=>40+i*590/Math.max(1,c.labels.length-1),y=(v:number)=>180-(v-min)/(max-min)*155;
  drawing=Array.from({length:5},(_,i)=>{const v=min+(max-min)*i/4;return `<line x1="40" y1="${y(v)}" x2="650" y2="${y(v)}" stroke="#E5E7EB"/><text x="2" y="${y(v)+4}" font-size="10">${Math.round(v)}</text>`;}).join('');
  c.labels.forEach((label,i)=>{if(i%Math.max(1,Math.ceil(c.labels.length/8))===0)drawing+=`<text x="${x(i)}" y="207" text-anchor="middle" font-size="10">${e(label)}</text>`;if(c.series.every(s=>s.values[i]===null))drawing+=`<rect x="${x(i)-6}" y="25" width="12" height="155" fill="url(#future)"/><text x="${x(i)}" y="17" font-size="8" text-anchor="middle">未到/未记录</text>`;});
  for(const s of c.series){if(c.kind==='bar')drawing+=s.values.map((v,i)=>v===null?'':`<rect x="${x(i)-5}" y="${y(v)}" width="10" height="${Math.max(0,y(0)-y(v))}" fill="${s.color}"/>`).join('');else drawing+=lineSegments(s.values,x,y).map(points=>`<polyline points="${points}" fill="none" stroke="${s.color}" stroke-width="2" ${s.name.includes('均线')?'stroke-dasharray="6 3"':''}/>`).join('');}
 }
 return `<figure class="report-chart"><h3>${e(c.title)}</h3><svg viewBox="0 0 680 ${height}" role="img" aria-label="${e(c.title)}"><defs><pattern id="future" patternUnits="userSpaceOnUse" width="6" height="6"><path d="M0 6L6 0" stroke="#E5E7EB"/></pattern></defs>${drawing}</svg><figcaption>${e(c.title)}；缺失值显示为未记录，未来桶标为未到。</figcaption><div class="legend">${c.series.map(s=>`<span><i style="background:${s.color}"></i>${e(s.name)}</span>`).join('')}${c.kind==='heatmap'?'<span>色阶：浅 → 深，共 5 级</span>':''}</div></figure>`;
}
export function renderReportHtml(version:Pick<ReportVersion,'facts'|'narrative'|'source'|'createdAt'>,preview=false):string {
 const f=version.facts,n=version.narrative,e=escapeHtml;
 const chapters=f.blocks.map(b=>({id:b.id,title:b.title,number:String(REPORT_SECTIONS.indexOf(b.id as any)+1).padStart(2,'0')}));
 const narrative=narrativeLines(f,n);
 let body=`<nav class="toc" aria-label="报告目录"><b>报告目录</b><ol>${chapters.map(c=>`<li><a href="#${c.id}">${c.number} ${e(c.title)}<span class="toc-page" data-chapter="${c.id}">第 — 页</span></a></li>`).join('')}</ol></nav><main class="wrap"><header><p class="meta">DOLIST · ${f.kind==='week'?'WEEKLY':'MONTHLY'} REPORT</p><h1>${e(reportTitle(f))}</h1><p class="meta">范围：${e(f.scopeLabel)} · 时区：${e(f.range.timeZone)}<br>生成时间：${e(version.createdAt)} · 数据版本：${f.source.factsHash.slice(0,12)} · 口径版本：1</p><p><span class="badge">${version.source==='template'?'本地模板 · 未调用模型':version.source==='edited'?'用户编辑版本':'已校验模型叙述'}</span><span class="badge">已冻结 ${f.source.snapshot.frozenDays.length} 天</span><span class="badge">专注自 ${e(f.source.focusFrom.slice(0,10))} 起</span>${Object.values(f.truncation).some(t=>t.included<t.total)?'<span class="badge">⚠ 明细截断</span>':''}</p><p class="note">${e(snapshotText(f))}<br>指标可能含冻结快照；流程 / 阶段 / 子任务、Agent 协作读取当前状态。</p></header><label class="chart-control"><input id="tables-only" type="checkbox" ${f.profile.charts==='tables'?'checked':''}>仅数据表（取消选中显示图形）</label>`;
 body+='<label class="chart-control"><input id="details-all" type="checkbox">展开全部明细（默认前 10 条，PDF 始终全部打印）</label>';
 if(f.profile.sections.includes('narrative'))body+=`<section class="summary report-columns"><article><h2>结论摘要</h2><p class="headline">${e(n.headline)}</p><p>${e(n.summary)}</p></article><aside><h3>本期要点</h3><ol>${n.achievements.slice(0,3).map(i=>`<li>${e(i.text)}</li>`).join('')}</ol></aside></section>`;
 if(!chapters.length)body+='<p class="note">未选择报告板块；未调用模型。</p>';
 for(const block of f.blocks){const ch=chapters.find(c=>c.id===block.id)!;body+=`<section id="${block.id}" ${block.id==='details'?'class="details-section"':''}><h2><span class="chapter">${ch.number}</span>${e(block.title)}</h2><p>${e(block.interpretation)}</p>`;
  if(block.id==='overview')body+=`<div class="kpis">${f.kpis.map(k=>`<div class="kpi"><span>${e(k.label)}</span><b>${e(k.value)}</b><small>${e(k.delta)}${k.reason?'<br>'+e(k.reason):''}</small></div>`).join('')}</div>`;
  body+=block.charts.map(svgChart).join('');
  body+=block.tables.map(tableHtml).join('');
  if(block.id==='narrative')body+=narrative.map(p=>`<h3>${e(p.title)}</h3>${p.lines.length?'<ol>'+p.lines.map(l=>'<li>'+e(l)+'</li>').join('')+'</ol>':'<p class="muted">暂无明确记录；不推断未发生的成果。</p>'}`).join('');
  if(block.id==='limits')body+='<ul>'+[...f.limitations,...n.limitations].map(l=>`<li>${e(l)}</li>`).join('')+'</ul>';
  body+='</section>';
 }
 body+=`<details class="screen-only"><summary>追溯：事实包内任务引用</summary><ul>${f.tasks.map(t=>`<li>${e(t.title)} · ${e(t.id)}</li>`).join('')}</ul></details><footer>生成时间 ${e(version.createdAt)} · 数据版本 ${f.source.factsHash.slice(0,12)}</footer></main>`;
 // Optional progressive enhancement for offline HTML. Content and CSS chart
 // switching remain usable without JS; app preview/PDF never execute scripts.
 if(!preview)body=body.replace('<main class="wrap">','<main class="wrap"><div class="toolbar screen-only"><span></span><button id="report-print" type="button">打印报告</button></div>')+'<script nonce="dolist-report-print">document.getElementById("report-print").addEventListener("click",function(){window.print()});</script>';
 return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'nonce-dolist-report-print';"><title>${e(reportTitle(f))}</title><style>${REPORT_CSS}</style></head><body>${body}</body></html>`;
}

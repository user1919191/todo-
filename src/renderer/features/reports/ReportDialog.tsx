import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useUIStore } from '../settings/uiStore';
import { DEFAULT_REPORT_PROFILE, REPORT_SECTIONS, REPORT_SECTION_NAMES, REPORT_TABLES, REPORT_TABLE_NAMES, reportTruncationLabel,
  type ReportProfile, type ReportPreview, type ReportVersion, type ReportSummary, type ReportNarrative } from '../../../../types/reports';
import type { StatisticsQuery } from '../../../../types/features';
import { renderReportHtml, reportTitle } from '../../../reports/render';
import './reports.css';

const key='dolist-report-profile-v1';
function initialProfile():ReportProfile {
 try{const saved=JSON.parse(localStorage.getItem(key)??'null');if(saved&&Array.isArray(saved.sections)&&Array.isArray(saved.tables))return {...DEFAULT_REPORT_PROFILE,...saved,sections:saved.sections.filter((s:string)=>REPORT_SECTIONS.includes(s as any)),tables:saved.tables.filter((s:string)=>REPORT_TABLES.includes(s as any))};}catch{}
 return structuredClone(DEFAULT_REPORT_PROFILE);
}
export function ReportDialog({query,onClose,blockedGroup}:{query:StatisticsQuery;onClose:()=>void;blockedGroup:boolean}){
 const api=window.electronAPI.features.reports;
 const [profile,setProfile]=useState(initialProfile),[step,setStep]=useState<'options'|'facts'|'view'|'history'>('options');
 const [preview,setPreview]=useState<ReportPreview|null>(null),[version,setVersion]=useState<ReportVersion|null>(null);
 const [history,setHistory]=useState<ReportSummary[]>([]),[versions,setVersions]=useState<{version:number;source:string;createdAt:string}[]>([]);
 const [busy,setBusy]=useState(false),[generating,setGenerating]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState(''),[stream,setStream]=useState('');
 const [editing,setEditing]=useState<ReportNarrative|null>(null),[rebuild,setRebuild]=useState(false),[deleteConfirm,setDeleteConfirm]=useState(false);
 const [exportFormat,setExportFormat]=useState(profile.format);
 const job=useRef(''),live=useRef(true),regenerateId=useRef<string|undefined>();
 useEffect(()=>{live.current=true;const unsubscribe=api.onProgress(event=>{if(event.jobId===job.current){setStatus(event.stage);setStream(event.preview);}});return()=>{live.current=false;unsubscribe();if(job.current)void api.cancel(job.current);};},[]);
 const update=<K extends keyof ReportProfile>(field:K,value:ReportProfile[K])=>setProfile(p=>({...p,[field]:value}));
 const run=async(action:()=>Promise<void>)=>{setBusy(true);setError('');setStatus('');try{await action();}catch(e){setError(e instanceof Error?e.message:'操作失败，请重试');}finally{if(live.current)setBusy(false);}};
 const show=async(value:ReportVersion)=>{setVersion(value);setExportFormat(value.facts.profile.format);setVersions(await api.versions(value.reportId));setStep('view');setEditing(null);setDeleteConfirm(false);};
 const prepare=()=>void run(async()=>{
  if(blockedGroup&&!regenerateId.current)throw new Error('报告暂不支持项目组范围，请先清除项目组筛选。');
  const target=regenerateId.current&&version?version.facts.query:query;
  if(rebuild)await window.electronAPI.features.statisticsRefresh(target);
  const result=await api.preview({query:target,profile});
  setPreview(result);setStep('facts');setExportFormat(profile.format);
  if(profile.remember)localStorage.setItem(key,JSON.stringify(profile));else localStorage.removeItem(key);
 });
 const generate=(model:boolean)=>void run(async()=>{
  if(!preview)throw new Error('请先预览事实');
  setGenerating(true);job.current=crypto.randomUUID();setStream('');
  try{const result=await api.generate(preview.token,job.current,model,regenerateId.current);if(!live.current)return;
   if(result.version){await show(result.version);setStatus(result.version.source==='template'?'本地模板已保存，未调用模型。':'报告已校验并保存。');}
   else {setStatus('');setError((result.error??'模型生成失败')+' 可重试或使用本地模板，已有版本已保留。');}
  }catch(e){setStatus('');throw e;}finally{setGenerating(false);setStream('');job.current='';}
 });
 const modelSettings=()=>{useUIStore.setState({isSettingsOpen:true,requestedSettingsPage:'agent'});onClose();};
 const activeSections=profile.sections;
 const toggleSection=(id:typeof REPORT_SECTIONS[number])=>update('sections',activeSections.includes(id)?activeSections.filter(s=>s!==id):[...activeSections,id].sort((a,b)=>REPORT_SECTIONS.indexOf(a)-REPORT_SECTIONS.indexOf(b)));
 const title=step==='view'&&version?reportTitle(version.facts):query.mode==='week'?'生成周报':'生成月报';
 const sourceName=(source:string)=>source==='template'?'本地模板':source==='model'?'模型生成':'用户编辑';
 return <Dialog open onOpenChange={()=>{if(!busy)onClose();}}><DialogContent className="report-dialog" aria-describedby="report-dialog-description" onEscapeKeyDown={e=>{if(busy)e.preventDefault();}} onPointerDownOutside={e=>{if(busy)e.preventDefault();}}>
  <DialogHeader className="report-dialog-heading"><span className="report-eyebrow">DOLIST · REPORT STUDIO</span><DialogTitle>{title}</DialogTitle><p id="report-dialog-description">一份事实，三种交付。数字由应用计算，模型只整理叙述。</p></DialogHeader>
  <nav className="report-steps" aria-label="报告工作流">
   <button disabled={busy} aria-current={step==='options'?'step':undefined} onClick={()=>{regenerateId.current=undefined;setStep('options');setEditing(null);}}>01 选项与画像</button>
   <button disabled={busy||!preview} aria-current={step==='facts'?'step':undefined} onClick={()=>setStep('facts')}>02 事实预览</button>
   <button disabled={busy||!version} aria-current={step==='view'?'step':undefined} onClick={()=>setStep('view')}>03 报告预览</button>
   <button disabled={busy} aria-current={step==='history'?'step':undefined} onClick={()=>void run(async()=>{setHistory(await api.list());setStep('history');})}>历史报告</button>
  </nav>
  {error&&<div className="report-alert" role="alert">{error}</div>}
  {status&&<p className="report-status" role="status">{status}</p>}
  <div className="report-dialog-body" aria-busy={busy}>
   {step==='options'&&<div className="report-options">
    {blockedGroup&&!regenerateId.current&&<p className="report-alert">报告暂不支持项目组范围。请关闭此窗口并清除项目组筛选；项目组仍可作为报告内分组维度。</p>}
    <fieldset disabled={busy}><legend>交付格式</legend><div className="report-choice-row">{(['markdown','html','pdf'] as const).map((value,i)=><label key={value}><input type="radio" name="report-format" checked={profile.format===value} onChange={()=>update('format',value)}/>{['Markdown','HTML 网页','PDF'][i]}</label>)}</div></fieldset>
    <fieldset disabled={busy}><legend>包含板块</legend><label className="report-check"><input type="checkbox" checked={activeSections.length===REPORT_SECTIONS.length} onChange={e=>update('sections',e.target.checked?[...REPORT_SECTIONS]:[])}/>全选</label><div className="report-option-grid">{REPORT_SECTIONS.map((section,i)=><label key={section}><input type="checkbox" checked={activeSections.includes(section)} onChange={()=>toggleSection(section)}/><span>{String(i+1).padStart(2,'0')} {REPORT_SECTION_NAMES[i]}</span></label>)}</div></fieldset>
    <fieldset disabled={busy||!activeSections.includes('details')}><legend>明细表</legend><div className="report-option-grid">{REPORT_TABLES.map((table,i)=><label key={table}><input type="checkbox" checked={profile.tables.includes(table)} onChange={e=>update('tables',e.target.checked?[...profile.tables,table]:profile.tables.filter(t=>t!==table))}/>{REPORT_TABLE_NAMES[i]}</label>)}</div></fieldset>
    <div className="report-settings-grid"><fieldset disabled={busy}><legend>备注</legend><label className="report-check"><input type="radio" name="notes" checked={!profile.includeNotes} onChange={()=>update('includeNotes',false)}/>不含（默认）</label><label className="report-check"><input type="radio" name="notes" checked={profile.includeNotes} onChange={()=>update('includeNotes',true)}/>包含，每条最多 500 字</label></fieldset>
    <fieldset disabled={busy}><legend>图表呈现</legend><label className="report-check"><input type="radio" name="charts" checked={profile.charts==='both'} onChange={()=>update('charts','both')}/>图形 + 数据表</label><label className="report-check"><input type="radio" name="charts" checked={profile.charts==='tables'} onChange={()=>update('charts','tables')}/>仅数据表</label><p className="report-helper">Markdown 始终使用数据表。</p></fieldset></div>
    <fieldset disabled={busy}><legend>报告画像</legend><div className="report-settings-grid">
     <label>受众<select aria-label="报告受众" value={profile.audience} onChange={e=>update('audience',e.target.value as any)}><option value="self">自我复盘</option><option value="team">团队同步</option><option value="manager">上级汇报</option></select></label>
     <label>语气<select aria-label="报告语气" value={profile.tone} onChange={e=>update('tone',e.target.value as any)}><option value="plain">平实</option><option value="concise">简洁</option><option value="detailed">详细</option></select></label>
     <label>每张明细上限（10–200）<input aria-label="报告明细上限" type="number" min="10" max="200" value={profile.detailLimit} onChange={e=>update('detailLimit',Number(e.target.value))}/></label>
     <label>停滞阈值（天）<input aria-label="停滞阈值" type="number" min="1" max="365" value={profile.staleDays} onChange={e=>update('staleDays',Number(e.target.value))}/></label>
    </div></fieldset>
    <label className="report-check"><input type="checkbox" disabled={busy} checked={rebuild} onChange={e=>setRebuild(e.target.checked)}/>生成前按最新数据重算所选周期快照</label>
    <label className="report-check"><input type="checkbox" disabled={busy} checked={profile.remember} onChange={e=>update('remember',e.target.checked)}/>记住选择（仅保存到本机）</label>
    <p className="report-helper">首次查看旧周期会建立统计快照。附件、凭据、对话正文和文件路径不会上传。</p>
   </div>}
   {step==='facts'&&preview&&<div className="report-facts">
    <h3>{reportTitle(preview.facts)}</h3><p>{preview.facts.scopeLabel} · {preview.facts.range.timeZone}</p>
    <div className="report-fact-kpis">{preview.facts.kpis.map(k=><div key={k.label}><span>{k.label}</span><strong>{k.value}</strong><small>{k.delta}</small></div>)}</div>
    <div className="report-disclosure"><h4>数据来源与快照</h4><p>冻结 {preview.facts.source.snapshot.frozenDays.length} 天，最近 7 天实时计算。</p><p>快照保存范围：{preview.facts.source.snapshot.savedAtRange?.join(' 至 ')??'无冻结日期'}</p><p>任务覆盖：{preview.facts.source.coverageFrom.slice(0,10)}；专注覆盖：{preview.facts.source.focusFrom.slice(0,10)}</p><p>流程 / 阶段 / 子任务及 Agent 协作读取当前数据库。</p></div>
    <div className="report-disclosure"><h4>将要上传</h4><p>{preview.facts.upload.fields.join('、')}</p><p>{preview.facts.upload.tasks} 条任务资料，约 {preview.facts.upload.characters.toLocaleString()} 字符；精确指标不受明细截断影响。</p><ul>{Object.entries(preview.facts.truncation).filter(([,v])=>v.total>v.included).map(([name,v])=><li key={name}>{reportTruncationLabel(name)}：已含 {v.included} / {v.total}，其余条目见事件统计页</li>)}</ul></div>
    <div className="report-disclosure"><h4>模型与预算</h4><p>{preview.model.label}</p>{!preview.model.available?<><p>{preview.model.reason}</p><button onClick={modelSettings}>前往模型设置</button></>:<p>剩余 token：{preview.model.remainingTokens===null?'未设上限':preview.model.remainingTokens.toLocaleString()}；剩余费用预算：{preview.model.remainingCost===null?'未设上限':preview.model.remainingCost.toFixed(4)}</p>}<p className="report-helper">报告调用计入同一月度预算；无需开启 Agent 悬浮按钮。</p></div>
    {preview.facts.empty&&<p className="report-disclosure">本周期暂无新增或完成记录，将使用本地模板，不调用模型。</p>}
    {generating&&<div className="report-disclosure" role="status"><h4>生成中</h4><p>{status}</p>{stream&&<pre className="report-stream">{stream}</pre>}</div>}
   </div>}
   {step==='history'&&<div className="report-history"><h3>已保存报告</h3>{history.length?history.map(item=><button className="report-history-item" disabled={busy} key={item.id} onClick={()=>void run(async()=>show(await api.get(item.id)))}><span>{item.kind==='week'?'周报':'月报'} · {item.from} 至 {item.to}（结束日不含）<small>{item.scopeLabel}</small></span><span>v{item.latestVersion}<small>{new Date(item.updatedAt).toLocaleString()}</small></span></button>):<p className="report-helper">暂无已保存报告。</p>}</div>}
   {step==='view'&&version&&<>
    <div className="report-view-toolbar"><label>版本<select aria-label="报告版本" value={version.version} disabled={busy} onChange={e=>void run(async()=>show(await api.get(version.reportId,Number(e.target.value))))}>{versions.map(v=><option key={v.version} value={v.version}>v{v.version} · {sourceName(v.source)} · {new Date(v.createdAt).toLocaleString()}</option>)}</select></label><span>{version.providerName?`${version.providerName} / ${version.model}`:'本地模板'} · token {version.usage.input+version.usage.output}{version.usage.estimated?'（估算）':''} · 费用 {version.usage.cost===null?'—（未配置单价）':version.usage.cost.toFixed(4)+'（按配置单价估算）'}</span></div>
    {version.stale&&<p className="report-disclosure" role="status">{version.staleReason}</p>}
    {!!version.deletedTaskIds?.length&&<p className="report-alert">此版本中有 {version.deletedTaskIds.length} 项任务已永久删除。报告保留生成时内容；可删除此报告及其全部版本清理副本。</p>}
    {editing?<div className="report-editor"><h3>编辑叙述</h3><p className="report-helper">保存为新版本；任务引用和确定性指标保持原事实版本。</p><label>一句话结论<input value={editing.headline} maxLength={160} onChange={e=>setEditing({...editing,headline:e.target.value})}/></label><label>摘要<textarea value={editing.summary} onChange={e=>setEditing({...editing,summary:e.target.value})}/></label>
     {(['achievements','projects','groups','flowHealth','risks','nextSteps'] as const).map((field,index)=><fieldset key={field}><legend>{['成果','项目进展','项目组进展','流量判断','风险','下期建议'][index]}</legend>{editing[field].length?editing[field].map((item,i)=><label key={i}>{'basis'in item&&item.basis==='suggestion'?'建议':'条目'} {i+1}<textarea value={'progress'in item?item.progress:item.text} onChange={e=>setEditing({...editing,[field]:editing[field].map((v,j)=>i===j?{...v,...('progress'in v?{progress:e.target.value}:{text:e.target.value})}:v)})}/></label>):<p className="report-helper">暂无条目</p>}</fieldset>)}
     <label>限制补充（每行一条）<textarea value={editing.limitations.join('\n')} onChange={e=>setEditing({...editing,limitations:e.target.value.split('\n').filter(Boolean)})}/></label>
    </div>:<iframe className="report-preview-frame" title="报告 HTML 预览" sandbox="" srcDoc={renderReportHtml(version,true)}/>}
   </>}
  </div>
  <footer className="report-actions">
   {step==='options'&&<><span className="report-helper">未选板块和空周期不调用模型。</span><button className="report-primary" disabled={busy||blockedGroup&&!regenerateId.current} onClick={prepare}>{busy?'正在整理事实…':'预览事实与预算'}</button></>}
   {step==='facts'&&preview&&<>{generating?<button onClick={()=>void api.cancel(job.current)}>取消生成</button>:<><button disabled={busy} onClick={()=>setStep('options')}>调整选项</button><button disabled={busy} onClick={()=>generate(false)}>保存本地模板</button><button className="report-primary" disabled={busy||!preview.model.available||preview.model.remainingTokens===0||preview.model.remainingCost===0} onClick={()=>generate(true)}>{busy?'正在生成…':preview.facts.empty||!preview.facts.profile.sections.includes('narrative')?'保存报告（不调用模型）':'确认上传并生成'}</button></>}</>}
   {step==='view'&&version&&(editing?<><button disabled={busy} onClick={()=>setEditing(null)}>放弃编辑</button><button disabled={busy} className="report-primary" onClick={()=>void run(async()=>{await show(await api.edit(version.reportId,version.version,editing));setStatus('叙述已保存为新版本。');})}>保存新版本</button></>:<>
    <button disabled={busy} onClick={()=>{regenerateId.current=version.reportId;setProfile(version.facts.profile);setStep('options');setRebuild(false);}}>重新生成新版本</button>
    <button disabled={busy||!version.facts.profile.sections.includes('narrative')} onClick={()=>setEditing(structuredClone(version.narrative))}>编辑叙述</button>
    <button disabled={busy} onClick={()=>void run(async()=>{await navigator.clipboard.writeText(version.markdown);setStatus('Markdown 已复制。');})}>复制 Markdown</button>
    <select aria-label="导出报告格式" value={exportFormat} disabled={busy} onChange={e=>setExportFormat(e.target.value as any)}><option value="markdown">Markdown</option><option value="html">HTML 网页</option><option value="pdf">PDF</option></select>
    <button className="report-primary" disabled={busy} onClick={()=>void run(async()=>{const file=await api.export(version.reportId,version.version,exportFormat);if(file)setStatus('已导出并打开所在文件夹。');})}>{busy?'正在处理…':'导出报告'}</button>
    <button disabled={busy} onClick={()=>void run(async()=>{await api.export(version.reportId,version.version,'pdf');setStatus('PDF 已准备；可从导出文件打印。');})}>打印 / PDF</button>
    <button disabled={busy} onClick={()=>setDeleteConfirm(v=>!v)}>删除报告</button>{deleteConfirm&&<button className="report-danger" disabled={busy} onClick={()=>void run(async()=>{await api.remove(version.reportId);setVersion(null);setHistory(await api.list());setStep('history');setDeleteConfirm(false);})}>确认删除全部版本</button>}
   </>)}
  </footer>
 </DialogContent></Dialog>;
}

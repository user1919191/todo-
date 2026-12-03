import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MarkdownMessage } from '../../agent/MarkdownMessage';
import type { ConversationEntry, ConversationPage, ConversationSummary } from '../../../../types/agent';
import './agent-settings.css';
const states:Record<string,string>={running:'处理中',completed:'已完成',failed:'失败',canceled:'已停止',interrupted:'运行中断'};
const names:Record<string,string>={tasks_query:'查询任务',tasks_get:'读取任务',tasks_create:'新建任务',tasks_update:'修改任务',tasks_undo:'撤销',tasks_previewBatch:'预览批量变更',tasks_applyBatch:'确认批量变更',tasks_cancelBatch:'取消批量变更',pomodoro_start:'开始专注',pomodoro_control:'控制番茄钟',reminders_query:'查询提醒',reminders_create:'新建提醒',reminders_manage:'调整提醒',catalog_manage:'项目与标签',subtasks_manage:'子任务',statistics_query:'统计',desktop_open:'转交桌面'};
const date=(value:string)=>new Date(value).toLocaleString('zh-CN');
const money=(value:number|null)=>value===null?'未知':value===0?'0':value.toFixed(6);
function Pagination({page,total,busy,onChange}:{page:number;total:number;busy:boolean;onChange:(page:number)=>void}){
  const pages=Math.max(1,Math.ceil(total/30));
  return <nav className="history-pagination" aria-label="对话记录分页"><Button variant="outline" size="sm" disabled={busy||page===1} onClick={()=>onChange(page-1)} aria-label="上一页"><ChevronLeft size={15}/>上一页</Button><span aria-live="polite">第 {page} / {pages} 页 · 共 {total} 条 · 每页 30 条</span><Button variant="outline" size="sm" disabled={busy||page>=pages} onClick={()=>onChange(page+1)} aria-label="下一页">下一页<ChevronRight size={15}/></Button></nav>;
}
export function AgentHistorySettings(){
  const [page,setPage]=useState(1),[list,setList]=useState<ConversationPage>(),[selected,setSelected]=useState<ConversationSummary>(),[entryPage,setEntryPage]=useState(1),[entries,setEntries]=useState<{items:ConversationEntry[];total:number}>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
  const sequence=useRef(0);
  useEffect(()=>{
    const request=++sequence.current;setBusy(true);setError('');
    const loading=selected?window.agentAPI.historyEntries(selected.id,entryPage):window.agentAPI.history(page);
    void loading.then(result=>{if(request!==sequence.current)return;if(selected)setEntries(result as {items:ConversationEntry[];total:number});else setList(result as ConversationPage);}).catch(e=>{if(request===sequence.current)setError(e.message);}).finally(()=>{if(request===sequence.current)setBusy(false);});
    return()=>{sequence.current++;};
  },[page,selected?.id,entryPage,refresh]);
  async function remove(item:ConversationSummary){
    if(!window.confirm('删除这段对话的消息、用量和操作展示记录？已执行的任务操作和操作收据会保留。'))return;
    setBusy(true);setError('');try{await window.agentAPI.deleteConversation(item.id);if(list?.items.length===1&&page>1)setPage(page-1);else setRefresh(n=>n+1);}catch(e){setError((e as Error).message);setBusy(false);}
  }
  return <section className="agent-settings agent-history"><div className="settings-pane-title"><h3>对话记录</h3><p>查看本机保存的消息、token 用量、费用估算和操作结果。</p></div>
    <p className="settings-helper">新建对话会重置模型上下文，旧记录仅供查看。记录随本地完整备份保存；费用按请求时的模型单价估算，未配置价格显示“未知”，币种以你的单价配置为准。</p>
    <div className="agent-settings-actions">{selected&&<Button variant="outline" size="sm" disabled={busy} onClick={()=>{setSelected(undefined);setEntries(undefined);}}><ArrowLeft size={15}/>返回对话列表</Button>}<Button variant="outline" size="sm" disabled={busy} onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={15}/>刷新</Button>{busy&&<span role="status">正在读取…</span>}</div>
    {error&&<p role="alert" className="history-error">{error}</p>}
    {!selected&&!!list?.total&&<Pagination page={page} total={list.total} busy={busy} onChange={setPage}/>}
    {!selected?<><div className="history-list">{list?.items.map(item=><article key={item.id} className="history-summary"><button className="history-title" disabled={busy} onClick={()=>{setSelected(item);setEntryPage(1);setEntries(undefined);}}><strong>{item.title}</strong><span>{date(item.updatedAt)} · {item.turns} 条记录 · {item.operations} 次工具调用</span></button><dl className="history-metrics"><div><dt>输入 / 输出 token</dt><dd>{item.inputTokens.toLocaleString()} / {item.outputTokens.toLocaleString()}{item.estimated?'（含估算）':''}</dd></div><div><dt>估算费用</dt><dd>{money(item.cost)}</dd></div></dl><Button variant="ghost" size="sm" disabled={busy} aria-label={'删除对话：'+item.title} onClick={()=>void remove(item)}><Trash2 size={14}/>删除记录</Button></article>)}</div>{!busy&&list?.total===0&&<p className="settings-helper">暂无对话记录。发送消息后会自动记录。</p>}<Pagination page={page} total={list?.total??0} busy={busy} onChange={setPage}/></>:<><h4 className="history-detail-title">{selected.title}</h4><div className="history-readonly">历史记录 · 只读，不会重新执行操作</div>{entries?.items.map(entry=><article className="history-entry" key={entry.id}><div className="history-entry-meta"><span>{date(entry.startedAt)} · {states[entry.state]??entry.state}</span><span>{entry.providerName} / {entry.model}</span></div><dl className="history-metrics"><div><dt>输入 / 输出 token</dt><dd>{entry.inputTokens} / {entry.outputTokens}{entry.usageEstimated?'（估算）':''}</dd></div><div><dt>估算费用</dt><dd>{money(entry.cost)}</dd></div></dl><div className="history-user"><span className="history-speaker">你</span><MarkdownMessage text={entry.userText}/></div><div><span className="history-speaker">TodoAgent</span><MarkdownMessage text={entry.assistantText||(entry.state==='running'?'请求尚未完成。':'未保存回复正文。')}/></div>{entry.results.map((result,index)=><details className="history-operation" key={index}><summary>{names[result.name]??result.name} · {result.error?'失败':result.data?.requiresLocalConfirmation?'已生成预览':'已返回结果'}</summary>{result.error?<p role="note">{result.error}</p>:<pre>{JSON.stringify(result.data,null,2)}</pre>}<small>操作编号：{result.operationId}</small></details>)}</article>)}<Pagination page={entryPage} total={entries?.total??0} busy={busy} onChange={setEntryPage}/></>}
  </section>;
}
